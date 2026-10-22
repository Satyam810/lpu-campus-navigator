import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './BottomSheet.module.css';

export type Snap = 'peek' | 'half' | 'full';
const ORDER: Snap[] = ['peek', 'half', 'full'];
const FLICK = 0.5; // px per ms: faster than this moves one step in the flick's direction
const DRAG_START = 6; // px before a press becomes a drag (taps on buttons still work)
/** Gap of map left visible above the sheet at full height. */
export const TOP_GAP = 64;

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

export interface SpringState {
  x: number;
  v: number;
}
/** Critically-damped-ish spring (no visible bounce): settles in about 300 ms. */
export const SPRING = { stiffness: 420, damping: 40 };

/** One step of the sheet spring. `dt` in seconds, `v` in px/s. Pure, for tests. */
export function springStep(s: SpringState, target: number, dt: number): SpringState {
  const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
  const h = dt / steps;
  let { x, v } = s;
  for (let i = 0; i < steps; i++) {
    const a = -SPRING.stiffness * (x - target) - SPRING.damping * v;
    v += a * h;
    x += v * h;
  }
  return { x, v };
}
const settled = (s: SpringState, target: number) =>
  Math.abs(s.x - target) < 0.5 && Math.abs(s.v) < 8;

/** Positioned area the sheet sits in (usually the whole screen over the map). */
export function BottomSheetHost({ children }: { children: ReactNode }) {
  return <div className={styles.host}>{children}</div>;
}

const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Sheet over the map with three heights. Peek shows only `header`; half and
 * full show the rest. Drag anywhere on the header (it follows the finger and
 * settles with a spring; a quick flick moves one step), tap the handle, or use
 * the arrow keys on it. Must sit inside a BottomSheetHost.
 */
