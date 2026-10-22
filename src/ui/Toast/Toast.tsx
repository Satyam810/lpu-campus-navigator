import styles from './Toast.module.css';

/** A short message near the bottom of the screen, read out politely. At most one action. */
export function Toast({
  message,
  actionLabel,
  onAction,
}: {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className={styles.toast}>
      <p role="status" className={styles.message}>
        {message}
      </p>
      {actionLabel && onAction && (
        <button type="button" className={styles.action} onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </div>
  );
}
