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

### 컴포넌트 조합 목업 (기본값)

Claude가 이동 경로, 일정, 지표·예산, 체크리스트, 표, 카탈로그, 입력 폼에서 필요한 블록을 골라 내용만 JSON으로 작성합니다. `shared/mockupBlocks.ts`의 렌더러가 공통 디자인으로 조합합니다. 시작 화면의 **목업 시연**과 오른쪽 목업 패널의 **디자인 시연**에서 여행 플래너, 상품 목록, 주문 운영, 반품 신청을 AI 호출 없이 열 수 있습니다.

### Astryx 목업

시작 화면의 **목업 스타일**에서 `컴포넌트 조합`, [Astryx](https://github.com/meta/astryx), `Tailwind 자유형`을 고를 수 있습니다.

- `server/mockup/astryxGenerator.ts`: Claude가 `function App()` 코드만 쓰고, 서버가 CDN(esm.sh·jsdelivr) import map을 붙인 HTML로 감쌉니다. 빌드 과정은 없고, 목업을 볼 때 인터넷 연결이 필요합니다.
- `server/mockup/astryx-reference.md`, `astryx-components.json`: Claude에게 주는 컴포넌트 설명서입니다. Astryx 버전을 올리면 아래 명령으로 다시 만드세요(스크립트 맨 위의 버전도 함께 바꿉니다).

  ```
  node scripts/build-astryx-ref.mjs
  ```

- 목업 화면에서 실행 오류가 나면 회의 화면이 한 번 자동으로 "오류 없이 다시 만들어줘"를 요청합니다(같은 목업은 한 번만).

### 음성 인식 엔진 바꾸기

`src/lib/speech.ts` 의 `SpeechSource` 를 구현하면 됩니다(예: Whisper).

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
#   d o d a m E  
 