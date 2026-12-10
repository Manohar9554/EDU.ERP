import { useRef } from 'react';

/**
 * Compact accessible segmented tablist with smooth sliding active indicator.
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
      className={`relative grid p-0.5 rounded-[var(--radius-control)] bg-[var(--bg-subtle)] ${className}`}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden="true"
        className="absolute top-0.5 bottom-0.5 left-0.5 rounded-[6px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] transition-transform duration-150 ease-out motion-reduce:transition-none pointer-events-none"
        style={{
          width: `calc((100% - 4px) / ${options.length})`,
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
            className={`relative z-10 min-h-[40px] sm:min-h-[32px] px-2.5 rounded-[6px] text-[13px] font-medium whitespace-nowrap transition-colors duration-150 cursor-pointer border-0 bg-transparent ${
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
