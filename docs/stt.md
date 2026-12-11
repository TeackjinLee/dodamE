# 로컬 음성 처리 (진단 · 설계 · 설치 · 측정)

이 문서는 도담이의 마이크 → 글자 → 화자 구분 경로를 다룬다.
**숫자는 이 PC(RTX 4060 Laptop 8GB, WSL Ubuntu, CUDA 12.9)에서 실제로 돌려 얻은 것만 적는다.**
재지 않은 값은 "측정 안 함"이라고 쓴다.

## 1. 기존 방식 진단

작업 전 도담이에는 음성 입력 경로가 두 개 있었다.

| 항목 | 브라우저 인식(`MicSource`) | WhisperLiveKit(`WhisperSource` + `server/wlk.ts`) |
|---|---|---|
| 어디서 처리 | 크롬이 구글 서버로 보냄 (**녹음이 PC 밖으로 나감**) | 이 PC(WSL) |
| 모델 | 크롬이 정함 | `wlk --model large-v3-turbo` 고정 |
| 샘플링·버퍼 | 브라우저가 알아서 | AudioWorklet 16kHz 모노 s16le, 4,000샘플(250ms)씩 WebSocket 전송 |
| 말 구간 검출 | 없음 | WhisperLiveKit 내부(별도 조절 불가) |
| 화자 구분 | 없음(참석자 버튼을 손으로 누름) | `--diarization` (설치 extra 가 `diarization-sortformer`) |
| 확정 방식 | 브라우저의 `isFinal` | 서버가 매번 **확정 줄 전체를 다시 보냄** → 클라이언트가 "이어 붙인 글자 수" 오프셋으로 새 글자만 떼어 냄 |
| 확정 지연 | 브라우저에 달림 | `SETTLE = 4초`(최근 소리보다 4초 앞선 줄만 확정) 또는 `IDLE = 3초` 침묵 → **구조적으로 최소 3~4초** |
| 회의별 용어 힌트 | 없음 | **없음**(`whisperModel.py` 조각에 하드코딩돼 있었으나 어디서도 쓰이지 않음) |
| GPU·정밀도 | 해당 없음 | `wlk.ts` 가 device·compute_type 을 넘기지 않음 → WhisperLiveKit 기본값. **INT8 선택·CPU 폴백·VRAM 측정 없음** |
| 수정(화자 재배정) 이벤트 | 없음 | 없음(화자가 뒤늦게 바뀌어도 화면에 반영할 길이 없음) |
| 보정 | 없음 | 없음. Claude 는 도식·결론만 만들고 발언 원문은 그대로 저장 |

그 밖에 확인한 것:

- `whisperModel.py` 는 저장소 어디에서도 import 하지 않는 단독 조각이고, `audio` 변수가 정의돼 있지 않아 **그대로는 실행되지 않는다.** 설정 메모로만 쓰이고 있었다.
- 기존 경로 실측(2026-12-10, 합성 음성 11.5초, `npm run test:whisper -- --sample`):
  첫 자막 1.2초, 받아쓴 글자에서 "도담아"를 "또다마"로 틀림(회의별 용어 힌트가 없어서),
  GPU 전체 사용량 3,596MiB(당시 기준선을 711MiB 로 보고 뺐으나 그 기준선이 틀렸다 — 6장 참고.
  3,596 은 장치 전체 값이므로 그대로 유효하고, 거기서 뺀 "모델 몫"만 쓸 수 없다).
- 기존 경로는 이번 작업 뒤에도 그대로 동작한다(같은 테스트를 작업 후 다시 돌려 확인).

## 2. 새로 만든 것 — 로컬 음성 처리 서버

`stt/server.py` (파이썬, WebSocket). 기존 두 경로는 **그대로 두고** 세 번째 선택지로 들어간다.

```
브라우저 마이크
  → AudioWorklet 16kHz 모노 s16le, 4,000샘플(250ms)씩
  → (WebSocket) 도담이 Express /api/stt/stream        server/stt.ts   회의별 용어 힌트를 넣고 원문을 보관
  → (WebSocket) 파이썬 /asr                            stt/server.py
       Silero VAD 로 말 구간 나누기 (32ms 프레임)
       faster-whisper(CTranslate2)  임시 자막은 beam 1, 확정 자막은 beam 5
       NVIDIA Sortformer 계열 화자 구분 (최근 60초를 다시 보고 번호를 이어 붙임)
  → partial / final / revision 이벤트
  → 회의 화면(src/lib/sttLive.ts): 확정 발언 기록, 화자 번호에 참석자 이름 연결
  → 15초마다 Claude 문맥 보정 (server/refine.ts) — 원문은 그대로 남긴다
```