export function BottomSheet({
  label,
  snap,
  onSnapChange,
  header,
  children,
  onHeights,
}: {
  label: string;
  snap: Snap;
  onSnapChange: (snap: Snap) => void;
  header?: ReactNode;
  children?: ReactNode;
  /** Reports the measured height of each snap (px), e.g. to keep map content above the sheet. */
  onHeights?: (heights: Record<Snap, number>) => void;
}) {
  const { t } = useTranslation();
  const sheet = useRef<HTMLElement>(null);
  const grab = useRef<HTMLDivElement>(null);
  const heights = useRef<Record<Snap, number>>({ peek: 132, half: 420, full: 700 });
  const pos = useRef<SpringState>({ x: 0, v: 0 });
  const frame = useRef(0);
  const drag = useRef<{
    startY: number;
    startX: number;
    lastY: number;
    lastT: number;
    v: number;
    active: boolean;
    id: number;
  } | null>(null);
  const justDragged = useRef(false);
  const snapRef = useRef(snap);
  const onSnapChangeRef = useRef(onSnapChange);
  const onHeightsRef = useRef(onHeights);
  useEffect(() => {
    snapRef.current = snap;
    onSnapChangeRef.current = onSnapChange;
    onHeightsRef.current = onHeights;
  });
  const [contentHeight, setContentHeight] = useState<number>();

  const apply = useCallback((h: number) => {
    const el = sheet.current;
    if (!el) return;
    el.style.transform = `translate3d(0, ${heights.current.full - h}px, 0)`;
    if (h >= heights.current.full - 4) el.dataset.docked = 'true';
    else delete el.dataset.docked;
  }, []);

  const animateTo = useCallback(
    (target: number) => {
      cancelAnimationFrame(frame.current);
      if (reducedMotion()) {
        pos.current = { x: target, v: 0 };
        apply(target);
        return;
      }
      let last = performance.now();
      const tick = (now: number) => {
        const dt = Math.min(0.032, (now - last) / 1000);
        last = now;
        pos.current = springStep(pos.current, target, dt);
        if (settled(pos.current, target)) {
          pos.current = { x: target, v: 0 };
          apply(target);
          return;
        }
        apply(pos.current.x);
        frame.current = requestAnimationFrame(tick);
      };
      frame.current = requestAnimationFrame(tick);
    },
    [apply],
  );

  // Measure the host and the header, then place the sheet.
  useLayoutEffect(() => {
    const el = sheet.current;
    const host = el?.parentElement;
    if (!el || !host) return;
    const measure = () => {
      const H = host.clientHeight || window.innerHeight;
      const head = (grab.current?.offsetHeight ?? 100) + 16;
      const full = Math.max(200, H - TOP_GAP);
      const half = Math.max(Math.min(full, Math.round(H * 0.56)), head);
      heights.current = { peek: Math.min(head, half), half, full };
      onHeightsRef.current?.(heights.current);
      el.style.height = `${full}px`;
      const target = heights.current[snap];
      if (pos.current.x === 0) {
        pos.current = { x: target, v: 0 };
        apply(target);
      } else animateTo(target);
      setContentHeight(Math.max(0, target - (grab.current?.offsetHeight ?? 0)));
    };
    measure();
    const ro = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
    ro?.observe(host);
    if (grab.current) ro?.observe(grab.current);
    return () => ro?.disconnect();
  }, [snap, apply, animateTo]);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const move = (step: number) => {
    const i = ORDER.indexOf(snap) + step;
    onSnapChange(ORDER[Math.max(0, Math.min(ORDER.length - 1, i))] as Snap);
  };

  const expanded = snap !== 'peek';
  return (
    <section ref={sheet} className={styles.sheet} role="region" aria-label={label} data-snap={snap}>
      <div
        ref={grab}
        className={styles.grab}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          cancelAnimationFrame(frame.current);
          const d = {
            startY: e.clientY,
            startX: e.clientX,
            lastY: e.clientY,
            lastT: e.timeStamp,
            v: 0,
            active: false,
            id: e.pointerId,
          };
          drag.current = d;
          const from = snapRef.current;
          // Follow the finger even when it leaves the sheet before the drag starts.
          const onMove = (ev: PointerEvent) => {
            if (ev.pointerId !== d.id) return;
            if (!d.active) {
              if (Math.abs(ev.clientY - d.startY) < DRAG_START) return;
              d.active = true;
              sheet.current?.setAttribute('data-dragging', 'true');
            }
            const dt = ev.timeStamp - d.lastT;
            if (dt > 0) d.v = 0.7 * ((d.lastY - ev.clientY) / dt) + 0.3 * d.v;
            d.lastY = ev.clientY;
            d.lastT = ev.timeStamp;
            const { peek, full } = heights.current;
            let h = heights.current[from] + (d.startY - ev.clientY);
            if (h > full) h = full + (h - full) * 0.25; // rubber band past the top
            if (h < peek) h = peek - (peek - h) * 0.35;
            pos.current = { x: h, v: 0 };
            apply(h);
          };
          const finish = (ev: PointerEvent, cancelled: boolean) => {
            if (ev.pointerId !== d.id) return;
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onCancel);
            drag.current = null;
            if (!d.active) return; // a tap: buttons and the handle handle it
            sheet.current?.removeAttribute('data-dragging');
            if (cancelled) {
              animateTo(heights.current[from]);
              return;
            }
            justDragged.current = true;
            window.setTimeout(() => (justDragged.current = false), 0); // only the click that ends this drag
            const up = d.startY - ev.clientY;
            const velocity = ev.timeStamp - d.lastT > 80 ? 0 : d.v; // a pause before release is not a flick
            const target = nextSnap(from, up, velocity, heights.current);
            pos.current = { x: pos.current.x, v: velocity * 1000 };
            if (target === from) animateTo(heights.current[from]);
            else onSnapChangeRef.current(target);
          };
          const onUp = (ev: PointerEvent) => finish(ev, false);
          const onCancel = (ev: PointerEvent) => finish(ev, true);
          window.addEventListener('pointermove', onMove);
          window.addEventListener('pointerup', onUp);
          window.addEventListener('pointercancel', onCancel);
        }}
        onClickCapture={(e) => {
          if (justDragged.current) {
            justDragged.current = false;
            e.stopPropagation();
            e.preventDefault();
          }
        }}
      >
        <button
          type="button"
          className={styles.handle}
          aria-expanded={expanded}
          aria-label={expanded ? t('ui.sheet.less') : t('ui.sheet.more')}
          onClick={() => onSnapChange(expanded ? 'peek' : 'half')}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              move(1);
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              move(-1);
            }
          }}
        >
          <span className={styles.grip} />
        </button>
        {header && <div className={styles.header}>{header}</div>}
      </div>
      {children && (
        <div
          className={styles.content}
          style={contentHeight !== undefined ? { maxHeight: contentHeight } : undefined}
          data-snap={snap}
        >
          {children}
        </div>
      )}
    </section>
  );
}
