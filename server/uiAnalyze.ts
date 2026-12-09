// 참고 프로젝트의 현재 화면(UI/UX) 코드를 먼저 분석해 도담이·목업 생성기·에이전트에 전달한다.
// React/Vue/Next/Svelte 뿐만 아니라 Maven(Java) 멀티모듈의 templates(Thymeleaf/HTML/JSP/FTL)와 서브 프론트엔드까지 탐색한다.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import type { AnalyzedScreen, UiAnalysis } from '../shared/types';

const SKIP_DIRS = new Set([
  'node_modules', '.git', '.dodami', 'dist', 'build', 'out', '.next', '.nuxt', 'target', 'bin', 'obj',
  '.venv', 'venv', '__pycache__', '.idea', '.vscode', 'coverage', '.gradle', 'vendor', 'logs', 'tmp',
  'test', 'tests', '__tests__', 'e2e', 'playwright', 'storybook-static', 'assets', 'images', 'img', 'fonts',
]);

const UI_EXTS = new Set(['.tsx', '.jsx', '.vue', '.svelte', '.html', '.htm', '.jsp', '.ftl', '.ejs', '.hbs']);
const STYLE_EXTS = new Set(['.css', '.scss', '.sass', '.less']);
const CODE_UI_EXTS = new Set(['.ts', '.js']);

const UI_AGENDA_RE = /ui|ux|화면|디자인|레이아웃|페이지|프론트|고도화|목업|인터페이스|사용성|흐름|대시보드|폼|입력|목록|상세|모달|탭|버튼|컴포넌트|메뉴|view|page|screen/i;

/** 한국어 회의 목표/안건 키워드 → 실제 코드/파일명에 자주 쓰이는 한·영 동의어 확장 */
const SYNONYMS: [RegExp, string[]][] = [
  [/추천|레코멘드/, ['추천', 'recommend', 'recomend', 'rec', 'suggest', 'ai']],
  [/설계|디자인|도면/, ['설계', 'design', 'smart', 'pbv', 'config', 'builder']],
  [/단계|스텝|위자드/, ['단계', 'step', 'wizard', 'stage', 'flow']],
  [/변수|파라미터|가중치|조건|필터|옵션/, ['변수', 'param', 'var', 'weight', 'filter', 'option', 'input', 'form', 'metric', 'score']],
  [/성능|지표|평가|비교/, ['성능', 'metric', 'eval', 'perf', 'compare', 'score', 'chart']],
  [/부품|카탈로그|상품|쇼핑/, ['부품', 'part', 'catalog', 'product', 'item', 'shop', 'mall']],
  [/주문|결제|장바구니|배송/, ['주문', 'order', 'cart', 'checkout', 'pay', 'delivery', 'shipping']],
  [/반품|교환|클레임|고객/, ['반품', 'return', 'refund', 'claim', 'cs', 'support']],
  [/회원|가입|로그인|계정|인증/, ['회원', '가입', 'auth', 'login', 'signup', 'register', 'user', 'member']],
  [/관리|어드민|설정/, ['관리', 'admin', 'manage', 'setting', 'config']],
  [/대시보드|현황|통계|리포트/, ['대시보드', 'dashboard', 'status', 'overview', 'report', 'stat']],
  [/검색|목록|조회|리스트/, ['검색', 'search', 'list', 'table', 'grid', 'index']],
  [/상세|보기|뷰/, ['상세', 'detail', 'view', 'info', 'modal']],
  [/일정|여행|루트|예약/, ['일정', 'travel', 'trip', 'route', 'schedule', 'plan', 'booking', 'reserve']],
];

const STOP_KW = new Set(['고도화', '개선', '기능', '서비스', '관련', '방향', '확정', '검토', '정리', '변경', '사항', '및', '등']);

export function isUiUxTopic(goal: string, agenda: string[]): boolean {
  return UI_AGENDA_RE.test(`${goal} ${agenda.join(' ')}`);
}

export function extractUiKeywords(goal: string, agenda: string[]): string[] {
  const combined = `${goal} ${agenda.join(' ')}`;
  const kw = new Set<string>();

  for (const [re, words] of SYNONYMS) {
    if (re.test(combined)) {
      for (const w of words) kw.add(w.toLowerCase());
    }
  }

  const tokens = combined
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_/-]/gu, ' ')
    .split(/[\s/]+/)
    .filter((w) => w.length >= 2 && !STOP_KW.has(w));
  for (const t of tokens) {
    kw.add(t);
    // "AI추천서비스"처럼 붙어 쓴 한글 복합어에서도 핵심 2~3글자 조각 추출
    if (/^[a-z]+[가-힣]+$/.test(t)) {
      const m = t.match(/^([a-z]+)([가-힣]+)$/);
      if (m) {
        if (m[1].length >= 2) kw.add(m[1]);
        if (m[2].length >= 2) kw.add(m[2]);
      }
    }
  }
  return [...kw].slice(0, 24);
}

