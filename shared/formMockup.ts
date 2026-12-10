// Astryx 양식 목업: 화면 데이터(JSON) → 완성된 목업 HTML.
// 양식 컴포넌트 자체는 shared/astryx-templates.js 에 있다. 서버는 파일로 읽고, 화면(시연)은 ?raw 로 읽어 넘긴다.

import { MOCKUP_SPEC_ID, safeJson, wrapAstryx } from './astryxHtml';

export interface FormSection {
  type: string;
  title?: string;
  description?: string;
  [key: string]: unknown;
}

export interface FormSpec {
  title?: string;
  app?: string;
  nav?: string[];
  navActive?: string;
  breadcrumbs?: string[];
  description?: string;
  actions?: unknown[];
  user?: string;
  sections: FormSection[];
}

/** 등록된 양식 이름. astryx-templates.js 의 TEMPLATES 와 맞춘다. */
export const FORM_TYPES = [
  'notice', 'hero', 'metrics', 'catalog', 'table', 'list', 'detail', 'form', 'steps',
  'timeline', 'checklist', 'summary', 'kanban', 'bars', 'text', 'empty', 'tabs', 'columns',
] as const;

/** AI 에게 주는 양식 설명서 */
export const FORM_GUIDE = `## 페이지 (최상위 객체)
{"app":"서비스 이름(상단바)","nav":["상단 메뉴",...],"navActive":"선택된 메뉴","breadcrumbs":["홈","상위","현재"],"title":"페이지 제목","description":"한 줄 설명","actions":["버튼"|{"label":"버튼","variant":"primary|secondary|ghost|destructive"}],"user":"로그인 사용자 이름","sections":[영역,...]}
app·nav·breadcrumbs·actions·user 는 필요할 때만 쓴다.

## 영역 (sections 의 원소). 모든 영역에 "title","description","actions" 를 붙일 수 있다(notice·hero·empty·columns 제외).
- notice: 안내 배너. {"type":"notice","status":"info|warning|error|success","title":"...","description":"..."}
- hero: 랜딩·소개 첫 화면. {"type":"hero","eyebrow":"작은 머리글","title":"큰 문구","description":"...","actions":["주 버튼","보조 버튼"]}
- metrics: 지표 카드 줄. {"type":"metrics","items":[{"label":"오늘 주문","value":"128건","delta":"+12%","trend":"up|down","note":"어제 대비"}]}
- catalog: 상품·콘텐츠 카드 그리드. {"type":"catalog","filters":["전체","사료","간식"],"search":"검색 안내 문구","action":"담기"|false,"compact":false,"images":true,"items":[{"name":"...","price":"18,000원","originalPrice":"22,000원","meta":"보충 설명","category":"사료","badges":["베스트"],"tags":["소형견"],"image":"회의에서 받은 실제 이미지 주소(없으면 생략)"}]}
- table: 표. {"type":"table","filters":["전체","대기","완료"],"search":"주문번호 검색","columns":["주문번호","고객","금액","상태"],"rows":[["1042","김지수","32,000원","출고 대기"]],"statusColumn":3,"rowActions":["상세","취소"]}  상태 열은 글자에 따라 색 배지가 된다(완료·확정=초록, 대기·검토=노랑, 진행·접수=파랑, 취소·실패=빨강).
- list: 알림·피드·사람 목록. {"type":"list","filters":[...],"items":[{"title":"...","description":"...","meta":"3분 전","badge":"신규","avatar":"사람 이름"}]}
- detail: 상품·항목 상세. {"type":"detail","name":"...","subtitle":"...","price":"...","originalPrice":"...","badges":[...],"summary":"설명","options":[{"label":"사이즈","choices":["S","M","L"]}],"quantity":true,"actions":["장바구니","바로 구매"],"specs":[{"label":"소재","value":"..."}],"image":"실제 이미지 주소(없으면 생략)"}
- form: 입력 폼. {"type":"form","columns":1|2,"fields":[{"label":"...","type":"text|email|tel|password|url|date|number|textarea|select|radio|checkbox|switch","placeholder":"...","options":["선택지"],"required":true,"description":"도움말","wide":false}],"submit":"신청하기","secondary":"취소","successMessage":"제출 후 문구"}
- steps: 단계 진행 표시(주문·가입·결재 흐름). {"type":"steps","current":0,"orientation":"horizontal|vertical","items":[{"label":"장바구니","description":"..."}]}
- timeline: 일정·이력. {"type":"timeline","items":[{"date":"12/14","title":"...","description":"...","status":"done|doing|todo|risk|hold"}]}
- checklist: 할 일·준비물(체크하면 진행률이 바뀐다). {"type":"checklist","items":[{"label":"...","owner":"담당","due":"기한","note":"메모","done":false}]}
- summary: 키-값 요약·결제 요약. {"type":"summary","items":[{"label":"상품 금액","value":"54,000원","strong":false}],"total":{"label":"결제 금액","value":"57,000원"},"action":"결제하기"}
- kanban: 상태별 카드 보드. {"type":"kanban","columns":[{"title":"접수","cards":[{"title":"...","meta":"...","badge":"긴급"}]}]}
- bars: 가로 막대 비교(예산·비율·순위). {"type":"bars","items":[{"label":"숙소","value":75,"display":"75만 원","tone":"accent|success|warning|error|neutral"}]}
- text: 문단(정책·안내문). {"type":"text","paragraphs":["...","..."]}
- empty: 빈 상태. {"type":"empty","title":"...","description":"...","action":"버튼"}
- tabs: 탭으로 나눈 영역. {"type":"tabs","items":[{"label":"탭 이름","sections":[영역,...]}]}
- columns: 나란히 배치(본문+사이드 요약 등). {"type":"columns","ratio":[2,1],"columns":[{"sections":[영역,...]},{"sections":[영역,...]}]}`;

