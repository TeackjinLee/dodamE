// 도담이 Astryx 양식 라이브러리.
// 메타 Astryx(https://github.com/meta/astryx) 컴포넌트로 미리 만들어 둔 화면 양식들이다.
// AI 는 코드를 쓰지 않고, 어떤 양식을 어떤 순서·데이터로 쓸지 JSON(SPEC)만 만든다.
// 이 파일은 목업 HTML 의 <script type="module"> 안에 그대로 들어간다(shared/astryxHtml.ts 의 틀 참고).
// 틀이 미리 준비한 이름: React, h(htm), Theme, neutralTheme. 이 파일 앞에 `const SPEC = {...}` 가 붙는다.
// 양식을 추가하면 shared/formMockup.ts 의 FORM_TYPES 와 FORM_GUIDE 에도 같이 적는다.

import {
  AppShell, TopNav, TopNavHeading, TopNavItem, Breadcrumbs, BreadcrumbItem,
  Card, Grid, HStack, VStack, Heading, Text, Button, Badge, Token, Banner, Divider,
  ProgressBar, TextInput, TextArea, NumberInput, Selector, CheckboxInput, RadioList, RadioListItem,
  Switch, TabList, Tab, Table, Stepper, Step, List, ListItem, EmptyState, Avatar, StatusDot,
  SegmentedControl, SegmentedControlItem, pixel,
} from '@astryxdesign/core';

const { useState } = React;
const arr = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]);
const str = (v) => (v == null ? '' : typeof v === 'object' ? String(v.label ?? v.name ?? v.title ?? JSON.stringify(v)) : String(v));

// 상태 글자 → 색 (표·목록·칸반의 상태 배지)
const TONES = [
  [/완료|확정|승인|정상|성공|활성|판매\s?중|구독\s?중|이용\s?중|사용\s?중|운영\s?중|결제\s?완료|사용\s?가능|done|active/i, 'success'],
  [/취소|실패|반려|오류|품절|중단|지연|긴급|불가|만료|해지/i, 'error'],
  [/대기|보류|검토|확인\s?필요|미정|임시|예정|주의|정지|휴면/i, 'warning'],
  [/진행|처리\s?중|배송\s?중|준비|접수|신규|요청/i, 'info'],
];
const toneOf = (s) => {
  for (const [re, t] of TONES) if (re.test(str(s))) return t;
  return 'neutral';
};
const VARIANTS = ['primary', 'secondary', 'ghost', 'destructive'];
const btn = (a, fallback = 'secondary') =>
  typeof a === 'object' && a
    ? { label: str(a.label || '확인'), variant: VARIANTS.includes(a.variant) ? a.variant : fallback }
    : { label: str(a || '확인'), variant: fallback };

/** 같은 화면 안의 버튼을 누르면 잠깐 알려 준다 (목업이라 실제 동작은 없다). */
function useFlash() {
  const [msg, setMsg] = useState('');
  const flash = (m) => {
    setMsg(m);
    clearTimeout(useFlash.t);
    useFlash.t = setTimeout(() => setMsg(''), 1800);
  };
  return [msg, flash];
}

function Actions({ items, size, first = 'secondary' }) {
  const list = arr(items);
  const [msg, flash] = useFlash();
  if (!list.length) return null;
  return h`<${HStack} gap=${2} vAlign="center" wrap="wrap">
    ${list.map((a, i) => {
      const b = btn(a, i === 0 ? first : 'secondary');
      return h`<${Button} key=${i} size=${size} ...${b} onClick=${() => flash(`'${b.label}' 누름 (목업)`)} />`;
    })}
    ${msg && h`<${Text} type="supporting" color="secondary">${msg}<//>`}
  <//>`;
}

