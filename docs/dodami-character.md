# 도담이 캐릭터·아이콘 설계

> 확정: 2026-12-09, 캐릭터 시안 4 "새싹 로봇" (Codex 이미지 생성).
> 원본: [designs/characters/char4-robot.png](../designs/characters/char4-robot.png) · 설계도: [designs/characters/dodami-model-sheet.png](../designs/characters/dodami-model-sheet.png) · 비교한 시안 5종: [designs/characters/index.html](../designs/characters/index.html)

![도담이 설계도](../designs/characters/dodami-model-sheet.png)

## 1. 콘셉트

- **이름:** 도담이. "도담도담(아이가 탈 없이 무럭무럭 자라는 모양)"에서 왔다. 회의가 탈 없이 결론까지 자라도록 돕는다.
- **정체:** 화분 모양 몸통에 새싹이 자라는 작은 회의 비서 로봇.
- **성격:** 차분하고 똑똑한데 다정하다. 잘 듣고, 정리하고, 살짝 되묻는다. 말이 많지 않다.
- **표현 방식:** 몸은 움직이지 않고, **화면 얼굴의 눈 모양만** 바꿔 감정을 전한다. 입은 기본적으로 없다(말하는 중 표정에서만 작은 입).

## 2. 생김새 (바꾸지 않는 요소)

| 부위 | 모양 | 비고 |
|---|---|---|
| 새싹 | 위로 벌어진 잎 2장 + 짧은 줄기 | 캐릭터 높이의 약 35%. 옆에서 보면 잎이 앞뒤로 겹쳐 한 장처럼 보인다. 실루엣의 핵심이라 작은 크기에서도 반드시 보이게 |
| 몸통 | 위가 살짝 넓은 둥근 화분 | 높이의 약 57%. 윗단은 두툼한 테두리. 뒷면은 얼굴 없이 민무늬 |
| 띠 | 테두리 아래 가로 크림색 줄 1개 | 화분이라는 걸 알려 주는 장치 |
| 얼굴 | 몸통 앞면의 둥근 사각 진초록 화면 | 몸통 폭의 약 75% |
| 눈 | 화면 속 빛나는 흰 세로 타원 2개 | 표정은 이 눈 모양으로만 바꾼다 |
| 팔·다리 | 몸통 양옆 작은 공 모양 팔, 짧고 둥근 다리 2개 | 손가락 없음 |
| 질감 | 부드러운 3D 클레이 렌더, 무광, 바닥에 옅은 그림자 | 평면 일러스트로 바꾸지 않는다 |

비율(정면, 전신 높이 = 100, 설계도 보조선 기준): 새싹 35 · 몸통 57 · 다리 8. 폭은 팔 포함 높이의 약 75%.

## 3. 색

원본 이미지에서 뽑은 값. 앱 UI는 Astryx 토큰을 쓰고, 이 색은 캐릭터 그림에만 쓴다.

| 이름 | 값 | 쓰는 곳 |
|---|---|---|
| 새싹 밝은 잎 | `#7CB92C` | 잎 밝은 면 |
| 새싹 짙은 잎·줄기 | `#5D9F0D` | 잎 그늘, 줄기 |
| 얼굴 화면 | `#1D5B26` | 화면 바탕 (가장자리 `#2F6034`) |
| 눈 빛 | `#FDFEF2` | 눈, 살짝 번지는 빛 |
| 몸통 흰색 | `#F5F0EC` | 몸통 밝은 면 (그늘 `#DAD2CE`) |
| 띠 크림 | `#E9CCA1` | 가로 띠 |

앱 브랜드 초록(`#16A34A`, Astryx success 계열)과 나란히 놓아도 어울린다. 캐릭터 색을 UI 버튼·글자 색으로 쓰지 않는다.

## 4. 표정

화면 얼굴의 눈만 바꾼다. 몸·새싹·색은 그대로 둔다.

| 표정 (mood) | 눈 모양 | 언제 | 파일 |
|---|---|---|---|
| `listening` 듣는 중 | 세로 타원 2개가 짧게 깜빡임 | 평소, 회의를 듣는 동안, 방향성 점검 창, 결론 정리 질문 | [listening.gif](../public/dodami/listening.gif) |
| `thinking` 생각 중 | 한쪽 가로줄과 한쪽 세로 타원의 높이가 번갈아 변함 | 회의 준비·도식 갱신·결론·목업 생성 중 | [thinking.gif](../public/dodami/thinking.gif) |
| `happy` 기쁨 | 위로 휜 눈 2개가 살짝 접혔다 펴짐 | 회의 결론이 나왔을 때 | [happy.gif](../public/dodami/happy.gif) |
| `body` 전신 | 기본 눈 2개가 짧게 깜빡임 | 시작 화면, 빈 화면(안건 없음, 목업 없음) | [body.gif](../public/dodami/body.gif) |
| `investigating` 조사 중 | 돋보기로 살펴봄 | 회의 방향성 점검 중 | [investigating.gif](../public/dodami/investigating.gif) |
| (예정) 놀람 | 큰 동그라미 눈 | 이름을 불렸을 때("도담아") | 설계도 표정 줄 아래 왼쪽, 아직 안 잘라 둠 |
| (예정) 말하는 중 | 기본 눈 + 작은 입 | 도담이가 되묻는 문장을 보여 줄 때 | 설계도 표정 줄 아래 가운데·오른쪽 |
| (예정) 미안 | 아래로 처진 눈 | 오류, 사용 한도 초과 | 설계도 표정 줄 아래 오른쪽 |

