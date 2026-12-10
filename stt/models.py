"""모델을 고르고 불러오는 곳. 교체 가능한 Whisper 모델과 화자 구분 모델을 한곳에서 관리한다.

- Whisper: faster-whisper(CTranslate2). CUDA → INT8 → CPU 순서로 내려간다.
- 화자 구분: NVIDIA Nemotron-3-Diarization 을 먼저 보고, 안 되면 Streaming Sortformer, 그다음 Pyannote.
  (Nemotron-3-Diarization 과 Streaming Sortformer 는 NeMo 의 같은 클래스 SortformerEncLabelModel 로 불러온다.)
"""

from __future__ import annotations

import logging
import os
import time
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

log = logging.getLogger("dodami.stt")

MODELS_DIR = Path(os.environ.get("DODAMI_STT_MODELS", Path.home() / ".dodami" / "stt-models"))

# 이름 → faster-whisper 에 넘길 모델. 값이 경로면 그 폴더(CTranslate2 변환본)를 쓴다.
ASR_MODELS: dict[str, dict] = {
    # 다국어 기본. faster-whisper 가 CTranslate2 변환본을 직접 내려받는다.
    "large-v3-turbo": {
        "source": "large-v3-turbo",
        "label": "Whisper large-v3-turbo (다국어)",
        "note": "기본값. 8GB GPU 에서 int8_float16 으로 돈다.",
    },
    # 한국어 특화. 원본이 transformers 형식이라 CTranslate2 변환이 필요하다
    # (scripts/wsl-convert-komix.sh). 변환본이 없으면 아래 missing_hint 를 알려 준다.
    "komixv2": {
        "source": str(MODELS_DIR / "komixv2-ct2"),
        "label": "seastar105/whisper-medium-komixv2 (한국어 특화)",
        "note": "Whisper medium 크기. CTranslate2 변환본이 필요하다.",
        "needs_convert": "seastar105/whisper-medium-komixv2",
        "missing_hint": "bash scripts/wsl-convert-komix.sh 로 CTranslate2 변환본을 먼저 만드세요.",
    },
    # 비교 후보. 실시간 경로에는 쓰지 않고 scripts/stt-bench 로만 잰다.
    "qwen3-asr": {
        "source": "Qwen/Qwen3-ASR-1.7B",
        "label": "Qwen3-ASR-1.7B (비교 후보, 실시간 경로 아님)",
        "note": "transformers 로만 돌아간다. 벤치마크 전용.",
        "bench_only": True,
    },
}

DIAR_BACKENDS: dict[str, dict] = {
    "nemotron": {
        "repo": "nvidia/Nemotron-3-Diarization",
        "loader": "nemo",
        "label": "NVIDIA Nemotron-3-Diarization",
    },
    "sortformer": {
        "repo": "nvidia/diar_streaming_sortformer_4spk-v2",
        "loader": "nemo",
        "label": "NVIDIA Streaming Sortformer 4spk v2",
    },
    "pyannote": {
        "repo": "pyannote/speaker-diarization-community-1",
        "loader": "pyannote",
        "label": "Pyannote Community-1 (HF 토큰 필요)",
    },
}
DIAR_ORDER = ["nemotron", "sortformer", "pyannote"]

# 성문(목소리 특징) 모델. 회의 전에 등록해 둔 사람을 발언마다 찾아내는 데 쓴다(stt/enroll.py).
# 화자 구분 모델은 "누가 누구와 다른가" 만 알려 주고 번호는 매번 새로 매기므로, 사람을 고정하려면 이쪽이 따로 필요하다.
EMBED_BACKENDS: dict[str, dict] = {
    "titanet": {
        "repo": "titanet_large",
        "loader": "nemo",
        "label": "NVIDIA TitaNet-large (성문)",
    },
    "ecapa": {
        "repo": "ecapa_tdnn",
        "loader": "nemo",
        "label": "NVIDIA ECAPA-TDNN (성문)",
    },
}
EMBED_ORDER = ["titanet", "ecapa"]

