import { useTranslation } from 'react-i18next';
import { CertaintyBadge } from '../Badge/Badge';
import type { Certainty } from '../certainty';
import styles from './FingerpostBlade.module.css';

/**
 * One way into a building, drawn like the blade of a campus fingerpost:
 * the walking minutes are the big figure. Solid outline = verified entrance,
 * dashed = approximate. Tapping it picks that entrance for directions.
 */
export function FingerpostBlade({
  name,
  detail,
  minutes,
  certainty,
  best = false,
  chosen = false,
  loading = false,
  onPick,
}: {
  name: string;
  detail?: string;
  minutes?: number;
  certainty: Certainty;
  best?: boolean;
  chosen?: boolean;
  loading?: boolean;
  onPick: () => void;
}) {
  const { t } = useTranslation();
  // Explicit name, in the same order as the visible text (so "label in name" holds).
  const label = [
    name,
    certainty === 'approximate' ? t('ui.certainty.approximate') : undefined,
    detail,
    loading
      ? undefined
      : minutes === undefined
        ? t('ui.blade.unknown')
        : t('ui.blade.minutes', { count: minutes }),
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <button
      type="button"
      aria-label={label}
      className={styles.blade}
      data-certainty={certainty}
      data-chosen={chosen || undefined}
      aria-busy={loading || undefined}
      disabled={loading}
      onClick={onPick}
    >
      <span className={styles.body}>
        {best && <span className={styles.route} aria-hidden="true" />}
        <span className={styles.text}>
          <span className={styles.name}>{name}</span>{' '}
          {(detail || certainty === 'approximate') && (
            <span className={styles.detail}>
              {certainty === 'approximate' ? <CertaintyBadge certainty="approximate" /> : null}
              {detail}
            </span>
          )}{' '}
        </span>{' '}
        <span className={styles.minutes}>
          {loading ? (
            <span className={styles.skeleton} />
          ) : (
            <>
              <b>{minutes ?? '–'}</b> <small>{t('ui.blade.min')}</small>
            </>
          )}
        </span>
      </span>
      <svg className={styles.tip} viewBox="0 0 20 64" preserveAspectRatio="none" aria-hidden="true">
        <path className={styles.tipFill} d="M0 0 L19 32 L0 64 Z" />
        <path className={styles.tipLine} d="M0 0.75 L18.6 32 L0 63.25" />
      </svg>
    </button>
  );
}
