#!/bin/bash
# 도담이 로컬 음성 처리 서버(stt/server.py) 의 파이썬 환경을 WSL Ubuntu 에 설치한다.
#
#   bash scripts/wsl-install-stt.sh              기존 WhisperLiveKit 환경(~/.dodami-wlk/.venv)에 부족한 것만 더한다 (권장, 빠름)
#   bash scripts/wsl-install-stt.sh --standalone 새 가상환경(~/.dodami-stt/.venv)을 만들어 전부 설치한다 (수 GB 다운로드)
#
# 설치 후 도담이 서버는 DODAMI_STT_PYTHON(기본값: 아래가 만든 python)으로 stt/server.py 를 띄운다.
set -e
MODE=${1:-shared}
WLK=$HOME/.dodami-wlk
STT=$HOME/.dodami-stt

uv_bin() {
  local d=$1
  mkdir -p "$d/bin"
  if [ ! -x "$d/bin/uv" ]; then
    curl -LsSf https://github.com/astral-sh/uv/releases/latest/download/uv-x86_64-unknown-linux-gnu.tar.gz | tar xz -C "$d/bin" --strip-components=1
  fi
  echo "$d/bin/uv"
}

if [ "$MODE" = "--standalone" ]; then
  UV=$(uv_bin "$STT")
  PY=$STT/.venv/bin/python
  $UV python install 3.12
  $UV venv --python 3.12 "$STT/.venv"
  # WhisperLiveKit 환경에서 함께 동작이 확인된 조합으로 고정한다.
  $UV pip install --python "$PY" torch==2.13.0 torchaudio==2.11.0 --index-url https://download.pytorch.org/whl/cu129
  $UV pip install --python "$PY" "faster-whisper==1.2.1" "nemo-toolkit[asr]==3.0.0" silero-vad websockets soundfile
else
  if [ ! -x "$WLK/.venv/bin/python" ]; then
    echo "WhisperLiveKit 환경이 없습니다. 먼저 scripts/wsl-install-wlk.sh 를 실행하거나, --standalone 으로 설치하세요." >&2
    exit 1
  fi
  UV=$(uv_bin "$WLK")
  PY=$WLK/.venv/bin/python
  # faster-whisper·NeMo(Sortformer)·torch 는 이미 있다. 없는 것만 더한다.
  $UV pip install --python "$PY" silero-vad websockets soundfile
fi

echo "python: $PY"
$PY - <<'PYCHECK'
import importlib, sys
ok = True
for mod, why in [("faster_whisper", "Whisper 추론"), ("ctranslate2", "CUDA/INT8 백엔드"), ("silero_vad", "말 구간 검출"), ("websockets", "WebSocket 서버"), ("numpy", "오디오 버퍼")]:
    try:
        importlib.import_module(mod); print("설치됨  ", mod, "-", why)
    except Exception as e:
        ok = False; print("없음    ", mod, "-", why, ":", e)
try:
    from nemo.collections.asr.models import SortformerEncLabelModel  # noqa: F401
    print("설치됨  ", "nemo(Sortformer)", "- 화자 구분")
except Exception as e:
    print("없음    ", "nemo(Sortformer) - 화자 구분 없이도 자막은 나옵니다 :", str(e)[:120])
import ctranslate2, torch
print("torch", torch.__version__, "cuda", torch.cuda.is_available())
print("ctranslate2 cuda compute types:", sorted(ctranslate2.get_supported_compute_types("cuda")) if torch.cuda.is_available() else "(GPU 없음)")
sys.exit(0 if ok else 1)
PYCHECK
echo INSTALL_DONE