# 화자 구분 스트리밍 설정(80ms 프레임 단위). Nemotron 모델 카드의 저지연 예시 값.
STREAM_CHUNK = int(os.environ.get("DODAMI_STT_DIAR_CHUNK", 340))
STREAM_RIGHT = int(os.environ.get("DODAMI_STT_DIAR_RIGHT", 40))
STREAM_FIFO = int(os.environ.get("DODAMI_STT_DIAR_FIFO", 40))
STREAM_CACHE_PERIOD = int(os.environ.get("DODAMI_STT_DIAR_CACHE", 300))


def cuda_available() -> bool:
    try:
        import ctranslate2

        return ctranslate2.get_cuda_device_count() > 0
    except Exception:
        return False


def pick_compute_type(device: str, wanted: str = "auto") -> str:
    """이 PC 가 실제로 지원하는 연산 형식을 고른다. 8GB GPU 에서는 int8 계열이 기본."""
    import ctranslate2

    supported = ctranslate2.get_supported_compute_types(device)
    if wanted != "auto":
        if wanted not in supported:
            raise RuntimeError(f"{device} 에서 {wanted} 를 지원하지 않습니다. 가능: {sorted(supported)}")
        return wanted
    for candidate in (("int8_float16", "int8_bfloat16", "float16", "int8", "float32") if device == "cuda" else ("int8", "int8_float32", "float32")):
        if candidate in supported:
            return candidate
    return "float32"


def gpu_memory() -> dict | None:
    """GPU 메모리(MiB). 측정값이 없으면 None — 숫자를 만들어 내지 않는다."""
    try:
        import torch

        if not torch.cuda.is_available():
            return None
        free, total = torch.cuda.mem_get_info()
        return {
            "totalMiB": round(total / 1048576),
            "usedMiB": round((total - free) / 1048576),
            "torchAllocatedMiB": round(torch.cuda.memory_allocated() / 1048576),
            "torchReservedMiB": round(torch.cuda.memory_reserved() / 1048576),
        }
    except Exception:
        return None


@dataclass
class Loaded:
    asr: object | None = None
    asr_name: str = ""
    asr_source: str = ""
    device: str = ""
    compute_type: str = ""
    diar: object | None = None
    diar_name: str = "off"
    diar_label: str = ""
    diar_kind: str = ""
    embedder: object | None = None
    embedder_name: str = "off"
    embedder_label: str = ""
    warnings: list[str] = field(default_factory=list)
    load_ms: dict[str, int] = field(default_factory=dict)


def load_asr(name: str, device: str = "auto", compute_type: str = "auto", cpu_threads: int = 0) -> tuple[object, str, str, str, list[str]]:
    """Whisper 모델을 불러온다. CUDA 로 안 되면 CPU 로 내려간다(폴백)."""
    # torch 를 먼저 불러야 CUDA 라이브러리(libcublas 등)가 올라간다.
    # CTranslate2 만 먼저 쓰면 "libcublas.so.12 is not found" 로 실패하는 환경이 있다.
    try:
        import torch  # noqa: F401
    except Exception:
        pass
    from faster_whisper import WhisperModel

    spec = ASR_MODELS.get(name)
    if spec is None:
        # 이름이 목록에 없으면 HF 저장소 이름이나 폴더 경로로 본다.
        spec = {"source": name, "label": name}
    if spec.get("bench_only"):
        raise RuntimeError(f"{name} 은 비교(벤치마크) 전용입니다. 실시간 경로에서는 쓸 수 없습니다.")
    source = spec["source"]
    if spec.get("needs_convert") and not Path(source).exists():
        raise RuntimeError(f"{name} 변환본이 없습니다 ({source}). {spec.get('missing_hint', '')}")

    warnings: list[str] = []
    order = ["cuda", "cpu"] if device == "auto" else [device]
    if order[0] == "cuda" and not cuda_available():
        if device == "cuda":
            raise RuntimeError("CUDA 를 쓸 수 없습니다. --device cpu 로 실행하거나 드라이버를 확인하세요.")
        warnings.append("GPU(CUDA)를 찾지 못해 CPU 로 실행합니다. 많이 느립니다.")
        order = ["cpu"]

    last: Exception | None = None
    for dev in order:
        try:
            ct = pick_compute_type(dev, compute_type)
            started = time.monotonic()
            model = WhisperModel(
                source,
                device=dev,
                compute_type=ct,
                cpu_threads=cpu_threads or (os.cpu_count() or 4),
                num_workers=1,
            )
            log.info("Whisper 준비: %s (%s, %s, %.1fs)", name, dev, ct, time.monotonic() - started)
            return model, source, dev, ct, warnings
        except Exception as e:  # pragma: no cover - 하드웨어마다 다르다
            last = e
            warnings.append(f"{dev} 로 Whisper 를 올리지 못했습니다: {str(e)[:200]}")
            log.warning("Whisper %s 실패: %s", dev, e)
    raise RuntimeError(f"Whisper 모델을 올리지 못했습니다: {last}")


