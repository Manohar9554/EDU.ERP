import { useRef } from 'react';

/**
 * Accessible segmented tablist matching 40px desktop / 44px mobile control height & 10px radius.
 */
export default function SegmentedControl({ label, value, options, onChange, className = '' }) {
  const btnRefs = useRef([]);
  const activeIdx = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );

  const onKeyDown = (e, idx) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const dir = e.key === 'ArrowRight' ? 1 : -1;
    const next = (idx + dir + options.length) % options.length;
    onChange(options[next].value);
    btnRefs.current[next]?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label={label}
      className={`relative grid p-1 min-h-[44px] rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] ${className}`}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden="true"
        className="absolute top-1 bottom-1 left-1 rounded-[var(--radius-chip)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-e1)] transition-transform duration-[180ms] ease-[var(--ease-out)] motion-reduce:transition-none pointer-events-none"
        style={{
          width: `calc((100% - 8px) / ${options.length})`,
          transform: `translateX(${activeIdx * 100}%)`,
        }}
      />
      {options.map((opt, idx) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(opt.value)}
            onKeyDown={(e) => onKeyDown(e, idx)}
            className={`relative z-10 min-h-[44px] px-1 sm:px-3 rounded-[var(--radius-chip)] text-[length:var(--text-label)] sm:text-[length:var(--text-body)] leading-[var(--text-label-line)] sm:leading-[var(--text-body-line)] font-medium whitespace-normal sm:whitespace-nowrap text-center cursor-pointer border-0 bg-transparent ${
              selected ? 'text-[var(--ink-primary)] font-semibold' : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
