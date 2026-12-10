// Astryx(메타의 오픈소스 디자인 시스템, https://github.com/meta/astryx) 목업 HTML 틀.
// 서버(목업 생성기)와 화면(양식 시연)이 같이 쓴다. Node 전용 API 를 쓰지 않는다.
// 버전을 올릴 때: 여기 ASTRYX_VERSION 과 scripts/build-astryx-ref.mjs 의 VERSION 을 같이 바꾼다.

export const ASTRYX_VERSION = '0.7.21';
const LUCIDE = '1.89.0';

/** 양식 목업이 화면 데이터(JSON)를 HTML 안에 넣어 두는 자리. 수정 요청 때 다시 꺼내 쓴다. */
export const MOCKUP_SPEC_ID = 'dodami-mockup-spec';

export interface WrapOptions {
  /** <head> 끝에 더 넣을 내용 (스타일 등) */
  head?: string;
  /** <body> 끝에 더 넣을 내용 (화면 데이터 JSON 등) */
  body?: string;
  /** true 면 실행 오류를 부모 창(도담이)에 알리지 않는다. 시연 화면용. */
  silent?: boolean;
}

/** App 함수 컴포넌트를 정의한 코드를 CDN·테마·오류 표시가 들어 있는 완전한 HTML 로 감싼다. */
export function wrapAstryx(code: string, title: string, opts: WrapOptions = {}) {
  const V = ASTRYX_VERSION;
  const imports = {
    react: 'https://esm.sh/react@19.2.0',
    'react/jsx-runtime': 'https://esm.sh/react@19.2.0/jsx-runtime',
    'react-dom': 'https://esm.sh/react-dom@19.2.0',
    'react-dom/client': 'https://esm.sh/react-dom@19.2.0/client',
    htm: 'https://esm.sh/htm@3.1.1',
    '@astryxdesign/core': `https://esm.sh/@astryxdesign/core@${V}?external=react,react-dom`,
    '@astryxdesign/theme-neutral': `https://esm.sh/@astryxdesign/theme-neutral@${V}?external=react,react-dom`,
    'lucide-react': `https://esm.sh/lucide-react@${LUCIDE}?external=react`,
  };
  return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title.replace(/</g, '&lt;')}</title>
<!-- 도담이 목업 · Astryx ${V} (https://github.com/meta/astryx) -->
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Figtree:wght@400;500;600;700&display=swap" />
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css" />
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@astryxdesign/core@${V}/src/reset.css" />
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@astryxdesign/core@${V}/dist/astryx.css" />
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@astryxdesign/theme-neutral@${V}/dist/theme.css" />
<script type="importmap">${JSON.stringify({ imports })}</script>
<style>
  body { font-family: var(--font-family-body), 'Pretendard Variable', Pretendard, system-ui, sans-serif; margin: 0; }
  #root:empty::after { content: '목업을 불러오는 중…'; display: block; padding: 2rem; color: #64748b; }
  .dodami-error { margin: 24px; padding: 16px; border: 1px solid #fecaca; background: #fef2f2; color: #991b1b; border-radius: 10px; font: 14px/1.5 system-ui, sans-serif; white-space: pre-wrap; }
</style>
<script>
  // 목업 코드가 실행 중에 실패하면 화면에 보이고, 도담이(부모 창)에게도 알린다.
  window.__dodamiFail = function (msg) {
    var root = document.getElementById('root');
    if (root && !root.querySelector('.dodami-error')) {
      var d = document.createElement('div');
      d.className = 'dodami-error';
      d.textContent = '목업 실행 오류: ' + msg;
      root.prepend(d);
    }
    ${opts.silent ? '' : "try { parent.postMessage({ type: 'dodami-mockup-error', message: String(msg).slice(0, 500) }, '*'); } catch (e) {}"}
  };
  window.addEventListener('error', function (e) { window.__dodamiFail(e.message || '스크립트 오류'); });
  window.addEventListener('unhandledrejection', function (e) { window.__dodamiFail((e.reason && e.reason.message) || String(e.reason)); });
</script>
${opts.head ?? ''}
</head>
<body>
<div id="root"></div>
<script type="module">
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import htm from 'htm';
import { Theme } from '@astryxdesign/core';
import { neutralTheme } from '@astryxdesign/theme-neutral';
const h = htm.bind(React.createElement);

${code.replace(/<\/script/gi, '<\\/script')}

class DodamiBoundary extends React.Component {
  constructor(p) { super(p); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error) { window.__dodamiFail(error && error.message ? error.message : String(error)); }
  render() { return this.state.error ? null : this.props.children; }
}
createRoot(document.getElementById('root')).render(
  React.createElement(Theme, { theme: neutralTheme, mode: 'light' }, React.createElement(DodamiBoundary, null, React.createElement(App)))
);
</script>
${opts.body ?? ''}
</body>
</html>`;
}

/** 목업 HTML 에 들어 있는 화면 데이터(JSON)를 꺼낸다. 양식 목업이 아니면 undefined. */
export function readMockupSpec(html: string): unknown {
  const start = html.indexOf(`<script id="${MOCKUP_SPEC_ID}"`);
  if (start < 0) return undefined;
  const open = html.indexOf('>', start);
  const end = html.indexOf('</script>', open);
  if (open < 0 || end < 0) return undefined;
  try {
    return JSON.parse(html.slice(open + 1, end));
  } catch {
    return undefined;
  }
}

/** HTML/JS 안에 그대로 넣어도 안전한 JSON 문자열 (</script> 로 끊기지 않게) */
export function safeJson(value: unknown) {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}
