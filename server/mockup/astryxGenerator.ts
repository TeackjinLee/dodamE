// Astryx(메타의 오픈소스 디자인 시스템, https://github.com/meta/astryx) 컴포넌트로 목업을 만든다.
// Claude 는 화면 코드(App 함수)만 쓰고, CDN 로딩·테마·오류 표시는 서버가 고정된 틀로 감싼다.
// 컴포넌트 props 참조는 공식 CLI 로 뽑은 astryx-reference.md 를 시스템 프롬프트에 넣는다
// (버전을 올릴 때는 scripts/build-astryx-ref.mjs 를 다시 돌린다).

import { readFileSync } from 'node:fs';
import type { MockupRequest } from '../../shared/types';
import { AiError, ClaudeSession } from '../claudeSession';
import { mockupMessage, mockupProjectPrefix } from '../prompts';
import type { MockupGenerator } from './index';

const here = (f: string) => new URL(f, import.meta.url);
const REFERENCE = readFileSync(here('./astryx-reference.md'), 'utf8');
const COMPONENTS: { version: string; names: string[] } = JSON.parse(readFileSync(here('./astryx-components.json'), 'utf8'));
const V = COMPONENTS.version;
const LUCIDE = '1.89.0';
/** 틀이 미리 import 해 두는 이름: 코드에서 다시 import 하면 안 된다. */
const PROVIDED = ['React', 'h', 'createRoot', 'Theme', 'neutralTheme'];
const KNOWN = new Set([...COMPONENTS.names, 'Theme', 'defineTheme', 'useTheme', 'registerIcons']);

const SYSTEM_PROMPT = `너는 웹 UI 목업 디자이너 "도담이"다. 회의에서 나온 요구를 듣고, 메타의 디자인 시스템 Astryx ${V} 컴포넌트로 바로 볼 수 있는 화면 목업을 만든다.

## 출력 형식
\`\`\`js 코드블록 하나만 출력한다. 설명 문장은 쓰지 않는다. 코드는 ES 모듈이고 다음 모양을 지킨다.

\`\`\`js
import { AppShell, TopNav, TopNavHeading, Card, Stack, Heading, Text, Button } from '@astryxdesign/core';
import { Heart } from 'lucide-react'; // 필요할 때만

const PRODUCTS = [ /* 그럴듯한 한국어 더미 데이터 */ ];

function App() {
  const [tab, setTab] = React.useState('all');
  return h\`
    <\${AppShell} topNav=\${h\`<\${TopNav} heading=\${h\`<\${TopNavHeading} heading="멍멍마켓" />\`} />\`}>
      <\${Stack} gap=\${4} padding=\${6}>
        <\${Heading} level=\${1}>제목</\${Heading}>
        <\${Button} variant="primary" label="구매하기" onClick=\${() => setTab('cart')} />
      </\${Stack}>
    </\${AppShell}>
  \`;
}
\`\`\`

## 틀이 이미 해 둔 것 (다시 하지 말 것)
- React, h(htm 으로 바인딩한 JSX 대용 태그 함수), createRoot, Theme, neutralTheme 가 이미 있다. 이것들을 import 하거나 다시 선언하지 않는다.
- App 을 Theme 으로 감싸 화면에 붙이는 일, 글꼴·CSS 로딩, 오류 표시는 틀이 한다. createRoot 를 직접 부르지 않는다.
- 반드시 이름이 App 인 함수 컴포넌트를 하나 정의한다(export 하지 않는다).

## 규칙
- JSX 는 쓸 수 없다. 반드시 h\`...\` 태그 템플릿을 쓴다: 컴포넌트는 <\${Name} prop=\${값}>…</\${Name}>, 문자열 prop 은 prop="값", 숫자·불리언·객체·함수는 prop=\${…}. 닫는 태그는 </\${Name}> 또는 <//>.
- 컴포넌트는 '@astryxdesign/core' 에서 이름으로만 import 한다. 아래 참조에 있는 컴포넌트와 props 만 쓴다. 참조에 없는 prop 을 지어내지 않는다.
- Button·IconButton·TopNavItem 처럼 label 이 필수인 컴포넌트는 label 을 꼭 준다.
- 레이아웃은 Stack/HStack/VStack/Grid 와 gap·padding props 로 잡는다. 꼭 필요할 때만 style=\${{...}} 를 쓴다. Tailwind 는 없다.
- 문구는 한국어, 실제 서비스처럼 그럴듯한 더미 데이터를 넣는다. 데스크톱 1280px 기준.
- 이미지가 필요한 작업에는 회의에서 직접 제공한 이미지와 실제로 식별할 수 있는 상품 정보만 사용한다. 사진이 없으면 읽기 쉬운 목록·표를 먼저 쓴다. 장식용 그라데이션과 이모지 타일은 만들지 않는다.
- 주요 작업 하나가 먼저 읽히게 제목, 버튼, 본문에 위계를 준다. 같은 종류의 목록은 반복되는 카드보다 정돈된 표나 행으로 정리한다.
- 아이콘은 내장 아이콘 이름(icon="search") 을 먼저 쓰고, 없으면 'lucide-react' 에서 import 한다.
- 탭 전환, 모달 열기, 선택 같은 간단한 상호작용은 React.useState 로 실제로 동작하게 만든다.
- 회의에서 말한 요구를 빠짐없이 화면에 반영하고, 말하지 않은 부분은 일반적인 좋은 패턴으로 채운다.
- 수정 요청이 오면 직전 코드를 바탕으로 고친 전체 코드를 다시 출력한다.

${REFERENCE}`;