## 5. 화면에서 쓰는 법

코드는 [src/components/v4/Dodami.tsx](../src/components/v4/Dodami.tsx) 의 `<Dodami mood="…" size={…} />` 하나로만 넣는다. `<img src="/dodami/…">`를 직접 쓰지 않는다.

| 자리 | 표정 | 크기(px) | 파일 위치 |
|---|---|---|---|
| 상단 바 로고 (TopNav) | 점검 중 `investigating`, 생각 중 `thinking`, 평소 `listening` | 36 | `MeetingHeader.tsx` |
| 창 머리줄 (DialogHeader `startContent`) | 점검·결론 질문 `listening`(불러오는 중 `thinking`), 회의 결론 `happy` | 44 | `Modals.tsx` |
| 시작 도식 만드는 중 | `thinking` | 32 | `Meeting.tsx`, `Modals.tsx` |
| 방향성 점검 중 | `investigating` | 144 (점검 창), 28 (상단 상태 표시) | `Modals.tsx`, `MeetingHeader.tsx` |
| 목업 만드는 중 | `thinking` | 112 | `MockupSheet.tsx` |
| 빈 화면 (EmptyState `icon`) | `body`, 안건 만드는 중이면 `thinking` | 120 | `KanbanBoard.tsx`, `MockupSheet.tsx` |
| 시작 화면 제목 옆 | `body`, 회의 준비 중이면 `thinking` | 80 | `StartScreen.tsx` |
| 브라우저 탭 아이콘 | `listening` | 64 (favicon.png) | `public/favicon.png` |

규칙:
- **최소 크기 24px.** 그보다 작으면 새싹·눈이 뭉개진다. 24px 아래가 필요하면 Astryx `StatusDot` 같은 기호를 쓴다.
- 한 화면에 도담이는 **한 번만** 크게 나온다(로고 제외). 빈 화면 여러 곳에 동시에 전신을 띄우지 않는다.
- 장식용이면 `alt=""`(기본값), 뜻을 전하면 `decorative={false}`로 대체 글("생각 중인 도담이")을 단다.
- 기본 표정 GIF는 눈만 움직인다. 조사 중에는 돋보기 애니메이션을 사용한다. 동작 줄이기 설정에서는 같은 이름의 정지 PNG를 표시한다.
- GIF와 PNG는 배경이 투명하다. 어두운 배경에 올릴 때는 흰 몸통이 묻히지 않게 `--color-background-surface` 위에 둔다.

하지 말 것:
- 색 바꾸기, 좌우 뒤집기, 늘리기·찌그러뜨리기, 테두리·그림자 덧그리기
- 몸·팔로 감정 표현하기 (표정은 눈만)
- 새싹을 다른 식물·꽃으로 바꾸기, 글자나 말풍선을 그림 안에 넣기

## 6. 파일

| 파일 | 내용 |
|---|---|
| `designs/characters/char4-robot.png` | Codex 원본 (1254×1254, 흰 배경, 전신 + 표정 3개) |
| `designs/characters/dodami-model-sheet.png` | Codex 설계도 (4방향 전신, 표정 6개, 색 견본, 작은 크기 예시) |
| `public/dodami/{body,listening,thinking,happy}.png` | 전신과 표정별 정지 이미지, 투명 배경 512×512 |
| `public/dodami/{body,listening,thinking,happy,investigating}.gif` | 상태별 반복 애니메이션, 투명 배경 512×512 |
| `public/dodami/investigating.png` | 조사 중 정지 이미지, 투명 배경 256×256 |
| `public/favicon.png` | 탭 아이콘 64×64 (`listening`) |

원본을 자를 때는 바깥에서 이어지는 흰 배경을 걷어 내고, 밝은 몸통 가장자리와 발 실루엣을 보존한다.

## 7. 새 그림이 필요할 때 (Codex)

새 표정·포즈는 직접 그리지 말고 Codex 이미지 생성에 **원본을 첨부해서** 요청한다. 그래야 모양이 흔들리지 않는다.

```powershell
& "$env:LOCALAPPDATA\OpenAI\Codex\bin\5449c1f0f26f1f98\codex.exe" exec -s read-only --ephemeral --skip-git-repo-check -i designs\characters\char4-robot.png "첨부 캐릭터 '도담이'와 똑같은 모양·색·3D 클레이 질감을 유지하고, 화면 얼굴의 눈만 바꿔 ○○ 표정 1장을 흰 배경 정사각형으로 그려라. 글자·워터마크 금지."
```

생성된 그림은 `~/.codex/generated_images/` 아래에 생긴다. 5장의 규칙(바꾸지 않는 요소, 표정은 눈만)에 맞는지 확인한 뒤 `public/dodami/`에 투명 PNG로 넣고, 이 문서 4장의 표정 표에 한 줄 더한다.
