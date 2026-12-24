import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { formatShortDate } from '../lib/formatUtils';
import Button from './Button';
import Icon from './icons';

const STATUS_CHOICES = ['P', 'A', 'NA'];
const DAY_SHORT = { 1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu', 5: 'Fri', 6: 'Sat' };

/** Shared live QR display + manual roll-call card used by Faculty and HOD attendance consoles. */
export default function LiveAttendanceSessionCard({
  detail,
  detailBusy,
  canMark,
  draftMarks,
  onChangeMark,
  onMarkAll,
  onSaveManual,
  manualSaving,
  onCloseSession,
  closing,
  onBanner,
}) {
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copiedToken, setCopiedToken] = useState(false);

  const token = detail?.qr?.token || '';
  const activeSession = detail?.session || null;

  useEffect(() => {
    let cancelled = false;
    if (!token) {
      Promise.resolve().then(() => {
        if (!cancelled) setQrDataUrl('');
      });
      return () => {
        cancelled = true;
      };
    }
    QRCode.toDataURL(token, { width: 240, margin: 2, errorCorrectionLevel: 'M' })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  if (!activeSession) return null;

  const copyToken = async () => {
    if (!token) return;
    try {
      await navigator.clipboard.writeText(token);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 1800);
    } catch {
      if (onBanner) onBanner({ tone: 'bad', text: 'Clipboard copy not allowed.' });
    }
  };

  const slotLabel = activeSession.slotStartTime
    ? ` · ${DAY_SHORT[activeSession.slotDayOfWeek] || ''} ${activeSession.slotStartTime}–${activeSession.slotEndTime}${activeSession.slotRoomCode ? ` (${activeSession.slotRoomCode})` : ''}`
    : '';

  return (
    <section className="erp-card hod-section" aria-labelledby="active-session-heading">
      <div className="hod-section__head">
        <div>
          <h2 className="erp-card-title" id="active-session-heading">
            {activeSession.subjectCode} · {activeSession.subjectName}
          </h2>
          <p className="hod-subtext">
            {activeSession.programCode} Sem {activeSession.semester} · Div {activeSession.divisionName}
            {activeSession.teachingGroupCode ? ` (${activeSession.teachingGroupCode})` : ''}
            {slotLabel} · <span className="hod-mono">{formatShortDate(activeSession.sessionDate)}</span> ·{' '}
            {activeSession.requireLocation
              ? `GPS ${activeSession.radiusMeters}m (${activeSession.centerLat}, ${activeSession.centerLng})`
              : 'GPS check off'}
          </p>
        </div>

        <div className="hod-row-actions">
          <span className={`hod-status ${activeSession.status === 'ACTIVE' ? 'is-safe' : 'is-warn'}`}>
            {activeSession.status === 'ACTIVE' ? 'Live' : 'Closed'} · {activeSession.mode}
          </span>
          <span className={`erp-chip tabular-nums ${activeSession.presentCount > 0 ? 'erp-chip--safe' : ''}`}>
            {activeSession.presentCount}/{detail?.roster?.length || 0} Present
          </span>
          {canMark && activeSession.status === 'ACTIVE' && (
            <>
              <button
                type="button"
                className="erp-btn erp-btn--danger"
                disabled={closing}
                onClick={() => onCloseSession(false)}
              >
                Close QR
              </button>
              <button
                type="button"
                className="erp-btn erp-btn--secondary"
                disabled={closing}
                onClick={() => onCloseSession(true)}
              >
                Close &amp; Mark Absent
              </button>
            </>
          )}
        </div>
      </div>

      <div className={activeSession.mode === 'QR' && activeSession.status === 'ACTIVE' ? 'hod-session-split' : ''}>
        {activeSession.mode === 'QR' && activeSession.status === 'ACTIVE' && (
          <div className="hod-qr-stage">
            {qrDataUrl ? (
              <img src={qrDataUrl} alt="Rotating classroom QR attendance code" className="hod-qr-img" />
            ) : (
              <div className="erp-skel h-60 w-60" />
            )}
            <p className="hod-qr-privacy">
              Rotates every {detail?.qr?.rotationSeconds || activeSession.qrRotationSeconds}s · Opaque token only (no student PII) · One device per student
            </p>
            {token && (
              <div className="hod-qr-token-row">
                <code className="hod-mono hod-qr-code">{token}</code>
                <button type="button" className="erp-btn erp-btn--secondary" onClick={copyToken}>
                  <Icon name="qr" size={14} />
                  <span>{copiedToken ? 'Copied' : 'Copy code'}</span>
                </button>
              </div>
            )}
          </div>
        )}

        <div className="hod-roster-panel">
          <div className="hod-roster-bar">
            <span className="hod-subtext">
              {detailBusy ? 'Refreshing roster…' : 'Student roster (QR-verified Present scans are locked)'}
            </span>
            {canMark && detail?.roster?.length > 0 && detail.roster.some((st) => !(st.markedVia === 'QR' && st.status === 'P')) && (
              <div className="hod-row-actions">
                <button type="button" className="erp-btn erp-btn--secondary" onClick={() => onMarkAll('P')}>
                  <Icon name="checkCircle" size={14} />
                  <span>All Present</span>
                </button>
                <button type="button" className="erp-btn erp-btn--secondary" onClick={() => onMarkAll('A')}>
                  <Icon name="xCircle" size={14} />
                  <span>All Absent</span>
                </button>
                <Button
                  variant="primary"
                  loading={manualSaving}
                  loadingLabel="Saving..."
                  onClick={onSaveManual}
                >
                  <Icon name="check" size={14} />
                  <span>Save Manual Attendance</span>
                </Button>
              </div>
            )}
          </div>

          {detail?.roster?.length ? (
            <div className="hod-table-wrap">
              <table className="hod-table hod-table--compact">
                <thead>
                  <tr>
                    <th>Roll No</th>
                    <th>Student</th>
                    <th>Method</th>
                    <th className="num">Distance</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.roster.map((st) => {
                    const isQrLocked = st.markedVia === 'QR' && st.status === 'P';
                    const chosen = draftMarks[st.studentProfileId] || st.status || 'P';
                    return (
                      <tr key={st.studentProfileId}>
                        <td className="hod-mono">{st.rollNumber}</td>
                        <td>
                          <strong className="erp-primary-cell">{st.studentName}</strong>
                        </td>
                        <td>
                          {st.markedVia ? (
                            <span className={`hod-status ${st.markedVia === 'QR' ? 'is-safe' : 'is-info'}`}>
                              {st.markedVia}
                            </span>
                          ) : (
                            <span className="hod-status is-neutral">Unmarked</span>
                          )}
                        </td>
                        <td className="num tabular-nums hod-mono">
                          {st.distanceMeters != null ? `${Math.round(st.distanceMeters)} m` : '—'}
                        </td>
                        <td>
                          {isQrLocked ? (
                            <span
                              className="hod-status is-safe"
                              title="Verified via student QR scan — locked and cannot be altered"
                            >
                              <Icon name="checkCircle" size={13} />
                              <span>Present · Locked</span>
                            </span>
                          ) : (
                            <div className="hod-mark-group" role="group" aria-label={`Status for ${st.studentName}`}>
                              {STATUS_CHOICES.map((code) => (
                                <button
                                  key={code}
                                  type="button"
                                  disabled={!canMark}
                                  aria-pressed={chosen === code}
                                  aria-label={`Mark ${st.studentName} ${code === 'P' ? 'Present' : code === 'A' ? 'Absent' : 'Not applicable'}`}
                                  className={`hod-mark-btn ${chosen === code ? `is-${code}` : ''}`}
                                  onClick={() => onChangeMark(st.studentProfileId, code)}
                                >
                                  {code}
                                </button>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="hod-subtext">No active students found in this division/batch.</p>
          )}
        </div>
      </div>
    </section>
  );
}