/** Claude 가 쓴 App 코드를 CDN·테마·오류 표시가 들어 있는 완전한 HTML 로 감싼다. */
export function wrapAstryx(code: string, title: string) {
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
    try { parent.postMessage({ type: 'dodami-mockup-error', message: String(msg).slice(0, 500) }, '*'); } catch (e) {}
  };
  window.addEventListener('error', function (e) { window.__dodamiFail(e.message || '스크립트 오류'); });
  window.addEventListener('unhandledrejection', function (e) { window.__dodamiFail((e.reason && e.reason.message) || String(e.reason)); });
</script>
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
</body>
</html>`;
}

/** 응답에서 코드를 꺼내고, 틀과 부딪히거나 Astryx 에 없는 이름을 쓰는지 검사한다. */
export function extractAstryxCode(text: string): { code: string; problems: string[] } {
  const fence = text.match(/```(?:js|javascript|jsx)?\s*\n([\s\S]*?)```/);
  const code = (fence ? fence[1] : text).trim();
  const problems: string[] = [];
  if (!/function\s+App\s*\(|const\s+App\s*=/.test(code)) problems.push('App 함수 컴포넌트가 없습니다.');
  if (/createRoot\s*\(/.test(code)) problems.push('createRoot 를 직접 부르지 마세요. 틀이 App 을 붙입니다.');
  if (!/h`/.test(code)) problems.push('JSX 대신 h`...` 태그 템플릿을 써야 합니다.');
  for (const m of code.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g)) {
    const names = m[1].split(',').map((s) => s.trim().split(/\s+as\s+/)[0]).filter(Boolean);
    const from = m[2];
    for (const n of names) if (PROVIDED.includes(n)) problems.push(`${n} 은(는) 틀이 이미 준비했으니 import 하지 마세요.`);
    if (from === '@astryxdesign/core') {
      const bad = names.filter((n) => !KNOWN.has(n) && !PROVIDED.includes(n));
      if (bad.length) problems.push(`'@astryxdesign/core' 에 없는 이름: ${bad.join(', ')}. 참조에 있는 컴포넌트로 바꾸세요.`);
    } else if (!['lucide-react'].includes(from)) problems.push(`'${from}' 은(는) 쓸 수 없습니다. '@astryxdesign/core' 와 'lucide-react' 만 import 하세요.`);
  }
  for (const m of code.matchAll(/import\s+(?:\*\s+as\s+)?(\w+)\s+from\s*['"]([^'"]+)['"]/g)) {
    if (PROVIDED.includes(m[1])) problems.push(`${m[1]} 은(는) 틀이 이미 준비했으니 import 하지 마세요.`);
    else problems.push(`'${m[2]}' 기본 import 는 쓸 수 없습니다.`);
  }
  return { code, problems: [...new Set(problems)] };
}

export class AstryxMockupGenerator implements MockupGenerator {
  readonly name = 'astryx';
  private session: ClaudeSession;

  private sentProject = false;

  constructor(model: string, private projectBrief?: string) {
    this.session = new ClaudeSession({ label: 'mockup-astryx', model, systemPrompt: SYSTEM_PROMPT, turnTimeoutMs: 300_000 });
  }

  async generate(req: MockupRequest, onProgress: (chars: number) => void) {
    let chars = 0;
    const count = (d: string) => {
      chars += d.length;
      onProgress(chars);
    };
    let { code, problems } = extractAstryxCode(await this.session.ask(this.withProject(mockupMessage(req)), count));
    // 틀과 부딪히거나 없는 컴포넌트를 쓰면 한 번 고쳐 달라고 한다.
    if (problems.length) {
      console.log('[mockup-astryx] 고쳐 달라고 요청:', problems.join(' / '));
      ({ code, problems } = extractAstryxCode(
        await this.session.ask(`[코드 검사 실패]\n${problems.map((p) => '- ' + p).join('\n')}\n\n규칙에 맞게 고친 전체 코드를 다시 출력하세요.`, count),
      ));
      if (problems.some((p) => p.includes('App 함수'))) throw new AiError(`목업 코드를 만들지 못했습니다: ${problems.join(' / ')}`, 'other');
    }
    return wrapAstryx(code, req.topic || '도담이 목업');
  }

  private withProject(msg: string) {
    if (this.sentProject || !this.projectBrief) return msg;
    this.sentProject = true;
    return mockupProjectPrefix(this.projectBrief) + msg;
  }

  dispose() {
    this.session.close();
  }
}
