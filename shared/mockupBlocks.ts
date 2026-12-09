type Item = { label: string; value?: string; detail?: string };
type BlockKind = 'route' | 'timeline' | 'metrics' | 'checklist' | 'table' | 'catalog' | 'form';
type Block = { kind: BlockKind; title: string; items: Item[] };

export type MockupBlockSpec = {
  title: string;
  context?: string;
  description?: string;
  blocks: Block[];
};

const escapeHtml = (text = '') =>
  text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

const detail = (item: Item) => item.detail ? `<span class="detail">${escapeHtml(item.detail)}</span>` : '';
const label = (item: Item) => `<strong>${escapeHtml(item.label)}</strong>`;
const value = (item: Item) => escapeHtml(item.value);
const fieldTypes = ['text', 'email', 'date', 'tel', 'number', 'textarea'];

function fieldType(input = '') {
  return fieldTypes.includes(input) ? input : 'text';
}

function formField(item: Item) {
  const type = fieldType(item.value);
  const control = type === 'textarea' ? '<textarea rows="3"></textarea>' : `<input type="${type}" />`;
  return `<label>${label(item)}${detail(item)}${control}</label>`;
}

// The model selects these blocks. Layout, typography, and interaction belong to the renderer.
const registry: Record<BlockKind, { use: string; render: (items: Item[]) => string }> = {
  route: {
    use: '순서가 있는 여정·단계. label은 장소/단계, value는 기간/상태, detail은 짧은 보충.',
    render: (items) => `<ol class="route" style="--stops:${items.length}">${items.map((item) => `<li><div class="stop"><i aria-hidden="true"></i>${label(item)}<span class="value">${value(item)}</span>${detail(item)}</div></li>`).join('')}</ol>`,
  },
  timeline: {
    use: '일정. label은 일정 제목, value는 시간·날짜, detail은 장소·내용.',
    render: (items) => `<ol class="timeline">${items.map((item) => `<li><span class="time">${value(item)}</span><div>${label(item)}${detail(item)}</div></li>`).join('')}</ol>`,
  },
  metrics: {
    use: '예산·지표. label은 지표명, value는 단위를 포함한 수치, detail은 기준. 대표 값은 첫 항목.',
    render: (items) => `<dl class="metrics">${items.map((item) => `<div><dt>${escapeHtml(item.label)}</dt><dd>${value(item)}${detail(item)}</dd></div>`).join('')}</dl>`,
  },
  checklist: {
    use: '사용자가 체크할 할 일. label은 할 일, value는 담당자, detail은 기한·조건.',
    render: (items) => `<ul class="checklist">${items.map((item) => `<li><label><input type="checkbox" /><span>${label(item)}${detail(item)}</span><span class="assignee">${value(item)}</span></label></li>`).join('')}</ul>`,
  },
  table: {
    use: '상품·요구사항·비교 목록. label은 항목명, value는 요약값, detail은 설명.',
    render: (items) => `<table><thead><tr><th scope="col">항목</th><th scope="col">내용</th></tr></thead><tbody>${items.map((item) => `<tr><th scope="row">${escapeHtml(item.label)}</th><td>${value(item)}${detail(item)}</td></tr>`).join('')}</tbody></table>`,
  },
  catalog: {
    use: '상품·서비스 선택지 카탈로그. label은 이름, value는 가격 또는 옵션, detail은 규격과 중요한 설명.',
    render: (items) => `<ul class="catalog">${items.map((item) => `<li>${label(item)}${detail(item)}<span class="value">${value(item)}</span></li>`).join('')}</ul>`,
  },
  form: {
    use: '신청·등록·검색 조건의 입력 화면. label은 입력 항목명, value는 text/email/date/tel/number/textarea 중 하나, detail은 안내.',
    render: (items) => `<div class="fields">${items.map(formField).join('')}</div>`,
  },
};

export const mockupBlockGuide = Object.entries(registry).map(([kind, entry]) => `- ${kind}: ${entry.use}`).join('\n');

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

const clean = (value: unknown, limit: number) => typeof value === 'string' ? value.trim().slice(0, limit) : '';