function toPosix(rel: string) {
  return rel.split(sep).join('/');
}

function safeRead(file: string, maxBytes = 64_000): string {
  try {
    const st = statSync(file);
    if (!st.isFile() || st.size > 400_000) return '';
    return readFileSync(file, 'utf8').slice(0, maxBytes);
  } catch {
    return '';
  }
}

interface ScannedFiles {
  uiFiles: { abs: string; rel: string; ext: string }[];
  styleFiles: { abs: string; rel: string }[];
  routeFiles: { abs: string; rel: string }[];
  pkgFiles: string[];
}

function scanProjectUi(root: string): ScannedFiles {
  const uiFiles: ScannedFiles['uiFiles'] = [];
  const styleFiles: ScannedFiles['styleFiles'] = [];
  const routeFiles: ScannedFiles['routeFiles'] = [];
  const pkgFiles: string[] = [];

  let visited = 0;
  const MAX_VISITED = 9000;
  const MAX_DEPTH = 8;

  const walk = (dir: string, depth: number) => {
    if (depth > MAX_DEPTH || visited >= MAX_VISITED) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const d of entries) {
      if (visited >= MAX_VISITED) return;
      if (d.name.startsWith('.') || SKIP_DIRS.has(d.name)) continue;
      visited++;
      const abs = join(dir, d.name);
      if (d.isDirectory()) {
        walk(abs, depth + 1);
        continue;
      }
      const lower = d.name.toLowerCase();
      const rel = toPosix(relative(root, abs));
      const ext = extname(lower);

      if (lower === 'package.json' && depth <= 3) {
        pkgFiles.push(abs);
        continue;
      }
      if (/^tailwind\.config\.|^(theme|tokens|variables|global|globals|styles|app|index)\.(css|scss|ts|js)$/.test(lower) && depth <= 5) {
        styleFiles.push({ abs, rel });
      } else if (STYLE_EXTS.has(ext) && /style|theme|token|var|layout|main|common|recommend|design/.test(rel.toLowerCase())) {
        styleFiles.push({ abs, rel });
      }

      if (/(^|\/)(router|routes|navigation|menu|sidebar|navbar|header|layout|app)\.(tsx|jsx|ts|js|vue|svelte|html|jsp)$/.test(rel.toLowerCase())) {
        routeFiles.push({ abs, rel });
      }

      if (UI_EXTS.has(ext)) {
        // 정적 산출물·미니파이 파일·테스트 제외
        if (/\.min\.|\.spec\.|\.test\.|mockup-\d+\.html|preview\d*\.html/.test(lower)) continue;
        uiFiles.push({ abs, rel, ext });
      } else if (
        CODE_UI_EXTS.has(ext) &&
        /\/(pages|views|screens|templates|components|features|static\/js|js|ui)\//i.test('/' + rel) &&
        !/\.min\.|\.spec\.|\.test\.|\.d\.ts$/.test(lower)
      ) {
        uiFiles.push({ abs, rel, ext });
      }
    }
  };

  walk(root, 0);
  return { uiFiles, styleFiles, routeFiles, pkgFiles };
}

