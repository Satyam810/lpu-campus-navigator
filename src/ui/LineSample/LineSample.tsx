import styles from './LineSample.module.css';

export type LineKind = 'route' | 'route-approx' | 'path' | 'path-approx';

/**
 * How lines are drawn on the map, as a small legend sample. The route is
 * sarson yellow with a navy casing; approximate stretches are dashed.
 */
export function LineSample({ kind, label }: { kind: LineKind; label: string }) {
  const route = kind.startsWith('route');
  const approx = kind.endsWith('approx');
  return (
    <svg className={styles.sample} viewBox="0 0 64 16" role="img" aria-label={label}>
      {route && <path className={styles.casing} d="M4 8h56" />}
      <path
        className={route ? styles.route : styles.path}
        d="M4 8h56"
        {...(approx ? { strokeDasharray: route ? '7 5' : '4 4' } : {})}
      />
    </svg>
  );
}
