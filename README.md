# 🌿 도담이 — 회의 시각화 + 방향성 점검 웹 (MVP)

회의를 듣고 실시간으로 도식을 그리고, 회의가 목표로 가고 있는지 되묻고, 마지막에 grill-me 방식 결정 카드로 결론을 고르게 돕습니다.

## 실행

```powershell
npm install
npm run dev
```

브라우저(Chrome 또는 Edge)에서 http://localhost:5173 을 엽니다. 서버는 8787 포트에서 같이 뜹니다.

## AI 연결 (추가 요금 없음)

- **Claude CLI 모드**: 이 PC 에 로그인된 Claude Code CLI(`claude`)를 `stream-json` 모드로 하나 띄워 두고 씁니다. API 키가 없어도 되고, 구독 사용 한도를 함께 씁니다.
  - 진행 중 도식: `sonnet` (시작 화면에서 바꿀 수 있음)
  - 결론 정리·목업: `opus`
  - 한도에 걸리면 자동 갱신 간격이 두 배씩 늘어나고(최대 10분), 상단에 초기화 시각이 표시됩니다.
- **모의 AI 모드**: 규칙만으로 흉내 냅니다. 한도가 없을 때 화면 흐름을 시험하는 용도입니다.

## 쓰는 법

| 하고 싶은 것 | 방법 |
|---|---|
| 지금 바로 반영 | "도담아, 이 안건 바로 반영해줘" 또는 하단 **⚡ 도담이 호출** |
| 방향성 점검 | "도담아, 지금 방향 맞아?" 또는 상단 **🧭 점검**, 하단 🔔 알림 누르기 |
| UI 목업 | "도담아, 가입 화면 목업 만들어줘" 또는 하단 🎨 제안 누르기 |
| 목업 고치기 | "도담아, 목업 버튼 크게 수정해줘" 또는 목업 패널 아래 입력칸 |
| 결론 정리 | "도담아, 결론 정리해줘" 또는 상단 **🏁 결론** |
| 도식 고치기 | 노드 두 번 클릭(내용·종류 수정), Delete 키(삭제), Shift+클릭 여러 개 → **합치기** |
| 저장 | 상단 **💾 저장** → `meetings/<날짜-시각>-<목표>/` 에 발언, 도식(JSON·PNG), 결정, 목업 |

호출 이름은 `src/lib/wake.ts` 의 `DEFAULT_WAKE_NAMES` 에서 바꿉니다.

## 구조

```
shared/types.ts            서버·화면 공용 타입
server/
  index.ts                 Express API (/api/update 는 NDJSON 스트리밍)
  claudeSession.ts         claude CLI 프로세스 하나를 유지하며 대화
  claudeAi.ts / mockAi.ts  실제 Claude / 모의 AI
  prompts.ts               프롬프트
  mockup/                  목업 생성기 (교체 가능)
  storage.ts               회의 기록 저장
src/
  components/Meeting.tsx   회의 화면 (도식, 자막, 목업, 알림)
  components/Modals.tsx    점검·결론(결정 카드)·노드 편집
  lib/speech.ts            Web Speech API / 녹취 재생
  lib/wake.ts              "도담아" 호출 감지
  lib/layout.ts            새 노드 자리 찾기, 정렬
```

### 목업 생성기 바꾸기

`server/mockup/index.ts` 의 `MockupGenerator` 인터페이스를 구현한 파일을 같은 폴더에 만들고 `createMockupGenerator` 에서 돌려주면 됩니다. 화면과 나머지 서버 코드는 고칠 필요가 없습니다.

### 목업 스타일

