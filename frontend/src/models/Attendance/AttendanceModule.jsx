import { useCallback, useEffect, useState } from 'react';
import { loadStudentAttendance } from '../../lib/studentApi';
import Icon from '../../shared/icons';
import AttendanceDashboard from './AttendanceDashboard';
import QrCheckInModal from './QrCheckInModal';

function AttendanceSkeleton() {
  return (
    <section className="att erp-page" aria-busy="true" aria-label="Loading attendance">
      <header className="erp-page-header">
        <div className="erp-page-header__title-group">
          <div className="erp-skel h-[34px] w-52 rounded-[var(--radius-chip)]" />
          <div className="erp-skel h-[20px] w-72 rounded-[var(--radius-chip)]" />
        </div>
      </header>
      <div className="grid gap-6">
        <div className="erp-skel h-40" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="erp-skel h-96 lg:col-span-4" />
          <div className="erp-skel h-96 lg:col-span-8" />
        </div>
      </div>
    </section>
  );
}

function AttendanceState({ title, body, action, role }) {
  return (
    <section className="att erp-page">
      <header className="erp-page-header">
        <div className="erp-page-header__title-group">
          <h1 className="erp-page-title">Attendance</h1>
          <p className="erp-page-meta">Daily classes, course progress, and 75% target</p>
        </div>
      </header>
      <div className="att-empty erp-card" role={role}>
        <h3>{title}</h3>
        <p>{body}</p>
        {action && <div className="att-empty__actions">{action}</div>}
      </div>
    </section>
  );
}

export default function AttendanceModule({ theme = 'light', loadAttendance = loadStudentAttendance }) {
  const [state, setState] = useState({ status: 'loading', payload: null, error: '' });
  const [qrOpen, setQrOpen] = useState(false);

  const fetchIt = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) {
        setState((s) => ({ ...s, status: 'loading', error: '' }));
      }
      try {
        const payload = await loadAttendance();
        setState({
          status: payload?.records?.length ? 'ready' : 'empty',
          payload,
          error: '',
        });
      } catch (e) {
        if (!silent) {
          setState({
            status: 'error',
            payload: null,
            error: e?.message || 'Please check your connection and try again.',
          });
        }
      }
    },
    [loadAttendance]
  );

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) fetchIt();
    });
    return () => {
      cancelled = true;
    };
  }, [fetchIt]);

  let content;

  if (state.status === 'loading') {
    content = <AttendanceSkeleton />;
  } else if (state.status === 'error') {
    content = (
      <AttendanceState
        role="alert"
        title="Couldn't load your attendance"
        body={state.error}
        action={
          <button type="button" className="att-btn-primary" onClick={() => fetchIt()}>
            Try again
          </button>
        }
      />
    );
  } else if (state.status === 'empty') {
    content = (
      <AttendanceState
        title="No attendance recorded yet"
        body="Your teachers haven't marked attendance for this semester. Check back after your first class."
        action={
          <>
            <button type="button" className="att-btn-primary" onClick={() => setQrOpen(true)}>
              <Icon name="qr" size={16} />
              <span>Scan QR Attendance</span>
            </button>
            <button type="button" className="att-btn-ghost" onClick={() => fetchIt()}>
              Refresh
            </button>
          </>
        }
      />
    );
  } else {
    content = (
      <AttendanceDashboard
        records={state.payload.records}
        semester={state.payload.semester}
        startYear={state.payload.startYear}
        theme={theme}
        headerAction={
          <button type="button" className="att-btn-primary" onClick={() => setQrOpen(true)}>
            <Icon name="qr" size={16} />
            <span>Scan QR Attendance</span>
          </button>
        }
      />
    );
  }

  return (
    <>
      {content}
      <QrCheckInModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        onSuccess={() => fetchIt({ silent: true })}
      />
    </>
  );
}
