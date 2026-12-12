export default function BrandLogo({ size = 32, className = '' }) {
  const iconSize = Math.round(size * 0.625);

  return (
    <span
      className={`erp-brand-mark ${className}`.trim()}
      style={{ '--brand-size': `${size}px` }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 24 24"
        width={iconSize}
        height={iconSize}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M4.5 5.6C4.5 4.992 4.992 4.5 5.6 4.5H7.8V19.5H5.6C4.992 19.5 4.5 19.008 4.5 18.4V5.6Z"
          fill="currentColor"
        />
        <path
          d="M9.4 4.5H18.9C19.508 4.5 20 4.992 20 5.6V6.8C20 7.408 19.508 7.9 18.9 7.9H9.4V4.5Z"
          fill="currentColor"
        />
        <path
          d="M9.4 10.3H14.6C15.208 10.3 15.7 10.792 15.7 11.4V12.6C15.7 13.208 15.208 13.7 14.6 13.7H9.4V10.3Z"
          fill="currentColor"
        />
        <path
          d="M18.1 10.05L20.05 12L18.1 13.95L16.15 12L18.1 10.05Z"
          fill="currentColor"
          fillOpacity="0.82"
        />
        <path
          d="M9.4 16.1H18.9C19.508 16.1 20 16.592 20 17.2V18.4C20 19.008 19.508 19.5 18.9 19.5H9.4V16.1Z"
          fill="currentColor"
        />
      </svg>
    </span>
  );
}
