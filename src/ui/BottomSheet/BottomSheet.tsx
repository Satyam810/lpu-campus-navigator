import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './BottomSheet.module.css';

export type Snap = 'peek' | 'half' | 'full';
const ORDER: Snap[] = ['peek', 'half', 'full'];
const FLICK = 0.5; // px per ms: faster than this moves one step in the flick's direction

/**
 * Where a drag ends. `dragUp` is how far the sheet was pulled up (px, negative
 * = down), `velocityUp` the release speed (px/ms, positive = up).
 */
export function nextSnap(
  from: Snap,
  dragUp: number,
  velocityUp: number,
  heights: Record<Snap, number>,
): Snap {
  const i = ORDER.indexOf(from);
  if (Math.abs(velocityUp) > FLICK) {
    const step = velocityUp > 0 ? 1 : -1;
    return ORDER[Math.max(0, Math.min(ORDER.length - 1, i + step))] as Snap;
  }
  const target = heights[from] + dragUp;
  return ORDER.reduce((best, s) =>
    Math.abs(heights[s] - target) < Math.abs(heights[best] - target) ? s : best,
  );
}

function heightsFor(container: number): Record<Snap, number> {
  return { peek: Math.min(132, container * 0.3), half: container * 0.52, full: container - 64 };
}

/** Positioned area the sheet sits in (usually the whole screen over the map). */
export function BottomSheetHost({ children }: { children: ReactNode }) {
  return <div className={styles.host}>{children}</div>;
}

/**
 * Sheet over the map with three heights. Drag the handle, tap it, or use the
 * arrow keys. Must sit inside a BottomSheetHost.
 */
export function BottomSheet({
  label,
  snap,
  onSnapChange,
  children,
}: {
  label: string;
  snap: Snap;
  onSnapChange: (snap: Snap) => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const sheet = useRef<HTMLElement>(null);
  const drag = useRef<{ startY: number; y: number; t: number; velocityUp: number } | null>(null);
  const dragged = useRef(false); // the click after a real drag is not a tap
  const [dragUp, setDragUp] = useState<number | null>(null);

  const move = (step: number) => {
    const i = ORDER.indexOf(snap) + step;
    onSnapChange(ORDER[Math.max(0, Math.min(ORDER.length - 1, i))] as Snap);
  };
  const endDrag = () => {
    drag.current = null;
    setDragUp(null);
  };

  const expanded = snap !== 'peek';
  return (
    <section
      ref={sheet}
      className={styles.sheet}
      role="region"
      aria-label={label}
      data-snap={snap}
      data-dragging={dragUp !== null || undefined}
      style={dragUp !== null ? ({ '--drag-up': `${dragUp}px` } as CSSProperties) : undefined}
    >
      <button
        type="button"
        className={styles.handle}
        aria-expanded={expanded}
        aria-label={expanded ? t('ui.sheet.less') : t('ui.sheet.more')}
        onClick={() => {
          if (dragged.current) {
            dragged.current = false;
            return;
          }
          onSnapChange(expanded ? 'peek' : 'half');
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            move(1);
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            move(-1);
          }
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture?.(e.pointerId);
          dragged.current = false;
          drag.current = { startY: e.clientY, y: e.clientY, t: e.timeStamp, velocityUp: 0 };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const dt = e.timeStamp - d.t;
          if (dt > 0) d.velocityUp = (d.y - e.clientY) / dt;
          d.y = e.clientY;
          d.t = e.timeStamp;
          if (Math.abs(d.startY - e.clientY) >= 6) setDragUp(d.startY - e.clientY);
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          endDrag();
          if (!d) return;
          const up = d.startY - e.clientY;
          if (Math.abs(up) < 6) return; // a tap: the click handler does it
          dragged.current = true;
          const container = sheet.current?.parentElement?.clientHeight ?? window.innerHeight;
          onSnapChange(nextSnap(snap, up, d.velocityUp, heightsFor(container)));
        }}
        onPointerCancel={endDrag}
      >
        <span className={styles.grip} />
      </button>
      <div className={styles.content}>{children}</div>
    </section>
  );
}