### 자막 이벤트 세 가지

| 이벤트 | 뜻 | 화면 |
|---|---|---|
| `partial` | 아직 말하는 중. 바뀔 수 있다 | 회색 임시 줄(화자 이름표 없음) |
| `final` | 말 구간이 끝나 확정 | 발언으로 기록 |
| `revision` | 이미 확정한 발언의 화자(또는 글자)가 뒤늦게 바뀜 | 그 발언만 조용히 고침 |

`revision` 이 필요한 이유: 화자 구분은 뒤에 오는 소리를 더 들어야 정확해진다. 자막을 늦추는 대신
먼저 내보내고 나중에 고친다.

### 화자 번호가 뒤바뀌지 않게

화자 구분은 최근 60초(`DODAMI_STT_DIAR_WINDOW`)만 다시 본다. 창을 옮길 때마다 모델은 번호를 0부터
새로 매기므로, 이미 번호가 붙은 발언과 가장 많이 겹치는 쪽으로 새 번호 ↔ 기존 번호를 맞춘다
(`Session.rediarize`). 창을 10초로 줄여 28초짜리 2인 음성을 넣어도 화자 번호가 그대로 유지되는 것을 확인했다.

## 3. 모델 — 무엇이 되고 무엇이 안 되는가 (실제 확인)

### 음성 인식

| 이름 | 상태 | 확인한 것 |
|---|---|---|
| `large-v3-turbo` | **기본값, 동작** | faster-whisper 가 CTranslate2 변환본을 직접 내려받는다. `cuda` + `int8_float16` |
| `komixv2` (seastar105/whisper-medium-komixv2) | **변환 후 동작** | 저장소가 transformers 형식이라 CTranslate2 변환이 **필요하다**. 게다가 `tokenizer.json` 이 없어서(`vocab.json`+`merges.txt` 만 있음) 변환만으로는 faster-whisper 가 읽지 못한다 → `scripts/wsl-convert-komix.sh` 가 변환 후 `WhisperTokenizerFast` 로 `tokenizer.json` 을 만들어 넣는다. 결과 739MB(int8_float16) |
| `qwen3-asr` (Qwen/Qwen3-ASR-1.7B) | **비교 후보, 이 환경에서는 추론 실패** | transformers 5.27.0 에 `Qwen3ASRForConditionalGeneration`·`Qwen3ASRProcessor` 가 있어 모델은 올라가지만, 생성 단계에서 `Audio features and audio tokens do not match, tokens: 260, features: 260` 로 멈춘다(권장 경로인 `apply_chat_template(tokenize=True)` 로도 같음). 모델 카드가 요구하는 transformers 버전을 **별도 가상환경**에 깔아야 하므로(WhisperLiveKit 환경의 핀을 깨뜨리면 안 된다) 숫자를 내지 않았다. 실시간 경로에는 쓰지 않는다 |

### 화자 구분

| 방식 | 상태 | 확인한 것 |
|---|---|---|
| NVIDIA Nemotron-3-Diarization | **이 환경에서는 못 씀** | 모델 카드대로 `SortformerEncLabelModel.from_pretrained` 로 불러오면 NeMo 3.0.0 에서 `ValueError: self_attention_model='rope' is not supported. Currently only 'abs_pos', 'rel_pos', and 'no_pos'` 로 실패한다. 즉 **모델이 아니라 NeMo 버전 문제**이고, NeMo 를 올리면 WhisperLiveKit 쪽이 깨질 수 있어 올리지 않았다 |
| NVIDIA Streaming Sortformer 4spk v2 | **동작(현재 기본으로 선택됨)** | 같은 NeMo 클래스라 Nemotron 이 실패하면 자동으로 여기로 내려온다. 최대 4명 |
| Pyannote Community-1 | **미확인** | 허깅페이스에서 `gated: auto` — 약관 동의와 `HF_TOKEN` 이 있어야 내려받는다. 토큰이 없어 실행하지 않았다 |

