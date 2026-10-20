import { useId } from 'react';
import { CertaintyBadge } from '../Badge/Badge';
import { BlockPlate } from '../BlockPlate/BlockPlate';
import type { Certainty } from '../certainty';
import { Icon, type IconName } from '../Icon/Icon';
import styles from './ResultRow.module.css';

/**
 * One search result. Leads with the block plate when the place is in a
 * numbered block, otherwise a pictogram. "Approximate" shows only when it
 * applies, so verified results stay quiet.
 */
export function ResultRow({
  block,
  icon = 'door',
  title,
  detail,
  endsAt,
  certainty,
  onSelect,
}: {
  block?: string;
  icon?: IconName;
  title: string;
  detail?: string;
  /** Where directions stop, e.g. "Directions go to the Block 34 main entrance". */
  endsAt?: string;
  certainty: Certainty;
  onSelect: () => void;
}) {
  const endsId = useId();
  return (
    <button
      type="button"
      className={styles.row}
      onClick={onSelect}
      aria-describedby={endsAt ? endsId : undefined}
    >
      {block ? (
        <BlockPlate number={block} certainty={certainty} decorative />
      ) : (
        <span className={styles.glyph} data-certainty={certainty} aria-hidden="true">
          <Icon name={icon} />
        </span>
      )}
      <span className={styles.text}>
        <span className={styles.titleLine}>
          <span className={styles.title}>{title}</span>
          {certainty === 'approximate' && <CertaintyBadge certainty="approximate" />}
        </span>
        {detail && <span className={styles.detail}>{detail}</span>}
        {endsAt && (
          <span id={endsId} className={styles.ends}>
            {endsAt}
          </span>
        )}
      </span>
    </button>
  );
}
