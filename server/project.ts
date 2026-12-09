// 참고할 프로젝트 폴더: 폴더 고르기, 프로젝트 요약(AI 에게 줄 맥락), 이전 회의 목록, git 브랜치.
// 프로젝트 안에서는 읽기만 하고, 쓰는 곳은 <프로젝트>/.dodami/ 하나뿐이다.
// git 은 새 브랜치를 만들거나 옮기기만 하고 커밋·푸시·되돌리기는 하지 않는다.

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import type { DirListing, ProjectInfo, ProjectMeeting, SessionSnapshot } from '../shared/types';
import { analyzeProjectUi } from './uiAnalyze';

const SKIP = new Set(['node_modules', '.git', '.dodami', 'dist', 'build', 'out', '.next', '.nuxt', 'target', 'bin', 'obj', '.venv', 'venv', '__pycache__', '.idea', '.vscode', 'coverage', '.gradle']);
const PROJECT_MARKERS = ['package.json', '.git', 'pom.xml', 'build.gradle', 'Cargo.toml', 'go.mod', 'pyproject.toml', 'requirements.txt', 'composer.json', '.sln'];

export class ProjectError extends Error {}

/** 사용자가 적은 경로를 절대 경로로 바꾸고, 실제 폴더인지 확인한다. */
export function checkDir(raw: string) {
  const p = resolve(String(raw ?? '').trim().replace(/^~(?=$|[\\/])/, homedir()));
  if (!p || !existsSync(p) || !statSync(p).isDirectory()) throw new ProjectError(`폴더를 찾을 수 없습니다: ${raw}`);
  return p;
}

function isProjectDir(p: string) {
  try {
    return PROJECT_MARKERS.some((m) => existsSync(join(p, m))) || readdirSync(p).some((f) => f.endsWith('.sln'));
  } catch {
    return false;
  }
}

function windowsDrives() {
  if (process.platform !== 'win32') return [];
  const out: { name: string; path: string }[] = [];
  for (const c of 'CDEFGHIJKLMNOPQRSTUVWXYZ') if (existsSync(`${c}:\\`)) out.push({ name: `${c}:`, path: `${c}:\\` });
  return out;
}

/** 폴더 고르기 창: 하위 폴더 목록 */
export function listDirs(raw?: string): DirListing {
  const path = raw ? checkDir(raw) : homedir();
  let dirs: DirListing['dirs'] = [];
  try {
    dirs = readdirSync(path, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.') && !d.name.startsWith('$') && !SKIP.has(d.name))
      .map((d) => ({ name: d.name, path: join(path, d.name), isProject: isProjectDir(join(path, d.name)) }))
      .sort((a, b) => Number(b.isProject) - Number(a.isProject) || a.name.localeCompare(b.name, 'ko'));
  } catch {
    // 권한 없는 폴더는 빈 목록
  }
  const parent = dirname(path);
  return { path, parent: parent !== path ? parent : undefined, dirs: dirs.slice(0, 300), roots: [{ name: '홈', path: homedir() }, ...windowsDrives()] };
}

// ───────── git ─────────
function git(cwd: string, args: string[]) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, timeout: 15_000 }).trim();
}

function gitInfo(p: string) {
  try {
    if (git(p, ['rev-parse', '--is-inside-work-tree']) !== 'true') return { isGit: false, dirty: 0 };
    let branch: string | undefined;
    try {
      branch = git(p, ['branch', '--show-current']) || undefined;
    } catch {}
    const status = git(p, ['status', '--porcelain']);
    return { isGit: true, branch, dirty: status ? status.split('\n').length : 0 };
  } catch {
    return { isGit: false, dirty: 0 };
  }
}