export function parseMockupBlockSpec(input: unknown): MockupBlockSpec | undefined {
  if (!isRecord(input) || !Array.isArray(input.blocks)) return;
  const title = clean(input.title, 80);
  if (!title) return;
  const blocks: Block[] = [];
  for (const group of input.blocks.slice(0, 8)) {
    if (!isRecord(group) || typeof group.kind !== 'string' || !Object.hasOwn(registry, group.kind) || !Array.isArray(group.items)) continue;
    const blockTitle = clean(group.title, 60);
    if (!blockTitle) continue;
    const kind = group.kind as BlockKind;
    const items = group.items.slice(0, kind === 'route' ? 6 : 12).flatMap((item): Item[] => {
      if (!isRecord(item)) return [];
      const label = clean(item.label, 80);
      const value = clean(item.value, 72);
      return label ? [{ label, value: kind === 'form' ? fieldType(value) : value, detail: clean(item.detail, 180) }] : [];
    });
    if (items.length) blocks.push({ kind, title: blockTitle, items });
  }
  if (!blocks.length) return;
  return { title, context: clean(input.context, 32), description: clean(input.description, 150), blocks };
}

const embeddedPlan = 'dodami-mockup-blocks';

export function readMockupBlockSpec(html: string): MockupBlockSpec | undefined {
  const marker = `<script id="${embeddedPlan}" type="application/json">`;
  const start = html.indexOf(marker);
  if (start < 0) return;
  const end = html.indexOf('</script>', start + marker.length);
  if (end < 0) return;
  try {
    return parseMockupBlockSpec(JSON.parse(html.slice(start + marker.length, end)));
  } catch {
    return undefined;
  }
}

export function renderMockupBlocks(spec: MockupBlockSpec): string {
  const panels = spec.blocks.map(({ kind, title, items }, index) =>
    `<section class="panel ${kind}-panel" aria-labelledby="panel-${index}"><h2 id="panel-${index}">${escapeHtml(title)}</h2>${registry[kind].render(items)}</section>`).join('');
  const plan = JSON.stringify(spec).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(spec.title)}</title>
