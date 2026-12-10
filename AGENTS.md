---
description: 도담이(dodamE) 프로젝트에서 코드·기능·설정·문서가 추가·수정·삭제될 때 HTML 설명서(docs/manual.html)와 변경 히스토리(docs/history.html)를 항상 최신 상태로 동기화하는 필수 규칙
---

# 도담이(dodamE) 문서 자동 동기화 규칙

이 저장소에서 기능, UI, API, AI 엔진/모델, 음성 인식(STT), 목업 양식, 스크립트, 환경 변수, 디렉터리 구조 등 **무엇이든 추가·수정·삭제되는 작업을 수행할 때**, 작업을 마치기 전에 반드시 아래 두 HTML 문서를 함께 갱신한다.

## 1. 최신 설명서 — `docs/manual.html` (최신 상태 전용)

- **원칙:** 항상 **현재 코드베이스의 최신 상태만** 정확하게 반영한다.
- **추가 시:** 새 기능·옵션·API·환경 변수·파일 구조를 해당 섹션에 추가한다.
- **수정 시:** 변경된 동작·기본값·UI 명칭·모델 목록·스크립트 등을 새 기준으로 교체한다.
- **삭제 시:** 제거된 기능·파일·API·옵션은 설명서에서 완전히 삭제한다(과거 정보나 "예전에는 ~였다"는 흔적을 남기지 않는다).
- **메타데이터 갱신:** 상단 뱃지(`최신 상태 · YYYY-MM-DD`)와 좌측 TOC 메타 박스(`최종 갱신`, `기준 브랜치`, `앱 버전`)를 최신 값으로 맞춘다.

## 2. 변경 히스토리 — `docs/history.html` (누적 이력 전용)

- **원칙:** 과거 기록은 삭제하거나 덮어쓰지 않고, 모든 추가·수정·삭제 내역을 시간순(최신순)으로 누적한다.
- **추가 위치:** `#timeline` 안의 `<!-- HISTORY-ENTRIES-START: ... -->` 주석 **바로 아래**에 새 `<article class="entry">` 블록을 추가한다.
- **통계 갱신:** 상단 통계 카드의 `최종 갱신일`·브랜치·버전을 최신으로 업데이트한다(건수·항목 수는 내장 스크립트가 자동 집계한다).
- **항목 유형 태그 (`data-kind`):**
  - `added` (`<span class="chg-tag added">추가</span>`) — 새 기능·파일·API·옵션 추가
  - `changed` (`<span class="chg-tag changed">수정</span>`) — 기존 동작·UI·설정·성능 개선/변경
  - `removed` (`<span class="chg-tag removed">삭제</span>`) — 제거된 기능·파일·옵션
  - `docs` (`<span class="chg-tag docs">문서</span>`) — 문서·규칙·설계 자료 변경
- **영향 파일:** `<details class="files">` 안에 실제 변경된 파일 경로를 `<code>` 칩으로 기록한다.

### 히스토리 항목 템플릿

```html
<article class="entry" data-state="release" data-date="YYYY-MM-DD">
  <div class="entry-top">
    <div class="entry-meta">
      <span class="date-pill">YYYY-MM-DD</span>
      <span class="state-pill release">변경 구분</span>
      <span class="commit-pill">커밋 해시 또는 브랜치</span>
    </div>
  </div>
  <h2>변경 제목 (한 줄 요약)</h2>
  <p class="entry-summary">변경 배경과 핵심 결과를 1~2문장으로 설명합니다.</p>
  <ul class="changes">
    <li data-kind="added"><span class="chg-tag added">추가</span><span>추가된 내용</span></li>
    <li data-kind="changed"><span class="chg-tag changed">수정</span><span>수정된 내용</span></li>
    <li data-kind="removed"><span class="chg-tag removed">삭제</span><span>삭제된 내용</span></li>
  </ul>
  <details class="files">
    <summary>관련 파일 N개 보기</summary>
    <div class="file-chips">
      <code>path/to/file</code>
    </div>
  </details>
</article>
```

## 3. 공통 품질 기준

- 두 문서는 오프라인 `file://` 직접 열기와 Vite 개발 서버(`http://localhost:5173/docs/manual.html`, `/docs/history.html`) 양쪽 모두에서 이미지·스타일·링크가 깨지지 않아야 한다.
- `public/` 아래 이미지를 넣을 때는 `src="../public/..."` 와 `data-public-asset="..."` 속성을 함께 기재해 `file://`과 `http://` 경로를 모두 지원한다.
- 코드에 존재하지 않는 기능이나 추측한 수치를 적지 않고, 실제 소스 코드·커밋 내역만 근거로 기록한다.
