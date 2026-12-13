import { useCallback, useEffect, useRef, useState } from 'react';
import {
  loadStudentNotificationDetail,
  loadStudentNotifications,
  markAllStudentNotificationsRead,
} from '../../lib/studentApi';
import SegmentedControl from '../../shared/SegmentedControl';
import Icon from '../../shared/icons';
import useDialogA11y from '../../shared/useDialogA11y';
import './notifications.css';

const FILTER_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'MARKS', label: 'Marks' },
  { value: 'ATTENDANCE', label: 'Attendance' },
  { value: 'MATERIAL', label: 'Materials' },
];

const CATEGORY_ICON = {
  MARKS: 'trophy',
  ATTENDANCE: 'alert',
  MATERIAL: 'book',
};

function formatTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function NotificationCenter({
  open,
  onClose,
  onOpenModel,
  onUnreadChange,
}) {
  const [category, setCategory] = useState('all');
  const [listState, setListState] = useState({ status: 'idle', notifications: [], unreadCount: 0, error: '' });
  const [detailState, setDetailState] = useState({ status: 'idle', payload: null, error: '' });
  const [markingAll, setMarkingAll] = useState(false);
  const [actionError, setActionError] = useState('');

  const drawerRef = useRef(null);
  const drawerCloseRef = useRef(null);
  const detailRef = useRef(null);
  const detailCloseRef = useRef(null);

  const closeDetail = useCallback(() => {
    setDetailState({ status: 'idle', payload: null, error: '' });
  }, []);

  useDialogA11y({
    open,
    onClose,
    containerRef: drawerRef,
    initialFocusRef: drawerCloseRef,
  });

  useDialogA11y({
    open: detailState.status !== 'idle',
    onClose: closeDetail,
    containerRef: detailRef,
    initialFocusRef: detailCloseRef,
  });

  const fetchNotifications = useCallback(
    async (cat = category, { silent = false } = {}) => {
      if (!silent) {
        setListState((s) => ({ ...s, status: s.notifications.length ? s.status : 'loading', error: '' }));
      }
      try {
        const res = await loadStudentNotifications(cat);
        const list = res.notifications || [];
        const unread = Number(res.unreadCount || 0);
        setListState({ status: 'ready', notifications: list, unreadCount: unread, error: '' });
        if (onUnreadChange) onUnreadChange(unread);
      } catch (err) {
        if (!silent) {
          setListState((s) => ({
            ...s,
            status: 'error',
            error: err.message || 'Unable to load notifications.',
          }));
        }
      }
    },
    [category, onUnreadChange]
  );

  // Fetch initial unread badge count on mount, reload when drawer opens/changes,
  // and poll quietly every 15s + window focus so new marks appear immediately.
  useEffect(() => {
    Promise.resolve().then(() => {
      fetchNotifications(category);
    });
    const timer = setInterval(() => {
      fetchNotifications(category, { silent: true });
    }, 15000);
    const handleFocus = () => fetchNotifications(category, { silent: true });
    window.addEventListener('focus', handleFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', handleFocus);
    };
  }, [category, fetchNotifications, open]);

  const handleMarkAllRead = async () => {
    setMarkingAll(true);
    setActionError('');
    try {
      await markAllStudentNotificationsRead();
      await fetchNotifications(category);
    } catch (err) {
      setActionError(err.message || 'Unable to mark notifications as read.');
    } finally {
      setMarkingAll(false);
    }
  };

  const handleOpenNotification = async (item) => {
    // Materials redirect straight to the Materials module after marking read
    if (item.category === 'MATERIAL') {
      try {
        await loadStudentNotificationDetail(item.id);
      } catch {
        // Still navigate cleanly even if read mark fails transiently
      }
      await fetchNotifications(category);
      onClose();
      if (onOpenModel) onOpenModel('materials');
      return;
    }

    setDetailState({ status: 'loading', payload: null, error: '' });
    try {
      const payload = await loadStudentNotificationDetail(item.id);
      setDetailState({ status: 'ready', payload, error: '' });
      fetchNotifications(category);
    } catch (err) {
      setDetailState({
        status: 'error',
        payload: null,
        error: err.message || 'Unable to load notification detail.',
      });
    }
  };

  const detailPayload = detailState.payload;
  const detailData = detailPayload?.detail;
  const detailCategory = detailPayload?.notification?.category;

  return (
    <>
      {open && (
        <div
          className="ntf-drawer-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ntf-drawer-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <aside className="ntf-drawer" ref={drawerRef} tabIndex={-1}>
            <div className="ntf-drawer__head">
              <div>
                <h2 className="erp-card-title" id="ntf-drawer-title">
                  Notifications
                </h2>
                <span className="ntf-unread-count tabular-nums">
                  {listState.unreadCount} unread
                </span>
              </div>
              <div className="ntf-drawer__actions">
                <button
                  type="button"
                  className="erp-btn erp-btn--ghost"
                  disabled={markingAll || listState.unreadCount === 0}
                  onClick={handleMarkAllRead}
                >
                  {markingAll ? 'Clearing…' : 'Mark all read'}
                </button>
                <button
                  ref={drawerCloseRef}
                  type="button"
                  className="erp-icon-btn"
                  onClick={onClose}
                  aria-label="Close notifications"
                >
                  <Icon name="close" size={16} />
                </button>
              </div>
            </div>

            <SegmentedControl
              label="Notification filter"
              value={category}
              options={FILTER_OPTIONS}
              onChange={setCategory}
            />

            {actionError && (
              <div className="ntf-action-error" role="alert">
                {actionError}
              </div>
            )}

            <div className="ntf-list">
              {listState.status === 'loading' && (
                <div className="grid gap-2">
                  <div className="erp-skel h-20" />
                  <div className="erp-skel h-20" />
                </div>
              )}

              {listState.status === 'error' && (
                <div className="ntf-empty" role="alert">
                  <span>{listState.error}</span>
                  <button type="button" className="erp-btn erp-btn--secondary" onClick={() => fetchNotifications(category)}>
                    Retry
                  </button>
                </div>
              )}

              {listState.status === 'ready' && listState.notifications.length === 0 && (
                <div className="ntf-empty">
                  <strong>No notifications yet</strong>
                  <span>
                    Published subject marks, absent / under 75% attendance alerts, and new study materials will appear here.
                  </span>
                </div>
              )}

              {listState.status === 'ready' &&
                listState.notifications.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`ntf-item ${item.isRead ? '' : 'is-unread'}`}
                    onClick={() => handleOpenNotification(item)}
                  >
                    <div className="ntf-item__top">
                      <span className="ntf-item__tag">
                        <Icon name={CATEGORY_ICON[item.category] || 'bell'} size={13} />
                        <span>{item.subjectCode || item.category}</span>
                      </span>
                      {!item.isRead && <span className="ntf-unread-dot" aria-label="Unread" />}
                    </div>
                    <p className="ntf-item__title">{item.title}</p>
                    <p className="ntf-item__msg">{item.message}</p>
                    <div className="ntf-item__meta">
                      <span>{item.actorName ? `By ${item.actorName}` : 'System'}</span>
                      <span>{formatTime(item.createdAt)}</span>
                    </div>
                  </button>
                ))}
            </div>
          </aside>
        </div>
      )}

      {/* Single-Subject Popup Modal (Marks or Attendance Alert) */}
      {detailState.status !== 'idle' && (
        <div
          className="ntf-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby={
            detailState.status === 'ready' && detailData
              ? 'ntf-detail-subject'
              : 'ntf-detail-dialog-title'
          }
          onClick={(e) => {
            if (e.target === e.currentTarget) closeDetail();
          }}
        >
          <div className="ntf-modal" ref={detailRef} tabIndex={-1}>
            <h2 className="visually-hidden" id="ntf-detail-dialog-title">
              Notification details
            </h2>
            {detailState.status === 'loading' && (
              <div className="grid gap-3">
                <div className="erp-skel h-8 w-52" />
                <div className="erp-skel h-32" />
              </div>
            )}

            {detailState.status === 'error' && (
              <div className="ntf-empty" role="alert">
                <span>{detailState.error}</span>
                <button
                  type="button"
                  className="erp-btn erp-btn--ghost"
                  onClick={() => closeDetail()}
                >
                  Close
                </button>
              </div>
            )}

            {detailState.status === 'ready' && detailCategory === 'MARKS' && detailData && (
              <>
                <div className="ntf-modal__head">
                  <div>
                    <span className="ntf-modal__code">{detailData.subjectCode}</span>
                    <h2 className="erp-card-title" id="ntf-detail-subject">
                      {detailData.subjectName}
                    </h2>
                    <p className="ntf-modal__sub">
                      Sem {detailData.semester} · {detailData.subjectType === 'practical' ? 'Practical' : `Theory (${detailData.subjectTotal})`}
                      {detailData.facultyName ? ` · Faculty: ${detailData.facultyName}` : ''}
                    </p>
                  </div>
                  <button
                    ref={detailCloseRef}
                    type="button"
                    className="erp-icon-btn"
                    onClick={() => closeDetail()}
                    aria-label="Close popup"
                  >
                    <Icon name="close" size={16} />
                  </button>
                </div>

                <div className="ntf-highlight-box">
                  <span>{detailPayload.notification.title}</span>
                  <span className={`ntf-badge ${detailData.sheetStatus === 'APPROVED' || detailData.sheetStatus === 'SUBMITTED' ? 'is-safe' : 'is-warn'}`}>
                    {detailData.sheetStatus === 'APPROVED' ? 'HOD Approved' : detailData.sheetStatus === 'SUBMITTED' ? 'Submitted' : 'Published Draft'}
                  </span>
                </div>

                <div className="ntf-comp-grid">
                  {detailData.fields
                    .filter((f) => f.k !== 'attendance')
                    .map((f) => {
                      const val = detailData.marks?.[f.k];
                      const hasVal = val !== undefined && val !== null && val !== '';
                      const isChanged = (detailData.changedComponents || []).includes(f.k);
                      return (
                        <div key={f.k} className={`ntf-comp-card ${isChanged ? 'is-changed' : ''}`}>
                          <span>{f.label}</span>
                          <strong>{hasVal ? val : 'Pending'}</strong>
                          <small>out of {f.max}</small>
                        </div>
                      );
                    })}
                  <div className="ntf-comp-card">
                    <span>Best Internal</span>
                    <strong>{detailData.calc.best}</strong>
                    <small>out of {detailData.calc.bestMax ?? 20}</small>
                  </div>
                  <div
                    className={`ntf-comp-card ${
                      (detailData.changedComponents || []).includes('attendance') ? 'is-changed' : ''
                    }`}
                  >
                    <span>Attendance ({detailData.attPct}%)</span>
                    <strong>
                      {detailData.marks?.attendance !== undefined &&
                      detailData.marks?.attendance !== null &&
                      detailData.marks?.attendance !== ''
                        ? detailData.calc.am
                        : 'Pending'}
                    </strong>
                    <small>out of {detailData.calc.attMax ?? 5}</small>
                  </div>
                </div>

                <div className="ntf-total-bar">
                  <div className="ntf-total-bar__label">
                    <strong>
                      Current Internal Total
                      {detailData.calc.isComplete === false ? ' (Partial)' : ''}
                    </strong>
                    <span>Only marks for {detailData.subjectCode} are shown here</span>
                  </div>
                  <span className="ntf-total-bar__val tabular-nums">
                    {detailData.calc.total} / {detailData.calc.internalMax}
                  </span>
                </div>

                <div className="ntf-modal__foot">
                  <button
                    type="button"
                    className="erp-btn erp-btn--primary"
                    onClick={() => closeDetail()}
                  >
                    Close
                  </button>
                </div>
              </>
            )}

            {detailState.status === 'ready' && detailCategory === 'ATTENDANCE' && detailData && (
              <>
                <div className="ntf-modal__head">
                  <div>
                    <span className="ntf-modal__code">{detailData.subjectCode}</span>
                    <h2 className="erp-card-title" id="ntf-detail-subject">
                      {detailData.subjectName}
                    </h2>
                    <p className="ntf-modal__sub">
                      Attendance alert{detailData.sessionDate ? ` · ${detailData.sessionDate}` : ''}
                      {detailData.facultyName ? ` · Marked by ${detailData.facultyName}` : ''}
                    </p>
                  </div>
                  <button
                    ref={detailCloseRef}
                    type="button"
                    className="erp-icon-btn"
                    onClick={() => closeDetail()}
                    aria-label="Close popup"
                  >
                    <Icon name="close" size={16} />
                  </button>
                </div>

                <div className="ntf-total-bar">
                  <div className="ntf-total-bar__label">
                    <strong>Course Attendance</strong>
                    <span className="tabular-nums">
                      {detailData.present} / {detailData.total} classes attended (75% required)
                    </span>
                  </div>
                  <span className={`ntf-badge ${detailData.belowThreshold ? 'is-bad' : 'is-warn'} tabular-nums`}>
                    {detailData.coursePercent}% {detailData.belowThreshold ? '· Below 75%' : '· Absent'}
                  </span>
                </div>

                <div className="ntf-modal__foot">
                  <button
                    type="button"
                    className="erp-btn erp-btn--ghost"
                    onClick={() => closeDetail()}
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    className="erp-btn erp-btn--primary"
                    onClick={() => {
                      closeDetail();
                      onClose();
                      if (onOpenModel) onOpenModel('attendance');
                    }}
                  >
                    Open Attendance
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
