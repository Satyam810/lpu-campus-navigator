import { useTranslation } from 'react-i18next';
import type { Certainty } from '../certainty';
import styles from './BlockPlate.module.css';

/**
 * The app's signature: a block number painted on a navy plate, like the
 * signs on campus buildings. The inner keyline is solid when the block's
 * location is verified and dashed when it is approximate.
 */
export function BlockPlate({
  number,
  certainty,
  size = 'md',
  decorative = false,
}: {
  number: string;
  certainty: Certainty;
  size?: 'sm' | 'md' | 'lg';
  /** True when the surrounding text already names the block. */
  decorative?: boolean;
}) {
  const { t } = useTranslation();
  const name =
    certainty === 'approximate'
      ? t('ui.plate.approximate', { number })
      : t('ui.plate.label', { number });
  return (
    <span
      className={styles.plate}
      data-size={size}
      data-certainty={certainty}
      data-digits={Math.min(number.length, 4)}
      {...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': name })}
    >
      <span className={styles.number}>{number}</span>
    </span>
  );
}