`--diarization auto` 는 Nemotron → Sortformer → Pyannote 순으로 시도하고, 왜 내려왔는지를
상태(`warnings`)와 시작 화면 배너에 남긴다.

### 성문 — 목소리 사전 등록 (`stt/enroll.py`)

화자 구분은 "이 회의 안에 몇 명인가" 만 보고 번호는 연결마다 0 부터 새로 매긴다. 회의 전
마이크 테스트에서 맞춰 둔 사람을 회의 본편까지 이어 가려면 번호가 아니라 목소리 자체를 저장해야 한다.

| 방식 | 상태 | 확인한 것 |
|---|---|---|
| NVIDIA TitaNet-large | **동작(기본)** | WSL 환경(`~/.dodami-wlk/.venv`)에서 불러와 192차원 벡터를 뽑는 것까지 확인. `best_match` 가 등록된 둘 중 맞는 쪽을 골랐다(아래 주의) |
| NVIDIA ECAPA-TDNN | 미확인 | TitaNet 이 실패할 때만 쓰는 대안이라 따로 돌리지 않았다 |

**성문 모델을 올리는 것만으로는 GPU 사용량이 늘지 않는다.** 서버를 혼자 띄워 모델 로딩
직후(자막을 흘리기 전) `/health` 를 읽어 두 번 비교한 값이다.

| 조건 | `usedMiB` | torch reserved | 성문 로딩 |
|---|---|---|---|
| `--embedder off` | 3,016 | 932MiB | 0 ms |
| 기본값(`titanet`) | 3,016 | 932MiB | 364 ms |

reserved 가 두 경우 모두 932MiB 로 같은 것이 설명이다. TitaNet 의 몫이 torch 가 이미 잡아 둔
풀 안에 들어가서 CUDA 에 새로 요구하는 메모리가 없다. 같은 값이 두 번 나온 것은 측정 오염이
아니라 재현되는 사실이다.

- `/health` 의 `torchAllocated` 는 **비교에 쓰지 말 것.** 그 순간의 스냅샷이고, 위 두 측정은
  화자 구분 모델 로딩 시간이 42.4초 / 7.8초로 달라 내부 상태가 서로 달랐다(918 / 665MiB).
- 성문 **추론**(`embed()`)까지 포함한 최고값은 **아직 재지 않았다.** 발언마다 추출이 돌므로
  `config.enrolled` 를 채워 흘려야 나온다. 7장의 발췌 녹음으로 문턱값을 잴 때 함께 잰다.
- 재는 방법: `--embedder off`(또는 `DODAMI_STT_EMBEDDER=off`) 로 한 번, 기본값으로 한 번 띄워
  `/health` 의 `usedMiB` 를 비교한다. 단 **CLI 로 직접 띄워야 한다** — 앱의
  `POST /api/stt/start` 경로는 `--embedder` 를 붙이지 않아(`server/stt.ts:109`) 성문 모델이
  언제나 `auto` 로 함께 올라간다.
- `usedMiB` 는 `torch.cuda.mem_get_info` 기준이라 **GPU 전체**를 본다. 다른 파이썬 프로세스나
  앱이 띄운 서버가 떠 있으면 그만큼 섞이므로, 재기 전에 `nvidia-smi --query-compute-apps` 로
  GPU 를 혼자 쓰는지 확인해야 한다.
- **동작 확인은 사람 목소리가 아니라 합성 음(톤)으로 했다.** 등록한 둘 가운데 맞는 쪽을 0.70,
  나머지를 0.47 로 보고 갈라내기는 했지만 사람 목소리의 유사도 분포가 아니다.
  `MIN_SIM`·`MIN_MARGIN` 문턱값이 실제 회의에서 맞는지는 7장의 녹음으로 재야 한다.
- WhisperLiveKit 엔진(`micEngine: 'whisper'`)은 외부 패키지라 성문을 뽑을 지점이 없다. 사전 등록은
  `local` 엔진 전용이고, 시작 화면에서 그렇게 안내한다.
- 처리 순서는 발언 확정 → `identify()` 성문 대조 → `rediarize()` 번호 갱신 → `recount_names()`
  번호별 이름 재집계. 번호를 사람 id 로 바꿔치기하지 않으므로 번호가 두 번 바뀌는 일이 없고,
  이름이 뒤늦게 밝혀진 과거 자막은 기존 `revision` 이벤트로 나간다.

## 4. Claude 문맥 보정 (원문 보존)

