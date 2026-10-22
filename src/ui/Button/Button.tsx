import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Icon, type IconName } from '../Icon/Icon';
import styles from './Button.module.css';

type NativeProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type' | 'className'>;
/** A plain button unless it submits a form on purpose. */
type ButtonType = 'button' | 'submit';

/**
 * primary: the one main action on a screen (navy plate, like a sign).
 * secondary: outlined. quiet: text only, for low-stakes actions.
 */
export function Button({
  variant = 'primary',
  icon,
  wide = false,
  loading = false,
  disabled,
  type = 'button',
  children,
  ...rest
}: NativeProps & {
  type?: ButtonType;
  variant?: 'primary' | 'secondary' | 'quiet';
  icon?: IconName;
  wide?: boolean;
  /** Shows a skeleton in place of the label and ignores taps until ready. */
  loading?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type={type}
      className={styles.button}
      data-variant={variant}
      data-wide={wide || undefined}
      data-loading={loading || undefined}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      {...rest}
    >
      {icon && <Icon name={icon} size={20} />}
      <span>{children}</span>
    </button>
  );
}

/** Round control floating over the map. `pressed` makes it an on/off toggle. */
export function IconButton({
  icon,
  label,
  pressed,
  ...rest
}: NativeProps & { icon: IconName; label: string; pressed?: boolean }) {
  return (
    <button
      type="button"
      className={styles.iconButton}
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      {...rest}
    >
      <Icon name={icon} />
    </button>
  );
}