시작 화면의 **목업 스타일**에서 고릅니다. 둘 다 메타의 [Astryx](https://github.com/meta/astryx) 디자인 시스템으로 그립니다.

| 스타일 | 방식 |
|---|---|
| **Astryx 양식** (기본값) | 미리 만든 양식 컴포넌트를 Claude가 골라 순서와 데이터만 JSON으로 채웁니다. 결과가 일정하고, 고칠 때도 내용만 바뀝니다. 양식으로 표현할 수 없는 화면(지도, 편집기 등)이면 자동으로 Astryx 자유형으로 넘어갑니다. |
| Astryx 자유형 | Claude가 Astryx 컴포넌트로 화면 코드(`function App()`)를 매번 새로 짭니다. |
| Tailwind 자유형 | Tailwind CDN으로 자유롭게 그립니다. |

**Astryx 양식**

- 양식 컴포넌트: `shared/astryx-templates.js`. 18종이 있습니다.
  - 안내·소개: notice, hero, text, empty
  - 숫자: metrics, bars
  - 목록·데이터: catalog, table, list, kanban
  - 상세·입력: detail, form, summary
  - 흐름·할 일: steps, timeline, checklist
  - 배치: tabs, columns
- 필터 칩, 검색, 탭, 체크, 입력은 실제로 동작합니다.
- 양식 설명서·검사·렌더: `shared/formMockup.ts`. 양식을 추가하면 여기 있는 `FORM_TYPES`와 `FORM_GUIDE`에도 적습니다.
- 생성기: `server/mockup/formGenerator.ts`. 화면 데이터(JSON)는 목업 HTML 안에도 들어 있어서, 수정 요청 때 그대로 다시 넘깁니다.
- 시작 화면의 **목업 시연**과 목업 패널의 **디자인 시연**에서 4개 화면(여행 플래너, 상품 목록, 주문 운영, 반품 신청)을 AI 호출 없이 볼 수 있습니다(`src/lib/mockupDemo.ts`).

**공통**

- `shared/astryxHtml.ts`가 CDN(esm.sh·jsdelivr) import map을 붙인 HTML 틀을 만듭니다. 빌드 과정은 없고, 목업을 볼 때 인터넷 연결이 필요합니다.
- `server/mockup/astryx-reference.md`와 `astryx-components.json`은 자유형에 쓰는 컴포넌트 설명서입니다. Astryx 버전을 올릴 때는 `shared/astryxHtml.ts`의 `ASTRYX_VERSION`과 스크립트 맨 위의 `VERSION`을 함께 바꾸고, 아래 명령으로 설명서를 다시 만드세요.

  ```
  node scripts/build-astryx-ref.mjs
  ```

- 목업 화면에서 실행 오류가 나면 회의 화면이 한 번 자동으로 "오류 없이 다시 만들어줘"를 요청합니다(같은 목업은 한 번만).

### 화자 구분 음성 인식

마이크는 세 가지 엔진 중 고릅니다 (시작 화면 → 음성 입력 → 마이크 → 인식 엔진).

| 엔진 | 누가 말했는지 | 필요한 것 |
|---|---|---|
| 브라우저 인식 | 회의 화면의 참석자 버튼을 직접 눌러 바꿈 | Chrome/Edge (녹음이 구글 서버로 갑니다) |
| WhisperLiveKit · 화자 구분 | 마이크 하나로 목소리별 "화자 1~4"를 나눔 | 아래 설치, NVIDIA GPU 권장 |
| 로컬 음성 처리 · 모델 선택 | 위와 같고, **모델·화자 구분 방식을 골라 쓰고** 회의 용어 힌트와 Claude 문맥 보정이 붙음 | 아래 설치 + `scripts/wsl-install-stt.sh`, 자세한 건 [docs/stt.md](docs/stt.md) |

세 번째 "로컬 음성 처리"가 이번에 새로 만든 경로입니다. 진단·설계·설치·실측값·아직 검증하지 못한 것은
**[docs/stt.md](docs/stt.md)** 에 모아 두었습니다. 아래는 기존 WhisperLiveKit 경로 설명입니다.

설치 (한 번, 수 GB 다운로드). Windows 에서는 **WSL Ubuntu 안에** 설치합니다. 이 PC처럼 Windows 애플리케이션 제어(Smart App Control)가 켜져 있으면 NeMo·scikit-learn 등의 서명 없는 DLL 이 막혀 Windows 에서는 화자 분리가 뜨지 않기 때문입니다. sudo 는 필요 없습니다.

```powershell
wsl -d Ubuntu -e bash scripts/wsl-install-wlk.sh   # 도담이 폴더에서 실행
```

이 스크립트는 WSL 홈의 `~/.dodami-wlk` 에 uv(공식 GitHub 릴리스) → Python 3.12 → PyTorch(CUDA 12.9) → `whisperlivekit[diarization-sortformer]` 를 설치합니다.

- 시작 화면에서 [켜기]를 누르면 도담이 서버가 WSL 안에서 `wlk --model large-v3-turbo --language ko --diarization --pcm-input` 을 `127.0.0.1:8765` 로 띄웁니다 (`server/wlk.ts`, 로그 `~/.dodami/wlk/server.log`). 처음에는 모델 다운로드로 몇 분 걸립니다.
- 한 번 켜면 도담이 서버를 재시작해도 계속 떠 있습니다. GPU 메모리를 쓰므로 다 쓰면 [끄기].
- 브라우저는 마이크 소리를 16kHz PCM 으로 바꿔 `/wlk/asr` (Vite 가 8765 로 넘김)로 보냅니다 (`src/lib/whisper.ts`).
- 화자 번호는 연결 한 번 동안만 유지됩니다. 일시 정지는 연결을 유지하지만, 연결이 끊겨 다시 시작하면 번호가 새로 매겨집니다.
- 화자 분리는 4명까지, 말이 겹치거나 아주 짧은 맞장구는 틀릴 수 있습니다.
- 환경 변수: `DODAMI_WLK_RUNTIME`(Windows 기본 `wsl`, 그 밖은 `native`), `DODAMI_WLK_WSL_DISTRO`(Ubuntu), `DODAMI_WLK_WSL_DIR`(~/.dodami-wlk), `DODAMI_WLK_HOME`, `DODAMI_WLK_PYTHON`(native 용), `DODAMI_WLK_PORT`(8765), `DODAMI_WLK_MODEL`(large-v3-turbo), `DODAMI_WLK_LANGUAGE`(ko).

#### 로컬 음성 처리 서버 (모델 선택 · 문맥 보정)

```powershell
wsl -d Ubuntu -e bash scripts/wsl-install-stt.sh      # WhisperLiveKit 환경에 부족한 것만 더함
wsl -d Ubuntu -e bash scripts/wsl-convert-komix.sh    # 한국어 특화 모델을 쓸 때만
```

- `stt/server.py` 가 Silero VAD → faster-whisper(CTranslate2) → NVIDIA Sortformer 순으로 처리하고,
  임시(partial)·확정(final)·수정(revision) 자막을 나눠 보냅니다. 도담이 Express 가 `/api/stt/stream` 으로 이어 줍니다.
- 모델은 `large-v3-turbo`(기본)와 `seastar105/whisper-medium-komixv2`(변환본) 중에 고릅니다. Qwen3-ASR 은 비교 후보입니다.
- 회의 목표·안건·참석자 이름이 전문 용어 힌트로 들어가고, 확정 발언은 15초마다 Claude 가 문맥 보정합니다.
  숫자·부정 표현·사람 이름·화자는 코드가 막아 바뀌지 않으며, 원문은 `transcript-raw.md` 에 남습니다.
- 확인: `npm run test:stt -- --sample`, `npm run test:refine`, `npm run test:stt-bench`(실제 녹음 필요)

다른 엔진을 붙이려면 `src/lib/speech.ts` 의 `SpeechSource` 를 구현하면 됩니다.


## 참고 프로젝트 · 이어서 하기

시작 화면의 **참고 프로젝트 폴더**에 경로를 적거나 [찾아보기]로 고르면 (`server/project.ts`):

- 도담이가 그 프로젝트의 README·CLAUDE.md·package.json·폴더 구조와 **최근 회의 3개의 결정**을 읽어 도식·결론·목업에 참고합니다 (약 12,000자까지, 파일은 읽기만 함).
- git 저장소면 회의를 시작할 때 지금 위치에서 **`feature/dodam-<날짜>-<목표>`** 브랜치를 새로 만들어 옮깁니다(`git switch -c`). 같은 이름이 있으면 `-2`, `-3` 을 붙입니다. 커밋 안 한 변경은 그대로 따라가고, **커밋·푸시는 하지 않습니다.**
- 저장하면 기록이 프로젝트 안 `.dodami/meetings/<날짜-시각>-<목표>/` 에 남습니다. `session.json` 은 이어서 하기용 전체 상태(발언, 도식 위치, 목업, 결정 기록, 결론)입니다. 커밋할지 `.gitignore` 에 넣을지는 프로젝트에서 정하세요.
- 프로젝트를 고르면 **이전 회의** 목록이 나오고, [이어서 하기]를 누르면 그 회의의 브랜치로 옮긴 뒤 도식·발언·목업을 되살려 계속 진행합니다. 다시 저장하면 같은 폴더를 덮어씁니다.
- 폴더 고르기는 서버가 하위 폴더 목록을 보여 주는 방식이라, 서버는 `127.0.0.1` 에서만 접속을 받습니다.

## AI 가상 회의 (고객 vs 개발자)

시작 화면에서 **🤖 AI 가상 회의**를 고르면 애견 쇼핑몰 개발 회의 설정이 채워지고, 두 에이전트가 번갈아 말합니다.

- 고객 **한보람**(애견용품 가게 대표)과 개발자 **이도윤**(외주 PM)이 각각 Claude CLI 세션(기본 `sonnet`)을 하나씩 씁니다.
- 발언은 마이크로 들은 것처럼 실시간 자막(중간 결과 → 확정)으로 들어가고, 두 발언마다 도식이 갱신됩니다.
- 회의 중 에이전트가 직접 "도담아, ○○ 화면 목업 만들어줘", "도담아, 우리 회의 방향 잘 가고 있어?", 마지막에 "도담아, 결론 정리해줘"를 부릅니다.
- 일시 정지는 지금 발언이 끝난 뒤 멈춥니다. AI 를 '모의 AI'로 두면 미리 써 둔 대화가 흘러갑니다(Claude 사용량 없음).
- 인물·조건은 `server/simulate.ts` 의 `PET_MALL` 에서 바꿉니다.

## 화면 (시안 4 · Astryx)

회의 화면은 [Astryx](https://github.com/meta/astryx)(`@astryxdesign/core`, 중립 테마) 컴포넌트로 만든 '안건별 칸반 + 목업 시트' 배치입니다 (`src/components/v4/*`, `src/v4.css`).
Astryx 규칙(`npx @astryxdesign/cli docs principles`, `docs layout`)을 따릅니다: 틀은 `AppShell` → `TopNav` → `Layout` → 오른쪽 `LayoutPanel`(끌어서 너비 조절), 칸반은 공식 `kanban-board` 템플릿 모양, 자막은 카드 대신 `List` 행, 창은 `Dialog`, 색·간격은 Astryx 토큰만. 아이콘은 Astryx 템플릿과 같은 `@heroicons/react`, 로고 그림은 Codex 가 생성.

- 도식은 기본이 **카드 보기**(안건별 칸, 결정 → 할 일 → 질문 → 주장 → 근거 순)이고, 머리줄의 [카드 | 그래프] 로 기존 노드 그래프와 오갑니다.
- 카드 보기에서도 그래프는 화면 밖에 그려 두어, 저장할 때 `graph.png` 가 그대로 나옵니다.
- 목업은 오른쪽 45% 시트: 버전 탭, 데스크톱/휴대폰 전환, 전체 화면(Esc 로 닫기), 고칠 점 입력.
- 저장된 회의로 부품만 보려면 `http://localhost:5173/preview4.html` (서버·AI 호출 없음).
- 디자인 시안 원본: `designs/index.html` (Codex 생성 5종).
#   d o d a m E 
 
 