확정 발언 10개씩 Claude CLI(`server/refine.ts`)에 보내 잘못 들은 낱말만 고친다.
**프롬프트로 부탁만 하지 않고, 코드가 아래를 검사해 어기면 그 발언은 원문을 그대로 쓴다.**

| 막는 것 | 어떻게 |
|---|---|
| 숫자 | 원문과 보정본의 숫자 나열이 완전히 같아야 한다. 숫자 ↔ 한글 변환도 막는다("2시"→"두 시", "한차"→"1차" 모두 거절) |
| 수량 표현 | "세 개"·"두 명" 같은 (수 + 단위) 묶음이 그대로여야 한다 |
| 부정 표현 | 띄어쓰기를 지운 글자에서 `안·못·없·않·아니·말고·빼고·불가·반대·아직` 의 개수가 같아야 한다 |
| 사람 이름 | 참석자 이름의 등장 횟수가 그대로여야 한다 |
| 화자 | **모델 출력에서 화자를 아예 읽지 않는다.** 화자는 음성 처리 서버가 정한 값만 쓴다 |
| 요약·확장 | 길이가 원문의 0.5~1.8배를 벗어나면 거절 |

- 원문은 `Segment.raw`, 보정본은 `Segment.text`. 회의를 저장하면 보정된 발언이 있을 때
  `transcript-raw.md` 에 원문·보정본을 나란히 적는다(`transcript.md` 는 보정본).
- 모의 모드(`aiMode: 'mock'`)는 아무것도 고치지 않는다(같은 입력 → 같은 출력).
- 안건·근거·합의·할 일·담당자 추출은 **기존 도식·결론 경로**(`server/prompts.ts`, `conclude`)가 이미 하고 있어
  새로 만들지 않고 보정된 발언이 그쪽으로 들어가게 했다.

실측(2026-12-10, Claude CLI sonnet, 실제 호출):

| 원문 | 결과 |
|---|---|
| 그러면 **리엑트**와 **타입스크립트**로 만들겠습니다 | 바꿈 → 그러면 **React**와 **TypeScript**로 만들겠습니다 |
| **어 그 에이피아이** 응답을 **캐쉬**하면 빠릅니다 | 바꿈 → **그 API** 응답을 **캐시**하면 빠릅니다 |
| 결제는 **한차** 오픈 범위에서 빼기로 하겠습니다 | **원문 유지** — Claude 가 "1차"로 고치려 했으나 숫자 검사에 걸림(`숫자가 바뀌었습니다 (없음 → 1)`) |
| 예산은 300만 원까지만 씁니다 / 이번 주에는 안 됩니다 / 담당은 지은이 맞습니다 | 고칠 것 없음 → 그대로 |

## 5. 설치

```powershell
# 1) (아직 없다면) WhisperLiveKit 환경 — 기존 경로이자 새 경로가 함께 쓰는 파이썬
wsl -d Ubuntu -e bash scripts/wsl-install-wlk.sh

# 2) 로컬 음성 처리 서버에 필요한 것만 더한다 (Silero VAD 등, 수십 MB)
wsl -d Ubuntu -e bash scripts/wsl-install-stt.sh

# 2') 완전히 분리된 환경을 쓰고 싶다면 (수 GB 다운로드)
wsl -d Ubuntu -e bash scripts/wsl-install-stt.sh --standalone

# 3) 한국어 특화 모델을 쓰려면 CTranslate2 로 변환 (약 739MB)
wsl -d Ubuntu -e bash scripts/wsl-convert-komix.sh
```

기본값은 **WhisperLiveKit 환경(`~/.dodami-wlk/.venv`)에 부족한 것만 더하는** 방식이다.
그 환경에 faster-whisper·NeMo·PyTorch 가 이미 있고 함께 동작하는 조합이 확인돼 있기 때문이다.

쓰는 법: 시작 화면 → 입력 방식 **마이크** → **로컬 음성 처리 · 모델 선택** → 모델·화자 구분을 고르고 [켜기].
"준비됨"이 되면 회의를 시작한다. 모델을 바꾸면 [모델 바꿔 다시 켜기]가 뜬다.

## 6. 측정값 (실측)