function detectUiStack(scanned: ScannedFiles): string[] {
  const stack = new Set<string>();
  for (const pkgPath of scanned.pkgFiles.slice(0, 8)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
      const deps = { ...pkg.dependencies, ...pkg.devDependencies };
      const map: [string, string][] = [
        ['react', 'React'], ['next', 'Next.js'], ['vue', 'Vue'], ['nuxt', 'Nuxt'], ['svelte', 'Svelte'],
        ['tailwindcss', 'Tailwind CSS'], ['@astryxdesign/core', 'Astryx'], ['@mui/material', 'MUI'],
        ['antd', 'Ant Design'], ['bootstrap', 'Bootstrap'], ['echarts', 'ECharts'], ['recharts', 'Recharts'],
        ['@xyflow/react', 'React Flow'], ['three', 'Three.js'], ['vite', 'Vite'],
      ];
      for (const [k, v] of map) if (deps?.[k]) stack.add(v);
    } catch {}
  }
  const exts = new Set(scanned.uiFiles.map((f) => f.ext));
  if (exts.has('.jsp')) stack.add('JSP');
  if (exts.has('.ftl')) stack.add('FreeMarker');
  if (exts.has('.vue')) stack.add('Vue');
  if (exts.has('.tsx') || exts.has('.jsx')) stack.add('React(TSX/JSX)');
  if (exts.has('.html')) {
    // 실제 앱 templates 경로의 HTML을 우선 검사해 Thymeleaf 사용 여부를 감지한다.
    const tplHtmls = [
      ...scanned.uiFiles.filter((x) => x.ext === '.html' && /\/templates\//i.test('/' + x.rel)),
      ...scanned.uiFiles.filter((x) => x.ext === '.html' && !/\/templates\//i.test('/' + x.rel)),
    ];
    for (const f of tplHtmls.slice(0, 16)) {
      const head = safeRead(f.abs, 2500);
      if (/xmlns:th=|th:text=|th:each=|th:fragment=/.test(head)) {
        stack.add('Thymeleaf');
        break;
      }
    }
  }
  return [...stack];
}

function extractStyleTokens(styleFiles: ScannedFiles['styleFiles']): string[] {
  const tokens = new Set<string>();
  const picked = styleFiles
    .sort((a, b) => a.rel.length - b.rel.length)
    .slice(0, 8);
  for (const f of picked) {
    const content = safeRead(f.abs, 16_000);
    if (!content) continue;
    for (const m of content.matchAll(/(--(?:color|bg|surface|primary|accent|brand|font|radius|spacing)[a-zA-Z0-9_-]*)\s*:\s*([^;{}\n]{2,40})/g)) {
      tokens.add(`${m[1]}: ${m[2].trim()}`);
      if (tokens.size >= 16) break;
    }
    const font = content.match(/font-family\s*:\s*([^;{}\n]{3,60})/);
    if (font) tokens.add(`font-family: ${font[1].trim()}`);
    if (tokens.size >= 18) break;
  }
  return [...tokens].slice(0, 18);
}

function extractRoutes(routeFiles: ScannedFiles['routeFiles'], uiFiles: ScannedFiles['uiFiles']): string[] {
  const routes = new Set<string>();
  for (const f of routeFiles.slice(0, 10)) {
    const content = safeRead(f.abs, 24_000);
    if (!content) continue;
    for (const m of content.matchAll(/(?:path|to|href)\s*[:=]\s*['"`](\/[a-zA-Z0-9/_:-]{1,60})['"`]/g)) {
      if (!/^\/(api|static|assets|img|css|js|favicon)\b/.test(m[1])) routes.add(m[1]);
      if (routes.size >= 24) break;
    }
  }
  if (routes.size < 6) {
    for (const f of uiFiles) {
      if (/\/(pages|views|screens|templates)\//i.test('/' + f.rel)) {
        routes.add(f.rel);
        if (routes.size >= 16) break;
      }
    }
  }
  return [...routes].slice(0, 20);
}

function uniqueClean(items: string[], limit: number) {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of items) {
    const t = raw.replace(/\s+/g, ' ').trim();
    if (!t || t.length < 2 || t.length > 50 || seen.has(t)) continue;
    if (/^[{}()[\]<>.,:;/\\0-9$]+$/.test(t)) continue;
    // JS 문자열 이어붙이기(' + fn() + ')나 템플릿 보간(${...}) 조각 제외
    if (/['"`]\s*\+|\+\s*['"`]|\$\{|esc\(|function\s*\(/.test(t)) continue;
    seen.add(t);
    out.push(t);
    if (out.length >= limit) break;
  }
  return out;
}

function summarizeScreenFile(rel: string, content: string, score: number): AnalyzedScreen {
  const headings: string[] = [];
  const controls: string[] = [];
  const apis: string[] = [];

  // 제목·헤딩·탭·카드 타이틀 추출
  for (const m of content.matchAll(/<(?:h[1-4]|title|Heading)[^>]*>([^<{]{2,60})<\//gi)) headings.push(m[1]);
  for (const m of content.matchAll(/(?:title|heading|label)\s*[:=]\s*['"`]([가-힣a-zA-Z0-9\s·/()_-]{2,40})['"`]/g)) {
    if (/[가-힣]/.test(m[1])) headings.push(m[1]);
  }

  // 입력 필드·변수·상태·버튼 추출
  for (const m of content.matchAll(/<(?:button|Button)[^>]*?(?:label=['"]([^'"]{2,30})['"]|>([^<{]{2,30})<\/)/gi)) {
    controls.push(`버튼:${m[1] || m[2]}`);
  }
  for (const m of content.matchAll(/<(?:input|select|textarea|TextInput|Selector|NumberInput)[^>]*?(?:name|id|placeholder|label)=['"]([^'"]{2,35})['"]/gi)) {
    controls.push(`입력:${m[1]}`);
  }
  for (const m of content.matchAll(/const\s*\[\s*([a-zA-Z0-9_]{2,28})\s*,\s*set[A-Z]/g)) {
    controls.push(`상태:${m[1]}`);
  }
  for (const m of content.matchAll(/v-model(?:\.\w+)?=['"]([^'"]{2,30})['"]/g)) {
    controls.push(`변수:${m[1]}`);
  }

  // API 엔드포인트 추출
  for (const m of content.matchAll(/['"`](\/api\/[a-zA-Z0-9/_${}-]{2,70})['"`]/g)) {
    apis.push(m[1]);
  }

  // 실제 구조가 보이도록 import/주석/빈줄을 걷어내고 마크업·핵심 코드 발췌
  const lines = content
    .split('\n')
    .filter((l) => {
      const t = l.trim();
      if (!t || t.startsWith('import ') || t.startsWith('//') || t.startsWith('/*') || t.startsWith('*')) return false;
      return true;
    });
  // JSX return 또는 <body / <template / <main / <section 시작 지점이 있으면 거기부터 우선 발췌
  const markupIdx = lines.findIndex((l) => /return\s*\(|<template|<body|<main|<section|<form|<div\s+class/i.test(l));
  const slice = markupIdx >= 0 ? lines.slice(Math.max(0, markupIdx - 2), markupIdx + 48) : lines.slice(0, 48);
  const excerpt = slice.join('\n').slice(0, 1200).trim();

  return {
    path: rel,
    kind: /route|router|nav|menu|layout/i.test(rel) ? 'route' : 'screen',
    score,
    headings: uniqueClean(headings, 10),
    controls: uniqueClean(controls, 14),
    apis: uniqueClean(apis, 8),
    excerpt,
  };
}

const DOC_OR_TEMP_RE = /(^|\/)(docs|doc|share|shares|preview|previews|archive|backup|old|samples?|examples?|playground)\b|해야할일|todo/i;
const LIVE_APP_RE = /(^|\/)(src\/main\/resources\/templates|src\/main\/resources\/static|src\/pages|src\/views|src\/screens|src\/components|src\/features|src\/app|pages|views|templates)\//i;

function scoreScreen(rel: string, content: string, keywords: string[]): number {
  const relLower = rel.toLowerCase();
  const contentLower = content.slice(0, 6000).toLowerCase();
  let score = 0;

  for (const kw of keywords) {
    if (relLower.includes(kw)) score += kw.length >= 4 ? 12 : 8;
    if (contentLower.includes(kw)) score += kw.length >= 3 ? 4 : 2;
  }

  // 실제 앱 운영 소스 경로를 문서·시안·플레이그라운드 HTML보다 크게 우선한다.
  if (LIVE_APP_RE.test(relLower)) score += 16;
  else if (/(^|\/)src\//.test(relLower)) score += 8;
  if (DOC_OR_TEMP_RE.test(relLower)) score -= 18;

  if (/page|screen|view|chat|dashboard|wizard|step|recommend|recomend|design|result|compare/i.test(relLower)) score += 3;
  if (/component|modal|dialog|panel|card|form|table/i.test(relLower)) score += 1.5;
  // 너무 작거나 순수 유틸 파일은 감점
  if (content.length < 180) score -= 5;
  if (/<(div|section|main|form|table|h1|h2|button|input|Card|Layout|VStack|HStack)/i.test(content)) score += 3;

  return score;
}

/**
 * 프로젝트의 현재 UI/UX 화면을 분석한다.
 * - selectedPaths가 주어지면 해당 화면 파일들을 우선 포함해 분석한다.
 * - 주어지지 않으면 goal·agenda 키워드로 관련 화면 상위 6개를 자동 선정한다.
 */
export function analyzeProjectUi(
  root: string,
  opts: { goal?: string; agenda?: string[]; selectedPaths?: string[]; maxScreens?: number } = {},
): UiAnalysis & { promptText: string } {
  const goal = opts.goal ?? '';
  const agenda = opts.agenda ?? [];
  const isUiAgenda = isUiUxTopic(goal, agenda);
  const keywords = extractUiKeywords(goal, agenda);
  const scanned = scanProjectUi(root);
  const uiStack = detectUiStack(scanned);
  const styleTokens = extractStyleTokens(scanned.styleFiles);
  const routes = extractRoutes(scanned.routeFiles, scanned.uiFiles);
  const maxScreens = opts.maxScreens ?? 6;

  // 1차 필터: 경로 점수 기준 상위 80개만 본문을 읽어 빠르게 2차 점수 계산
  const preScored = scanned.uiFiles.map((f) => {
    const relLower = f.rel.toLowerCase();
    let s = 0;
    for (const kw of keywords) {
      if (relLower.includes(kw)) s += kw.length >= 4 ? 12 : 8;
    }
    if (LIVE_APP_RE.test(relLower)) s += 14;
    else if (/(^|\/)src\//.test(relLower)) s += 6;
    if (DOC_OR_TEMP_RE.test(relLower)) s -= 16;
    if (/index\.|main\.|app\.|home\./i.test(relLower)) s += 1;
    if (UI_EXTS.has(f.ext)) s += 2;
    return { ...f, pre: s };
  });
  preScored.sort((a, b) => b.pre - a.pre || a.rel.length - b.rel.length);

  const selectedSet = new Set((opts.selectedPaths ?? []).map((p) => p.replace(/\\/g, '/')));
  const pool = [
    ...preScored.filter((f) => selectedSet.has(f.rel)),
    ...preScored.filter((f) => !selectedSet.has(f.rel)).slice(0, 80),
  ];

  const ranked: { file: (typeof pool)[number]; content: string; score: number }[] = [];
  for (const f of pool) {
    const content = safeRead(f.abs, 28_000);
    if (!content) continue;
    const score = (selectedSet.has(f.rel) ? 1000 : 0) + scoreScreen(f.rel, content, keywords);
    if (score > 0 || selectedSet.has(f.rel)) {
      ranked.push({ file: f, content, score });
    }
  }
  ranked.sort((a, b) => b.score - a.score || a.file.rel.length - b.file.rel.length);

  const rawPicked = selectedSet.size > 0 ? ranked.filter((r) => selectedSet.has(r.file.rel)) : ranked;
  const screens: AnalyzedScreen[] = [];
  const seenHeadingSig = new Set<string>();
  for (const r of rawPicked) {
    if (screens.length >= maxScreens) break;
    const sum = summarizeScreenFile(r.file.rel, r.content, Math.round(r.score));
    const sig = sum.headings.slice(0, 3).join('|');
    // 동일한 복사본/공유 시안 중복 제거 (사용자가 직접 선택한 경우는 유지)
    if (!selectedSet.has(r.file.rel) && sig && seenHeadingSig.has(sig)) continue;
    if (sig) seenHeadingSig.add(sig);
    screens.push(sum);
  }

  // AI 프롬프트에 주입할 [현재 화면(UI/UX) 분석] 텍스트 생성
  const promptParts: string[] = [];
  if (uiStack.length) promptParts.push(`프론트엔드/UI 스택: ${uiStack.join(', ')}`);
  if (routes.length) promptParts.push(`주요 라우트·화면 경로: ${routes.slice(0, 14).join(', ')}`);
  if (styleTokens.length) promptParts.push(`현재 디자인 토큰/스타일:\n  ${styleTokens.slice(0, 12).join('\n  ')}`);
  if (screens.length) {
    promptParts.push(
      `[관련 현재 화면 코드 분석 (${screens.length}개 / 전체 UI 파일 ${scanned.uiFiles.length}개)]\n` +
        screens
          .map((s) => {
            const meta = [
              `### ${s.path}`,
              s.headings.length ? `- 화면 제목·라벨: ${s.headings.join(', ')}` : '',
              s.controls.length ? `- 입력·변수·버튼: ${s.controls.join(', ')}` : '',
              s.apis.length ? `- 호출 API: ${s.apis.join(', ')}` : '',
              s.excerpt ? `- 현재 화면 구조 발췌:\n${s.excerpt}` : '',
            ]
              .filter(Boolean)
              .join('\n');
            return meta;
          })
          .join('\n\n'),
    );
  } else if (scanned.uiFiles.length > 0) {
    promptParts.push(
      `발견된 UI 파일 예시 (${scanned.uiFiles.length}개 중 일부): ${scanned.uiFiles
        .slice(0, 12)
        .map((f) => f.rel)
        .join(', ')}`,
    );
  }

  const promptText = promptParts.length
    ? `[현재 화면(UI/UX) 사전 분석]\n${promptParts.join('\n\n')}`.slice(0, 7500)
    : '';

  return {
    isUiAgenda,
    keywords,
    uiStack,
    styleTokens,
    routes,
    screens,
    totalUiFiles: scanned.uiFiles.length,
    promptText,
  };
}
