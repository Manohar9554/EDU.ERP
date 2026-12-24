export default function BrandLogo({ size = 32, className = '' }) {
  return (
    <span
      className={`erp-brand-mark ${className}`.trim()}
      style={{ '--brand-size': `${size}px` }}
      aria-hidden="true"
    >
      <img
        src="/edu-erp-icon.svg"
        alt=""
        width={size}
        height={size}
        className="erp-brand-mark__img"
      />
    </span>
  );
}

export function BrandWordmark({ className = '' }) {
  return (
    <span className={`erp-wordmark ${className}`.trim()}>
      edu<span className="erp-wordmark__dot" aria-label="."><span className="visually-hidden">.</span></span>erp
    </span>
  );
}
