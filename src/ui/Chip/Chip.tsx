import type { ReactNode } from 'react';
import styles from './Chip.module.css';

/** A filter you switch on and off (e.g. a category under the search box). */
export function Chip({
  selected,
  onChange,
  children,
}: {
  selected: boolean;
  onChange: (selected: boolean) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={styles.chip}
      aria-pressed={selected}
      onClick={() => onChange(!selected)}
    >
      {children}
    </button>
  );
}
