import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  approveHodScores,
  loadHodScoreDetail,
  loadHodScoresQueue,
  returnHodScores,
} from '../../lib/hodApi';
import { formatShortDateTime } from '../../lib/formatUtils';
import Button from '../../shared/Button';
import CustomSelect from '../../shared/CustomSelect';
import Icon from '../../shared/icons';
import HodPageHeader from './HodPageHeader';

const PAGE_SIZE = 25;

const STATUS_OPTIONS = [
  { value: 'ACTION', label: 'Needs action' },
  { value: 'SUBMITTED', label: 'Pending verification' },
  { value: 'RETURNED', label: 'Returned to faculty' },
  { value: 'DRAFT', label: 'In draft' },
  { value: 'APPROVED', label: 'Approved archive' },
  { value: 'ALL', label: 'All records' },
];

function groupKeyForRow(row) {
  const year = row.academicYearLabel || 'Academic year';
  const term = row.termLabel || 'Term';
  return `${row.termId || year}::${row.programName || ''}::${row.semester || ''}::${row.divisionName || ''}::${year} ${term}`;
}

function buildRowGroups(rows) {
  const map = new Map();
  for (const row of rows) {
    const key = groupKeyForRow(row);
    if (!map.has(key)) {
      map.set(key, {
        key,
        title: `${row.divisionName} · ${row.programName} Sem ${row.semester}`,
        subtitle: [row.academicYearLabel, row.termLabel].filter(Boolean).join(' · '),
        termIsActive: Boolean(row.termIsActive),
        rows: [],
      });
    }
    map.get(key).rows.push(row);
  }
  return [...map.values()].sort((a, b) => Number(b.termIsActive) - Number(a.termIsActive));
}

function approvalBadge(status) {
  switch (status) {
    case 'APPROVED':
      return { cls: 'is-safe', label: 'Approved' };
    case 'SUBMITTED':
      return { cls: 'is-warn', label: 'Submitted · Pending' };
    case 'RETURNED':
      return { cls: 'is-bad', label: 'Returned' };
    default:
      return { cls: 'is-neutral', label: 'Draft' };
  }
}

