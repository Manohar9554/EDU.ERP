import { useId, useRef } from 'react';
import Button from './Button';
import useDialogA11y from './useDialogA11y';

export default function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Delete',
  cancelLabel = 'Cancel',
  tone = 'danger',
  busy = false,
  onConfirm,
  onCancel,
}) {
  const dialogRef = useRef(null);
  const cancelRef = useRef(null);
  const titleId = useId();
  const descriptionId = useId();

  useDialogA11y({
    open,
    onClose: busy ? null : onCancel,
    containerRef: dialogRef,
    initialFocusRef: cancelRef,
  });

  if (!open) return null;

  return (
    <div
      className="erp-dialog-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel?.();
      }}
    >
      <div
        ref={dialogRef}
        className="erp-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
      >
        <div className="erp-dialog__copy">
          <h2 className="erp-dialog__title" id={titleId}>
            {title}
          </h2>
          {description ? (
            <p className="erp-dialog__description" id={descriptionId}>
              {description}
            </p>
          ) : null}
        </div>

        <div className="erp-dialog__actions">
          <Button
            ref={cancelRef}
            variant="ghost"
            onClick={onCancel}
            disabled={busy}
          >
            {cancelLabel}
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger' : 'primary'}
            onClick={onConfirm}
            loading={busy}
            loadingLabel="Saving..."
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
