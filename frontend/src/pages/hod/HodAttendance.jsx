import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/authUtils';
import {
  closeHodAttendanceSession,
  loadHodAttendanceOverview,
  loadHodAttendanceSession,
  saveHodManualAttendance,
  updateHodGeofence,
} from '../../lib/hodApi';
import { formatShortDate } from '../../lib/formatUtils';
import Button from '../../shared/Button';
import LiveAttendanceSessionCard from '../../shared/LiveAttendanceSessionCard';
import Icon from '../../shared/icons';
import HodPageHeader from './HodPageHeader';
import './hod.css';

export default function HodAttendance() {
  const { hasPermission } = useAuth();
  const canMark = hasPermission('attendance:mark');

  const [overview, setOverview] = useState({ status: 'loading', data: null, error: '' });
  const [banner, setBanner] = useState(null);
  const [gpsBusy, setGpsBusy] = useState(false);

  const [geoModalOpen, setGeoModalOpen] = useState(false);
  const [geoLat, setGeoLat] = useState('');
  const [geoLng, setGeoLng] = useState('');
  const [geoRadius, setGeoRadius] = useState('150');
  const [geoSaving, setGeoSaving] = useState(false);
  const [geoError, setGeoError] = useState('');

  const [activeId, setActiveId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailBusy, setDetailBusy] = useState(false);
  const [draftMarks, setDraftMarks] = useState({});
  const [manualSaving, setManualSaving] = useState(false);
  const [closing, setClosing] = useState(false);

  const fetchOverview = useCallback(async () => {
    setOverview((s) => ({ ...s, status: s.data ? s.status : 'loading', error: '' }));
    try {
      const data = await loadHodAttendanceOverview();
      setOverview({ status: 'ready', data, error: '' });
      setActiveId((prev) => {
        if (prev) return prev;
        const activeSession = data.sessions?.find((s) => s.status === 'ACTIVE') || data.sessions?.[0];
        return activeSession ? activeSession.id : null;
      });
    } catch (err) {
      setOverview({ status: 'error', data: null, error: err.message || 'Unable to load attendance overview.' });
    }
  }, []);

  const fetchSessionDetail = useCallback(async (id) => {
    if (!id) {
      setDetail(null);
      return;
    }
    try {
      const payload = await loadHodAttendanceSession(id);
      setDetail({ ...payload, qr: null });
      setDraftMarks((prev) => {
        const next = {};
        for (const r of payload.roster || []) {
          next[r.studentProfileId] = r.status ?? prev[r.studentProfileId] ?? 'P';
        }
        return next;
      });
    } catch (err) {
      setBanner({ tone: 'bad', text: err.message || 'Unable to load session detail.' });
    }
  }, []);

  useEffect(() => {
    Promise.resolve().then(() => {
      fetchOverview();
    });
  }, [fetchOverview]);

  useEffect(() => {
    if (!activeId) return undefined;
    Promise.resolve().then(() => {
      setDetailBusy(true);
      fetchSessionDetail(activeId).finally(() => setDetailBusy(false));
    });
    return undefined;
  }, [activeId, fetchSessionDetail]);

  const captureBrowserGps = (onResult) => {
    if (!navigator.geolocation) {
      setBanner({ tone: 'bad', text: 'Geolocation is not supported in this browser.' });
      return;
    }
    setGpsBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsBusy(false);
        onResult(pos.coords.latitude.toFixed(6), pos.coords.longitude.toFixed(6));
      },
      (err) => {
        setGpsBusy(false);
        setBanner({
          tone: 'bad',
          text: err.message || 'Location permission denied. Enter campus latitude & longitude manually.',
        });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const handleCloseSession = async (markUnscannedAbsent) => {
    if (!detail?.session?.id) return;
    setClosing(true);
    try {
      const updated = await closeHodAttendanceSession(detail.session.id, markUnscannedAbsent);
      setDetail({ ...updated, qr: null });
      setBanner({
        tone: 'safe',
        text: markUnscannedAbsent
          ? 'Session closed and remaining students marked Absent.'
          : 'Attendance session closed.',
      });
      fetchOverview();
    } catch (err) {
      setBanner({ tone: 'bad', text: err.message || 'Unable to close session.' });
    } finally {
      setClosing(false);
    }
  };

  const handleSaveManual = async () => {
    if (!detail?.session?.id || !detail.roster?.length) return;
    setManualSaving(true);
    try {
      const records = detail.roster
        .filter((r) => !(r.markedVia === 'QR' && r.status === 'P'))
        .map((r) => ({
          studentProfileId: r.studentProfileId,
          status: draftMarks[r.studentProfileId] || 'P',
        }));
      if (records.length === 0) {
        setBanner({ tone: 'safe', text: 'All students in this session are already QR-verified.' });
        return;
      }
      const updated = await saveHodManualAttendance(detail.session.id, records);
      setDetail({ ...updated, qr: null });
      setBanner({ tone: 'safe', text: `Saved manual override for ${records.length} student(s).` });
      fetchOverview();
    } catch (err) {
      setBanner({ tone: 'bad', text: err.message || 'Failed to save attendance override.' });
    } finally {
      setManualSaving(false);
    }
  };

  const handleSaveGeofence = async (e) => {
    e.preventDefault();
    setGeoSaving(true);
    setGeoError('');
    try {
      await updateHodGeofence({
        campusLat: Number(geoLat),
        campusLng: Number(geoLng),
        geoRadiusMeters: Number(geoRadius || 150),
      });
      setGeoModalOpen(false);
      setBanner({ tone: 'safe', text: 'Department campus GPS geofence saved for Faculty QR sessions.' });
      fetchOverview();
    } catch (err) {
      setGeoError(err.message || 'Failed to save campus coordinates.');
    } finally {
      setGeoSaving(false);
    }
  };

  const openGeoModal = () => {
    const g = overview.data?.geofence;
    setGeoLat(g?.campusLat != null ? String(g.campusLat) : '');
    setGeoLng(g?.campusLng != null ? String(g.campusLng) : '');
    setGeoRadius(String(g?.geoRadiusMeters || 150));
    setGeoError('');
    setGeoModalOpen(true);
  };

  if (overview.status === 'loading') {
    return (
      <div className="erp-page">
        <div className="erp-skel h-12 w-64" />
        <div className="erp-skel h-48 mt-6" />
      </div>
    );
  }

  if (overview.status === 'error') {
    return (
      <div className="erp-page">
        <div className="erp-card hod-state" role="alert">
          <h2 className="erp-card-title">Unable to load Attendance Monitor</h2>
          <p>{overview.error}</p>
          <button type="button" className="erp-btn erp-btn--primary" onClick={fetchOverview}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  const geofence = overview.data?.geofence;
  const sessions = overview.data?.sessions || [];
  const defaulters = overview.data?.defaulters || [];

  return (
    <div className="erp-page hod-page">
      <HodPageHeader
        eyebrow="Attendance operations"
        title="Attendance Monitor"
        description="Department attendance oversight, manual overrides, campus GPS defaults, and below-75% defaulters"
        actions={
          canMark ? (
            <button type="button" className="erp-btn erp-btn--secondary" onClick={openGeoModal}>
              <Icon name="mapPin" size={16} />
              <span>
                {geofence?.campusLat != null
                  ? `Campus GPS (${geofence.geoRadiusMeters}m)`
                  : 'Set Campus GPS'}
              </span>
            </button>
          ) : null
        }
      />

      {banner && (
        <div className={`hod-banner ${banner.tone === 'safe' ? 'is-safe' : 'is-bad'}`} role="status">
          <span>{banner.text}</span>
          <button type="button" className="erp-icon-btn" onClick={() => setBanner(null)} aria-label="Dismiss">
            <Icon name="close" size={14} />
          </button>
        </div>
      )}

      {/* Selected Session Manual Override Panel (QR display intentionally omitted for HOD) */}
      {detail?.session && (
        <LiveAttendanceSessionCard
          detail={{ ...detail, session: { ...detail.session, mode: 'MANUAL' }, qr: null }}
          detailBusy={detailBusy}
          canMark={canMark}
          draftMarks={draftMarks}
          onChangeMark={(studentId, code) => {
            const targetRow = detail?.roster?.find((r) => r.studentProfileId === studentId);
            if (targetRow?.markedVia === 'QR' && targetRow?.status === 'P') return;
            setDraftMarks((prev) => ({ ...prev, [studentId]: code }));
          }}
          onMarkAll={(code) => {
            if (!detail?.roster) return;
            const next = {};
            for (const r of detail.roster) {
              next[r.studentProfileId] = r.markedVia === 'QR' && r.status === 'P' ? 'P' : code;
            }
            setDraftMarks(next);
          }}
          onSaveManual={handleSaveManual}
          manualSaving={manualSaving}
          onCloseSession={handleCloseSession}
          closing={closing}
          onBanner={setBanner}
        />
      )}

      <div className="hod-two-col">
        <section className="erp-card hod-section">
          <h2 className="erp-card-title">Department Attendance Sessions</h2>
          {sessions.length === 0 ? (
            <p className="hod-subtext">
              No attendance sessions recorded yet. Faculty launch live QR or manual roll-call sessions from the Faculty Portal.
            </p>
          ) : (
            <div className="hod-table-wrap">
              <table className="hod-table hod-table--compact">
                <thead>
                  <tr>
                    <th>Class &amp; Faculty</th>
                    <th>Mode</th>
                    <th className="num">Present</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.map((s) => (
                    <tr
                      key={s.id}
                      className={`hod-click-row ${s.id === activeId ? 'is-selected' : ''}`}
                      onClick={() => setActiveId(s.id)}
                    >
                      <td>
                        <strong className="erp-primary-cell">{s.subjectCode}</strong> · Div {s.divisionName}
                        <div className="hod-cell-sub erp-date-cell">
                          {s.facultyName} · {formatShortDate(s.sessionDate)}
                          {s.slotStartTime ? ` · ${s.slotStartTime}–${s.slotEndTime}` : ''}
                        </div>
                      </td>
                      <td>
                        <span className={`hod-status ${s.mode === 'QR' ? 'is-info' : 'is-neutral'}`}>
                          {s.mode}
                        </span>
                      </td>
                      <td className="num tabular-nums">
                        {s.presentCount}/{s.rosterCount ?? s.totalMarked}
                      </td>
                      <td>
                        <span className={`hod-status ${s.status === 'ACTIVE' ? 'is-safe' : 'is-neutral'}`}>
                          {s.status === 'ACTIVE' ? 'Live' : 'Closed'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="erp-card hod-section">
          <h2 className="erp-card-title">Below 75% attendance alert</h2>
          {defaulters.length === 0 ? (
            <p className="hod-subtext">All students in the department are at or above 75%.</p>
          ) : (
            <div className="hod-table-wrap">
              <table className="hod-table hod-table--compact">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Division</th>
                    <th className="num">Classes</th>
                    <th className="num">Overall</th>
                  </tr>
                </thead>
                <tbody>
                  {defaulters.map((d) => (
                    <tr key={d.studentProfileId}>
                      <td>
                        <strong className="erp-primary-cell">{d.studentName}</strong>
                        <div className="hod-cell-sub hod-mono">{d.rollNumber}</div>
                      </td>
                      <td>
                        Sem {d.semester} · {d.divisionName}
                      </td>
                      <td className="num tabular-nums">
                        {d.present}/{d.total}
                      </td>
                      <td className="num">
                        <span className="hod-status is-bad tabular-nums">{d.percent}%</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {geoModalOpen && (
        <div className="hod-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="geo-modal-title">
          <div className="hod-modal">
            <div className="hod-modal__head">
              <h2 className="erp-card-title" id="geo-modal-title">
                Department Campus GPS Defaults
              </h2>
              <button type="button" className="erp-icon-btn" onClick={() => setGeoModalOpen(false)} aria-label="Close">
                <Icon name="close" size={16} />
              </button>
            </div>

            <form className="hod-form" onSubmit={handleSaveGeofence}>
              <p className="hod-subtext">
                Faculty QR attendance uses these campus coordinates to verify student proximity (Wi-Fi IP is never checked).
              </p>

              <button
                type="button"
                className="erp-btn erp-btn--secondary"
                disabled={gpsBusy}
                onClick={() =>
                  captureBrowserGps((lat, lng) => {
                    setGeoLat(lat);
                    setGeoLng(lng);
                  })
                }
              >
                <Icon name="mapPin" size={15} />
                <span>{gpsBusy ? 'Detecting GPS…' : 'Use current device GPS'}</span>
              </button>

              <label className="hod-field">
                <span>Campus latitude</span>
                <input
                  type="number"
                  step="0.000001"
                  className="hod-input hod-mono"
                  value={geoLat}
                  onChange={(e) => setGeoLat(e.target.value)}
                  required
                />
              </label>

              <label className="hod-field">
                <span>Campus longitude</span>
                <input
                  type="number"
                  step="0.000001"
                  className="hod-input hod-mono"
                  value={geoLng}
                  onChange={(e) => setGeoLng(e.target.value)}
                  required
                />
              </label>

              <label className="hod-field">
                <span>Allowed radius (meters, 20–5000)</span>
                <input
                  type="number"
                  min={20}
                  max={5000}
                  className="hod-input hod-mono"
                  value={geoRadius}
                  onChange={(e) => setGeoRadius(e.target.value)}
                  required
                />
              </label>

              {geoError && <p className="hod-form-error" role="alert">{geoError}</p>}

              <div className="hod-form-actions">
                <button type="button" className="erp-btn erp-btn--ghost" onClick={() => setGeoModalOpen(false)}>
                  Cancel
                </button>
                <Button type="submit" variant="primary" loading={geoSaving} loadingLabel="Saving...">
                  Save Campus GPS
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
