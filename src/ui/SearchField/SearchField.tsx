import { useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '../Icon/Icon';
import styles from './SearchField.module.css';

export function SearchField({
  label,
  placeholder,
  value,
  onChange,
  onSubmit,
  autoFocus = false,
  filter,
}: {
  /** Read by screen readers; the placeholder is only a hint. */
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  /** Focus the box when it appears (the search screen was just opened on purpose). */
  autoFocus?: boolean;
  /** An active filter (e.g. a category chip), shown inside the field so people know why they see a list. */
  filter?: { label: string; onRemove: () => void };
}) {
  const { t } = useTranslation();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const clear = () => {
    onChange('');
    input.current?.focus();
  };
  return (
    <form
      role="search"
      className={styles.field}
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit?.();
      }}
    >
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <span className={styles.icon}>
        <Icon name="search" />
      </span>
      {filter && (
        <button
          type="button"
          className={styles.filter}
          aria-label={t('ui.search.removeFilter', { name: filter.label })}
          onClick={() => {
            filter.onRemove();
            input.current?.focus();
          }}
        >
          {filter.label}
          <Icon name="close" size={16} />
        </button>
      )}
      <input
        ref={input}
        id={id}
        autoFocus={autoFocus}
        className={styles.input}
        type="search"
        inputMode="search"
        enterKeyHint="search"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && value !== '') {
            e.preventDefault();
            clear();
          }
        }}
      />
      {value !== '' && (
        <button
          type="button"
          className={styles.clear}
          aria-label={t('ui.search.clear')}
          onClick={clear}
        >
          <Icon name="close" size={20} />
        </button>
      )}
    </form>
  );
}
