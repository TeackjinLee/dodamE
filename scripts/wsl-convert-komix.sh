#!/bin/bash
# seastar105/whisper-medium-komixv2 (transformers 형식) 를 faster-whisper 가 쓰는 CTranslate2 형식으로 바꾼다.
#
#   bash scripts/wsl-convert-komix.sh            int8_float16 (8GB GPU 권장)
#   bash scripts/wsl-convert-komix.sh float16    다른 양자화로
#
# 이 저장소에는 tokenizer.json 이 없어서(vocab.json + merges.txt 만 있다) 변환만으로는 faster-whisper 가 못 읽는다.
# 그래서 변환 뒤에 transformers 로 토크나이저를 불러 tokenizer.json 을 만들어 넣는다.
set -e
QUANT=${1:-int8_float16}
PY=${DODAMI_STT_PYTHON:-$HOME/.dodami-wlk/.venv/bin/python}
OUT=${DODAMI_STT_MODELS:-$HOME/.dodami/stt-models}/komixv2-ct2
REPO=seastar105/whisper-medium-komixv2

[ -x "$PY" ] || { echo "파이썬 환경이 없습니다: $PY (scripts/wsl-install-stt.sh 먼저 실행)" >&2; exit 1; }
mkdir -p "$(dirname "$OUT")"
rm -rf "$OUT.tmp"

"$(dirname "$PY")/ct2-transformers-converter" \
  --model "$REPO" --output_dir "$OUT.tmp" --quantization "$QUANT" \
  --copy_files preprocessor_config.json generation_config.json normalizer.json

DODAMI_KOMIX_OUT="$OUT.tmp" DODAMI_KOMIX_REPO="$REPO" "$PY" - <<'PYGEN'
import os
from pathlib import Path
from transformers import WhisperTokenizerFast

out = Path(os.environ["DODAMI_KOMIX_OUT"])
tok = WhisperTokenizerFast.from_pretrained(os.environ["DODAMI_KOMIX_REPO"])
tok.save_pretrained(out)  # tokenizer.json 을 만들어 준다
assert (out / "tokenizer.json").exists(), "tokenizer.json 을 만들지 못했습니다"
print("tokenizer.json 생성 완료")
PYGEN

rm -rf "$OUT"
mv "$OUT.tmp" "$OUT"

DODAMI_KOMIX_DIR="$OUT" "$PY" - <<'PYCHECK'
import os
from faster_whisper import WhisperModel
d = os.environ["DODAMI_KOMIX_DIR"]
import ctranslate2
device = "cuda" if ctranslate2.get_cuda_device_count() else "cpu"
compute = "int8_float16" if device == "cuda" else "int8"
m = WhisperModel(d, device=device, compute_type=compute)
print("불러오기 확인 완료:", d, device, compute)
PYCHECK
echo "CONVERT_DONE $OUT"