function SectionHead({ s }) {
  if (!s.title && !s.description && !arr(s.actions).length) return null;
  return h`<${HStack} gap=${3} vAlign="end" hAlign="between" wrap="wrap">
    <${VStack} gap=${1}>
      ${s.title && h`<${Heading} level=${3}>${str(s.title)}<//>`}
      ${s.description && h`<${Text} type="supporting" color="secondary">${str(s.description)}<//>`}
    <//>
    <${Actions} items=${s.actions} size="sm" />
  <//>`;
}

/** 실제 이미지 주소가 있으면 보여 주고, 없으면 자리만 표시한다(장식용 그라데이션 금지). */
function ImageBox({ src, label, ratio = 4 / 3 }) {
  const box = { aspectRatio: String(ratio), width: '100%', borderRadius: 8, overflow: 'hidden', background: '#f1f5f9' };
  if (src && /^https?:|^data:image\//.test(src)) return h`<div style=${box}><img src=${src} alt=${str(label)} style=${{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} /></div>`;
  return h`<div style=${{ ...box, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8', fontSize: 13 }}>${label ? `${str(label)} 이미지` : '이미지'}</div>`;
}

function FilterBar({ filters, value, onChange, search, query, onQuery }) {
  if (!filters.length && !search) return null;
  return h`<${HStack} gap=${2} vAlign="center" wrap="wrap">
    ${filters.map((f) => h`<${Token} key=${f} label=${f} color=${f === value ? 'blue' : 'default'} onClick=${() => onChange(f)} />`)}
    ${search && h`<div style=${{ marginLeft: 'auto', width: 260, maxWidth: '100%' }}>
      <${TextInput} label="검색" isLabelHidden value=${query} onChange=${onQuery} placeholder=${typeof search === 'string' ? search : '검색'} />
    </div>`}
  <//>`;
}

/** 필터 칩(첫 칩은 '전체')과 검색어로 항목을 거른다. */
function useFiltered(s, items, textOf) {
  const filters = arr(s.filters).map(str);
  const [filter, setFilter] = useState(filters[0]);
  const [query, setQuery] = useState('');
  let list = items;
  if (filters.length && filter !== filters[0]) list = list.filter((it) => textOf(it).includes(filter));
  if (query.trim()) list = list.filter((it) => textOf(it).toLowerCase().includes(query.trim().toLowerCase()));
  const bar = h`<${FilterBar} filters=${filters} value=${filter} onChange=${setFilter} search=${s.search} query=${query} onQuery=${setQuery} />`;
  return [list, bar];
}

// ───────── 양식 ─────────

function Notice({ s }) {
  const status = ['info', 'warning', 'error', 'success'].includes(s.status) ? s.status : 'info';
  return h`<${Banner} status=${status} title=${str(s.title || '안내')} description=${s.description ? str(s.description) : undefined} collapsible=${false} />`;
}

function Hero({ s }) {
  return h`<${Card} padding=${8} variant="muted">
    <${VStack} gap=${3}>
      ${s.eyebrow && h`<${Text} type="label" color="accent">${str(s.eyebrow)}<//>`}
      <${Heading} level=${2} type="display-3">${str(s.title)}<//>
      ${s.description && h`<${Text} type="large" color="secondary">${str(s.description)}<//>`}
      <${Actions} items=${s.actions} size="lg" first="primary" />
    <//>
  <//>`;
}

function Metrics({ s }) {
  return h`<${Grid} columns=${{ minWidth: 180 }} gap=${3}>
    ${arr(s.items).map((m, i) => h`<${Card} key=${i}>
      <${VStack} gap=${1}>
        <${Text} type="supporting" color="secondary">${str(m.label)}<//>
        <${Text} size="2xl" weight="bold">${str(m.value)}<//>
        ${(m.delta || m.note) && h`<${HStack} gap=${2} vAlign="center" wrap="wrap">
          ${m.delta && h`<${Badge} label=${str(m.delta)} variant=${m.trend === 'down' ? 'error' : m.trend === 'up' ? 'success' : 'neutral'} />`}
          ${m.note && h`<${Text} type="supporting" color="secondary">${str(m.note)}<//>`}
        <//>`}
      <//>
    <//>`)}
  <//>`;
}

function Catalog({ s }) {
  const [items, bar] = useFiltered(s, arr(s.items), (it) => [it.name, it.title, it.category, it.meta, ...arr(it.badges ?? it.badge), ...arr(it.tags)].map(str).join(' '));
  const [picked, setPicked] = useState({});
  const action = s.action === false ? null : str(s.action || '담기');
  return h`<${VStack} gap=${3}>
    ${bar}
    <${Grid} columns=${{ minWidth: s.compact ? 170 : 220 }} gap=${4}>
      ${items.map((it, i) => {
        const key = str(it.name || it.title) + i;
        const badges = arr(it.badges ?? it.badge);
        return h`<${Card} key=${key} padding=${0}>
          ${s.images !== false && h`<${ImageBox} src=${it.image} label=${it.name || it.title} />`}
          <${VStack} gap=${2} padding=${4}>
            ${badges.length > 0 && h`<${HStack} gap=${1} wrap="wrap">${badges.map((b) => h`<${Badge} key=${str(b)} label=${str(b)} variant=${toneOf(b) === 'neutral' ? 'info' : toneOf(b)} />`)}<//>`}
            <${Text} weight="semibold" maxLines=${2}>${str(it.name || it.title)}<//>
            ${it.meta && h`<${Text} type="supporting" color="secondary" maxLines=${2}>${str(it.meta)}<//>`}
            ${arr(it.tags).length > 0 && h`<${HStack} gap=${1} wrap="wrap">${arr(it.tags).map((t) => h`<${Token} key=${str(t)} size="sm" label=${str(t)} />`)}<//>`}
            <${HStack} gap=${2} vAlign="center">
              ${it.price != null && h`<${Text} size="lg" weight="bold">${str(it.price)}<//>`}
              ${it.originalPrice && h`<span style=${{ textDecoration: 'line-through', color: '#94a3b8', fontSize: 13 }}>${str(it.originalPrice)}</span>`}
            <//>
            ${action && h`<${Button} label=${picked[key] ? `${action} 완료` : str(it.action || action)} variant=${picked[key] ? 'secondary' : 'primary'} onClick=${() => setPicked({ ...picked, [key]: !picked[key] })} />`}
          <//>
        <//>`;
      })}
    <//>
    ${items.length === 0 && h`<${EmptyState} title="조건에 맞는 항목이 없습니다" isCompact />`}
  <//>`;
}

