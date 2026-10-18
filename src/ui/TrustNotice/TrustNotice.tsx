import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './TrustNotice.module.css';

/**
 * "Independent student project, not an official LPU service" disclaimer.
 * Dashed border: in this design system, dashed means "not verified".
 */
export function TrustNotice() {
  const { t } = useTranslation();
  const labelId = useId();
  return (
    <aside role="note" aria-labelledby={labelId} className={styles.notice}>
      <span id={labelId} className={styles.label}>
        {t('trust.label')}
      </span>
      <p className={styles.text}>{t('trust.text')}</p>
    </aside>
  );
}