function branchSlug(goal: string) {
  // git 브랜치 이름에 쓸 수 없는 글자를 빼고, 한글은 그대로 둔다.
  const s = goal
    .replace(/[\s~^:?*\[\]\\@{}'"`,.!#$%&()+=;<>|/]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 30)
    .replace(/-$/, '');
  return s || 'meeting';
}

function today() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
}

/**
 * 회의 작업 브랜치로 옮긴다.
 * - 새 회의: 지금 위치에서 feature/dodam-<날짜>-<목표> 를 만들어 옮긴다(git switch -c). 커밋 안 한 변경은 그대로 따라온다.
 * - 이어서 하기: 그 회의의 브랜치가 있으면 그리로 옮긴다. 충돌하는 변경이 있으면 git 이 거절하고, 그 메시지를 그대로 알린다.
 * git 저장소가 아니면 아무것도 하지 않는다.
 */
export function enterMeetingBranch(p: string, goal: string, resumeBranch?: string): string | undefined {
  const info = gitInfo(p);
  if (!info.isGit) return undefined;
  const exists = (b: string) => {
    try {
      git(p, ['rev-parse', '--verify', '--quiet', `refs/heads/${b}`]);
      return true;
    } catch {
      return false;
    }
  };
  try {
    if (resumeBranch && exists(resumeBranch)) {
      if (info.branch !== resumeBranch) git(p, ['switch', resumeBranch]);
      return resumeBranch;
    }
    // 새 회의는 항상 새 브랜치. 이어서 하던 브랜치가 지워졌으면 같은 이름으로 다시 만든다.
    const base = resumeBranch ?? `feature/dodam-${today()}-${branchSlug(goal)}`;
    let name = base;
    for (let i = 2; exists(name); i++) name = `${base}-${i}`;
    git(p, ['switch', '-c', name]);
    return name;
  } catch (e: any) {
    const msg = String(e?.stderr || e?.message || e).trim();
    throw new ProjectError(`git 브랜치를 옮기지 못했습니다: ${msg}`);
  }
}

// ───────── 프로젝트 요약 ─────────
function readText(p: string, max: number) {
  try {
    const t = readFileSync(p, 'utf8');
    return t.length > max ? t.slice(0, max) + '\n…(생략)' : t;
  } catch {
    return undefined;
  }
}

function detectStack(p: string): string[] {
  const stack = new Set<string>();
  try {
    const pkg = JSON.parse(readFileSync(join(p, 'package.json'), 'utf8'));
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    const map: [string, string][] = [
      ['react', 'React'], ['next', 'Next.js'], ['vue', 'Vue'], ['nuxt', 'Nuxt'], ['svelte', 'Svelte'], ['@angular/core', 'Angular'],
      ['vite', 'Vite'], ['typescript', 'TypeScript'], ['tailwindcss', 'Tailwind'], ['@astryxdesign/core', 'Astryx'], ['@mui/material', 'MUI'],
      ['antd', 'Ant Design'], ['styled-components', 'styled-components'], ['express', 'Express'], ['@nestjs/core', 'NestJS'],
      ['electron', 'Electron'], ['react-native', 'React Native'],
    ];
    for (const [k, v] of map) if (deps?.[k]) stack.add(v);
    if (!stack.size) stack.add('Node.js');
  } catch {}
  if (existsSync(join(p, 'pom.xml'))) stack.add('Maven(Java)');
  if (existsSync(join(p, 'build.gradle')) || existsSync(join(p, 'build.gradle.kts'))) stack.add('Gradle');
  if (existsSync(join(p, 'Cargo.toml'))) stack.add('Rust');
  if (existsSync(join(p, 'go.mod'))) stack.add('Go');
  if (existsSync(join(p, 'pyproject.toml')) || existsSync(join(p, 'requirements.txt'))) stack.add('Python');
  return [...stack];
}

/** 폴더 구조 (깊이 3, 최대 entries 줄) */
function tree(root: string, maxEntries = 160) {
  const lines: string[] = [];
  let count = 0;
  const walk = (dir: string, depth: number) => {
    if (count >= maxEntries) return;
    let items;
    try {
      items = readdirSync(dir, { withFileTypes: true }).filter((d) => !SKIP.has(d.name) && !d.name.startsWith('.'));
    } catch {
      return;
    }
    items.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
    for (const d of items) {
      if (count >= maxEntries) {
        lines.push('  '.repeat(depth) + '…');
        return;
      }
      lines.push('  '.repeat(depth) + d.name + (d.isDirectory() ? '/' : ''));
      count++;
      if (d.isDirectory() && depth < 2) walk(join(dir, d.name), depth + 1);
    }
  };
  walk(root, 0);
  return { text: lines.join('\n'), count };
}

function countFiles(root: string, limit = 5000) {
  let n = 0;
  const walk = (dir: string) => {
    if (n >= limit) return;
    let items;
    try {
      items = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const d of items) {
      if (SKIP.has(d.name) || d.name.startsWith('.')) continue;
      if (d.isDirectory()) walk(join(dir, d.name));
      else n++;
      if (n >= limit) return;
    }
  };
  walk(root);
  return n;
}

const meetingsRoot = (p: string) => join(p, '.dodami', 'meetings');

export function listProjectMeetings(p: string): ProjectMeeting[] {
  const root = meetingsRoot(p);
  if (!existsSync(root)) return [];
  const out: ProjectMeeting[] = [];
  for (const dir of readdirSync(root)) {
    const s = readSession(p, dir, false);
    if (!s) continue;
    out.push({
      dir,
      goal: s.meeting.goal,
      startedAt: s.startedAt,
      savedAt: s.savedAt,
      branch: s.branch,
      nodes: s.nodes.length,
      segments: s.transcript.length,
      hasConclusion: !!s.conclusion,
    });
  }
  return out.sort((a, b) => b.savedAt - a.savedAt);
}

export function readSession(p: string, dir: string, strict = true): SessionSnapshot | undefined {
  // dir 은 meetings 바로 아래 폴더 이름만 받는다 (../ 로 밖을 읽지 못하게).
  if (!/^[^\\/]+$/.test(dir) || dir === '..' || dir === '.') {
    if (strict) throw new ProjectError('잘못된 회의 이름입니다.');
    return undefined;
  }
  const file = join(meetingsRoot(p), dir, 'session.json');
  try {
    const s = JSON.parse(readFileSync(file, 'utf8')) as SessionSnapshot;
    if (s?.version !== 1) throw new Error('형식이 다릅니다');
    return s;
  } catch (e: any) {
    if (strict) throw new ProjectError(`회의 기록을 읽지 못했습니다: ${e?.message ?? e}`);
    return undefined;
  }
}

export function inspectProject(raw: string): ProjectInfo {
  const p = checkDir(raw);
  const g = gitInfo(p);
  let description: string | undefined;
  try {
    description = JSON.parse(readFileSync(join(p, 'package.json'), 'utf8')).description || undefined;
  } catch {}
  if (!description) {
    const readme = readText(join(p, 'README.md'), 2000);
    description = readme
      ?.split('\n')
      .map((l) => l.trim())
      .find((l) => l && !l.startsWith('#') && !l.startsWith('!') && !l.startsWith('<') && !l.startsWith('['))
      ?.slice(0, 160);
  }
  return {
    path: p,
    name: basename(p),
    isGit: g.isGit,
    branch: g.branch,
    dirty: g.dirty,
    stack: detectStack(p),
    description,
    files: countFiles(p),
    meetings: listProjectMeetings(p),
  };
}

/**
 * AI 에게 줄 프로젝트 맥락. README·CLAUDE.md·package.json·폴더 구조, 최근 회의 결정,
 * 그리고 목표·안건과 관련된 **현재 화면(UI/UX) 코드 분석**을 함께 묶는다.
 */
export function projectBrief(
  raw: string,
  opts: { excludeDir?: string; goal?: string; agenda?: string[]; uiFiles?: string[] } = {},
): { brief: string; uiScreens: string[]; uiPrompt: string } {
  const p = checkDir(raw);
  const parts: string[] = [`프로젝트: ${basename(p)}`, `기술: ${detectStack(p).join(', ') || '알 수 없음'}`];
  try {
    const pkg = JSON.parse(readFileSync(join(p, 'package.json'), 'utf8'));
    const deps = Object.keys({ ...pkg.dependencies }).slice(0, 40);
    parts.push(`package.json: name=${pkg.name ?? ''}${pkg.description ? `, ${pkg.description}` : ''}\n  scripts: ${Object.keys(pkg.scripts ?? {}).join(', ')}\n  dependencies: ${deps.join(', ')}`);
  } catch {}
  const readme = readText(join(p, 'README.md'), 2000);
  if (readme) parts.push(`[README.md 앞부분]\n${readme}`);
  const claudeMd = readText(join(p, 'CLAUDE.md'), 1800);
  if (claudeMd) parts.push(`[CLAUDE.md 앞부분]\n${claudeMd}`);
  parts.push(`[폴더 구조]\n${tree(p).text}`);

  // 현재 화면(UI/UX) 사전 분석: 목표·안건 키워드(또는 사용자가 고른 화면)를 기준으로 실제 화면 코드를 읽는다.
  const ui = analyzeProjectUi(p, {
    goal: opts.goal,
    agenda: opts.agenda,
    selectedPaths: opts.uiFiles,
    maxScreens: opts.uiFiles?.length ? Math.min(8, opts.uiFiles.length) : 5,
  });
  if (ui.promptText) parts.push(ui.promptText);

  // 최근 회의 3개의 결정 (이번에 이어서 하는 회의는 화면 상태로 따로 넘어가므로 뺀다)
  const recent = listProjectMeetings(p).filter((m) => m.dir !== opts.excludeDir).slice(0, 3);
  for (const m of recent) {
    const d = readText(join(meetingsRoot(p), m.dir, 'decisions.md'), 1200);
    if (d) parts.push(`[이전 회의 ${new Date(m.startedAt).toLocaleDateString('ko-KR')} · ${m.goal}]\n${d}`);
  }
  const text = parts.join('\n\n');
  const brief = text.length > 16_000 ? text.slice(0, 16_000) + '\n…(생략)' : text;
  return { brief, uiScreens: ui.screens.map((s) => s.path), uiPrompt: ui.promptText };
}

export { meetingsRoot };
