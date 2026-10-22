import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { LngLat } from '../../core/geo/distance';
import type { CampusPack } from '../../core/pack/schema';
import type { CampusMap } from '../map/campus-map';
import { QuickMap } from '../map/QuickMap';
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
  onMapTap,
  selectedId,
}: {
  pack: CampusPack;
  lawns: LngLat[][];
  start: LngLat | null;
  onReady: (map: CampusMap | null) => void;
  onBuildingTap: (id: string) => void;
  /** Any tap on the full map, with where it was. */
  onMapTap?: (point: LngLat) => void;
  selectedId: string | null;
}) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [fading, setFading] = useState(false);
  const tap = useRef(onBuildingTap);
  const mapTap = useRef(onMapTap);
  const ready = useRef(onReady);
  // The map is created once with the first data; later data (e.g. a saved label)
  // is swapped in place, so the camera and selection stay where they are.
  const initialPack = useRef(pack);
  const latestPack = useRef(pack);
  const live = useRef<CampusMap | null>(null);
  useEffect(() => {
    tap.current = onBuildingTap;
    mapTap.current = onMapTap;
    ready.current = onReady;
  });
  useEffect(() => {
    latestPack.current = pack;
    if (live.current && pack !== initialPack.current) live.current.setPack(pack);
  }, [pack]);

  useEffect(() => {
    let map: CampusMap | undefined;
    let cancelled = false;
    void (async () => {
      try {
        // Let the screen and the quick map paint first: compiling the map library
        // takes the main thread for a while on slower phones.
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 0))),
        );
        if (cancelled) return;
        const mod = await import('../map/campus-map');
        performance.mark('map:code');
        if (cancelled || !box.current) return;
        if (!mod.canDrawMap()) throw new Error('no WebGL');
        map = mod.createCampusMap({
          container: box.current,
          pack: initialPack.current,
          onMapTap: (p) => mapTap.current?.(p),
          lawns,
          start,
          onBuildingTap: (id) => tap.current(id),
          labels: {
            block: (no) => t('ui.plate.label', { number: no }),
            name: (id) => pack.buildings.find((b) => b.id === id)?.name ?? id,
          },
          reducedMotion,
        });
        performance.mark('map:created');
        await map.ready;
        performance.mark('map:ready');
        if (cancelled) return;
        setState('ready');
        setFading(true); // the quick map fades out over the full map, then goes
        window.setTimeout(() => setFading(false), 300);
        live.current = map;
        // Data that changed while the map was loading.
        if (latestPack.current !== initialPack.current) map.setPack(latestPack.current);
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
      live.current = null;
      map?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- created once; data updates go through setPack
  }, [lawns, start, t]);

  return (
    <div className={styles.mapArea}>
      <div ref={box} className={styles.map} data-state={state} />
      {/* The quick map: tappable at once, and the fallback when WebGL is missing. */}
      {(state !== 'ready' || fading) && (
        <div className={styles.quickLayer} data-fading={fading || undefined}>
          <QuickMap
            pack={pack}
            lawns={lawns}
            start={start}
            selectedId={selectedId}
            onBuildingTap={(id) => tap.current(id)}
          />
        </div>
      )}
      {state !== 'ready' && (
        <p role="status" className={styles.placeholderText}>
          {state === 'failed' ? t('proto.noMap') : t('proto.loadingMap')}
        </p>
      )}
    </div>
  );
}