def load_diarizer(name: str = "auto") -> tuple[object | None, str, str, str, list[str]]:
    """화자 구분 모델. (모델, 이름, 라벨, 종류, 경고). 못 올리면 모델이 None 이고 자막만 나온다."""
    warnings: list[str] = []
    if name in ("off", "none"):
        return None, "off", "화자 구분 끔", "", warnings
    candidates = DIAR_ORDER if name == "auto" else [name]
    for key in candidates:
        spec = DIAR_BACKENDS.get(key)
        if spec is None:
            warnings.append(f"알 수 없는 화자 구분 방식: {key}")
            continue
        try:
            started = time.monotonic()
            if spec["loader"] == "nemo":
                model = _load_nemo(spec["repo"])
            else:
                model = _load_pyannote(spec["repo"])
            log.info("화자 구분 준비: %s (%.1fs)", spec["label"], time.monotonic() - started)
            return model, key, spec["label"], spec["loader"], warnings
        except Exception as e:
            warnings.append(f"{spec['label']} 을 쓸 수 없습니다: {str(e)[:200]}")
            log.warning("화자 구분 %s 실패: %s", key, e)
    warnings.append("화자 구분 없이 자막만 보냅니다 (speakerId 는 모두 0).")
    return None, "off", "화자 구분 실패", "", warnings


def _load_nemo(repo: str):
    import torch
    from nemo.collections.asr.models import SortformerEncLabelModel

    model = SortformerEncLabelModel.from_pretrained(repo, map_location="cuda" if torch.cuda.is_available() else "cpu", strict=False)
    model.eval()
    # 스트리밍(저지연) 설정. 이 값이 없으면 NeMo 가 전체 오디오를 한 번에 본다.
    mods = getattr(model, "sortformer_modules", None)
    if mods is not None:
        mods.chunk_len = STREAM_CHUNK
        mods.chunk_right_context = STREAM_RIGHT
        mods.fifo_len = STREAM_FIFO
        mods.spkcache_update_period = STREAM_CACHE_PERIOD
        if hasattr(model, "_check_streaming_parameters"):
            model._check_streaming_parameters()
    return model


def _load_pyannote(repo: str):
    import torch
    from pyannote.audio import Pipeline

    token = os.environ.get("HF_TOKEN") or os.environ.get("HUGGINGFACE_HUB_TOKEN")
    pipe = Pipeline.from_pretrained(repo, token=token)
    if pipe is None:
        raise RuntimeError("Pyannote Community-1 은 허깅페이스에서 이용 약관 동의와 HF_TOKEN 이 필요합니다.")
    if torch.cuda.is_available():
        pipe.to(torch.device("cuda"))
    return pipe


def diarize(model: object, kind: str, audio: np.ndarray, sample_rate: int = 16000) -> list[tuple[float, float, int]]:
    """오디오 한 덩이의 화자 구간을 (시작초, 끝초, 화자번호) 로 돌려준다."""
    if model is None or audio.size == 0:
        return []
    if kind == "nemo":
        return _diarize_nemo(model, audio, sample_rate)
    return _diarize_pyannote(model, audio, sample_rate)


def _speaker_index(label: object) -> int:
    text = str(label)
    digits = "".join(ch for ch in text if ch.isdigit())
    return int(digits) if digits else 0


