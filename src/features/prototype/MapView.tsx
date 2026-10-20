import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { LngLat } from '../../core/geo/distance';
import type { CampusPack } from '../../core/pack/schema';
import type { CampusMap } from '../map/campus-map';
import styles from './Prototype.module.css';

const reducedMotion = () =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/**
 * The live map. MapLibre is loaded only here (its own code chunk); until it is
 * ready a faded outline of the campus shows instead of a blank screen.
 */
export function MapView({
  pack,
  lawns,
  start,
  onReady,
  onBuildingTap,
}: {
  pack: CampusPack;
  lawns: LngLat[][];
  start: LngLat;
  onReady: (map: CampusMap | null) => void;
  onBuildingTap: (id: string) => void;
}) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const tap = useRef(onBuildingTap);
  const ready = useRef(onReady);
  useEffect(() => {
    tap.current = onBuildingTap;
    ready.current = onReady;
  });

  useEffect(() => {
    let map: CampusMap | undefined;
    let cancelled = false;
    void (async () => {
      try {
        const mod = await import('../map/campus-map');
        if (cancelled || !box.current) return;
        if (!mod.canDrawMap()) throw new Error('no WebGL');
        map = mod.createCampusMap({
          container: box.current,
          pack,
          lawns,
          start,
          onBuildingTap: (id) => tap.current(id),
          labels: {
            block: (no) => t('ui.plate.label', { number: no }),
            name: (id) => pack.buildings.find((b) => b.id === id)?.name ?? id,
          },
          reducedMotion,
        });
        await map.ready;
        if (cancelled) return;
        setState('ready');
        ready.current(map);
      } catch (error) {
        console.error('Campus map could not start:', error); // error tracking arrives in M7
        if (!cancelled) {
          setState('failed');
          ready.current(null);
        }
      }
    })();
    // Repaint when the theme changes (phone setting or the theme switch).
    const repaint = () => map?.repaint();
    const observer = new MutationObserver(repaint);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    const queries = ['(prefers-color-scheme: dark)', '(prefers-contrast: more)'].map((q) =>
      window.matchMedia(q),
    );
    for (const q of queries) q.addEventListener('change', repaint);
    return () => {
      cancelled = true;
      observer.disconnect();
      for (const q of queries) q.removeEventListener('change', repaint);
      map?.destroy();
    };
  }, [pack, lawns, start, t]);

  return (
    <div className={styles.mapArea}>
      <div ref={box} className={styles.map} data-state={state} />
      {state !== 'ready' && <CampusPlaceholder pack={pack} failed={state === 'failed'} />}
    </div>
  );
}

/** Faded campus outlines while the map loads (or if it cannot be drawn). */
function CampusPlaceholder({ pack, failed }: { pack: CampusPack; failed: boolean }) {
  const { t } = useTranslation();
  const [w, s, e, n] = pack.campus.bounds;
  const x = (lng: number) => ((lng - w) / (e - w)) * 100;
  const y = (lat: number) => ((n - lat) / (n - s)) * 100;
  return (
    <div className={styles.placeholder} data-failed={failed || undefined}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        {pack.buildings.map((b) => (
          <polygon
            key={b.id}
            points={(b.footprint[0] ?? []).map(([lng, lat]) => `${x(lng)},${y(lat)}`).join(' ')}
          />
        ))}
      </svg>
      <p role="status" className={styles.placeholderText}>
        {failed ? t('proto.noMap') : t('proto.loadingMap')}
      </p>
    </div>
  );
}
