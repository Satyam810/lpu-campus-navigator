/**
 * The quick map: the campus drawn straight from the pack as 3D-looking SVG,
 * with the full map's opening camera. It appears as soon as the screen does,
 * so blocks can be seen and tapped while the full 3D map (MapLibre) is still
 * loading; then the full map fades in over it. Colours are the design tokens,
 * so it follows the theme.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { LngLat } from '../../core/geo/distance';
import type { CampusPack } from '../../core/pack/schema';
import { makeProjector, openingCamera, quickBuildings, type Pt } from './quick-map-geometry';
import styles from './QuickMap.module.css';

const pts = (p: Pt[]) => p.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

export function QuickMap({
  pack,
  lawns,
  start,
  selectedId,
  onBuildingTap,
}: {
  pack: CampusPack;
  lawns: LngLat[][];
  start: LngLat | null;
  selectedId: string | null;
  onBuildingTap: (id: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  // Drawn in the frame after the screen first appears (search is usable first), and
  // sized from the window: the quick map is full-screen, and reading the element's
  // size here would force the browser to lay out the whole page before first paint.
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = box.current;
    let frame = requestAnimationFrame(() =>
      setSize({ w: window.innerWidth, h: window.innerHeight }),
    );
    const ro =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(([entry]) => {
            const r = entry?.contentRect;
            if (!r || r.width === 0) return;
            setSize((old) =>
              old && Math.abs(old.w - r.width) < 1 && Math.abs(old.h - r.height) < 1
                ? old
                : { w: r.width, h: r.height },
            );
          });
    if (el) ro?.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      frame = 0;
      ro?.disconnect();
    };
  }, []);

  const drawing = useMemo(() => {
    if (!size || size.w === 0) return null;
    const cam = openingCamera(pack, size.w);
    const project = makeProjector(cam, size.w, size.h);
    const flat = (p: LngLat) => {
      const q = project(p);
      return [q.x, q.y] as Pt;
    };
    const nodes = new Map(pack.pathNodes.map((n) => [n.id, n.point]));
    return {
      lawns: lawns.map((ring) => pts(ring.map(flat))),
      walks: pack.pathEdges.flatMap((e) => {
        const a = nodes.get(e.from);
        const b = nodes.get(e.to);
        return a && b ? [{ id: e.id, a: flat(a), b: flat(b) }] : [];
      }),
      buildings: quickBuildings(pack, cam, size.w, size.h),
      you: start ? flat(start) : null,
    };
  }, [pack, lawns, start, size]);

  useEffect(() => {
    if (drawing) performance.mark('map:quick');
  }, [drawing]);

  return (
    <div
      ref={box}
      className={styles.quick}
      aria-hidden="true"
      data-ready={drawing ? true : undefined}
    >
      {drawing && size && (
        <svg width={size.w} height={size.h} viewBox={`0 0 ${size.w} ${size.h}`}>
          {drawing.lawns.map((p, i) => (
            <polygon key={i} points={p} className={styles.lawn} />
          ))}
          {drawing.walks.map((w) => (
            <line
              key={w.id}
              x1={w.a[0]}
              y1={w.a[1]}
              x2={w.b[0]}
              y2={w.b[1]}
              className={styles.walk}
            />
          ))}
          {drawing.buildings.map((b) => (
            <g
              key={b.id}
              className={styles.building}
              data-selected={b.id === selectedId || undefined}
              onClick={() => onBuildingTap(b.id)}
            >
              {b.walls.map((w, i) => (
                <g key={i}>
                  <polygon points={pts(w.points)} className={styles.wall} />
                  <polygon
                    points={pts(w.points)}
                    className={styles.shade}
                    style={{ opacity: w.shade }}
                  />
                </g>
              ))}
              <polygon points={pts(b.roof)} className={styles.roof} />
            </g>
          ))}
          {drawing.buildings
            .filter((b) => b.blockNo)
            .map((b) => (
              <g
                key={`l-${b.id}`}
                transform={`translate(${b.label[0].toFixed(1)} ${(b.label[1] - 14).toFixed(1)})`}
                className={styles.label}
                data-certainty={b.certainty}
                data-selected={b.id === selectedId || undefined}
                onClick={() => onBuildingTap(b.id)}
              >
                <rect x={-14} y={-11} width={28} height={22} rx={3} />
                <text textAnchor="middle" dominantBaseline="central">
                  {b.blockNo}
                </text>
              </g>
            ))}
          {drawing.you && (
            <circle cx={drawing.you[0]} cy={drawing.you[1]} r={8} className={styles.you} />
          )}
        </svg>
      )}
    </div>
  );
}
