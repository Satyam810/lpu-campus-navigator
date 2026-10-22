import styles from './Skeleton.module.css';

/** Placeholder lines while something loads. Hidden from screen readers (the loading state is announced elsewhere). */
export function Skeleton({ lines = 2 }: { lines?: number }) {
  return (
    <span className={styles.skeleton} aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className={styles.line} />
      ))}
    </span>
  );
}
