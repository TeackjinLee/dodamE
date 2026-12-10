"""같은 한국어 회의 녹음으로 모델들을 비교한다. CER·WER·DER·추론 시간·VRAM.

    python stt/bench.py --audio 회의.wav --ref-text 정답.txt [--ref-rttm 정답.rttm] \
        --models large-v3-turbo,komixv2 --report 결과.md

측정값을 만들어 내지 않는다. 녹음·정답이 없으면 무엇이 필요한지 알려 주고 아무 숫자도 내지 않는다.
  --audio     한국어 회의 녹음 (wav/m4a/mp3 … ffmpeg 로 16kHz 모노로 바꾼다)
  --ref-text  그 녹음을 사람이 받아쓴 정답 글자 (CER·WER 계산)
  --ref-rttm  화자 구간 정답 RTTM (DER 계산, 없으면 DER 은 건너뛴다)
자막 지연은 실제로 흘려보내야 재므로 `npm run test:stt -- 녹음.wav` 로 잰다.
여기서는 구간별 추론 시간과 RTF(실시간 대비 배속)만 낸다.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import threading
import time
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))

import models as model_lib
from metrics import cer, der, read_rttm, wer
from pipeline import SAMPLE_RATE, VAD_FRAME, VadSplitter, clip_repeats, is_junk, strip_overlap


def load_audio(path: str) -> np.ndarray:
    """16kHz 모노 float32 로 읽는다. soundfile → librosa → ffmpeg 순으로 할 수 있는 것을 쓴다."""
    errors = []
    try:
        import soundfile as sf

        data, rate = sf.read(path, dtype="float32", always_2d=True)
        mono = data.mean(axis=1)
        if rate != SAMPLE_RATE:
            import librosa

            mono = librosa.resample(mono, orig_sr=rate, target_sr=SAMPLE_RATE)
        return np.ascontiguousarray(mono, dtype=np.float32)
    except Exception as e:
        errors.append(f"soundfile: {str(e)[:160]}")
    try:
        out = subprocess.run(
            ["ffmpeg", "-nostdin", "-loglevel", "error", "-i", path, "-vn", "-ac", "1", "-ar", str(SAMPLE_RATE), "-f", "s16le", "pipe:1"],
            capture_output=True,
            check=False,
        )
        if out.returncode == 0 and out.stdout:
            return np.frombuffer(out.stdout, dtype="<i2").astype(np.float32) / 32768.0
        errors.append(f"ffmpeg: {out.stderr.decode(errors='ignore')[:200]}")
    except FileNotFoundError:
        errors.append("ffmpeg: 설치되어 있지 않습니다")
    raise SystemExit(f"음성 파일을 읽지 못했습니다({path}).\n - " + "\n - ".join(errors))


class VramWatch:
    """GPU 메모리를 재는 감시자. 장치 전체 사용량이므로 다른 프로그램 것도 포함된다(그대로 적는다)."""

    def __init__(self):
        self.peak = None
        self.baseline = None
        self._stop = threading.Event()
        self._thread = None

    def _read(self):
        info = model_lib.gpu_memory()
        return None if info is None else info["usedMiB"]

    def start(self):
        self.baseline = self._read()
        if self.baseline is None:
            return self
        self.peak = self.baseline

        def loop():
            while not self._stop.wait(0.2):
                value = self._read()
                if value is not None and (self.peak is None or value > self.peak):
                    self.peak = value

        self._thread = threading.Thread(target=loop, daemon=True)
        self._thread.start()
        return self

    def stop(self):
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=1)
        return {"baselineMiB": self.baseline, "peakMiB": self.peak, "deltaMiB": None if self.peak is None or self.baseline is None else self.peak - self.baseline}


def vad_segments(audio: np.ndarray, vad_model) -> list[tuple[int, int]]:
    """실시간 경로와 같은 Silero VAD 로 구간을 나눈다."""
    splitter = VadSplitter(vad_model)
    out: list[tuple[int, int]] = []
    start = None
    fed = 0
    for offset in range(0, len(audio) - VAD_FRAME + 1, VAD_FRAME):
        frame = audio[offset : offset + VAD_FRAME]
        fed += VAD_FRAME
        event = splitter.feed(frame)
        if event and "start" in event:
            start = max(0, min(int(event["start"]), fed))
        elif event and "end" in event and start is not None:
            end = max(0, min(int(event["end"]), fed))
            if end - start >= splitter.min_segment_sec * SAMPLE_RATE:
                out.append((start, end))
            start = None
        elif start is not None and fed - start >= splitter.max_segment_sec * SAMPLE_RATE:
            out.append((start, fed))
            start = fed
    if start is not None and len(audio) - start >= splitter.min_segment_sec * SAMPLE_RATE:
        out.append((start, len(audio)))
    return out


def run_whisper(name: str, audio: np.ndarray, segments, args) -> dict:
    watch = VramWatch().start()
    loaded = {"model": name}
    try:
        asr, source, device, compute_type, warnings = model_lib.load_asr(name, args.device, args.compute_type)
    except Exception as e:
        watch.stop()
        return {"model": name, "ok": False, "error": str(e)[:400]}
    hotwords = " ".join(args.hotwords) if args.hotwords else None
    texts: list[str] = []
    decode_ms: list[float] = []
    previous = ""
    started = time.monotonic()
    for start, end in segments:
        t0 = time.monotonic()
        parts, _info = asr.transcribe(
            audio[start:end],
            language=args.language,
            beam_size=5,
            temperature=0,
            condition_on_previous_text=False,
            vad_filter=False,
            word_timestamps=False,
            initial_prompt=args.prompt,
            hotwords=hotwords,
        )
        text = clip_repeats(" ".join(p.text for p in parts))
        decode_ms.append((time.monotonic() - t0) * 1000)
        text = strip_overlap(previous, text)
        if is_junk(text, args.prompt):
            continue
        previous = text
        texts.append(text)
    wall = time.monotonic() - started
    memory = watch.stop()
    del asr
    try:
        import torch

        torch.cuda.empty_cache()
    except Exception:
        pass
    audio_sec = len(audio) / SAMPLE_RATE
    if device == "cpu":
        memory = {"baselineMiB": None, "peakMiB": None, "deltaMiB": None, "note": "CPU 추론이라 GPU 메모리를 쓰지 않습니다"}
    loaded.update(
        {
            "ok": True,
            "source": source,
            "device": device,
            "computeType": compute_type,
            "warnings": warnings,
            "text": " ".join(texts),
            "segments": len(texts),
            "audioSec": round(audio_sec, 1),
            "decodeSec": round(wall, 2),
            "rtf": round(wall / audio_sec, 3) if audio_sec else None,
            "decodeMsMedian": round(float(np.median(decode_ms)), 1) if decode_ms else None,
            "decodeMsP90": round(float(np.percentile(decode_ms, 90)), 1) if decode_ms else None,
            "vram": memory,
        }
    )
    return loaded


def run_qwen(audio: np.ndarray, args) -> dict:
    """비교 후보 Qwen3-ASR-1.7B. transformers 로만 돌아간다(실시간 경로에는 쓰지 않는다)."""
    watch = VramWatch().start()
    try:
        import torch
        from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor
    except Exception as e:
        watch.stop()
        return {"model": "qwen3-asr", "ok": False, "error": f"transformers 를 불러오지 못했습니다: {e}"}
    repo = model_lib.ASR_MODELS["qwen3-asr"]["source"]
    try:
        processor = AutoProcessor.from_pretrained(repo, trust_remote_code=True)
        model = AutoModelForSpeechSeq2Seq.from_pretrained(repo, dtype=torch.float16, trust_remote_code=True)
        model.to("cuda" if torch.cuda.is_available() else "cpu")
        model.eval()
    except Exception as e:
        watch.stop()
        return {
            "model": "qwen3-asr",
            "ok": False,
            "error": f"이 환경의 transformers 로는 불러올 수 없습니다: {str(e)[:300]}",
        }
    started = time.monotonic()
    texts = []
    try:
        # 30초씩 잘라서 넣는다(Qwen3-ASR 은 스트리밍 경로가 아니다).
        step = 30 * SAMPLE_RATE
        for offset in range(0, len(audio), step):
            chunk = audio[offset : offset + step]
            # Qwen3-ASR 의 인코더는 멜 프레임 수가 100의 배수여야 한다(1프레임=10ms → 1초 단위로 0을 덧붙인다).
            pad = (-len(chunk)) % SAMPLE_RATE
            if pad:
                chunk = np.concatenate([chunk, np.zeros(pad, dtype=np.float32)])
            conversation = [{"role": "user", "content": [{"type": "audio", "audio": chunk}, {"type": "text", "text": ""}]}]
            # transformers 5.x 의 권장 경로: 템플릿이 오디오 자리표를 알맞게 펼쳐 준다.
            inputs = processor.apply_chat_template(
                conversation,
                add_generation_prompt=True,
                tokenize=True,
                return_dict=True,
                return_tensors="pt",
                sampling_rate=SAMPLE_RATE,
            ).to(model.device)
            for key, value in list(inputs.items()):
                if hasattr(value, "dtype") and value.dtype.is_floating_point:
                    inputs[key] = value.to(model.dtype)
            with torch.inference_mode():
                ids = model.generate(**inputs, max_new_tokens=440)
            trimmed = ids[:, inputs["input_ids"].shape[1] :] if "input_ids" in inputs else ids
            texts.append(processor.batch_decode(trimmed, skip_special_tokens=True)[0])
    except Exception as e:
        watch.stop()
        return {"model": "qwen3-asr", "ok": False, "error": f"추론에 실패했습니다: {str(e)[:300]}"}
    wall = time.monotonic() - started
    memory = watch.stop()
    audio_sec = len(audio) / SAMPLE_RATE
    return {
        "model": "qwen3-asr",
        "ok": True,
        "source": repo,
        "device": str(model.device),
        "computeType": "float16",
        "text": " ".join(texts),
        "audioSec": round(audio_sec, 1),
        "decodeSec": round(wall, 2),
        "rtf": round(wall / audio_sec, 3) if audio_sec else None,
        "vram": memory,
        "note": "실시간 경로가 아니라 30초 단위로 잘라 넣은 결과",
    }


def run_diarization(name: str, audio: np.ndarray, reference) -> dict:
    watch = VramWatch().start()
    model, key, label, kind, warnings = model_lib.load_diarizer(name)
    if model is None:
        watch.stop()
        return {"backend": name, "ok": False, "error": "; ".join(warnings) or "불러오지 못했습니다"}
    started = time.monotonic()
    try:
        turns = model_lib.diarize(model, kind, audio, SAMPLE_RATE)
    except Exception as e:
        watch.stop()
        return {"backend": key, "label": label, "ok": False, "error": str(e)[:300]}
    wall = time.monotonic() - started
    memory = watch.stop()
    result = {
        "backend": key,
        "label": label,
        "ok": True,
        "speakers": len({s for _, _, s in turns}),
        "turns": len(turns),
        "diarizeSec": round(wall, 2),
        "vram": memory,
        "warnings": warnings,
    }
    if reference:
        result["der"] = der(reference, turns)
    return result


def table(rows: list[dict], columns: list[tuple[str, str]]) -> str:
    head = "| " + " | ".join(label for label, _ in columns) + " |\n|" + "---|" * len(columns)
    lines = [head]
    for row in rows:
        lines.append("| " + " | ".join(str(row.get(key, "-")) for _, key in columns) + " |")
    return "\n".join(lines)


def main(argv=None):
    p = argparse.ArgumentParser(description="도담이 음성 인식·화자 구분 비교", formatter_class=argparse.RawDescriptionHelpFormatter, epilog=__doc__)
    p.add_argument("--audio", help="한국어 회의 녹음 파일")
    p.add_argument("--ref-text", help="사람이 받아쓴 정답 글자 파일(CER·WER)")
    p.add_argument("--ref-rttm", help="화자 구간 정답 RTTM 파일(DER)")
    p.add_argument("--models", default="large-v3-turbo", help="쉼표로 구분 (large-v3-turbo,komixv2,qwen3-asr)")
    p.add_argument("--diarization", default="", help="쉼표로 구분 (nemotron,sortformer,pyannote). 비우면 화자 비교를 건너뛴다")
    p.add_argument("--device", default="auto", choices=["auto", "cuda", "cpu"])
    p.add_argument("--compute-type", default="auto")
    p.add_argument("--language", default="ko")
    p.add_argument("--prompt", default="한국어 회의 녹취입니다.")
    p.add_argument("--hotwords", nargs="*", default=[], help="회의 전문 용어 힌트")
    p.add_argument("--report", help="결과를 적을 마크다운 파일")
    p.add_argument("--json", help="결과를 적을 JSON 파일")
    args = p.parse_args(argv)

    missing = []
    if not args.audio:
        missing.append("--audio: 같은 조건으로 비교할 한국어 회의 녹음 파일 (여러 사람이 말하는 1~10분 분량이면 충분합니다)")
    elif not Path(args.audio).exists():
        missing.append(f"--audio: 파일이 없습니다 ({args.audio})")
    if not args.ref_text:
        missing.append("--ref-text: 그 녹음을 사람이 그대로 받아쓴 글자 파일 (CER·WER 를 재려면 반드시 필요합니다)")
    elif not Path(args.ref_text).exists():
        missing.append(f"--ref-text: 파일이 없습니다 ({args.ref_text})")
    if args.diarization and not args.ref_rttm:
        missing.append("--ref-rttm: 화자 구간 정답 RTTM 파일 (DER 을 재려면 필요합니다. 없으면 --diarization 을 비우세요)")
    if missing:
        print("측정에 필요한 것이 없어 아무 숫자도 내지 않습니다:\n")
        for item in missing:
            print(" -", item)
        print("\nRTTM 한 줄 형식: SPEAKER 회의이름 1 <시작초> <길이초> <NA> <NA> <화자이름> <NA> <NA>")
        print("자막 지연은 실제로 흘려보내야 재므로 `npm run test:stt -- 녹음.wav` 로 재세요.")
        return 2

    audio = load_audio(args.audio)
    reference_text = Path(args.ref_text).read_text(encoding="utf-8")
    reference_turns = read_rttm(args.ref_rttm) if args.ref_rttm else []
    print(f"녹음 {len(audio) / SAMPLE_RATE:.1f}초 · 정답 {len(reference_text)}자" + (f" · 화자 정답 {len(reference_turns)}구간" if reference_turns else ""))

    from silero_vad import load_silero_vad

    segments = vad_segments(audio, load_silero_vad())
    print(f"말 구간 {len(segments)}개 (Silero VAD, 실시간 경로와 같은 설정)")

    asr_rows = []
    for name in [n.strip() for n in args.models.split(",") if n.strip()]:
        print(f"\n── {name}")
        result = run_qwen(audio, args) if name == "qwen3-asr" else run_whisper(name, audio, segments, args)
        if result.get("ok"):
            result["cer"] = round(cer(reference_text, result["text"]), 4)
            result["wer"] = round(wer(reference_text, result["text"]), 4)
            print(f"   CER {result['cer']} · WER {result['wer']} · RTF {result['rtf']} · VRAM 최고 {result['vram'].get('peakMiB')}MiB")
        else:
            print("   실행하지 못했습니다:", result.get("error"))
        asr_rows.append(result)

    diar_rows = []
    for name in [n.strip() for n in args.diarization.split(",") if n.strip()]:
        print(f"\n── 화자 구분 {name}")
        result = run_diarization(name, audio, reference_turns)
        if result.get("ok"):
            score = result.get("der", {})
            print(f"   화자 {result['speakers']}명 · DER {round(score.get('der', 0), 4) if score else '-'} · {result['diarizeSec']}초")
        else:
            print("   실행하지 못했습니다:", result.get("error"))
        diar_rows.append(result)

    payload = {
        "audio": args.audio,
        "audioSec": round(len(audio) / SAMPLE_RATE, 1),
        "refText": args.ref_text,
        "refRttm": args.ref_rttm,
        "vadSegments": len(segments),
        "asr": asr_rows,
        "diarization": diar_rows,
        "measuredAt": time.strftime("%Y-%m-%d %H:%M:%S"),
    }
    if args.json:
        Path(args.json).write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        print("\nJSON:", args.json)
    if args.report:
        for row in asr_rows:
            row["vramPeak"] = (row.get("vram") or {}).get("peakMiB", "-")
            row["status"] = "측정" if row.get("ok") else f"실패: {row.get('error', '')[:80]}"
        for row in diar_rows:
            row["vramPeak"] = (row.get("vram") or {}).get("peakMiB", "-")
            row["derValue"] = round(row["der"]["der"], 4) if row.get("der") else "-"
            row["missed"] = round(row["der"]["missed"], 4) if row.get("der") else "-"
            row["confusion"] = round(row["der"]["confusion"], 4) if row.get("der") else "-"
            row["status"] = "측정" if row.get("ok") else f"실패: {row.get('error', '')[:80]}"
        text = [
            "# 음성 인식·화자 구분 비교 결과",
            "",
            f"- 녹음: `{args.audio}` ({payload['audioSec']}초) · 정답: `{args.ref_text}`" + (f" · 화자 정답: `{args.ref_rttm}`" if args.ref_rttm else ""),
            f"- 말 구간: {len(segments)}개 (Silero VAD) · 측정 시각: {payload['measuredAt']}",
            "- VRAM 은 GPU 전체 사용량입니다(다른 프로그램이 쓰는 양도 들어 있습니다).",
            "- 자막 지연은 여기서 재지 않습니다. `npm run test:stt -- 녹음.wav` 가 실제로 흘려보내며 잽니다.",
            "",
            "## 음성 인식",
            "",
            table(asr_rows, [("모델", "model"), ("상태", "status"), ("CER", "cer"), ("WER", "wer"), ("RTF", "rtf"), ("추론 중간값(ms)", "decodeMsMedian"), ("VRAM 최고(MiB)", "vramPeak"), ("장치", "device"), ("연산", "computeType")]),
            "",
        ]
        if diar_rows:
            text += [
                "## 화자 구분",
                "",
                table(diar_rows, [("방식", "backend"), ("상태", "status"), ("DER", "derValue"), ("놓침", "missed"), ("혼동", "confusion"), ("화자 수", "speakers"), ("걸린 시간(초)", "diarizeSec"), ("VRAM 최고(MiB)", "vramPeak")]),
                "",
            ]
        for row in asr_rows:
            if row.get("ok"):
                text += [f"### {row['model']} 받아쓴 글자", "", "```", row["text"][:4000], "```", ""]
        Path(args.report).write_text("\n".join(text), encoding="utf-8")
        print("보고서:", args.report)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
