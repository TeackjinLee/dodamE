// Astryx 공식 CLI 로 목업에 자주 쓰는 컴포넌트의 props 를 뽑아 짧은 참조 문서를 만든다.
// 목업 생성기는 이 문서를 시스템 프롬프트에 넣어, AI 가 없는 props 를 지어내지 않게 한다.
// Astryx 버전을 올릴 때: 아래 VERSION 과 shared/astryxHtml.ts 의 ASTRYX_VERSION(목업 CDN 버전)을 같이 바꾸고  node scripts/build-astryx-ref.mjs
import { exec } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { promisify } from 'node:util';

const run = promisify(exec);
const VERSION = '0.7.21';
const OUT = new URL('../server/mockup/astryx-reference.md', import.meta.url);

const COMPONENTS = [
  'Theme', 'AppShell', 'TopNav', 'TopNavHeading', 'TopNavItem', 'SideNav', 'SideNavSection', 'SideNavItem',
  'Layout', 'LayoutHeader', 'LayoutContent', 'LayoutPanel', 'LayoutFooter', 'Section',
  'Stack', 'HStack', 'VStack', 'Grid', 'GridSpan', 'Center', 'Divider',
  'Card', 'ClickableCard', 'SelectableCard', 'SelectableCardGroup',
  'Heading', 'Text', 'Link', 'Button', 'IconButton', 'ButtonGroup', 'Icon', 'Badge', 'Token', 'StatusDot',
  'Avatar', 'Thumbnail', 'AspectRatio', 'Carousel', 'Banner', 'EmptyState', 'Skeleton', 'ProgressBar',
  'Field', 'FormLayout', 'TextInput', 'TextArea', 'NumberInput', 'Selector', 'SelectorOption',
  'CheckboxInput', 'RadioList', 'RadioListItem', 'Switch', 'SegmentedControl', 'SegmentedControlItem',
  'TabList', 'Tab', 'Table', 'TableHeader', 'TableHeaderCell', 'TableBody', 'TableRow', 'TableCell',
  'Pagination', 'Dialog', 'DialogHeader', 'Stepper', 'Step', 'MetadataList', 'MetadataListItem',
  'List', 'ListItem', 'Breadcrumbs', 'BreadcrumbItem', 'Toolbar', 'Tooltip',
];

function condense(name, raw) {
  const lines = raw.split('\n');
  const out = [`## ${name}`];
  const desc = lines.find((l, i) => i > 0 && l.trim() && !l.startsWith('package:') && !l.startsWith('#'));
  if (desc) out.push(desc.trim().split('. ')[0].replace(/\.$/, '') + '.');
  const usage = raw.match(/## Usage\s+```tsx\n([\s\S]*?)```/);
  if (usage) out.push('Usage: `' + usage[1].trim().replace(/\s*\n\s*/g, ' ') + '`');
  const props = raw.match(/## Props\s+([\s\S]*?)(\n\n[A-Z]|\n## |$)/);
  if (props) {
    const req = [];
    const opt = [];
    for (const l of props[1].split('\n')) {
      const m = l.match(/^- `(\w+)`: (`[^`]*`)(?: \*\*\(required\)\*\*)?(?: = (`[^`]*`))? - (.*)$/);
      if (!m) continue;
      const [, prop, type, def, text] = m;
      if (['ref', 'as', 'className', 'style', 'xstyle', 'testID', 'data-testid'].includes(prop)) continue;
      if (/^on[A-Z]|clickAction/.test(prop) && prop !== 'onClick' && prop !== 'onChange') continue;
      const isReq = l.includes('**(required)**');
      const short = text.split('. ')[0].slice(0, 70);
      (isReq ? req : opt).push(`- ${prop}${isReq ? ' (필수)' : ''}: ${type.slice(0, 120)}${def ? ` = ${def}` : ''} — ${short}`);
    }
    // 목업에 필요한 만큼만: 필수 props 전부 + 나머지 앞쪽 10개
    out.push(...req, ...opt.slice(0, 10));
  }
  return out.join('\n');
}

async function doc(name) {
  try {
    const { stdout } = await run(`npx -y @astryxdesign/cli@${VERSION} component ${name}`, { maxBuffer: 4 << 20, windowsHide: true });
    return condense(name, stdout);
  } catch (e) {
    console.warn('건너뜀', name, String(e.message).split('\n')[0]);
    return '';
  }
}

const results = [];
for (let i = 0; i < COMPONENTS.length; i += 8) {
  const batch = COMPONENTS.slice(i, i + 8);
  results.push(...(await Promise.all(batch.map(doc))));
  console.log(`${Math.min(i + 8, COMPONENTS.length)}/${COMPONENTS.length}`);
}

// 실제 export 이름 목록(없는 컴포넌트를 import 하는지 서버가 검사한다)
const { stdout: list } = await run(`npx -y @astryxdesign/cli@${VERSION} component --list`, { maxBuffer: 4 << 20, windowsHide: true });
const names = [...list.matchAll(/^name:\s+(\w+)/gm)].map((m) => m[1]);
writeFileSync(new URL('../server/mockup/astryx-components.json', import.meta.url), JSON.stringify({ version: VERSION, names }) + '\n');

const { stdout: iconDoc } = await run(`npx -y @astryxdesign/cli@${VERSION} docs icons`, { maxBuffer: 4 << 20, windowsHide: true });
const iconNames = [...iconDoc.matchAll(/^(\w+)\s+\|\s+\S/gm)].map((m) => m[1]).filter((n) => n !== 'Name');

const header = `# Astryx ${VERSION} 컴포넌트 참조 (scripts/build-astryx-ref.mjs 로 생성)\n모든 컴포넌트는 '@astryxdesign/core' 에서 이름으로 import 한다.\n`;
const icons = `## 내장 아이콘 이름 (Icon icon="이름", Button icon 등)\n${iconNames.join(', ')}\n그 밖의 아이콘은 lucide-react 컴포넌트나 이모지를 쓴다.`;
writeFileSync(OUT, header + '\n' + results.filter(Boolean).join('\n\n') + '\n\n' + icons + '\n');
console.log('작성:', OUT.pathname);
