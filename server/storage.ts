import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { SaveRequest } from '../shared/types';
import { checkDir, meetingsRoot } from './project';
import { fmtTime } from './prompts';

const ROOT = resolve(process.cwd(), 'meetings');

function stamp(ms: number) {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

function slug(s: string) {
  return s.replace(/[\\/:*?"<>|\s]+/g, '-').replace(/-+/g, '-').slice(0, 30).replace(/^-|-$/g, '') || 'meeting';
}

/** 회의 폴더 이름. 시작 시각 + 목표라서, 이어서 한 회의를 다시 저장하면 같은 폴더를 덮어쓴다. */
export function meetingDirName(startedAt: number, goal: string) {
  return `${stamp(startedAt)}-${slug(goal)}`;
}

/**
 * 회의 하나를 저장한다.
 * - 프로젝트를 골랐으면 <프로젝트>/.dodami/meetings/<날짜-시각>-<목표>/
 * - 아니면 도담이 폴더의 meetings/<날짜-시각>-<목표>/
 * session.json 은 "이어서 하기"용 전체 상태다.
 */
export function saveMeeting(req: SaveRequest) {
  const root = req.project ? meetingsRoot(checkDir(req.project.path)) : ROOT;
  const dir = join(root, meetingDirName(req.startedAt, req.meeting.goal));
  mkdirSync(dir, { recursive: true });

  const transcript = req.transcript.map((s) => `- [${fmtTime(s.ts)}] ${s.speaker ? `**${s.speaker}**: ` : ''}${s.text}`).join('\n');
  writeFileSync(
    join(dir, 'transcript.md'),
    `# 발언 기록\n\n- 목표: ${req.meeting.goal}\n- 안건: ${req.meeting.agenda.join(', ') || '없음'}\n- 시작: ${new Date(req.startedAt).toLocaleString('ko-KR')}${
      req.project?.branch ? `\n- 브랜치: ${req.project.branch}` : ''
    }\n\n${transcript}\n`,
  );
  writeFileSync(join(dir, 'graph.json'), JSON.stringify(req.graph, null, 2));

  if (req.png?.startsWith('data:image/png;base64,')) {
    writeFileSync(join(dir, 'graph.png'), Buffer.from(req.png.split(',')[1], 'base64'));
  }

  const c = req.conclusion;
  const lines = [`# ${c?.title ?? req.meeting.goal} — 결정과 할 일`, ''];
  if (req.project?.branch) lines.push(`브랜치: \`${req.project.branch}\``, '');
  if (c) {
    lines.push(`> ${c.goalMet}`, '', '## 결정', ...c.decisions.map((d) => `- **${d.title}**: ${d.choice}${d.reason ? ` — ${d.reason}` : ''}`), '');
    lines.push('## 할 일', '| 할 일 | 담당 | 기한 |', '|---|---|---|', ...c.actions.map((a) => `| ${a.task} | ${a.owner ?? ''} | ${a.due ?? ''} |`), '');
    if (c.openIssues.length) lines.push('## 남은 문제', ...c.openIssues.map((o) => `- ${o}`), '');
  } else {
    const nodes = req.graph.nodes;
    lines.push('(결론 정리 전 저장)', '', '## 도식의 결정', ...nodes.filter((n) => n.kind === 'decision').map((n) => `- ${n.label}`), '');
    lines.push('## 도식의 할 일', ...nodes.filter((n) => n.kind === 'action').map((n) => `- ${n.label}${n.detail ? ` (${n.detail})` : ''}`), '');
  }
  if (req.decisionsLog?.length) lines.push('## 결정 카드 선택 기록', ...req.decisionsLog.map((a) => `- ${a.title} → ${a.choice}`), '');
  writeFileSync(join(dir, 'decisions.md'), lines.join('\n'));

  req.mockups.forEach((m, i) => writeFileSync(join(dir, `mockup-${i + 1}.html`), m.html));
  if (req.session) writeFileSync(join(dir, 'session.json'), JSON.stringify({ ...req.session, savedAt: Date.now() }, null, 2));
  return dir;
}