/** 화면 데이터가 양식 규칙에 맞는지 검사해, 고칠 점을 돌려준다. */
export function validateFormSpec(spec: unknown): string[] {
  const problems: string[] = [];
  if (!spec || typeof spec !== 'object') return ['최상위가 JSON 객체가 아닙니다.'];
  const walk = (list: unknown, where: string) => {
    if (!Array.isArray(list) || list.length === 0) {
      problems.push(`${where}: sections 는 비어 있지 않은 배열이어야 합니다.`);
      return;
    }
    list.forEach((s: any, i) => {
      const at = `${where}[${i}]`;
      if (!s || typeof s !== 'object') return void problems.push(`${at}: 영역은 객체여야 합니다.`);
      if (!(FORM_TYPES as readonly string[]).includes(s.type)) return void problems.push(`${at}: 등록되지 않은 type "${s.type}". 쓸 수 있는 type: ${FORM_TYPES.join(', ')}`);
      if (s.type === 'tabs') (Array.isArray(s.items) ? s.items : []).forEach((t: any, j: number) => walk(t?.sections, `${at}.items[${j}].sections`));
      if (s.type === 'columns') (Array.isArray(s.columns) ? s.columns : []).forEach((c: any, j: number) => walk(c?.sections ?? c, `${at}.columns[${j}].sections`));
      if (s.type === 'table' && !Array.isArray(s.columns)) problems.push(`${at}: table 에는 columns 배열이 필요합니다.`);
      if (s.type === 'form' && !Array.isArray(s.fields)) problems.push(`${at}: form 에는 fields 배열이 필요합니다.`);
    });
  };
  walk((spec as FormSpec).sections, 'sections');
  return problems;
}

const FORM_CSS = `<style>
  .dodami-page { max-width: 1200px; margin: 0 auto; padding: 32px 24px 48px; box-sizing: border-box; }
  @media (max-width: 720px) {
    .dodami-page { padding: 20px 16px 32px; }
    .dodami-cols, .dodami-form { grid-template-columns: 1fr !important; }
  }
</style>`;

/** 화면 데이터와 양식 라이브러리 소스로 목업 HTML 을 만든다. 데이터는 HTML 안에도 넣어 수정 요청 때 다시 쓴다. */
export function renderFormMockup(spec: FormSpec, templatesSource: string, opts: { silent?: boolean } = {}) {
  const json = safeJson(spec);
  return wrapAstryx(`const SPEC = ${json};\n${templatesSource}`, spec.title || spec.app || '도담이 목업', {
    head: FORM_CSS,
    body: `<script id="${MOCKUP_SPEC_ID}" type="application/json">${json}</script>`,
    silent: opts.silent,
  });
}