def _diarize_nemo(model, audio: np.ndarray, sample_rate: int) -> list[tuple[float, float, int]]:
    import torch

    with torch.inference_mode():
        predicted = model.diarize(audio=audio.astype(np.float32), batch_size=1, sample_rate=sample_rate)
    segments = predicted[0] if predicted and isinstance(predicted[0], (list, tuple)) else predicted
    out: list[tuple[float, float, int]] = []
    for seg in segments or []:
        if isinstance(seg, str):
            parts = seg.split()
            if len(parts) < 3:
                continue
            out.append((float(parts[0]), float(parts[1]), _speaker_index(parts[2])))
        elif isinstance(seg, (list, tuple)) and len(seg) >= 3:
            out.append((float(seg[0]), float(seg[1]), _speaker_index(seg[2])))
        else:
            start = getattr(seg, "start", None)
            end = getattr(seg, "end", None)
            if start is None or end is None:
                continue
            out.append((float(start), float(end), _speaker_index(getattr(seg, "speaker", 0))))
    return out


def _diarize_pyannote(pipe, audio: np.ndarray, sample_rate: int) -> list[tuple[float, float, int]]:
    import torch

    waveform = torch.from_numpy(audio.astype(np.float32)).unsqueeze(0)
    result = pipe({"waveform": waveform, "sample_rate": sample_rate})
    return [(float(turn.start), float(turn.end), _speaker_index(label)) for turn, _, label in result.itertracks(yield_label=True)]


def load_embedder(name: str = "auto") -> tuple[object | None, str, str, list[str]]:
    """성문(목소리 특징) 모델. (모델, 이름, 라벨, 경고). 못 올리면 None 이고 사전 등록 기능만 꺼진다.

    화자 구분(load_diarizer)과는 다른 일을 한다. 화자 구분은 "이 회의 안에서 몇 명인가" 를 보고,
    이쪽은 "그 목소리가 회의 전에 등록해 둔 누구인가" 를 본다.
    """
    warnings: list[str] = []
    if name in ("off", "none"):
        return None, "off", "성문 등록 끔", warnings
    candidates = EMBED_ORDER if name == "auto" else [name]
    for key in candidates:
        spec = EMBED_BACKENDS.get(key)
        if spec is None:
            warnings.append(f"알 수 없는 성문 모델: {key}")
            continue
        try:
            started = time.monotonic()
            model = _load_nemo_speaker(spec["repo"])
            log.info("성문 모델 준비: %s (%.1fs)", spec["label"], time.monotonic() - started)
            return model, key, spec["label"], warnings
        except Exception as e:
            warnings.append(f"{spec['label']} 을 쓸 수 없습니다: {str(e)[:200]}")
            log.warning("성문 모델 %s 실패: %s", key, e)
    warnings.append("성문 모델이 없어 화자 사전 등록을 쓸 수 없습니다 (화자 번호는 그대로 나옵니다).")
    return None, "off", "성문 모델 없음", warnings


def _load_nemo_speaker(repo: str):
    import torch
    from nemo.collections.asr.models import EncDecSpeakerLabelModel

    model = EncDecSpeakerLabelModel.from_pretrained(repo, map_location="cuda" if torch.cuda.is_available() else "cpu")
    model.eval()
    return model


def embed(model: object, audio: np.ndarray, sample_rate: int = 16000) -> np.ndarray | None:
    """소리 한 덩이에서 목소리 특징 벡터를 뽑는다. 못 뽑으면 None (숫자를 만들어 내지 않는다).

    audio 는 float32 (-1~1) 모노. 너무 짧으면 특징이 불안정해서 부르는 쪽에서 미리 걸러야 한다.
    """
    if model is None or audio is None or audio.size == 0:
        return None
    try:
        import torch

        with torch.inference_mode():
            device = next(model.parameters()).device
            signal = torch.from_numpy(np.ascontiguousarray(audio, dtype=np.float32)).unsqueeze(0).to(device)
            length = torch.tensor([signal.shape[1]], device=device)
            out = model.forward(input_signal=signal, input_signal_length=length)
            # NeMo 화자 모델은 (logits, embeddings) 를 준다. 버전에 따라 하나만 주기도 한다.
            embeddings = out[1] if isinstance(out, (tuple, list)) and len(out) > 1 else out
            vector = embeddings[0].detach().float().cpu().numpy().reshape(-1)
        return vector if vector.size else None
    except Exception as e:  # pragma: no cover - 하드웨어·버전마다 다르다
        log.warning("성문 추출 실패: %s", e)
        return None
