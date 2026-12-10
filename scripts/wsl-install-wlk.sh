#!/bin/bash
# WSL Ubuntu 에 WhisperLiveKit(화자 분리 포함) 설치. 도담이 README 참고.
# sudo 없이: uv(공식 GitHub 릴리스)로 Python 3.12 와 가상환경을 만든다.
set -e
D=$HOME/.dodami-wlk
mkdir -p $D/bin && cd $D
if [ ! -x bin/uv ]; then
  curl -LsSf https://github.com/astral-sh/uv/releases/latest/download/uv-x86_64-unknown-linux-gnu.tar.gz | tar xz -C bin --strip-components=1
fi
UV=$D/bin/uv
$UV python install 3.12
$UV venv --python 3.12 .venv
$UV pip install --python .venv/bin/python torch torchaudio --index-url https://download.pytorch.org/whl/cu129
$UV pip install --python .venv/bin/python "whisperlivekit[diarization-sortformer]"
.venv/bin/python -c "import torch; print('torch', torch.__version__, 'cuda', torch.cuda.is_available())"
.venv/bin/python -c "from nemo.collections.asr.models import SortformerEncLabelModel; print('nemo ok')"
echo INSTALL_DONE
