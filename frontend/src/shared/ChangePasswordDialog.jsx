import { useId, useRef, useState } from 'react';
import { apiFetch } from '../lib/api';
import useDialogA11y from './useDialogA11y';

const EMPTY_FORM = {
  currentPassword: '',
  newPassword: '',
  confirmPassword: '',
};

/**
 * Self-service password change dialog for any signed-in portal user.
 * The backend keeps the caller's current refresh session and revokes the rest.
 */
export default function ChangePasswordDialog({ open, onClose }) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [reveal, setReveal] = useState(false);

  const dialogRef = useRef(null);
  const currentInputRef = useRef(null);
  const titleId = useId();
  const errorId = useId();
  const hintId = useId();

  const reset = () => {
    setForm(EMPTY_FORM);
    setError('');
    setDone(false);
    setReveal(false);
    setBusy(false);
  };

  const close = () => {
    if (busy) return;
    reset();
    onClose?.();
  };

  useDialogA11y({
    open,
    onClose: busy ? null : close,
    containerRef: dialogRef,
    initialFocusRef: done ? undefined : currentInputRef,
  });

  if (!open) return null;

  const updateField = (field) => (event) => {
    setForm((prev) => ({ ...prev, [field]: event.target.value }));
    setError('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (busy) return;

    const currentPassword = form.currentPassword.trim();
    const newPassword = form.newPassword.trim();
    const confirmation = form.confirmPassword.trim();

    if (!currentPassword) {
      setError('Enter your current password.');
      return;
    }
    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmation) {
      setError('New password and confirmation do not match.');
      return;
    }
    if (newPassword === currentPassword) {
      setError('New password must be different from the current password.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      setForm(EMPTY_FORM);
      setDone(true);
    } catch (err) {
      setError(err?.message || 'Unable to change your password. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const type = reveal ? 'text' : 'password';

  return (
    <div
      className="erp-dialog-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) close();
      }}
    >
      <div
        ref={dialogRef}
        className="erp-dialog erp-password-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="erp-dialog__copy">
          <h2 className="erp-dialog__title" id={titleId}>
            Change password
          </h2>
          <p className="erp-dialog__description">
            {done
              ? 'Your password has been updated.'
              : 'Choose a new password for your account. Other devices will be signed out.'}
          </p>
        </div>

        {done ? (
          <>
            <div className="erp-password-success" role="status">
              <p>
                Your password has been changed. Use the new password the next time you sign in.
              </p>
            </div>
            <div className="erp-dialog__actions">
              <button
                ref={currentInputRef}
                type="button"
                className="erp-dialog__btn is-primary"
                onClick={close}
              >
                Done
              </button>
            </div>
          </>
        ) : (
          <form className="erp-password-form" onSubmit={handleSubmit} noValidate>
            <div className="erp-password-field">
              <label className="erp-password-label" htmlFor={`${titleId}-current`}>
                Current password
              </label>
              <input
                ref={currentInputRef}
                id={`${titleId}-current`}
                className="erp-password-input"
                type={type}
                value={form.currentPassword}
                onChange={updateField('currentPassword')}
                autoComplete="current-password"
                disabled={busy}
                required
              />
            </div>

            <div className="erp-password-field">
              <label className="erp-password-label" htmlFor={`${titleId}-new`}>
                New password
              </label>
              <input
                id={`${titleId}-new`}
                className="erp-password-input"
                type={type}
                value={form.newPassword}
                onChange={updateField('newPassword')}
                autoComplete="new-password"
                minLength={6}
                maxLength={128}
                aria-describedby={hintId}
                disabled={busy}
                required
              />
              <span className="erp-password-hint" id={hintId}>
                At least 6 characters.
              </span>
            </div>

            <div className="erp-password-field">
              <label className="erp-password-label" htmlFor={`${titleId}-confirm`}>
                Confirm new password
              </label>
              <input
                id={`${titleId}-confirm`}
                className="erp-password-input"
                type={type}
                value={form.confirmPassword}
                onChange={updateField('confirmPassword')}
                autoComplete="new-password"
                maxLength={128}
                disabled={busy}
                required
              />
            </div>

            <label className="erp-password-reveal" htmlFor={`${titleId}-reveal`}>
              <input
                id={`${titleId}-reveal`}
                type="checkbox"
                checked={reveal}
                onChange={(event) => setReveal(event.target.checked)}
                disabled={busy}
              />
              <span>Show passwords</span>
            </label>

            {error ? (
              <p className="erp-password-error" id={errorId} role="alert">
                {error}
              </p>
            ) : null}

            <div className="erp-dialog__actions">
              <button
                type="button"
                className="erp-dialog__btn is-ghost"
                onClick={close}
                disabled={busy}
              >
                Cancel
              </button>
              <button type="submit" className="erp-dialog__btn is-primary" disabled={busy}>
                {busy ? 'Changing…' : 'Change password'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
