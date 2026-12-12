import { useEffect, useRef } from 'react';

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

const dialogStack = [];

/**
 * Escape handling, focus trapping, body scroll lock and focus restore for
 * existing dialog markup. The last opened dialog owns Escape.
 */
export default function useDialogA11y({ open, onClose, containerRef, initialFocusRef }) {
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return undefined;

    const token = Symbol('dialog');
    dialogStack.push(token);
    const previousFocus = document.activeElement;
    const container = containerRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusables = () =>
      Array.from(container?.querySelectorAll(FOCUSABLE) || []).filter(
        (el) => el.getClientRects().length > 0
      );

    const focusInitial = () => {
      const target = initialFocusRef?.current || focusables()[0] || container;
      target?.focus?.();
    };
    requestAnimationFrame(focusInitial);

    const onKeyDown = (event) => {
      if (dialogStack[dialogStack.length - 1] !== token) return;

      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current?.();
        return;
      }

      if (event.key !== 'Tab' || !container) return;

      const elements = focusables();
      if (elements.length === 0) {
        event.preventDefault();
        container.focus?.();
        return;
      }

      const first = elements[0];
      const last = elements[elements.length - 1];
      const active = document.activeElement;

      if (event.shiftKey && (active === first || !container.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !container.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      const index = dialogStack.lastIndexOf(token);
      if (index !== -1) dialogStack.splice(index, 1);
      if (dialogStack.length === 0) document.body.style.overflow = previousOverflow;
      if (previousFocus?.focus && document.contains(previousFocus)) previousFocus.focus();
    };
  }, [open, containerRef, initialFocusRef]);
}
