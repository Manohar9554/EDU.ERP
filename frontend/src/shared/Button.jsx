import { forwardRef } from 'react';

const VARIANT_CLASSES = {
  primary: 'erp-btn--primary',
  secondary: 'erp-btn--secondary',
  ghost: 'erp-btn--ghost',
  danger: 'erp-btn--danger',
};

/**
 * Shared button primitive backed by index.css component tokens.
 * Supports consistent height (32px), 8px radius, focus ring, and width-preserving loading state.
 */
export const Button = forwardRef(function Button(
  {
    variant = 'secondary',
    size = 'md',
    loading = false,
    loadingLabel = 'Saving...',
    disabled = false,
    className = '',
    type = 'button',
    children,
    ...rest
  },
  ref
) {
  const classes = [
    'erp-btn',
    VARIANT_CLASSES[variant] || VARIANT_CLASSES.secondary,
    size === 'sm' ? 'erp-btn--sm' : '',
    loading ? 'is-loading' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      ref={ref}
      type={type}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      <span className="erp-btn__sizer">{children}</span>
      {loading && (
        <span className="erp-btn__loader">
          <span className="erp-spinner" aria-hidden="true" />
          <span>{loadingLabel}</span>
        </span>
      )}
    </button>
  );
});

/**
 * Shared square icon button (32px desktop, 44px mobile touch hit target via ::after).
 */
export const IconButton = forwardRef(function IconButton(
  { variant = 'secondary', className = '', type = 'button', children, ...rest },
  ref
) {
  const classes = [
    'erp-icon-btn',
    variant === 'ghost' ? 'erp-icon-btn--ghost' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button ref={ref} type={type} className={classes} {...rest}>
      {children}
    </button>
  );
});

export default Button;