측정 환경: RTX 4060 Laptop GPU 8GB(드라이버 596.36), WSL Ubuntu, CUDA 12.9.
**기준선(모델 없는 상태) GPU 270MiB** — 아무 모델도 올리지 않고 `nvidia-smi` 로 읽은 값이다.
(이 문서가 전에 적었던 711MiB 는 폐기한다. 그때 브라우저 하드웨어 가속이나 WhisperLiveKit 이
올라가 있던 값으로 보인다.)

### 실시간 경로 (합성 음성, `npm run test:stt`)

| 항목 | large-v3-turbo + Sortformer |
|---|---|
| 장치·연산 | `cuda` / `int8_float16` |
| 확정 자막 지연(중간값) | **1.0~1.4초** (말 구간이 끝난 시점 기준) |
| 한 구간 추론 시간(중간값) | 306~322ms |
| GPU 최고 사용량 | **재측정 필요** — 로딩 중 최고와 흘리는 동안 최고를 따로 (아래 상자) |
| 성문(사전 등록) 모델 | **올려도 이 값이 변하지 않는다**(3,016MiB 동일). 추론 포함 최고값은 아직 안 쟀다 (3장) |
| 2인 음성 28초에서 화자 번호 | 두 사람을 끝까지 화자 0 / 화자 1 로 유지(재배정 0건) |

8GB GPU 에서 Whisper + 화자 구분을 함께 올려도 **약 5GB가 남는다.**

> **실시간 최고 사용량과 자막 지연은 다시 재야 한다.** 전에 적혀 있던 최고 2,939MiB 는
> 기준선을 711MiB 로 보던 때의 값이라 그 차이를 모델 몫으로 쓸 수 없다.
>
> 중단된 50초 측정에서 나온 참고값(확정값 아님): 로딩 직후 `usedMiB` 3,016 · reserved 932 →
> 자막을 흘리는 동안 5회 표집에서 `usedMiB` 2,796~2,828 · reserved 602~604.
>
> 흘릴 때가 로딩 직후보다 낮은 것은 **모순이 아니다.** `mem_get_info` 는 torch 가 CUDA 에서
> 예약해 둔 풀(reserved)을 포함하고, 그 풀은 줄어든다. 모델 로딩 중에는 변환·초기화에 큰 임시
> 버퍼가 필요해 풀이 932MiB 까지 커지고, 로딩이 끝나면 602MiB 로 풀린다. 추론 중에 쓰는 양은
> 로딩 때보다 적다. 그래서 이 지표에서는 **로딩 중이 최고점**인 것이 정상이다.
>
> 그래서 다시 잴 때는 최고값을 **두 개로** 적는다. 8GB 에 들어가는지 판단할 때 중요한 것은
> 로딩 중 최고이고, 회의 내내 유지되는 수준은 흘리는 동안의 최고다.
>
> 자막 지연은 값을 얻지 못했다. `scripts/stt-smoke.mjs` 가 `metrics` 를 끝에 한 번만 내보내서
> 중간에 멈추면 중간값이 나오지 않는다. 29.6분 전체를 다시 흘려야 한다.

### 모델 비교 (`npm run test:stt-bench`)

**아래 CER·WER 는 Windows TTS 합성 음성(19.3초, 1인)으로 잰 것이라 실제 회의 정확도가 아니다.**
도구가 제대로 도는지 확인한 값이다. 실제 비교는 7장을 보라.

| 모델 | CER | WER | RTF | GPU 최고 | 비고 |
|---|---|---|---|---|---|
| large-v3-turbo (cuda, int8_float16) | 0.205 | 0.296 | 0.097 | 2,294MiB | |
| komixv2 (cuda, int8_float16) | 0.349 | 0.444 | 0.106 | 2,230MiB | 짧은 구간(2~4초)에서 헛소리가 늘었다. 19초 전체를 한 번에 넣으면 정상적인 한국어가 나온다 |
| komixv2 (**cpu**, int8) | 0.615 | 0.630 | **2.685** | 해당 없음 | CPU 폴백은 돌지만 **실시간보다 2.7배 느려 실시간 자막으로는 못 쓴다** |
| qwen3-asr | - | - | - | - | 3장 참고(이 환경에서 추론 실패) |

| 화자 구분 | DER | 비고 |
|---|---|---|
| Streaming Sortformer 4spk v2 | 0.179 (전부 "놓침") | 1인 정답 RTTM 이 침묵 구간까지 화자로 쳐서 나온 값. 혼동(confusion) 0 |
| Nemotron-3-Diarization | - | NeMo 3.0.0 에서 불러오기 실패(3장) |

