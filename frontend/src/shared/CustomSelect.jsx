import { Fragment, useEffect, useId, useRef, useState } from 'react';
import Icon from './icons';

/**
 * Accessible listbox select sharing unified 40px desktop / 44px mobile control styling & e3 menu elevation.
 */
export default function CustomSelect({
  label,
  value,
  options,
  onChange,
  icon = null,
  placeholder = 'Select',
  className = '',
  inlineLabel = false,
}) {
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const rootRef = useRef(null);
  const btnRef = useRef(null);
  const labelId = useId();
  const listId = useId();

  const normalized = options.map((opt) =>
    typeof opt === 'object' && opt !== null ? opt : { value: opt, label: String(opt) }
  );

  const selectedIndex = normalized.findIndex((o) => o.value === value);
  const current = selectedIndex >= 0 ? normalized[selectedIndex] : null;

  useEffect(() => {
    const onPointerDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  const isEmpty = normalized.length === 0;
  const menuOpen = open && !isEmpty;

  const toggleOpen = () => {
    if (isEmpty) return;
    setOpen((prev) => {
      const next = !prev;
      if (next) setActiveIdx(selectedIndex >= 0 ? selectedIndex : 0);
      return next;
    });
  };

  const selectIndex = (idx) => {
    const item = normalized[idx];
    if (!item) return;
    onChange(item.value);
    setOpen(false);
    btnRef.current?.focus();
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        setOpen(false);
        btnRef.current?.focus();
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!menuOpen) {
        if (!isEmpty) {
          setOpen(true);
          setActiveIdx(selectedIndex >= 0 ? selectedIndex : 0);
        }
      } else {
        setActiveIdx((i) => Math.min(i + 1, normalized.length - 1));
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!menuOpen) {
        if (!isEmpty) {
          setOpen(true);
          setActiveIdx(selectedIndex >= 0 ? selectedIndex : 0);
        }
      } else {
        setActiveIdx((i) => Math.max(i - 1, 0));
      }
      return;
    }
    if (e.key === 'Home' && menuOpen) {
      e.preventDefault();
      setActiveIdx(0);
      return;
    }
    if (e.key === 'End' && menuOpen) {
      e.preventDefault();
      setActiveIdx(normalized.length - 1);
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      if (menuOpen) {
        e.preventDefault();
        selectIndex(activeIdx);
      }
    }
  };

  return (
    <div
      ref={rootRef}
      onKeyDown={onKeyDown}
      className={`relative ${inlineLabel ? 'min-w-[140px]' : 'w-full'} ${className}`}
    >
      {!inlineLabel && label && (
        <span
          id={labelId}
          className="block text-[12px] font-medium leading-[16px] text-[var(--ink-secondary)] mb-1"
        >
          {label}
        </span>
      )}
      <button
        ref={btnRef}
        type="button"
        disabled={isEmpty}
        aria-haspopup="listbox"
        aria-expanded={menuOpen}
        aria-controls={menuOpen ? listId : undefined}
        aria-labelledby={label && !inlineLabel ? labelId : undefined}
        aria-label={inlineLabel ? label : undefined}
        onClick={toggleOpen}
        className="w-full min-w-0 min-h-[32px] h-[32px] px-3 flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-primary)] text-[14px] font-medium transition-colors duration-[150ms] ease-[var(--ease-out)] hover:bg-[var(--bg-hover)] disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:bg-[var(--bg-surface)] cursor-pointer text-left motion-reduce:transition-none"
      >
        <span className="flex items-center gap-2 min-w-0">
          {icon && (
            <span className="text-[var(--ink-muted)] shrink-0">
              <Icon name={icon} size={15} />
            </span>
          )}
          <span className="truncate">{current ? current.label : placeholder}</span>
        </span>
        <span
          className={`text-[var(--ink-muted)] shrink-0 transition-transform duration-[180ms] ease-[var(--ease-out)] motion-reduce:transition-none ${
            menuOpen ? 'rotate-180' : ''
          }`}
        >
          <Icon name="chevDown" size={14} />
        </span>
      </button>

      {menuOpen && (
        <ul
          id={listId}
          role="listbox"
          aria-label={label}
          className="absolute z-50 left-0 right-0 mt-1 p-1 rounded-[var(--radius-card)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-[var(--shadow-e1)] max-h-60 overflow-auto list-none m-0"
        >
          {normalized.map((opt, idx) => {
            const isSelected = opt.value === value;
            const isHighlighted = idx === activeIdx;
            const showGroup =
              Boolean(opt.group) && (idx === 0 || normalized[idx - 1]?.group !== opt.group);
            return (
              <Fragment key={String(opt.value)}>
                {showGroup && (
                  <li
                    role="presentation"
                    className={`px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)] select-none ${
                      idx === 0 ? 'pt-1.5' : 'pt-2.5 mt-1 border-t border-[var(--border-subtle)]'
                    }`}
                  >
                    {opt.group}
                  </li>
                )}
                <li
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => selectIndex(idx)}
                  className={`min-h-[32px] px-3 py-1 rounded-[var(--radius-chip)] text-[14px] flex items-center justify-between gap-2 cursor-pointer ${
                    isHighlighted
                      ? 'bg-[var(--bg-hover)] text-[var(--accent-text)]'
                      : 'text-[var(--ink-primary)]'
                  } ${isSelected ? 'font-semibold' : 'font-normal'}`}
                >
                  <span className="truncate">{opt.label}</span>
                  {isSelected && (
                    <span className="text-[var(--accent-text)] shrink-0">
                      <Icon name="check" size={14} />
                    </span>
                  )}
                </li>
              </Fragment>
            );
          })}
        </ul>
      )}
    </div>
  );
}
