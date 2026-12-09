// 오른쪽 목업 패널 너비를 "화면 폭의 비율"로 정한다.
// Astryx useResizable 은 '45%'를 처음 한 번만 픽셀로 바꾸고, 그 픽셀 값을 저장해 다시 쓴다.
// 그래서 넓은 모니터에서 열면 패널이 좁게 남는 문제가 있어, 비율 자체를 저장하고 CSS 로 계산하게 했다.
import { useCallback, useState, type PointerEvent as ReactPointerEvent } from 'react';

const MIN = 0.25;
const MAX = 0.7;
const clamp = (r: number) => Math.min(MAX, Math.max(MIN, r));

export function usePanelRatio(storageKey: string, initial = 0.45) {
  const [ratio, setRatioState] = useState(() => {
    const saved = Number(localStorage.getItem(storageKey));
    return saved ? clamp(saved) : initial;
  });
  const setRatio = useCallback(
    (r: number) => {
      const v = clamp(r);
      setRatioState(v);
      localStorage.setItem(storageKey, String(v));
    },
    [storageKey],
  );
  // 비율 + 최소 420px. 패널은 화면 오른쪽 끝에 붙어 있다.
  const width = `max(420px, ${(ratio * 100).toFixed(1)}vw)`;
  return { ratio, setRatio, width, reset: () => setRatio(initial) };
}

/** 패널 왼쪽 경계에 두는 끌기 손잡이. 두 번 누르면 기본 비율로 돌아간다. */
export function PanelResizer({ ratio, onRatio, onReset }: { ratio: number; onRatio: (r: number) => void; onReset: () => void }) {
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    document.body.classList.add('is-resizing');
    const move = (ev: PointerEvent) => onRatio((window.innerWidth - ev.clientX) / window.innerWidth);
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      document.body.classList.remove('is-resizing');
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };
  return (
    <div
      className="panel-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="목업 패널 너비"
      aria-valuenow={Math.round(ratio * 100)}
      aria-valuemin={MIN * 100}
      aria-valuemax={MAX * 100}
      tabIndex={0}
      title="끌어서 너비 조절 · 두 번 누르면 기본값"
      onPointerDown={onPointerDown}
      onDoubleClick={onReset}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') onRatio(ratio + 0.02);
        if (e.key === 'ArrowRight') onRatio(ratio - 0.02);
      }}
    />
  );
}