## 7. 아직 검증하지 못한 것 (실제 녹음이 필요하다)

**실제 한국어 회의 녹음이 없어 다음은 측정하지 않았고, 숫자를 만들어 내지도 않았다.**
아래 세 가지를 주면 `npm run test:stt-bench` 가 바로 표를 만들어 준다.

1. `--audio` 실제 회의 녹음 (2~4명이 1~10분, 말 겹침 포함. wav/m4a/mp3)
2. `--ref-text` 그 녹음을 사람이 그대로 받아쓴 글자 파일 (CER·WER)
3. `--ref-rttm` 화자 구간 정답 RTTM (DER)
   한 줄 형식: `SPEAKER 회의이름 1 <시작초> <길이초> <NA> <NA> <화자이름> <NA> <NA>`

```powershell
npm run test:stt-bench -- --audio 회의.wav --ref-text 정답.txt --ref-rttm 정답.rttm `
  --models large-v3-turbo,komixv2 --diarization sortformer --report 결과.md
```

자막 지연은 실제로 흘려보내야 재므로 따로 잰다: `npm run test:stt -- 회의.wav`

그 밖에 남은 것:

- **Pyannote Community-1**: 허깅페이스 약관 동의 + `HF_TOKEN` 환경 변수가 있어야 받는다.
- **Nemotron-3-Diarization**: NeMo 를 올린 별도 가상환경이 필요하다(WhisperLiveKit 환경을 건드리면 안 된다).
- **Qwen3-ASR-1.7B**: 모델 카드가 요구하는 transformers 버전으로 별도 가상환경 필요.
- **긴 회의(1시간 이상)**: 30분 넘는 연속 녹음으로는 돌려 보지 않았다.
- **성문 문턱값**: 사람 목소리로 `MIN_SIM`·`MIN_MARGIN` 을 재지 않았다. 같은 녹음에 등록 2~3명을 붙여 몇 명을 맞추고 몇 명을 놓치는지 세야 한다.

## 8. 환경 변수

| 변수 | 기본값 | 뜻 |
|---|---|---|
| `DODAMI_STT_RUNTIME` | Windows `wsl`, 그 밖 `native` | 어디서 파이썬을 돌릴지 |
| `DODAMI_STT_WSL_PYTHON` | `$HOME/.dodami-wlk/.venv/bin/python` | WSL 안의 파이썬 |
| `DODAMI_STT_PYTHON` | `~/.dodami-stt/.venv/bin/python` | native 용 파이썬 |
| `DODAMI_STT_PORT` | 8766 | 파이썬 서버 포트 |
| `DODAMI_STT_MODEL` | `large-v3-turbo` | 처음 켤 때 쓸 모델 |
| `DODAMI_STT_DIARIZATION` | `auto` | `auto`·`nemotron`·`sortformer`·`pyannote`·`off` |
| `DODAMI_STT_DEVICE` / `DODAMI_STT_COMPUTE` | `auto` | `cuda`·`cpu` / `int8_float16` 등 |
| `DODAMI_STT_LANGUAGE` | `ko` | 한국어 고정 |
| `DODAMI_STT_MODELS` | `~/.dodami/stt-models` | 변환한 모델을 두는 곳 |
| `DODAMI_STT_PARTIAL_SEC` | 0.8 | 임시 자막을 몇 초마다 다시 만들지 |
| `DODAMI_STT_DIAR_WINDOW` | 60 | 화자 구분을 다시 볼 최근 구간(초) |

## 9. 테스트

```powershell
npm run test:refine          # 보정 안전장치(숫자·부정·이름·수량) — 녹음도 Claude도 필요 없음
npm run test:stt -- --sample # 마이크 경로 전체(합성 음성) — 서버가 켜져 있어야 함
npm run test:stt -- --sample --bridge   # 도담이 Express 를 거쳐(브라우저와 같은 길) 확인
npm run test:whisper -- --sample        # 기존 WhisperLiveKit 경로가 그대로 되는지
```

```bash
# WSL 안에서: 오디오 처리·지표 계산 순수 로직 (모델 없이)
wsl -d Ubuntu -e bash -lc 'cd $(wslpath "<도담이 폴더>") && $HOME/.dodami-wlk/.venv/bin/python stt/test_pipeline.py'
```
