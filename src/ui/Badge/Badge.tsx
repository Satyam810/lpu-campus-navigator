import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Certainty } from '../certainty';
import { Icon } from '../Icon/Icon';
import styles from './Badge.module.css';

/** Solid outline = verified on the ground; dashed = approximate. */
export function CertaintyBadge({ certainty }: { certainty: Certainty }) {
  const { t } = useTranslation();
  return (
    <span className={styles.certainty} data-certainty={certainty}>
      {t(`ui.certainty.${certainty}`)}
    </span>
  );
}

export type OpenState = 'open' | 'closes-soon' | 'closed' | 'unknown';

/** Open now / closes soon / closed, in India time. The text says the hour; colour only supports it. */
export function OpenStatus({ state, children }: { state: OpenState; children: ReactNode }) {
  return (
    <span className={styles.status} data-state={state}>
      <Icon name="clock" size={16} />
      <span>{children}</span>
    </span>
  );
}