<style>
  :root { color-scheme: light; --surface: #fffefa; --canvas: #f4f3ef; --ink: #1c2b25; --muted: #58645d; --line: #dadfd6; --accent: #1f624c; --tint: #e7eee8; }
  *, *::before, *::after { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; background: var(--canvas); color: var(--ink); font: 14px/1.6 system-ui, "Malgun Gothic", sans-serif; overflow-wrap: anywhere; }
  main { max-width: 1080px; margin-inline: auto; padding: clamp(16px, 4.2vw, 48px); }
  header { padding-block: 4px 22px; border-bottom: 1px solid var(--line); margin-bottom: 22px; }
  .context { margin: 0 0 7px; color: var(--accent); font-size: 12px; font-weight: 700; }
  h1 { margin: 0; font-size: clamp(25px, 5vw, 46px); line-height: 1.2; letter-spacing: -.055em; }
  header p:last-child:not(.context) { color: var(--muted); margin: 9px 0 0; }
  .grid { display: grid; gap: 14px; }
  .panel { min-width: 0; background: var(--surface); border: 1px solid var(--line); border-radius: 12px; padding: clamp(14px, 2.4vw, 23px); }
  .panel h2 { font-size: 16px; margin: 0 0 12px; letter-spacing: -.025em; }
  ol, ul, dl { margin: 0; padding: 0; list-style: none; }
  .detail { display: block; color: var(--muted); font-size: 12px; }
  .route { display: grid; grid-template-columns: repeat(var(--stops), minmax(0, 1fr)); }
  .route li { min-width: 0; padding-top: 13px; position: relative; }
  .route li:not(:last-child)::before { content: ""; position: absolute; inset: 6px 0 auto 0; border-top: 1px solid var(--accent); }
  .stop { position: relative; padding-inline-end: 12px; }
  .stop i { position: absolute; left: 0; top: -13px; width: 13px; height: 13px; border: 1px solid var(--accent); border-radius: 50%; box-shadow: inset 0 0 0 3px var(--surface); background: var(--accent); }
  .stop strong { display: block; font-size: 17px; letter-spacing: -.035em; }
  .stop .value { display: block; color: var(--accent); font-size: 12px; font-weight: 650; }
  .timeline li { display: grid; grid-template-columns: minmax(52px, max-content) 1fr; gap: 12px; align-items: baseline; padding-block: 10px; border-bottom: 1px solid var(--line); }
  .timeline li:first-child { padding-top: 0; }
  .timeline li:last-child, .checklist li:last-child, .metrics > div:last-child { border-bottom: 0; padding-bottom: 0; }
  .time { color: var(--accent); font-weight: 650; font-size: 12px; }
  .metrics div { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 8px; padding: 5px 0; border-bottom: 1px solid var(--line); }
  .metrics div:first-child { background: var(--tint); padding: 11px; margin-bottom: 5px; border: 0; border-radius: 7px; }
  .metrics dt { color: var(--muted); align-self: center; }
  .metrics dd { margin: 0; font-weight: 650; text-align: right; font-variant-numeric: tabular-nums; }
  .metrics div:first-child dd { font-size: clamp(17px, 3vw, 23px); color: var(--accent); letter-spacing: -.045em; }
  .metrics .detail { font-weight: 400; }
  .checklist li { border-bottom: 1px solid var(--line); padding-block: 5px; }
  .checklist label { display: grid; align-items: baseline; grid-template-columns: auto minmax(0, 1fr) auto; gap: 8px; padding-block: 4px; cursor: pointer; }
  .checklist input { margin: 0; accent-color: var(--accent); }
  .checklist input:checked + span strong { text-decoration: line-through; color: var(--muted); }
  .assignee { color: var(--accent); font-size: 12px; }
  table { border-collapse: collapse; width: 100%; text-align: start; }
  th, td { padding: 8px; border-bottom: 1px solid var(--line); text-align: start; vertical-align: top; }
  thead th { background: var(--tint); color: var(--muted); font-size: 12px; }
  .catalog { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(148px, 100%), 1fr)); gap: 12px; }
  .catalog li { display: flex; flex-direction: column; gap: 4px; border-top: 1px solid var(--line); padding-top: 10px; }
  .catalog strong { font-size: 15px; }
  .catalog .value { color: var(--accent); font-weight: 650; margin-top: auto; }
  .fields { display: grid; gap: 12px; }
  .fields label { display: grid; gap: 4px; }
  .fields input, .fields textarea {
    border: 1px solid var(--line); border-radius: 6px; background: var(--surface); color: var(--ink);
    font: inherit; padding: 8px; width: 100%; min-width: 0;
  }
  .fields input:focus-visible, .fields textarea:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .fields textarea { resize: vertical; }
  @media (min-width: 650px) {
    .grid:has(> :nth-child(2)) { grid-template-columns: minmax(0, 1.12fr) minmax(0, 1fr); }
    .route-panel, .catalog-panel { grid-column: 1 / -1; }
    .timeline-panel:has(~ .metrics-panel + .checklist-panel) { grid-row: span 2; }
  }
  @media (max-width: 460px) {
    .route { grid-template-columns: 1fr; }
    .route li { padding: 0 0 10px 23px; }
    .route li:last-child { padding-bottom: 0; }
    .route li:not(:last-child)::before { inset: 8px auto 0 6px; border-top: 0; border-left: 1px solid var(--accent); }
    .stop i { left: -23px; top: 6px; }
    .stop strong, .stop .value { display: inline; margin-inline-end: 4px; }
  }
</style>
</head>
<body>
<main>
  <header>
    ${spec.context ? `<p class="context">${escapeHtml(spec.context)}</p>` : ''}
    <h1>${escapeHtml(spec.title)}</h1>
    ${spec.description ? `<p>${escapeHtml(spec.description)}</p>` : ''}
  </header>
  <div class="grid">${panels}</div>
</main>
<script id="${embeddedPlan}" type="application/json">${plan}</script>
</body>
</html>`;
}