function DataTable({ s }) {
  const cols = arr(s.columns).map(str);
  const rowsIn = arr(s.rows).map((r) => (Array.isArray(r) ? r : cols.map((c) => (r ? r[c] : ''))));
  const [rows, bar] = useFiltered(s, rowsIn, (r) => r.map(str).join(' '));
  const statusIdx = typeof s.statusColumn === 'number' ? s.statusColumn : cols.findIndex((c) => /상태|status|단계/i.test(c));
  const rowActions = arr(s.rowActions);
  const [msg, flash] = useFlash();
  const columns = cols.map((c, ci) => ({
    key: 'c' + ci,
    header: c,
    renderCell: (item) =>
      ci === statusIdx && item.cells[ci]
        ? h`<${Badge} label=${str(item.cells[ci])} variant=${toneOf(item.cells[ci])} />`
        : ci === 0 ? h`<${Text} weight="medium">${str(item.cells[ci])}<//>` : str(item.cells[ci]),
  }));
  if (rowActions.length)
    columns.push({
      key: 'actions',
      header: '',
      align: 'end',
      // 버튼 글자가 칸에 눌려 끊기지 않게 버튼 수만큼 폭을 잡는다.
      width: pixel(rowActions.reduce((w, a) => w + 36 + str(a).length * 14, 16)),
      renderCell: (item) => h`<div style=${{ display: 'flex', gap: 4, justifyContent: 'flex-end', whiteSpace: 'nowrap' }}>${rowActions.map((a, i) => h`<span key=${i} style=${{ flex: 'none' }}><${Button} size="sm" variant="ghost" label=${str(a)} onClick=${() => flash(`${str(item.cells[0])} · '${str(a)}' 누름 (목업)`)} /></span>`)}</div>`,
    });
  const data = rows.map((cells, i) => ({ id: i, cells }));
  return h`<${VStack} gap=${3}>
    ${bar}
    <${Card} padding=${0}>
      <div style=${{ overflowX: 'auto' }}>
        <${Table} data=${data} columns=${columns} idKey="id" hasHover=${true} />
      </div>
    <//>
    <${HStack} gap=${2} hAlign="between">
      <${Text} type="supporting" color="secondary">총 ${data.length}건<//>
      ${msg && h`<${Text} type="supporting" color="secondary">${msg}<//>`}
    <//>
  <//>`;
}

