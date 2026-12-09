export type DodamiMood = 'listening' | 'thinking' | 'happy' | 'body' | 'investigating';

const ALT: Record<DodamiMood, string> = {
  listening: '듣고 있는 도담이',
  thinking: '생각 중인 도담이',
  happy: '기뻐하는 도담이',
  body: '도담이',
  investigating: '조사 중인 도담이',
};

export function Dodami({ mood, size = 32, decorative = true, className }: { mood: DodamiMood; size?: number; decorative?: boolean; className?: string }) {
  return (
    <picture className={`dodami dodami-${mood} ${className ?? ''}`}>
      <source media="(prefers-reduced-motion: no-preference)" srcSet={`/dodami/${mood}.gif`} />
      <img
        src={`/dodami/${mood}.png`}
        alt={decorative ? '' : ALT[mood]}
        width={size}
        height={size}
        draggable={false}
      />
    </picture>
  );
}