export default function HodScoresVerification() {
  const [queueState, setQueueState] = useState({
    status: 'loading',
    summary: { total: 0, submitted: 0, returned: 0, approved: 0, draft: 0 },
    filters: { terms: [], semesters: [], divisions: [] },
    pagination: { total: 0, limit: PAGE_SIZE, offset: 0, hasMore: false },
    queue: [],
    error: '',
  });
  const [statusFilter, setStatusFilter] = useState('ACTION');
  const [termFilter, setTermFilter] = useState('all');
  const [semesterFilter, setSemesterFilter] = useState('all');
  const [divisionFilter, setDivisionFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [openArchiveGroups, setOpenArchiveGroups] = useState(() => new Set());
  const queueReqIdRef = useRef(0);

  const [searchParams, setSearchParams] = useSearchParams();
  const rawApprovalParam = searchParams.get('approval');
  const selectedId =
    rawApprovalParam && /^\d+$/.test(rawApprovalParam) ? Number(rawApprovalParam) : null;
  const [detailState, setDetailState] = useState({
    status: 'idle',
    approval: null,
    students: [],
    reviews: [],
    error: '',
  });

  const [banner, setBanner] = useState({ type: '', text: '' });
  const [actionBusy, setActionBusy] = useState(false);

  const [returnModalOpen, setReturnModalOpen] = useState(false);
  const [returnReason, setReturnReason] = useState('');
  const [returnError, setReturnError] = useState('');

  const returnModalId = useId();
  const returnReasonId = useId();

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchQuery.trim());
      setOffset(0);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const loadQueue = useCallback(async () => {
    const reqId = queueReqIdRef.current + 1;
    queueReqIdRef.current = reqId;
    setQueueState((prev) => ({
      ...prev,
      status: prev.status === 'ready' ? 'ready' : 'loading',
      error: '',
    }));
    try {
      const payload = await loadHodScoresQueue({
        status: statusFilter,
        termId: termFilter !== 'all' ? termFilter : undefined,
        semester: semesterFilter !== 'all' ? semesterFilter : undefined,
        divisionId: divisionFilter !== 'all' ? divisionFilter : undefined,
        q: debouncedQuery || undefined,
        limit: PAGE_SIZE,
        offset,
      });
      if (reqId !== queueReqIdRef.current) return;
      const rows = payload.queue || [];
      setQueueState({
        status: 'ready',
        summary: payload.summary || { total: 0, submitted: 0, returned: 0, approved: 0, draft: 0 },
        filters: payload.filters || { terms: [], semesters: [], divisions: [] },
        pagination: payload.pagination || {
          total: rows.length,
          limit: PAGE_SIZE,
          offset,
          hasMore: false,
        },
        queue: rows,
        error: '',
      });
    } catch (err) {
      if (reqId !== queueReqIdRef.current) return;
      setQueueState((prev) => ({
        ...prev,
        status: 'error',
        error: err?.message || 'Unable to load marks verification queue.',
      }));
    }
  }, [statusFilter, termFilter, semesterFilter, divisionFilter, debouncedQuery, offset]);

  useEffect(() => {
    Promise.resolve().then(() => {
      loadQueue();
    });
  }, [loadQueue]);

  const closeDetail = useCallback(() => {
    setBanner({ type: '', text: '' });
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('approval');
      return next;
    });
  }, [setSearchParams]);

  const fetchDetail = useCallback(async (scopeId) => {
    setBanner({ type: '', text: '' });
    setDetailState({ status: 'loading', approval: null, students: [], reviews: [], error: '' });
    try {
      const payload = await loadHodScoreDetail(scopeId);
      setDetailState({
        status: 'ready',
        approval: payload.approval,
        students: payload.students || [],
        reviews: payload.reviews || [],
        error: '',
      });
    } catch (err) {
      setDetailState({
        status: 'error',
        approval: null,
        students: [],
        reviews: [],
        error: err?.message || 'Unable to load score record details.',
      });
    }
  }, []);

  const openDetail = useCallback(
    (scopeId) => {
      if (String(scopeId) === rawApprovalParam) {
        fetchDetail(scopeId);
        return;
      }
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set('approval', String(scopeId));
        return next;
      });
    },
    [fetchDetail, rawApprovalParam, setSearchParams]
  );

  useEffect(() => {
    if (!selectedId) return undefined;
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) fetchDetail(selectedId);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedId, fetchDetail]);

  const handleApprove = async () => {
    if (!detailState.approval || actionBusy) return;
    setActionBusy(true);
    setBanner({ type: '', text: '' });
    try {
      const res = await approveHodScores(detailState.approval.id);
      setDetailState({
        status: 'ready',
        approval: res.approval,
        students: res.students || [],
        reviews: res.reviews || [],
        error: '',
      });
      setBanner({
        type: 'safe',
        text: `Approved CE marks for ${res.approval.subjectCode} (${res.approval.divisionName})${
          res.notifiedCount ? ` and notified ${res.notifiedCount} student(s)` : ''
        }. Removed from your active queue and moved to Approved archive.`,
      });
      await loadQueue();
    } catch (err) {
      setBanner({ type: 'bad', text: err?.message || 'Unable to approve CE marks.' });
    } finally {
      setActionBusy(false);
    }
  };

  const submitReturn = async (event) => {
    event.preventDefault();
    const clean = returnReason.trim();
    if (!clean) {
      setReturnError('Please enter a reason so faculty know what to revise.');
      return;
    }
    if (!detailState.approval || actionBusy) return;
    setActionBusy(true);
    setReturnError('');
    try {
      const res = await returnHodScores(detailState.approval.id, clean);
      setDetailState({
        status: 'ready',
        approval: res.approval,
        students: res.students || [],
        reviews: res.reviews || [],
        error: '',
      });
      setReturnModalOpen(false);
      setReturnReason('');
      setBanner({
        type: 'warn',
        text: `Returned ${res.approval.subjectCode} (${res.approval.divisionName}) to faculty for correction.`,
      });
      await loadQueue();
    } catch (err) {
      setReturnError(err?.message || 'Unable to return CE marks.');
    } finally {
      setActionBusy(false);
    }
  };

  if (selectedId) {
    if (detailState.status === 'loading') {
      return (
        <div className="erp-page">
          <div className="erp-skel h-12 w-72" />
          <div className="erp-skel h-72 mt-4" />
        </div>
      );
    }
    if (detailState.status === 'error' || !detailState.approval) {
      return (
        <div className="erp-page">
          <button type="button" className="erp-btn erp-btn--ghost" onClick={closeDetail}>
            <Icon name="arrowLeft" size={16} />
            <span>Back to verification queue</span>
          </button>
          <div className="erp-card hod-state mt-4" role="alert">
            <h2 className="erp-card-title">Unable to load score record</h2>
            <p>{detailState.error || 'Record unavailable.'}</p>
          </div>
        </div>
      );
    }

    const { approval, students, reviews } = detailState;
    const badge = approvalBadge(approval.status);
    const nonAttendanceFields = (approval.inputFields || []).filter(
      (f) => f.rule !== 'attendance_slab'
    );
    const attField = (approval.inputFields || []).find((f) => f.rule === 'attendance_slab');

    return (
      <div className="erp-page">
        <button
          type="button"
          className="erp-btn erp-btn--ghost"
          onClick={closeDetail}
        >
          <Icon name="arrowLeft" size={16} />
          <span>All CE verification records</span>
        </button>

        <HodPageHeader
          eyebrow="CE Marks Verification"
          title={`${approval.subjectCode} · ${approval.subjectName}`}
          description={`${approval.programName} · Sem ${approval.semester} · Division ${approval.divisionName} · ${approval.academicYearLabel || ''} ${approval.termLabel} · CE Max ${approval.ceMax}/${approval.totalMarks}`}
          actions={
            <span className={`hod-status ${badge.cls}`}>{badge.label}</span>
          }
        />

        {banner.text ? (
          <div className={`hod-banner is-${banner.type}`} role="status">
            <span>{banner.text}</span>
            <button
              type="button"
              className="erp-icon-btn"
              onClick={() => setBanner({ type: '', text: '' })}
              aria-label="Dismiss"
            >
              <Icon name="close" size={14} />
            </button>
          </div>
        ) : null}

        {approval.returnReason ? (
          <div className="hod-banner is-bad" role="status">
            <span>
              <strong>Latest return reason:</strong> {approval.returnReason}
            </span>
          </div>
        ) : null}

        <section className="erp-card grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="erp-card-title m-0">Student Internal Marks ({students.length})</h2>
              <p className="text-[13px] text-[var(--ink-secondary)] m-0">
                Assigned faculty:{' '}
                {approval.faculty?.length
                  ? approval.faculty
                      .map(
                        (f) =>
                          `${f.name} (${f.role === 'CO_TEACHER' ? 'Co-Teacher' : 'Primary'}${
                            f.teachingGroupCode ? ` · ${f.teachingGroupCode}` : ''
                          }${!f.isActive ? ' · Ended' : ''})`
                      )
                      .join(', ')
                  : 'None recorded'}
              </p>
            </div>
            <span className={`hod-status ${approval.allComplete ? 'is-safe' : 'is-warn'}`}>
              {approval.allComplete ? 'All components complete' : 'Incomplete components present'}
            </span>
          </div>

          <div className="hod-table-wrap">
            <table className="hod-table">
              <thead>
                <tr>
                  <th>Student</th>
                  {nonAttendanceFields.map((f) => (
                    <th key={f.k} className="num">
                      {f.label} <span className="hod-mono text-[var(--ink-muted)]">/{f.max}</span>
                    </th>
                  ))}
                  <th className="num">Best IA</th>
                  <th className="num">
                    Att {attField ? `/${attField.max}` : ''}
                  </th>
                  <th className="num">CE Total /{approval.ceMax}</th>
                </tr>
              </thead>
              <tbody>
                {students.map((st) => (
                  <tr key={st.studentProfileId}>
                    <td>
                      <div className="erp-primary-cell">{st.name}</div>
                      <div className="hod-mono text-[var(--ink-muted)]">
                        {st.roll}
                        {st.teachingGroupCode ? ` · ${st.teachingGroupCode}` : ''}
                      </div>
                    </td>
                    {nonAttendanceFields.map((f) => {
                      const val = st.marks?.[f.k];
                      return (
                        <td key={f.k} className="num tabular-nums">
                          {val !== null && val !== undefined && val !== '' ? (
                            val
                          ) : (
                            <span className="hod-status is-warn">Pending</span>
                          )}
                        </td>
                      );
                    })}
                    <td className="num tabular-nums">{st.calc.best}</td>
                    <td className="num tabular-nums">
                      {attField && st.marks?.[attField.k] !== null && st.marks?.[attField.k] !== undefined ? (
                        `${st.marks[attField.k]} (${st.att}%)`
                      ) : (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="hod-status is-warn">Pending</span>
                          <span className="text-[var(--ink-muted)] text-[12px]">({st.att}%)</span>
                        </span>
                      )}
                    </td>
                    <td className="num tabular-nums font-semibold">
                      <span className="text-[var(--ink-primary)]">{st.calc.total}</span>
                      {!st.calc.isComplete ? (
                        <span className="hod-status is-warn ml-2">Partial</span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {approval.status === 'SUBMITTED' ? (
            <div className="grid gap-3">
              {!approval.allComplete ? (
                <div className="hod-banner is-warn" role="status">
                  <span>
                    Some students still have <strong>Pending</strong> components. Return this record to faculty to complete missing marks before approving.
                  </span>
                </div>
              ) : null}
              <div className="hod-form-actions">
                <button
                  type="button"
                  className="erp-btn erp-btn--secondary"
                  disabled={actionBusy}
                  onClick={() => {
                    setReturnError('');
                    setReturnModalOpen(true);
                  }}
                >
                  Return to Faculty
                </button>
                <Button
                  variant="primary"
                  loading={actionBusy}
                  loadingLabel="Saving..."
                  disabled={!approval.allComplete}
                  title={
                    !approval.allComplete
                      ? 'Cannot approve while any student has Pending components'
                      : undefined
                  }
                  onClick={handleApprove}
                >
                  Approve &amp; Notify Students
                </Button>
              </div>
            </div>
          ) : approval.status === 'DRAFT' ? (
            <p className="hod-subtext m-0">
              This record is still in <strong>Draft</strong>. Once faculty completes all components and submits it for verification, you can approve or return it here.
            </p>
          ) : null}
        </section>

        <section className="erp-card grid gap-3" aria-label="Immutable approval review history">
          <h2 className="erp-card-title m-0">Review History</h2>
          {reviews.length === 0 ? (
            <p className="text-[13px] text-[var(--ink-muted)] m-0">No review actions recorded yet.</p>
          ) : (
            <div className="grid gap-2">
              {reviews.map((rv) => (
                <div
                  key={rv.id}
                  className="flex flex-wrap items-center justify-between gap-2 text-[13px] border-t border-[var(--line)] pt-2 first:border-t-0 first:pt-0"
                >
                  <div>
                    <strong>{rv.action}</strong> ({rv.fromStatus} → {rv.toStatus}) by{' '}
                    <strong>{rv.actorName}</strong>
                    {rv.reason ? (
                      <div className="text-[var(--bad-fg)] mt-0.5">Reason: {rv.reason}</div>
                    ) : null}
                  </div>
                  <span className="erp-date-cell hod-mono text-[var(--ink-muted)]">
                    {formatShortDateTime(rv.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {returnModalOpen ? (
          <div className="hod-modal-backdrop" role="presentation">
            <div className="hod-modal" role="dialog" aria-modal="true" aria-labelledby={returnModalId}>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 id={returnModalId} className="erp-card-title m-0">
                    Return CE marks to faculty
                  </h2>
                  <p className="hod-item__detail">
                    Returning <strong>{approval.subjectCode} ({approval.divisionName})</strong> unlocks editing so allocated faculty can revise and resubmit.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => !actionBusy && setReturnModalOpen(false)}
                  className="erp-icon-btn"
                  aria-label="Close"
                >
                  <Icon name="close" size={18} />
                </button>
              </div>

              <form className="hod-form" onSubmit={submitReturn}>
                <label className="hod-field" htmlFor={returnReasonId}>
                  <span>Reason for return (required)</span>
                  <textarea
                    id={returnReasonId}
                    className="erp-input"
                    rows={3}
                    maxLength={1000}
                    required
                    value={returnReason}
                    onChange={(e) => setReturnReason(e.target.value)}
                    placeholder="e.g., Verify IA-2 practical mark for roll 24032211046"
                  />
                </label>

                {returnError ? (
                  <p className="hod-form-error" role="alert">
                    {returnError}
                  </p>
                ) : null}

                <div className="hod-form-actions">
                  <button
                    type="button"
                    className="erp-btn erp-btn--ghost"
                    disabled={actionBusy}
                    onClick={() => setReturnModalOpen(false)}
                  >
                    Cancel
                  </button>
                  <Button type="submit" variant="danger" loading={actionBusy} loadingLabel="Saving...">
                    Confirm Return
                  </Button>
                </div>
              </form>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  const { summary, filters: serverFilters, pagination, queue } = queueState;

  const termOptions = [
    { value: 'all', label: 'All terms' },
    ...(serverFilters?.terms || []).map((t) => {
      const label = [t.academicYearLabel, t.termLabel].filter(Boolean).join(' · ') || 'Term';
      return {
        value: String(t.id),
        label: t.isActive ? `${label} (Active)` : label,
      };
    }),
  ];

  const semesterOptions = [
    { value: 'all', label: 'All semesters' },
    ...(serverFilters?.semesters || []).map((n) => ({
      value: String(n),
      label: `Semester ${n}`,
    })),
  ];

  const divisionOptions = [
    { value: 'all', label: 'All divisions' },
    ...(serverFilters?.divisions || [])
      .filter((d) => semesterFilter === 'all' || String(d.semester) === semesterFilter)
      .map((d) => ({
        value: String(d.id),
        label: `${d.name} · ${d.programCode || d.programName}`,
      })),
  ];

  const isArchiveView = statusFilter === 'APPROVED';
  const groupedArchive = isArchiveView ? buildRowGroups(queue) : [];

  const handleStatusChange = (nextStatus) => {
    setStatusFilter(nextStatus);
    setOffset(0);
    setOpenArchiveGroups(new Set());
  };

  const handleKpiSelect = (target) => {
    setStatusFilter((prev) => (prev === target ? 'ACTION' : target));
    setOffset(0);
    setOpenArchiveGroups(new Set());
  };

  const toggleArchiveGroup = (groupKey) => {
    setOpenArchiveGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  };

  const isGroupOpen = (group) => openArchiveGroups.has(group.key);

  const renderQueueTable = (rows, { hideScopeCol = false } = {}) => (
    <div className="hod-table-wrap">
      <table className="hod-table">
        <thead>
          <tr>
            <th>Subject</th>
            {!hideScopeCol && <th>Division / Term</th>}
            <th>Faculty</th>
            <th className="num">Students</th>
            <th>Status</th>
            <th className="num">Action</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const badge = approvalBadge(row.status);
            return (
              <tr
                key={row.id}
                className="hod-click-row"
                onClick={() => openDetail(row.id)}
              >
                <td>
                  <div className="erp-primary-cell">{row.subjectName}</div>
                  <div className="text-[12px] text-[var(--ink-muted)] mt-0.5">
                    <span className="hod-mono">{row.subjectCode}</span> · CE /{row.ceMax}
                  </div>
                </td>
                {!hideScopeCol && (
                  <td className="tabular-nums">
                    <div className="whitespace-nowrap">
                      {row.divisionName} · {row.programName} Sem {row.semester}
                    </div>
                    <div className="text-[12px] text-[var(--ink-muted)] whitespace-nowrap">
                      {row.academicYearLabel || ''} {row.termLabel}
                    </div>
                  </td>
                )}
                <td>
                  {row.faculty?.length ? (
                    row.faculty.map((f) => (
                      <div key={`${f.id}-${f.groupCode || 'all'}`} className="text-[13px] whitespace-nowrap">
                        {f.name}{' '}
                        <span className="text-[12px] text-[var(--ink-muted)]">
                          ({f.role === 'CO_TEACHER' ? 'Co' : 'Primary'}
                          {f.groupCode ? ` · ${f.groupCode}` : ''})
                        </span>
                      </div>
                    ))
                  ) : (
                    <span className="text-[var(--ink-muted)]">—</span>
                  )}
                </td>
                <td className="num tabular-nums">{row.studentCount}</td>
                <td>
                  <span className={`hod-status ${badge.cls}`}>{badge.label}</span>
                  {row.status === 'APPROVED' && row.reviewedAt ? (
                    <div className="text-[11.5px] text-[var(--ink-muted)] mt-1 erp-date-cell whitespace-nowrap">
                      {row.reviewedByName ? `${row.reviewedByName} · ` : ''}
                      {formatShortDateTime(row.reviewedAt)}
                    </div>
                  ) : null}
                  {row.returnReason ? (
                    <div className="text-[12px] text-[var(--bad-fg)] mt-1 max-w-xs truncate">
                      {row.returnReason}
                    </div>
                  ) : null}
                </td>
                <td className="num">
                  <div className="erp-table-actions">
                    <button
                      type="button"
                      className="erp-btn erp-btn--secondary"
                      onClick={(e) => {
                        e.stopPropagation();
                        openDetail(row.id);
                      }}
                    >
                      <Icon name={row.status === 'SUBMITTED' ? 'checkCircle' : 'eye'} size={14} />
                      <span>{row.status === 'SUBMITTED' ? 'Verify' : 'Inspect'}</span>
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  const hasExtraFilters =
    termFilter !== 'all' ||
    semesterFilter !== 'all' ||
    divisionFilter !== 'all' ||
    debouncedQuery.length > 0;

  const pageStart = pagination.total > 0 ? offset + 1 : 0;
  const pageEnd = Math.min(offset + queue.length, pagination.total);

  return (
    <div className="erp-page">
      <HodPageHeader
        eyebrow="Department Quality Gate"
        title="Marks Verification"
        description="Pending and returned records stay in your queue until approved. Approved records automatically move to the archive."
      />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3" role="group" aria-label="Filter marks by status">
        <button
          type="button"
          onClick={() => handleKpiSelect('SUBMITTED')}
          aria-pressed={statusFilter === 'SUBMITTED'}
          className={`erp-card hod-mv-kpi hod-mv-kpi--btn ${summary.submitted > 0 ? 'is-warn' : ''} ${
            statusFilter === 'SUBMITTED' ? 'is-selected' : ''
          }`}
        >
          <span className="hod-mv-kpi__label">Pending verification</span>
          <div className="hod-mv-kpi__val tabular-nums">{summary.submitted}</div>
          <span className="hod-mv-kpi__hint">Active queue</span>
        </button>
        <button
          type="button"
          onClick={() => handleKpiSelect('RETURNED')}
          aria-pressed={statusFilter === 'RETURNED'}
          className={`erp-card hod-mv-kpi hod-mv-kpi--btn ${summary.returned > 0 ? 'is-bad' : ''} ${
            statusFilter === 'RETURNED' ? 'is-selected' : ''
          }`}
        >
          <span className="hod-mv-kpi__label">Returned</span>
          <div className="hod-mv-kpi__val tabular-nums">{summary.returned}</div>
          <span className="hod-mv-kpi__hint">Awaiting revision</span>
        </button>
        <button
          type="button"
          onClick={() => handleKpiSelect('APPROVED')}
          aria-pressed={statusFilter === 'APPROVED'}
          className={`erp-card hod-mv-kpi hod-mv-kpi--btn ${summary.approved > 0 ? 'is-safe' : ''} ${
            statusFilter === 'APPROVED' ? 'is-selected' : ''
          }`}
        >
          <span className="hod-mv-kpi__label">Approved archive</span>
          <div className="hod-mv-kpi__val tabular-nums">{summary.approved}</div>
          <span className="hod-mv-kpi__hint">Auto-hidden from queue</span>
        </button>
        <button
          type="button"
          onClick={() => handleKpiSelect('DRAFT')}
          aria-pressed={statusFilter === 'DRAFT'}
          className={`erp-card hod-mv-kpi hod-mv-kpi--btn ${
            statusFilter === 'DRAFT' ? 'is-selected' : ''
          }`}
        >
          <span className="hod-mv-kpi__label">In draft</span>
          <div className="hod-mv-kpi__val tabular-nums">{summary.draft}</div>
          <span className="hod-mv-kpi__hint">Not yet submitted</span>
        </button>
      </div>

      <section className="erp-card grid gap-4" aria-label="CE marks verification queue">
        <div className="hod-mv-filters">
          <label className="hod-search" aria-label="Search subject or faculty">
            <Icon name="search" size={16} />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search subject, code, faculty…"
            />
          </label>
          <CustomSelect
            label="View"
            inlineLabel
            value={statusFilter}
            options={STATUS_OPTIONS}
            onChange={handleStatusChange}
          />
          <CustomSelect
            label="Term"
            inlineLabel
            value={termFilter}
            options={termOptions}
            onChange={(val) => {
              setTermFilter(val);
              setOffset(0);
              setOpenArchiveGroups(new Set());
            }}
          />
          <CustomSelect
            label="Semester"
            inlineLabel
            value={semesterFilter}
            options={semesterOptions}
            onChange={(val) => {
              setSemesterFilter(val);
              setDivisionFilter('all');
              setOffset(0);
              setOpenArchiveGroups(new Set());
            }}
          />
          <CustomSelect
            label="Division"
            inlineLabel
            value={divisionFilter}
            options={divisionOptions}
            onChange={(val) => {
              setDivisionFilter(val);
              setOffset(0);
              setOpenArchiveGroups(new Set());
            }}
          />
        </div>

        {queueState.status === 'loading' ? (
          <div className="erp-skel h-40" />
        ) : queueState.status === 'error' ? (
          <div className="text-center py-6" role="alert">
            <p className="text-[var(--bad-fg)]">{queueState.error}</p>
            <button type="button" className="erp-btn erp-btn--primary mt-2" onClick={loadQueue}>
              Retry
            </button>
          </div>
        ) : queue.length === 0 ? (
          statusFilter === 'ACTION' && !hasExtraFilters ? (
            <div className="hod-clear">
              <span className="hod-clear__icon" aria-hidden="true">
                <Icon name="checkCircle" size={20} />
              </span>
              <div className="grid gap-1">
                <p className="hod-clear__title">All caught up — nothing pending verification</p>
                <p className="hod-clear__detail">
                  {summary.approved > 0
                    ? `${summary.approved} approved record${summary.approved === 1 ? ' is' : 's are'} tucked away in the archive.`
                    : 'Submitted and returned CE sheets will appear here as soon as faculty send them in.'}
                  {summary.draft > 0
                    ? ` ${summary.draft} record${summary.draft === 1 ? ' is' : 's are'} still in draft.`
                    : ''}
                </p>
                <div className="flex flex-wrap gap-2 mt-2">
                  {summary.approved > 0 ? (
                    <button
                      type="button"
                      className="erp-btn erp-btn--secondary"
                      onClick={() => handleStatusChange('APPROVED')}
                    >
                      <Icon name="eye" size={14} />
                      <span>View approved archive ({summary.approved})</span>
                    </button>
                  ) : null}
                  {summary.draft > 0 ? (
                    <button
                      type="button"
                      className="erp-btn erp-btn--ghost"
                      onClick={() => handleStatusChange('DRAFT')}
                    >
                      <span>View drafts ({summary.draft})</span>
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          ) : (
            <div className="hod-empty">
              <p className="hod-empty__title">No score records matching filters</p>
              <p className="hod-empty__detail">
                Try clearing search or switching the term, semester, or status filter.
              </p>
              {hasExtraFilters ? (
                <button
                  type="button"
                  className="erp-btn erp-btn--secondary mt-2"
                  onClick={() => {
                    setSearchQuery('');
                    setDebouncedQuery('');
                    setTermFilter('all');
                    setSemesterFilter('all');
                    setDivisionFilter('all');
                    setOffset(0);
                  }}
                >
                  Reset filters
                </button>
              ) : null}
            </div>
          )
        ) : (
          <>
            {isArchiveView ? (
              <div className="grid gap-3">
                {groupedArchive.map((group) => {
                  const open = isGroupOpen(group);
                  return (
                    <div key={group.key} className="hod-archive-group">
                      <button
                        type="button"
                        className="hod-archive-group__head"
                        aria-expanded={open}
                        onClick={() => toggleArchiveGroup(group.key)}
                      >
                        <span className="min-w-0 text-left">
                          <span className="hod-archive-group__title">
                            {group.title}
                            {group.termIsActive ? (
                              <span className="hod-status is-info ml-2">Active term</span>
                            ) : null}
                          </span>
                          {group.subtitle ? (
                            <span className="hod-archive-group__sub">{group.subtitle}</span>
                          ) : null}
                        </span>
                        <span className="flex items-center gap-2 shrink-0">
                          <span className="hod-status is-safe tabular-nums">
                            {group.rows.length} approved
                          </span>
                          <Icon
                            name="chevDown"
                            size={16}
                            className={`hod-archive-group__chev ${open ? 'is-open' : ''}`}
                          />
                        </span>
                      </button>
                      {open ? renderQueueTable(group.rows, { hideScopeCol: true }) : null}
                    </div>
                  );
                })}
              </div>
            ) : (
              renderQueueTable(queue)
            )}

            {pagination.total > PAGE_SIZE ? (
              <div className="hod-pagination" role="navigation" aria-label="Verification queue pagination">
                <span className="hod-pagination__meta tabular-nums">
                  Showing {pageStart}–{pageEnd} of {pagination.total}
                </span>
                <div className="hod-row-actions">
                  <button
                    type="button"
                    className="erp-btn erp-btn--secondary"
                    disabled={offset <= 0}
                    onClick={() => setOffset((prev) => Math.max(0, prev - PAGE_SIZE))}
                  >
                    <Icon name="chevLeft" size={14} />
                    <span>Previous</span>
                  </button>
                  <button
                    type="button"
                    className="erp-btn erp-btn--secondary"
                    disabled={!pagination.hasMore}
                    onClick={() => setOffset((prev) => prev + PAGE_SIZE)}
                  >
                    <span>Next</span>
                    <Icon name="chevRight" size={14} />
                  </button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}
