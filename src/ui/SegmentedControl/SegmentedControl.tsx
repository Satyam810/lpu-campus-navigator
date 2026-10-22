import { useRef } from 'react';
import styles from './SegmentedControl.module.css';

/** One choice out of a few (radio group). Arrow keys move and wrap, as screen reader users expect. */
export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const select = (i: number) => {
    const n = options.length;
    const next = options[((i % n) + n) % n];
    if (!next) return;
    onChange(next.value);
    refs.current[((i % n) + n) % n]?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} className={styles.group}>
      {options.map((o, i) => {
        const checked = o.value === value;
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            className={styles.option}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                e.preventDefault();
                select(i + 1);
              } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                e.preventDefault();
                select(i - 1);
              }
            }}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
