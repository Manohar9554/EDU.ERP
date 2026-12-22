import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  closeFacultyAttendanceSession,
  loadFacultyAttendanceSession,
  loadFacultyAttendanceWorkspace,
  saveFacultyManualAttendance,
  startFacultyAttendanceSession,
} from '../../lib/facultyApi';
import { formatShortDate } from '../../lib/formatUtils';
import Button from '../../shared/Button';
import CustomSelect from '../../shared/CustomSelect';
import LiveAttendanceSessionCard from '../../shared/LiveAttendanceSessionCard';
import Icon from '../../shared/icons';
import PageHeader from '../../shared/PageHeader';
import SegmentedControl from '../../shared/SegmentedControl';
import '../hod/hod.css';

const MODE_OPTIONS = [
  { value: 'QR', label: 'QR Attendance' },
  { value: 'MANUAL', label: 'Manual Roll Call' },
];

const DAY_NAMES = { 1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu', 5: 'Fri', 6: 'Sat' };

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function FacultyAttendance({ view = 'attendance' }) {
  const isSessionsView = view === 'sessions';
  const [workspace, setWorkspace] = useState({ status: 'loading', data: null, error: '' });
  const [banner, setBanner] = useState(null);

  const [targetKey, setTargetKey] = useState('');
  const [mode, setMode] = useState('QR');
  const [sessionDate, setSessionDate] = useState(todayIso);
  const [requireLocation, setRequireLocation] = useState(true);
  const [centerLat, setCenterLat] = useState('');
  const [centerLng, setCenterLng] = useState('');
  const [radiusMeters, setRadiusMeters] = useState('150');
  const [durationMinutes, setDurationMinutes] = useState('15');
  const [rotationSeconds, setRotationSeconds] = useState('15');
  const [starting, setStarting] = useState(false);
  const [gpsBusy, setGpsBusy] = useState(false);

  const [activeId, setActiveId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailBusy, setDetailBusy] = useState(false);
  const [draftMarks, setDraftMarks] = useState({});
  const [manualSaving, setManualSaving] = useState(false);
  const [closing, setClosing] = useState(false);

  const fetchWorkspace = useCallback(async () => {
    setWorkspace((s) => ({ ...s, status: s.data ? s.status : 'loading', error: '' }));
    try {
      const data = await loadFacultyAttendanceWorkspace();
      setWorkspace({ status: 'ready', data, error: '' });

      setTargetKey((prev) => {
        if (prev) return prev;
        if (data.timetableSlots?.length) return `slot:${data.timetableSlots[0].id}`;
        if (data.allocations?.length) return `alloc:${data.allocations[0].id}`;
        return '';
      });

      if (data.geofence) {
        setCenterLat((prev) => prev || (data.geofence.campusLat != null ? String(data.geofence.campusLat) : ''));
        setCenterLng((prev) => prev || (data.geofence.campusLng != null ? String(data.geofence.campusLng) : ''));
        setRadiusMeters((prev) => prev || String(data.geofence.geoRadiusMeters || 150));
      }

      setActiveId((prev) => {
        if (prev || isSessionsView) return prev;
        const activeSession = data.sessions?.find((s) => s.status === 'ACTIVE') || data.sessions?.[0];
        return activeSession ? activeSession.id : null;
      });
    } catch (err) {
      setWorkspace({ status: 'error', data: null, error: err.message || 'Unable to load faculty attendance.' });
    }
  }, [isSessionsView]);

  const fetchSessionDetail = useCallback(async (id) => {
    if (!id) {
      setDetail(null);
      return;
    }
    try {
      const payload = await loadFacultyAttendanceSession(id);
      setDetail(payload);
      if (payload?.session) {
        setWorkspace((prev) => {
          if (!prev.data?.sessions) return prev;
          return {
            ...prev,
            data: {
              ...prev.data,
              sessions: prev.data.sessions.map((s) =>
                s.id === payload.session.id
                  ? {
                      ...s,
                      status: payload.session.status,
                      presentCount: payload.session.presentCount,
                      absentCount: payload.session.absentCount,
                      totalMarked: payload.session.totalMarked,
                      rosterCount: payload.session.rosterCount ?? payload.roster?.length ?? s.rosterCount,
                    }
                  : s
              ),
            },
          };
        });
      }
      setDraftMarks((prev) => {
        const next = {};
        for (const r of payload.roster || []) {
          next[r.studentProfileId] = r.markedVia === 'QR' && r.status === 'P' ? 'P' : (r.status ?? prev[r.studentProfileId] ?? 'P');
        }
        return next;
      });
    } catch (err) {
      setBanner({ tone: 'bad', text: err.message || 'Unable to load session details.' });
    }
  }, []);

  useEffect(() => {
    Promise.resolve().then(() => {
      fetchWorkspace();
    });
  }, [fetchWorkspace]);

  useEffect(() => {
    if (!activeId) return undefined;
    Promise.resolve().then(() => {
      setDetailBusy(true);
      fetchSessionDetail(activeId).finally(() => setDetailBusy(false));
    });
    return undefined;
  }, [activeId, fetchSessionDetail]);

  useEffect(() => {
    if (!activeId || detail?.session?.status !== 'ACTIVE' || detail?.session?.mode !== 'QR') {
      return undefined;
    }
    const timer = setInterval(() => {
      fetchSessionDetail(activeId);
    }, 2000);
    return () => clearInterval(timer);
  }, [activeId, detail?.session?.status, detail?.session?.mode, fetchSessionDetail]);

  const targetOptions = useMemo(() => {
    const slotItems = (workspace.data?.timetableSlots || []).map((s) => ({
      value: `slot:${s.id}`,
      label: `${DAY_NAMES[s.dayOfWeek] || ''} ${s.startTime}–${s.endTime} · ${s.subjectCode} (${s.divisionName}${s.teachingGroupCode ? ` ${s.teachingGroupCode}` : ''}) · Rm ${s.roomCode}`,
    }));
    const allocItems = (workspace.data?.allocations || []).map((a) => ({
      value: `alloc:${a.id}`,
      label: `${a.subjectCode} · Div ${a.divisionName}${a.teachingGroupCode ? ` (${a.teachingGroupCode})` : ''} (Unscheduled)`,
    }));
    return [...slotItems, ...allocItems];
  }, [workspace.data]);

  const todayDow = useMemo(() => {
    const d = new Date().getDay();
    return d === 0 ? 7 : d;
  }, []);

  const todaysPeriods = useMemo(
    () => (workspace.data?.timetableSlots || []).filter((s) => s.dayOfWeek === todayDow),
    [workspace.data, todayDow]
  );

  const captureBrowserGps = () => {
    if (!navigator.geolocation) {
      setBanner({ tone: 'bad', text: 'Geolocation is not supported in this browser.' });
      return;
    }
    setGpsBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsBusy(false);
        const lat = pos.coords.latitude.toFixed(6);
        const lng = pos.coords.longitude.toFixed(6);
        setCenterLat(lat);
        setCenterLng(lng);
        setBanner({
          tone: 'safe',
          text: `Classroom GPS captured (${lat}, ${lng} · ±${Math.round(pos.coords.accuracy || 0)}m).`,
        });
      },
      (err) => {
        setGpsBusy(false);
        setBanner({
          tone: 'bad',
          text: err.message || 'Location permission denied. Enter latitude & longitude manually.',
        });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const launchSession = async ({ chosenTargetKey = targetKey, chosenMode = mode } = {}) => {
    if (!chosenTargetKey) {
      setBanner({ tone: 'bad', text: 'Select a timetable period or assigned class first.' });
      return;
    }
    const [kind, rawId] = chosenTargetKey.split(':');
    const numericId = Number(rawId);

    setStarting(true);
    setBanner(null);
    try {
      const payload = await startFacultyAttendanceSession({
        timetableSlotId: kind === 'slot' ? numericId : null,
        allocationId: kind === 'alloc' ? numericId : null,
        mode: chosenMode,
        sessionDate,
        requireLocation: chosenMode === 'QR' ? requireLocation : false,
        centerLat: centerLat ? Number(centerLat) : null,
        centerLng: centerLng ? Number(centerLng) : null,
        radiusMeters: Number(radiusMeters || 150),
        durationMinutes: Number(durationMinutes || 15),
        qrRotationSeconds: Number(rotationSeconds || 15),
      });
      setActiveId(payload.session.id);
      setDetail(payload);
      const nextMarks = {};
      for (const r of payload.roster || []) {
        nextMarks[r.studentProfileId] = r.status ?? 'P';
      }
      setDraftMarks(nextMarks);
      setBanner({
        tone: 'safe',
        text: `${chosenMode === 'QR' ? 'Live QR period session' : 'Manual roll call'} opened for ${payload.session.subjectCode}.`,
      });
      fetchWorkspace();
    } catch (err) {
      setBanner({ tone: 'bad', text: err.message || 'Could not start session.' });
    } finally {
      setStarting(false);
    }
  };

  const handleFormSubmit = (e) => {
    e.preventDefault();
    launchSession();
  };

  const handleCloseSession = async (markUnscannedAbsent) => {
    if (!detail?.session?.id) return;
    setClosing(true);
    try {
      const updated = await closeFacultyAttendanceSession(detail.session.id, markUnscannedAbsent);
      setDetail(updated);
      setBanner({
        tone: 'safe',
        text: markUnscannedAbsent
          ? 'Period closed and unscanned students marked Absent.'
          : 'QR attendance session closed.',
      });
      fetchWorkspace();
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
      const updated = await saveFacultyManualAttendance(detail.session.id, records);
      setDetail(updated);
      setBanner({ tone: 'safe', text: `Saved attendance for ${records.length} student(s).` });
      fetchWorkspace();
    } catch (err) {
      setBanner({ tone: 'bad', text: err.message || 'Failed to save manual attendance.' });
    } finally {
      setManualSaving(false);
    }
  };

  if (workspace.status === 'loading') {
    return (
      <div className="erp-page">
        <div className="erp-skel h-12 w-64" />
        <div className="erp-skel h-56 mt-6" />
      </div>
    );
  }

  if (workspace.status === 'error') {
    return (
      <div className="erp-page">
        <div className="erp-card hod-state" role="alert">
          <h2 className="erp-card-title">Unable to load Faculty Attendance</h2>
          <p>{workspace.error}</p>
          <button type="button" className="erp-btn erp-btn--primary" onClick={fetchWorkspace}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  const sessions = workspace.data?.sessions || [];

  if (isSessionsView) {
    return (
      <div className="erp-page hod-page">
        <PageHeader
          eyebrow="Faculty workspace"
          title="Recent Sessions"
          description="Review your past and live attendance sessions. Select a row to inspect or manage its roster."
        />

        {banner && (
          <div className={`hod-banner ${banner.tone === 'safe' ? 'is-safe' : 'is-bad'}`} role="status">
            <span>{banner.text}</span>
            <button type="button" className="erp-icon-btn" onClick={() => setBanner(null)} aria-label="Dismiss">
              <Icon name="close" size={14} />
            </button>
          </div>
        )}

        <section className="erp-card hod-section">
          <h2 className="erp-card-title">Your Recent Sessions</h2>
          {sessions.length === 0 ? (
            <p className="hod-subtext">You haven&apos;t started any attendance sessions yet.</p>
          ) : (
            <div className="hod-table-wrap">
              <table className="hod-table hod-table--compact">
                <thead>
                  <tr>
                    <th>Subject &amp; Period</th>
                    <th>Date</th>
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
                        {s.slotStartTime && (
                          <div className="hod-cell-sub">
                            {s.slotStartTime}–{s.slotEndTime} {s.slotRoomCode ? `· Rm ${s.slotRoomCode}` : ''}
                          </div>
                        )}
                      </td>
                      <td className="erp-date-cell">{formatShortDate(s.sessionDate)}</td>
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

        {activeId ? (
          <LiveAttendanceSessionCard
            detail={detail}
            detailBusy={detailBusy}
            canMark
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
        ) : null}
      </div>
    );
  }

  return (
    <div className="erp-page hod-page">
      <PageHeader
        eyebrow="Faculty workspace"
        title="Period Attendance & QR"
        description="Take period-by-period QR (GPS latitude/longitude, no IP restriction) or manual roll call"
      />

      {banner && (
        <div className={`hod-banner ${banner.tone === 'safe' ? 'is-safe' : 'is-bad'}`} role="status">
          <span>{banner.text}</span>
          <button type="button" className="erp-icon-btn" onClick={() => setBanner(null)} aria-label="Dismiss">
            <Icon name="close" size={14} />
          </button>
        </div>
      )}

      {/* Today's Published Timetable Periods */}
      <section className="erp-card hod-section" aria-labelledby="today-periods-title">
        <div className="hod-section__head">
          <div>
            <h2 className="erp-card-title" id="today-periods-title">
              Today&apos;s Scheduled Periods
            </h2>
            <p className="hod-subtext">
              Published periods assigned to you for {DAY_NAMES[todayDow] || 'today'}.
            </p>
          </div>
        </div>

        {todaysPeriods.length === 0 ? (
          <p className="hod-subtext">
            No published timetable periods scheduled for you today. Use the launcher below to open any assigned period or class.
          </p>
        ) : (
          <div className="hod-tt-grid">
            {todaysPeriods.map((p) => (
              <article key={p.id} className="hod-tt-card">
                <div className="hod-tt-card__top">
                  <span className="hod-mono hod-tt-time tabular-nums">
                    {p.startTime}–{p.endTime}
                  </span>
                  <span className="erp-chip">Rm {p.roomCode}</span>
                </div>
                <strong className="hod-tt-subj">
                  {p.subjectCode} · {p.subjectName}
                </strong>
                <div className="hod-tt-meta">
                  <span>
                    {p.programCode} Sem {p.semester} · Div {p.divisionName}
                    {p.teachingGroupCode ? ` (${p.teachingGroupCode})` : ''}
                  </span>
                </div>
                <div className="hod-tt-card__actions">
                  <button
                    type="button"
                    className="erp-btn erp-btn--secondary"
                    disabled={starting}
                    onClick={() => {
                      setTargetKey(`slot:${p.id}`);
                      setMode('QR');
                      launchSession({ chosenTargetKey: `slot:${p.id}`, chosenMode: 'QR' });
                    }}
                  >
                    <Icon name="qr" size={14} />
                    <span>Start QR</span>
                  </button>
                  <button
                    type="button"
                    className="erp-btn erp-btn--ghost"
                    disabled={starting}
                    onClick={() => {
                      setTargetKey(`slot:${p.id}`);
                      setMode('MANUAL');
                      launchSession({ chosenTargetKey: `slot:${p.id}`, chosenMode: 'MANUAL' });
                    }}
                  >
                    Manual
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Period / Class Launcher */}
      <section className="erp-card hod-section" aria-labelledby="fac-launch-title">
        <div className="hod-section__head">
          <div>
            <h2 className="erp-card-title" id="fac-launch-title">
              Launch Period Session
            </h2>
            <p className="hod-subtext">
              Pick any published period or assigned class and configure GPS check-in.
            </p>
          </div>
          <SegmentedControl label="Attendance mode" value={mode} options={MODE_OPTIONS} onChange={setMode} />
        </div>

        <form className="hod-att-launch" onSubmit={handleFormSubmit}>
          <div className="hod-att-launch__row">
            <div className="hod-field hod-att-launch__class">
              <CustomSelect
                label="Timetable Period or Class"
                value={targetKey}
                options={targetOptions}
                placeholder="No periods or classes assigned yet"
                onChange={setTargetKey}
              />
            </div>

            <label className="hod-field">
              <span>Date</span>
              <input
                type="date"
                className="hod-input"
                value={sessionDate}
                onChange={(e) => setSessionDate(e.target.value)}
                required
              />
            </label>

            {mode === 'QR' && (
              <>
                <label className="hod-field">
                  <span>Duration (min)</span>
                  <input
                    type="number"
                    min={2}
                    max={180}
                    className="hod-input"
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(e.target.value)}
                  />
                </label>
                <label className="hod-field">
                  <span>QR rotate (sec)</span>
                  <input
                    type="number"
                    min={5}
                    max={120}
                    className="hod-input"
                    value={rotationSeconds}
                    onChange={(e) => setRotationSeconds(e.target.value)}
                  />
                </label>
              </>
            )}
          </div>

          {mode === 'QR' && (
            <div className="hod-gps-box">
              <div className="hod-gps-box__head">
                <label className="hod-check">
                  <input
                    type="checkbox"
                    className="erp-checkbox"
                    checked={requireLocation}
                    onChange={(e) => setRequireLocation(e.target.checked)}
                  />
                  <span>Require student mobile GPS inside classroom radius (blocks home scans)</span>
                </label>

                <button
                  type="button"
                  className="erp-btn erp-btn--secondary"
                  disabled={gpsBusy}
                  onClick={captureBrowserGps}
                >
                  <Icon name="mapPin" size={15} />
                  <span>{gpsBusy ? 'Detecting GPS…' : 'Use my GPS'}</span>
                </button>
              </div>

              {requireLocation && (
                <div className="hod-gps-box__coords">
                  <label className="hod-field">
                    <span>Latitude</span>
                    <input
                      type="number"
                      step="0.000001"
                      className="hod-input hod-mono"
                      value={centerLat}
                      onChange={(e) => setCenterLat(e.target.value)}
                      required={requireLocation}
                    />
                  </label>
                  <label className="hod-field">
                    <span>Longitude</span>
                    <input
                      type="number"
                      step="0.000001"
                      className="hod-input hod-mono"
                      value={centerLng}
                      onChange={(e) => setCenterLng(e.target.value)}
                      required={requireLocation}
                    />
                  </label>
                  <label className="hod-field">
                    <span>Radius (meters)</span>
                    <input
                      type="number"
                      min={20}
                      max={5000}
                      className="hod-input hod-mono"
                      value={radiusMeters}
                      onChange={(e) => setRadiusMeters(e.target.value)}
                    />
                  </label>
                </div>
              )}
            </div>
          )}

          <div className="hod-form-actions">
            <Button
              type="submit"
              variant="primary"
              loading={starting}
              loadingLabel="Saving..."
              disabled={!targetOptions.length}
            >
              <Icon name={mode === 'QR' ? 'qr' : 'check'} size={16} />
              <span>{mode === 'QR' ? 'Launch Live QR Period' : 'Open Manual Roll Call'}</span>
            </Button>
          </div>
        </form>
      </section>

      <LiveAttendanceSessionCard
        detail={detail}
        detailBusy={detailBusy}
        canMark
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
    </div>
  );
}
