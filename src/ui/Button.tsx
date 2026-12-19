import type { AnchorHTMLAttributes, ButtonHTMLAttributes, MouseEvent, ReactNode, Ref } from 'react';
import { Link } from 'react-router-dom';
import { cx } from './cx';
import { Spinner } from './Spinner';
import styles from './Button.module.css';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'text';
export type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonOwnProps {
  /**
   * primary：一屏里唯一的主操作（酒红底、卡纸白字）；secondary：其他操作（卡纸上一圈雾蓝线）；
   * ghost：不抢眼的操作；text：低饱和蓝的文字按钮（「清空」「上一封」）；
   * danger：删除、撤销这类收不回来的操作。
   */
  variant?: ButtonVariant;
  /** sm 32px、md 40px（默认）、lg 48px。sm 的可点区域仍有 40px 高。 */
  size?: ButtonSize;
  /** 正在进行：显示转圈并暂时不可点，焦点不会丢。 */
  loading?: boolean;
  /** 进行中时替换按钮文字，例如「正在保存」。 */
  loadingText?: ReactNode;
  /** 文字前面的图标（lucide-react 图标，建议 size={16}）。 */
  iconStart?: ReactNode;
  /** 文字后面的图标。不要放箭头。 */
  iconEnd?: ReactNode;
  /** 占满一行。 */
  block?: boolean;
}

export type ButtonAsButtonProps = ButtonOwnProps &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'ref'> & {
    href?: undefined;
    ref?: Ref<HTMLButtonElement>;
  };

export type ButtonAsLinkProps = ButtonOwnProps &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'ref'> & {
    /** 传了 href 就渲染成 <a>，样式不变。HashRouter 下写 '#/path' 或用 useHref()。 */
    href: string;
    disabled?: boolean;
    ref?: Ref<HTMLAnchorElement>;
  };

export type ButtonProps = ButtonAsButtonProps | ButtonAsLinkProps;

/** 按钮。文字写清楚按下去会发生什么（「保存这段回忆」，而不是「提交」）。 */
export function Button(props: ButtonProps) {
  const {
    variant = 'secondary',
    size = 'md',
    loading = false,
    loadingText,
    iconStart,
    iconEnd,
    block = false,
    className,
    children,
    ...rest
  } = props;

  const classes = cx(
    styles.button,
    styles[variant],
    styles[size],
    block && styles.block,
    loading && styles.loading,
    className,
  );
  const content = (
    <>
      {loading ? (
        <span className={styles.icon}>
          <Spinner size={size === 'lg' ? 18 : 16} label="" />
        </span>
      ) : (
        iconStart != null && iconStart !== false && <span className={styles.icon}>{iconStart}</span>
      )}
      {(children != null || (loading && loadingText != null)) && (
        <span className={styles.label}>{loading && loadingText != null ? loadingText : children}</span>
      )}
      {!loading && iconEnd != null && iconEnd !== false && <span className={styles.icon}>{iconEnd}</span>}
    </>
  );

  if (typeof rest.href === 'string') {
    const { disabled, onClick, href, ref, ...anchorRest } = rest as ButtonAsLinkProps;
    const inert = disabled || loading;
    if (!inert && href.startsWith('#/')) {
      return <Link {...anchorRest} ref={ref} to={href.slice(1)} className={classes} onClick={onClick}>{content}</Link>;
    }
    return (
      <a
        {...anchorRest}
        ref={ref}
        className={classes}
        href={inert ? undefined : href}
        aria-disabled={inert || undefined}
        aria-busy={loading || undefined}
        role={inert ? 'link' : undefined}
        onClick={(e: MouseEvent<HTMLAnchorElement>) => {
          if (inert) {
            e.preventDefault();
            return;
          }
          onClick?.(e);
        }}
      >
        {content}
      </a>
    );
  }

  const { type = 'button', disabled, onClick, ref, ...buttonRest } = rest as ButtonAsButtonProps;
  return (
    <button
      {...buttonRest}
      ref={ref}
      type={type}
      className={classes}
      disabled={disabled}
      // 进行中用 aria-disabled 而不是 disabled：按钮不会从 Tab 顺序里消失，焦点也不会丢。
      aria-disabled={loading || undefined}
      aria-busy={loading || undefined}
      onClick={(e: MouseEvent<HTMLButtonElement>) => {
        if (loading) {
          e.preventDefault();
          return;
        }
        onClick?.(e);
      }}
    >
      {content}
    </button>
  );
}
