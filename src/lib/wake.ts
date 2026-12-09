// "도담아, …" 호출 감지와 명령 분류

export const DEFAULT_WAKE_NAMES = ['도담이', '도담아', '도담', '도다미', '도다마', '도 담아'];

export type CommandKind = 'update' | 'mockup' | 'mockup_revise' | 'check' | 'conclude';

export interface WakeCall {
  command: string;
  kind: CommandKind;
}

export function detectWake(text: string, names: string[], hasMockup: boolean): WakeCall | null {
  const sorted = [...names].filter(Boolean).sort((a, b) => b.length - a.length);
  let at = -1;
  let len = 0;
  for (const n of sorted) {
    const i = text.indexOf(n);
    if (i >= 0 && (at < 0 || i < at)) {
      at = i;
      len = n.length;
    }
  }
  if (at < 0) return null;
  const command = text
    .slice(at + len)
    .replace(/^[\s,.!?~야아이]*[,\s]+/, '')
    .replace(/^[,.!?~\s]+/, '')
    .trim();
  return { command, kind: classifyCommand(command, hasMockup) };
}

export function classifyCommand(cmd: string, hasMockup: boolean): CommandKind {
  if (/결론|마무리|정리해/.test(cmd) && !/안건|반영/.test(cmd)) return 'conclude';
  if (/점검|방향|잘 가고|맞아\?|맞나/.test(cmd)) return 'check';
  if (/목업|시안|화면.*(만들|그려|보여)/.test(cmd)) return hasMockup && /수정|고쳐|바꿔/.test(cmd) ? 'mockup_revise' : 'mockup';
  if (hasMockup && /(버튼|색|글자|크게|작게|위치|배치).*(수정|고쳐|바꿔|키워|줄여|해줘)/.test(cmd)) return 'mockup_revise';
  return 'update';
}