function ItemList({ s }) {
  const [items, bar] = useFiltered(s, arr(s.items), (it) => [it.title, it.label, it.description, it.meta, it.badge].map(str).join(' '));
  return h`<${VStack} gap=${3}>
    ${bar}
    <${Card} padding=${2}>
      <${List} hasDividers=${true}>
        ${items.map((it, i) => h`<${ListItem}
          key=${i}
          label=${str(it.title || it.label)}
          description=${it.description ? str(it.description) : undefined}
          startContent=${it.avatar ? h`<${Avatar} name=${str(it.avatar)} size="sm" />` : undefined}
          endContent=${(it.badge || it.meta) ? h`<${HStack} gap=${2} vAlign="center">
            ${it.meta && h`<${Text} type="supporting" color="secondary">${str(it.meta)}<//>`}
            ${it.badge && h`<${Badge} label=${str(it.badge)} variant=${toneOf(it.badge)} />`}
          <//>` : undefined}
        />`)}
      <//>
    <//>
  <//>`;
}

function Detail({ s }) {
  const [opt, setOpt] = useState({});
  const [qty, setQty] = useState(1);
  const [msg, flash] = useFlash();
  const actions = arr(s.actions).length ? arr(s.actions) : [];
  return h`<${Grid} columns=${{ minWidth: 320 }} gap=${6}>
    <${ImageBox} src=${s.image} label=${s.name || s.title} ratio=${1} />
    <${VStack} gap=${4}>
      ${arr(s.badges).length > 0 && h`<${HStack} gap=${1} wrap="wrap">${arr(s.badges).map((b) => h`<${Badge} key=${str(b)} label=${str(b)} variant=${toneOf(b) === 'neutral' ? 'info' : toneOf(b)} />`)}<//>`}
      <${VStack} gap=${1}>
        <${Heading} level=${2}>${str(s.name || s.title)}<//>
        ${s.subtitle && h`<${Text} color="secondary">${str(s.subtitle)}<//>`}
      <//>
      ${s.price && h`<${HStack} gap=${2} vAlign="center">
        <${Text} size="2xl" weight="bold">${str(s.price)}<//>
        ${s.originalPrice && h`<span style=${{ textDecoration: 'line-through', color: '#94a3b8' }}>${str(s.originalPrice)}</span>`}
      <//>`}
      ${s.summary && h`<${Text}>${str(s.summary)}<//>`}
      ${arr(s.options).map((o, i) => {
        const choices = arr(o.choices).map(str);
        const label = str(o.label || '옵션');
        const value = opt[label] ?? choices[0] ?? '';
        return choices.length <= 4
          ? h`<${VStack} key=${i} gap=${1}><${Text} type="label">${label}<//><${SegmentedControl} label=${label} value=${value} onChange=${(v) => setOpt({ ...opt, [label]: v })}>${choices.map((c) => h`<${SegmentedControlItem} key=${c} value=${c} label=${c} />`)}<//><//>`
          : h`<${Selector} key=${i} label=${label} options=${choices} value=${value} onChange=${(v) => setOpt({ ...opt, [label]: v })} />`;
      })}
      ${s.quantity && h`<${HStack} gap=${2} vAlign="center">
        <${Text} type="label">수량<//>
        <${Button} size="sm" label="−" onClick=${() => setQty(Math.max(1, qty - 1))} />
        <${Text} weight="semibold">${qty}<//>
        <${Button} size="sm" label="+" onClick=${() => setQty(qty + 1)} />
      <//>`}
      ${actions.length > 0 && h`<${HStack} gap=${2} wrap="wrap">${actions.map((a, i) => {
        const b = btn(a, i === 0 ? 'primary' : 'secondary');
        return h`<${Button} key=${i} size="lg" ...${b} onClick=${() => flash(`'${b.label}' 누름 (목업)`)} />`;
      })}<//>`}
      ${msg && h`<${Text} type="supporting" color="secondary">${msg}<//>`}
      ${arr(s.specs).length > 0 && h`<${Card} variant="muted" padding=${4}>
        <${VStack} gap=${2}>
          ${arr(s.specs).map((sp, i) => h`<${HStack} key=${i} gap=${3}>
            <div style=${{ width: 110, flex: 'none' }}><${Text} type="supporting" color="secondary">${str(sp.label)}<//></div>
            <${Text}>${str(sp.value)}<//>
          <//>`)}
        <//>
      <//>`}
    <//>
  <//>`;
}

const TEXT_TYPES = ['text', 'password', 'email', 'search', 'tel', 'url'];
function Form({ s }) {
  const [vals, setVals] = useState({});
  const [sent, setSent] = useState(false);
  const set = (k, v) => setVals({ ...vals, [k]: v });
  const fields = arr(s.fields);
  const field = (f, i) => {
    const k = 'f' + i;
    const label = str(f.label || '항목');
    const description = f.description ? str(f.description) : undefined;
    const options = arr(f.options).map(str);
    switch (f.type) {
      case 'textarea':
        return h`<${TextArea} label=${label} description=${description} isRequired=${!!f.required} value=${vals[k] ?? ''} onChange=${(v) => set(k, v)} placeholder=${f.placeholder} />`;
      case 'select':
        return h`<${Selector} label=${label} options=${options} value=${vals[k] ?? null} onChange=${(v) => set(k, v)} placeholder=${str(f.placeholder || '선택하세요')} />`;
      case 'radio':
        return h`<${RadioList} label=${label} description=${description} orientation=${options.length <= 4 ? 'horizontal' : 'vertical'} value=${vals[k] ?? options[0] ?? ''} onChange=${(v) => set(k, v)}>
          ${options.map((o) => h`<${RadioListItem} key=${o} label=${o} value=${o} />`)}
        <//>`;
      case 'checkbox':
        return h`<${CheckboxInput} label=${label} description=${description} value=${!!vals[k]} onChange=${(v) => set(k, v)} />`;
      case 'switch':
        return h`<${Switch} label=${label} description=${description} value=${!!vals[k]} onChange=${(v) => set(k, v)} />`;
      case 'number':
        return h`<${NumberInput} label=${label} description=${description} isRequired=${!!f.required || undefined} value=${vals[k] ?? null} onChange=${(v) => set(k, v)} placeholder=${f.placeholder} />`;
      default:
        return h`<${TextInput} label=${label} description=${description} isRequired=${!!f.required} type=${TEXT_TYPES.includes(f.type) ? f.type : 'text'} value=${vals[k] ?? ''} onChange=${(v) => set(k, v)} placeholder=${f.placeholder || (f.type === 'date' ? 'YYYY-MM-DD' : undefined)} />`;
    }
  };
  const wide = (f) => ['textarea', 'radio'].includes(f.type) || f.wide;
  return h`<${Card} padding=${6} maxWidth=${s.columns === 2 ? undefined : 720}>
    <${VStack} gap=${4}>
      <div style=${{ display: 'grid', gridTemplateColumns: s.columns === 2 ? 'repeat(2, minmax(0, 1fr))' : '1fr', gap: 16 }} className="dodami-form">
        ${fields.map((f, i) => h`<div key=${i} style=${{ gridColumn: wide(f) ? '1 / -1' : undefined }}>${field(f, i)}</div>`)}
      </div>
      ${sent && h`<${Banner} status="success" title=${str(s.successMessage || '제출했습니다 (목업)')} collapsible=${false} />`}
      <${HStack} gap=${2} hAlign="end">
        ${s.secondary && h`<${Button} label=${str(s.secondary)} variant="ghost" onClick=${() => { setVals({}); setSent(false); }} />`}
        <${Button} label=${str(s.submit || '저장')} variant="primary" onClick=${() => setSent(true)} />
      <//>
    <//>
  <//>`;
}

function Steps({ s }) {
  const items = arr(s.items);
  const [cur, setCur] = useState(Math.min(Math.max(0, Number(s.current) || 0), Math.max(0, items.length - 1)));
  return h`<${Card} padding=${5}>
    <${Stepper} activeStep=${cur} onStepClick=${setCur} orientation=${s.orientation === 'vertical' ? 'vertical' : 'horizontal'} label=${str(s.title || '진행 단계')}>
      ${items.map((it, i) => h`<${Step} key=${i} step=${i} label=${str(it.label || it.title)} description=${it.description ? str(it.description) : undefined} />`)}
    <//>
  <//>`;
}

const DOT = { done: 'success', doing: 'accent', todo: 'neutral', risk: 'error', hold: 'warning' };
function Timeline({ s }) {
  return h`<${Card} padding=${5}>
    <${VStack} gap=${0}>
      ${arr(s.items).map((it, i, all) => h`<div key=${i} style=${{ display: 'grid', gridTemplateColumns: '112px 20px 1fr', columnGap: 12 }}>
        <div style=${{ paddingTop: 2 }}><${Text} type="supporting" color="secondary">${str(it.date || it.when)}<//></div>
        <div style=${{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          <div style=${{ paddingTop: 4 }}><${StatusDot} variant=${DOT[it.status] || 'neutral'} label=${str(it.status || '예정')} isPulsing=${it.status === 'doing'} /></div>
          ${i < all.length - 1 && h`<div style=${{ flex: 1, width: 2, background: '#e2e8f0', marginTop: 4 }} />`}
        </div>
        <div style=${{ paddingBottom: i < all.length - 1 ? 20 : 0 }}>
          <${Text} weight="semibold" display="block">${str(it.title || it.label)}<//>
          ${it.description && h`<${Text} type="supporting" color="secondary" display="block">${str(it.description)}<//>`}
        </div>
      </div>`)}
    <//>
  <//>`;
}

function Checklist({ s }) {
  const items = arr(s.items);
  const [done, setDone] = useState(() => items.map((it) => !!it.done));
  const n = done.filter(Boolean).length;
  return h`<${Card} padding=${5}>
    <${VStack} gap=${3}>
      <${ProgressBar} label=${`${n} / ${items.length} 완료`} value=${n} max=${Math.max(1, items.length)} hasValueLabel=${true} variant=${n === items.length ? 'success' : 'accent'} />
      ${items.map((it, i) => h`<${CheckboxInput}
        key=${i}
        label=${str(it.label || it.title)}
        description=${[it.owner, it.note, it.due].filter(Boolean).map(str).join(' · ') || undefined}
        value=${done[i]}
        onChange=${(v) => setDone(done.map((d, j) => (j === i ? v : d)))}
      />`)}
    <//>
  <//>`;
}

function Summary({ s }) {
  const [msg, flash] = useFlash();
  return h`<${Card} padding=${5}>
    <${VStack} gap=${3}>
      ${arr(s.items).map((it, i) => h`<${HStack} key=${i} gap=${3} hAlign="between" vAlign="center">
        <${Text} color="secondary">${str(it.label)}<//>
        <${Text} weight=${it.strong ? 'semibold' : 'normal'}>${str(it.value)}<//>
      <//>`)}
      ${s.total && h`<${Divider} />`}
      ${s.total && h`<${HStack} gap=${3} hAlign="between" vAlign="center">
        <${Text} weight="semibold">${str(s.total.label || '합계')}<//>
        <${Text} size="xl" weight="bold">${str(s.total.value ?? s.total)}<//>
      <//>`}
      ${s.action && h`<${Button} label=${str(s.action)} variant="primary" size="lg" onClick=${() => flash(`'${str(s.action)}' 누름 (목업)`)} />`}
      ${msg && h`<${Text} type="supporting" color="secondary">${msg}<//>`}
    <//>
  <//>`;
}

function Kanban({ s }) {
  const cols = arr(s.columns);
  return h`<div style=${{ display: 'grid', gridAutoFlow: 'column', gridAutoColumns: 'minmax(240px, 1fr)', gap: 16, overflowX: 'auto', paddingBottom: 4 }}>
    ${cols.map((c, i) => h`<${Card} key=${i} variant="muted" padding=${3}>
      <${VStack} gap=${2}>
        <${HStack} gap=${2} vAlign="center">
          <${Text} weight="semibold">${str(c.title)}<//>
          <${Badge} label=${String(arr(c.cards).length)} />
        <//>
        ${arr(c.cards).map((k, j) => h`<${Card} key=${j} padding=${3}>
          <${VStack} gap=${1}>
            <${Text} weight="medium">${str(k.title || k.label)}<//>
            ${k.meta && h`<${Text} type="supporting" color="secondary">${str(k.meta)}<//>`}
            ${k.badge && h`<${HStack}><${Badge} label=${str(k.badge)} variant=${toneOf(k.badge)} /><//>`}
          <//>
        <//>`)}
      <//>
    <//>`)}
  </div>`;
}

function Bars({ s }) {
  const items = arr(s.items);
  const max = Math.max(1, ...items.map((it) => Number(it.value) || 0));
  return h`<${Card} padding=${5}>
    <${VStack} gap=${3}>
      ${items.map((it, i) => h`<${ProgressBar}
        key=${i}
        label=${str(it.label)}
        value=${Number(it.value) || 0}
        max=${max}
        hasValueLabel=${true}
        formatValueLabel=${() => str(it.display ?? it.value)}
        variant=${it.tone && ['accent', 'success', 'warning', 'error', 'neutral'].includes(it.tone) ? it.tone : 'accent'}
      />`)}
    <//>
  <//>`;
}

function Prose({ s }) {
  return h`<${Card} padding=${5}>
    <${VStack} gap=${2}>
      ${arr(s.paragraphs ?? s.body).map((p, i) => h`<${Text} key=${i} display="block">${str(p)}<//>`)}
    <//>
  <//>`;
}

function Empty({ s }) {
  return h`<${Card} padding=${6}>
    <${EmptyState} title=${str(s.title || '아직 내용이 없습니다')} description=${s.description ? str(s.description) : undefined} actions=${s.action ? h`<${Button} label=${str(s.action)} variant="primary" />` : undefined} />
  <//>`;
}

function Tabs({ s }) {
  const tabs = arr(s.items);
  const [cur, setCur] = useState('0');
  const active = tabs[Number(cur)] || tabs[0];
  return h`<${VStack} gap=${4}>
    <${TabList} value=${cur} onChange=${setCur} hasDivider=${true}>
      ${tabs.map((t, i) => h`<${Tab} key=${i} value=${String(i)} label=${str(t.label || `탭 ${i + 1}`)} />`)}
    <//>
    ${active && h`<${Sections} list=${active.sections} />`}
  <//>`;
}

function Columns({ s }) {
  const cols = arr(s.columns);
  const ratio = arr(s.ratio).map(Number).filter((n) => n > 0);
  const tpl = cols.map((_, i) => `minmax(0, ${ratio[i] || 1}fr)`).join(' ');
  return h`<div className="dodami-cols" style=${{ display: 'grid', gridTemplateColumns: tpl, gap: 24, alignItems: 'start' }}>
    ${cols.map((c, i) => h`<div key=${i}><${Sections} list=${c.sections ?? c} /></div>`)}
  </div>`;
}

const TEMPLATES = {
  notice: { C: Notice, bare: true },
  hero: { C: Hero, bare: true },
  metrics: { C: Metrics },
  catalog: { C: Catalog },
  table: { C: DataTable },
  list: { C: ItemList },
  detail: { C: Detail },
  form: { C: Form },
  steps: { C: Steps },
  timeline: { C: Timeline },
  checklist: { C: Checklist },
  summary: { C: Summary },
  kanban: { C: Kanban },
  bars: { C: Bars },
  text: { C: Prose },
  empty: { C: Empty, bare: true },
  tabs: { C: Tabs },
  columns: { C: Columns, bare: true },
};

class SectionBoundary extends React.Component {
  constructor(p) { super(p); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error) { window.__dodamiFail(`'${this.props.type}' 양식: ${error && error.message ? error.message : String(error)}`); }
  render() {
    if (this.state.error) return h`<${Banner} status="warning" title=${`'${this.props.type}' 영역을 그리지 못했습니다`} description=${String(this.state.error.message || this.state.error)} collapsible=${false} />`;
    return this.props.children;
  }
}

function Section({ s }) {
  const t = TEMPLATES[s && s.type];
  if (!t) return h`<${Banner} status="warning" title=${`알 수 없는 양식: ${str(s && s.type)}`} collapsible=${false} />`;
  const body = h`<${t.C} s=${s} />`;
  return h`<${SectionBoundary} type=${s.type}>
    ${t.bare ? body : h`<${VStack} gap=${3}><${SectionHead} s=${s} />${body}<//>`}
  <//>`;
}

function Sections({ list }) {
  return h`<${VStack} gap=${6}>${arr(list).map((s, i) => h`<${Section} key=${i} s=${s} />`)}<//>`;
}

function Page({ spec }) {
  const nav = arr(spec.nav).map(str);
  const [active, setActive] = useState(spec.navActive ? str(spec.navActive) : nav[0]);
  const crumbs = arr(spec.breadcrumbs).map(str);
  const top = h`<${TopNav}
    heading=${h`<${TopNavHeading} heading=${str(spec.app || spec.title || '서비스')} />`}
    startContent=${nav.length ? nav.map((n) => h`<${TopNavItem} key=${n} label=${n} href="#" isSelected=${n === active} onClick=${(e) => { e.preventDefault(); setActive(n); }} />`) : undefined}
    endContent=${spec.user ? h`<${Avatar} name=${str(spec.user)} size="sm" />` : undefined}
  />`;
  return h`<${AppShell} topNav=${top} height="auto">
    <div className="dodami-page">
      <${VStack} gap=${6}>
        ${crumbs.length > 0 && h`<${Breadcrumbs}>${crumbs.map((c, i) => h`<${BreadcrumbItem} key=${i} isCurrent=${i === crumbs.length - 1}>${c}<//>`)}<//>`}
        ${(spec.title || spec.description || arr(spec.actions).length > 0) && h`<${HStack} gap=${4} vAlign="end" hAlign="between" wrap="wrap">
          <${VStack} gap=${1}>
            ${spec.title && h`<${Heading} level=${1}>${str(spec.title)}<//>`}
            ${spec.description && h`<${Text} color="secondary">${str(spec.description)}<//>`}
          <//>
          <${Actions} items=${spec.actions} first="primary" />
        <//>`}
        <${Sections} list=${spec.sections} />
      <//>
    </div>
  <//>`;
}

function App() {
  return h`<${Page} spec=${SPEC} />`;
}
