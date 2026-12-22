import { useRef } from 'react';

/**
 * Minimal underline tablist that blends into the surrounding surface while
 * preserving full keyboard navigation (ArrowLeft / ArrowRight / Home / End).
 */
export default function SegmentedControl({ label, value, options, onChange, className = '' }) {
  const btnRefs = useRef([]);

  const onKeyDown = (e, idx) => {
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    let next = idx;
    if (e.key === 'ArrowRight') next = (idx + 1) % options.length;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + options.length) % options.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = options.length - 1;
    onChange(options[next].value);
    btnRefs.current[next]?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label={label}
      className={`erp-tabs ${className}`.trim()}
    >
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
            className={`erp-tab ${selected ? 'is-active' : ''}`.trim()}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
