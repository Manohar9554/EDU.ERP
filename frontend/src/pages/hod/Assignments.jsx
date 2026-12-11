import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  createHodAssignment,
  deleteHodAssignment,
  loadHodAssignmentMeta,
  loadHodAssignments,
  updateHodAssignment,
} from '../../lib/hodApi';
import { useAuth } from '../../context/authUtils';
import CustomSelect from '../../shared/CustomSelect';
import Icon from '../../shared/icons';

function EmptyState({ title, detail, icon = 'layers' }) {
  return (
    <div className="hod-empty">
      <span className="hod-empty__icon" aria-hidden="true">
        <Icon name={icon} size={20} />
      </span>
      <p className="hod-empty__title">{title}</p>
      <p className="hod-empty__detail">{detail}</p>
    </div>
  );
}

export default function Assignments() {
  const { hasPermission } = useAuth();
  const canCreate = hasPermission('allocation:create');
  const canUpdate = hasPermission('allocation:update');
  const canDelete = hasPermission('allocation:delete');

  const [allocations, setAllocations] = useState([]);
  const [meta, setMeta] = useState({
    academicYears: [],
    programs: [],
    divisions: [],
    subjects: [],
    faculty: [],
  });
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [banner, setBanner] = useState({ type: '', text: '' });

  // Filters
  const [query, setQuery] = useState('');
  const [programFilter, setProgramFilter] = useState('all');
  const [semesterFilter, setSemesterFilter] = useState('all');
  const [facultyFilter, setFacultyFilter] = useState('all');

  // Assign / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({
    academicYearId: '',
    programId: '',
    semester: 3,
    subjectId: '',
    divisionId: '',
    teachingGroupId: '',
    facultyId: '',
    roomCode: '',
    weeklyHours: 4,
  });
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // End Assignment Confirm Modal
  const [endingTarget, setEndingTarget] = useState(null);
  const [endingBusy, setEndingBusy] = useState(false);
  const [endError, setEndError] = useState('');

  const searchId = useId();
  const modalTitleId = useId();
  const endTitleId = useId();

  const reload = useCallback(async () => {
    setStatus((prev) => (prev === 'ready' ? prev : 'loading'));
    setError('');
    try {
      const [allocRows, metaData] = await Promise.all([
        loadHodAssignments(),
        loadHodAssignmentMeta(),
      ]);
      setAllocations(allocRows);
      setMeta({
        academicYears: metaData.academicYears || [],
        programs: metaData.programs || [],
        divisions: metaData.divisions || [],
        subjects: metaData.subjects || [],
        faculty: metaData.faculty || [],
      });
      setStatus(allocRows.length ? 'ready' : 'empty');
    } catch (err) {
      setStatus('error');
      setError(err?.message || 'Unable to load class assignments.');
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) reload();
    });
    return () => {
      cancelled = true;
    };
  }, [reload]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allocations.filter((row) => {
      if (programFilter !== 'all' && String(row.programId) !== String(programFilter)) return false;
      if (semesterFilter !== 'all' && String(row.semester) !== String(semesterFilter)) return false;
      if (facultyFilter !== 'all' && String(row.facultyId) !== String(facultyFilter)) return false;
      if (!q) return true;
      return [
        row.subjectCode,
        row.subjectName,
        row.facultyName,
        row.facultyCode,
        row.divisionName,
        row.teachingGroupCode,
        row.roomCode,
      ]
        .filter(Boolean)
        .some((val) => String(val).toLowerCase().includes(q));
    });
  }, [allocations, query, programFilter, semesterFilter, facultyFilter]);

  const defaultAcademicYearId =
    meta.academicYears.find((y) => y.is_active)?.id || meta.academicYears[0]?.id || '';

  const pickDefaultsForProgramSem = useCallback(
    (progId, sem) => {
      const subs = meta.subjects.filter(
        (s) => String(s.programId) === String(progId) && Number(s.semester) === Number(sem)
      );
      const divs = meta.divisions.filter(
        (d) => String(d.programId) === String(progId) && Number(d.semester) === Number(sem)
      );
      const firstDiv = divs[0] || null;
      return {
        subjectId: subs[0]?.id || '',
        divisionId: firstDiv?.id || '',
        teachingGroupId: '',
      };
    },
    [meta.subjects, meta.divisions]
  );

  const openAdd = () => {
    const firstProg = meta.programs[0];
    const defaultSem =
      meta.subjects.find((s) => String(s.programId) === String(firstProg?.id))?.semester || 3;
    const defaults = pickDefaultsForProgramSem(firstProg?.id || '', defaultSem);

    setEditing(null);
    setForm({
      academicYearId: defaultAcademicYearId,
      programId: firstProg?.id || '',
      semester: defaultSem,
      subjectId: defaults.subjectId,
      divisionId: defaults.divisionId,
      teachingGroupId: '',
      facultyId: meta.faculty[0]?.id || '',
      roomCode: '',
      weeklyHours: 4,
    });
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (row) => {
    setEditing(row);
    setForm({
      academicYearId: row.academicYearId || defaultAcademicYearId,
      programId: row.programId,
      semester: row.semester,
      subjectId: row.subjectId,
      divisionId: row.divisionId,
      teachingGroupId: row.teachingGroupId || '',
      facultyId: row.facultyId,
      roomCode: row.roomCode || '',
      weeklyHours: row.weeklyHours || 4,
    });
    setFormError('');
    setModalOpen(true);
  };

  const closeModal = () => {
    if (submitting) return;
    setModalOpen(false);
    setEditing(null);
    setFormError('');
  };

  const modalSubjects = useMemo(
    () =>
      meta.subjects.filter(
        (s) =>
          String(s.programId) === String(form.programId) &&
          Number(s.semester) === Number(form.semester)
      ),
    [meta.subjects, form.programId, form.semester]
  );

  const modalDivisions = useMemo(
    () =>
      meta.divisions.filter(
        (d) =>
          String(d.programId) === String(form.programId) &&
          Number(d.semester) === Number(form.semester)
      ),
    [meta.divisions, form.programId, form.semester]
  );

  const activeModalDivision =
    modalDivisions.find((d) => String(d.id) === String(form.divisionId)) || modalDivisions[0] || null;
  const modalTeachingGroups = activeModalDivision?.teachingGroups || [];

  const maxProgramSemesters =
    meta.programs.find((p) => String(p.id) === String(form.programId))?.totalSemesters || 6;
  const modalSemesterOptions = Array.from({ length: maxProgramSemesters }, (_, idx) => ({
    value: idx + 1,
    label: `Semester ${idx + 1}`,
  }));

  const selectedFaculty = meta.faculty.find((f) => String(f.id) === String(form.facultyId)) || null;
  const workloadProjection = useMemo(() => {
    if (!selectedFaculty) return null;
    const prevHours =
      editing && String(editing.facultyId) === String(selectedFaculty.id)
        ? Number(editing.weeklyHours || 0)
        : 0;
    const current = Math.max(0, Number(selectedFaculty.allocatedHours || 0) - prevHours);
    const added = Math.max(0, Number(form.weeklyHours || 0));
    const max = Number(selectedFaculty.maxWeeklyHours || 18);
    const projected = current + added;
    return {
      current,
      projected,
      max,
      overload: projected > max,
      pct: Math.min(100, Math.round((projected / Math.max(1, max)) * 100)),
    };
  }, [selectedFaculty, editing, form.weeklyHours]);

  const submitForm = async (event) => {
    event.preventDefault();
    if (submitting) return;

    const effectiveDivisionId = activeModalDivision?.id || '';
    const effectiveSubjectId = modalSubjects.some((s) => String(s.id) === String(form.subjectId))
      ? form.subjectId
      : modalSubjects[0]?.id || '';

    if (!effectiveDivisionId || !effectiveSubjectId || !form.facultyId) {
      setFormError('Select a valid subject, division, and faculty member.');
      return;
    }

    setSubmitting(true);
    setFormError('');
    try {
      const payload = {
        academicYearId: form.academicYearId ? Number(form.academicYearId) : null,
        facultyId: Number(form.facultyId),
        subjectId: Number(effectiveSubjectId),
        divisionId: Number(effectiveDivisionId),
        teachingGroupId: form.teachingGroupId ? Number(form.teachingGroupId) : null,
        roomCode: form.roomCode.trim() ? form.roomCode.trim().toUpperCase() : null,
        weeklyHours: Number(form.weeklyHours),
      };

      const res = editing
        ? await updateHodAssignment(editing.id, payload)
        : await createHodAssignment(payload);

      const wl = res.workload;
      setBanner({
        type: wl?.overload ? 'warn' : 'safe',
        text: wl?.overload
          ? `Assignment saved. Note: ${res.allocation.facultyName} is now at ${wl.projectedHours}/${wl.maxWeeklyHours} hrs/wk.`
          : editing
            ? `Updated assignment for ${res.allocation.subjectCode}.`
            : `Assigned ${res.allocation.facultyName} to ${res.allocation.subjectCode} (${res.allocation.divisionName}).`,
      });
      setModalOpen(false);
      setEditing(null);
      await reload();
    } catch (err) {
      setFormError(err?.message || 'Unable to save assignment.');
    } finally {
      setSubmitting(false);
    }
  };

  const confirmEndAssignment = async () => {
    if (!endingTarget || endingBusy) return;
    setEndingBusy(true);
    setEndError('');
    try {
      await deleteHodAssignment(endingTarget.id);
      setBanner({
        type: 'safe',
        text: `Ended assignment for ${endingTarget.subjectCode} (${endingTarget.divisionName}).`,
      });
      setEndingTarget(null);
      await reload();
    } catch (err) {
      setEndError(err?.message || 'Unable to end assignment.');
    } finally {
      setEndingBusy(false);
    }
  };

  const semesterFilterOptions = [
    { value: 'all', label: 'All semesters' },
    ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ value: String(n), label: `Semester ${n}` })),
  ];

  return (
    <div className="erp-page">
      <header className="erp-page-header">
        <div className="erp-page-header__title-group">
          <h1 className="erp-page-title">Class Assignments</h1>
          <p className="erp-page-meta">
            Assign department faculty to subjects, divisions, and teaching groups
          </p>
        </div>
        {canCreate ? (
          <button type="button" onClick={openAdd} className="hod-btn hod-btn--primary">
            <Icon name="plus" size={16} />
            Assign Faculty
          </button>
        ) : null}
      </header>

      {banner.text ? (
        <div className={`hod-banner is-${banner.type}`} role="status">
          <span>{banner.text}</span>
          <button
            type="button"
            className="hod-icon-btn"
            onClick={() => setBanner({ type: '', text: '' })}
            aria-label="Dismiss notice"
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      ) : null}

      <section className="erp-card grid gap-4" aria-label="Department class assignments">
        <div className="hod-filter-bar">
          <label className="hod-search" htmlFor={searchId}>
            <Icon name="search" size={16} />
            <input
              id={searchId}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search subject, faculty, division, room"
            />
          </label>

          <CustomSelect
            label="Program filter"
            inlineLabel
            value={programFilter}
            options={[
              { value: 'all', label: 'All programs' },
              ...meta.programs.map((p) => ({ value: String(p.id), label: p.name })),
            ]}
            onChange={setProgramFilter}
          />

          <CustomSelect
            label="Semester filter"
            inlineLabel
            value={semesterFilter}
            options={semesterFilterOptions}
            onChange={setSemesterFilter}
          />

          <CustomSelect
            label="Faculty filter"
            inlineLabel
            value={facultyFilter}
            options={[
              { value: 'all', label: 'All faculty' },
              ...meta.faculty.map((f) => ({
                value: String(f.id),
                label: `${f.name} (${f.shortCode})`,
              })),
            ]}
            onChange={setFacultyFilter}
          />
        </div>

        {status === 'loading' ? (
          <div className="grid gap-3" aria-busy="true" aria-label="Loading class assignments">
            {[0, 1, 2].map((item) => (
              <div key={item} className="erp-skel h-14 w-full rounded-[var(--radius-control)]" />
            ))}
          </div>
        ) : status === 'error' ? (
          <div className="grid justify-items-center gap-3 p-6 text-center">
            <Icon name="warn" size={22} />
            <p className="hod-empty__title">Assignments unavailable</p>
            <p className="hod-empty__detail">{error}</p>
            <button type="button" onClick={reload} className="hod-btn">
              Try again
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            title={allocations.length === 0 ? 'No class assignments yet' : 'No matching assignments'}
            detail={
              allocations.length === 0
                ? 'Assign faculty to department subjects and divisions to populate the roster.'
                : 'Try adjusting your search or filters.'
            }
            icon={allocations.length === 0 ? 'layers' : 'search'}
          />
        ) : (
          <div className="hod-table-wrap">
            <table className="hod-table">
              <thead>
                <tr>
                  <th>Subject</th>
                  <th>Program / Sem</th>
                  <th>Division / Group</th>
                  <th>Faculty</th>
                  <th>Workload</th>
                  <th>Room</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <div className="font-semibold text-[var(--ink-primary)]">{row.subjectName}</div>
                      <div className="hod-mono text-[var(--ink-muted)]">{row.subjectCode}</div>
                    </td>
                    <td className="tabular-nums">
                      {row.programName} · Sem {row.semester}
                    </td>
                    <td>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-[var(--ink-primary)]">{row.divisionName}</span>
                        {row.teachingGroupCode ? (
                          <span className="hod-status is-active hod-mono">{row.teachingGroupCode}</span>
                        ) : null}
                      </div>
                    </td>
                    <td>
                      <div className="font-medium text-[var(--ink-primary)]">{row.facultyName}</div>
                      <div className="hod-mono text-[var(--ink-muted)]">
                        {row.facultyCode || '—'} · +{row.weeklyHours} hrs/wk
                      </div>
                    </td>
                    <td>
                      <span
                        className={`hod-status tabular-nums ${row.overload ? 'is-warn' : 'is-active'}`}
                      >
                        {row.facultyAllocatedHours} / {row.facultyMaxHours} hrs
                      </span>
                    </td>
                    <td className="hod-mono">{row.roomCode || '—'}</td>
                    <td>
                      <div className="flex gap-2 flex-wrap">
                        {canUpdate ? (
                          <button
                            type="button"
                            onClick={() => openEdit(row)}
                            className="hod-btn hod-btn--sm"
                          >
                            Edit
                          </button>
                        ) : null}
                        {canDelete ? (
                          <button
                            type="button"
                            onClick={() => {
                              setEndError('');
                              setEndingTarget(row);
                            }}
                            className="hod-btn hod-btn--danger hod-btn--sm"
                          >
                            End
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {modalOpen ? (
        <div className="hod-modal-backdrop" role="presentation">
          <div className="hod-modal" role="dialog" aria-modal="true" aria-labelledby={modalTitleId}>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id={modalTitleId} className="erp-card-title m-0">
                  {editing ? `Edit ${editing.subjectCode} Assignment` : 'Assign Faculty to Class'}
                </h2>
                <p className="hod-item__detail">
                  Select Academic Year, Program, Semester, Subject, Division/Group, and Faculty.
                </p>
              </div>
              <button type="button" onClick={closeModal} className="hod-icon-btn" aria-label="Close">
                <Icon name="close" size={18} />
              </button>
            </div>

            <form className="hod-form" onSubmit={submitForm}>
              <div className="hod-form-grid">
                <CustomSelect
                  label="Academic Year"
                  value={form.academicYearId}
                  options={meta.academicYears.map((ay) => ({
                    value: ay.id,
                    label: ay.is_active ? `${ay.label} (Active)` : ay.label,
                  }))}
                  onChange={(value) => setForm((prev) => ({ ...prev, academicYearId: value }))}
                />

                <CustomSelect
                  label="Program"
                  value={form.programId}
                  options={meta.programs.map((p) => ({ value: p.id, label: p.name }))}
                  onChange={(value) => {
                    const defaults = pickDefaultsForProgramSem(value, form.semester);
                    setForm((prev) => ({
                      ...prev,
                      programId: value,
                      subjectId: defaults.subjectId,
                      divisionId: defaults.divisionId,
                      teachingGroupId: '',
                    }));
                  }}
                />

                <CustomSelect
                  label="Semester"
                  value={Number(form.semester)}
                  options={modalSemesterOptions}
                  onChange={(value) => {
                    const defaults = pickDefaultsForProgramSem(form.programId, value);
                    setForm((prev) => ({
                      ...prev,
                      semester: value,
                      subjectId: defaults.subjectId,
                      divisionId: defaults.divisionId,
                      teachingGroupId: '',
                    }));
                  }}
                />

                <CustomSelect
                  label="Subject"
                  value={
                    modalSubjects.some((s) => String(s.id) === String(form.subjectId))
                      ? form.subjectId
                      : modalSubjects[0]?.id || ''
                  }
                  placeholder="No subjects in semester"
                  options={modalSubjects.map((s) => ({
                    value: s.id,
                    label: `${s.code} · ${s.name}`,
                  }))}
                  onChange={(value) => setForm((prev) => ({ ...prev, subjectId: value }))}
                />

                <CustomSelect
                  label="Division"
                  value={activeModalDivision?.id || ''}
                  placeholder="No divisions in semester"
                  options={modalDivisions.map((d) => ({
                    value: d.id,
                    label: d.stream ? `${d.name} (${d.stream})` : d.name,
                  }))}
                  onChange={(value) =>
                    setForm((prev) => ({ ...prev, divisionId: value, teachingGroupId: '' }))
                  }
                />

                <CustomSelect
                  label="Teaching Group (Optional)"
                  value={form.teachingGroupId}
                  options={[
                    { value: '', label: 'Whole Division' },
                    ...modalTeachingGroups.map((tg) => ({
                      value: tg.id,
                      label: tg.roomCode ? `${tg.code} (${tg.roomCode})` : tg.code,
                    })),
                  ]}
                  onChange={(value) => setForm((prev) => ({ ...prev, teachingGroupId: value }))}
                />

                <CustomSelect
                  label="Faculty"
                  value={form.facultyId}
                  options={meta.faculty.map((f) => ({
                    value: f.id,
                    label: `${f.name} (${f.shortCode}) · ${f.allocatedHours}/${f.maxWeeklyHours}h`,
                  }))}
                  onChange={(value) => setForm((prev) => ({ ...prev, facultyId: value }))}
                />

                <div className="grid grid-cols-2 gap-3">
                  <label className="hod-field">
                    <span>Room / Lab</span>
                    <input
                      maxLength={20}
                      value={form.roomCode}
                      onChange={(event) =>
                        setForm((prev) => ({ ...prev, roomCode: event.target.value.toUpperCase() }))
                      }
                      placeholder="L7 / P1"
                    />
                  </label>
                  <label className="hod-field">
                    <span>Weekly hrs</span>
                    <input
                      type="number"
                      min={1}
                      max={24}
                      required
                      value={form.weeklyHours}
                      onChange={(event) =>
                        setForm((prev) => ({ ...prev, weeklyHours: event.target.value }))
                      }
                    />
                  </label>
                </div>
              </div>

              {workloadProjection ? (
                <div
                  className={`hod-workload-box ${workloadProjection.overload ? 'is-overload' : ''}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                    <span className="font-semibold text-[var(--ink-primary)]">
                      {selectedFaculty.name} ({selectedFaculty.shortCode}) workload preview
                    </span>
                    <span className="tabular-nums font-medium">
                      Current {workloadProjection.current}h → Projected{' '}
                      <strong>{workloadProjection.projected}</strong> / {workloadProjection.max} hrs
                    </span>
                  </div>
                  <div className="hod-workload-bar" aria-hidden="true">
                    <span
                      className={workloadProjection.overload ? 'is-overload' : ''}
                      style={{ width: `${workloadProjection.pct}%` }}
                    />
                  </div>
                  {workloadProjection.overload ? (
                    <p className="text-[12px] text-[var(--warn-fg)] m-0">
                      Projected workload exceeds the {workloadProjection.max}-hour weekly capacity.
                    </p>
                  ) : null}
                </div>
              ) : null}

              {formError ? (
                <p className="hod-form-error" role="alert">
                  {formError}
                </p>
              ) : null}

              <div className="hod-form-actions">
                <button type="button" onClick={closeModal} className="hod-btn" disabled={submitting}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="hod-btn hod-btn--primary"
                  disabled={submitting || !modalSubjects.length || !modalDivisions.length}
                >
                  {submitting ? 'Saving…' : editing ? 'Save assignment' : 'Confirm assignment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {endingTarget ? (
        <div className="hod-modal-backdrop" role="presentation">
          <div className="hod-modal" role="dialog" aria-modal="true" aria-labelledby={endTitleId}>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id={endTitleId} className="erp-card-title m-0">
                  End class assignment?
                </h2>
                <p className="hod-item__detail">
                  This removes{' '}
                  <strong>
                    {endingTarget.facultyName} ({endingTarget.facultyCode || 'Faculty'})
                  </strong>{' '}
                  from{' '}
                  <strong>
                    {endingTarget.subjectCode} · {endingTarget.divisionName}
                    {endingTarget.teachingGroupCode ? ` (${endingTarget.teachingGroupCode})` : ''}
                  </strong>{' '}
                  and logs the change to the audit trail.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !endingBusy && setEndingTarget(null)}
                className="hod-icon-btn"
                aria-label="Close"
              >
                <Icon name="close" size={18} />
              </button>
            </div>

            {endError ? (
              <p className="hod-form-error" role="alert">
                {endError}
              </p>
            ) : null}

            <div className="hod-form-actions">
              <button
                type="button"
                className="hod-btn"
                disabled={endingBusy}
                onClick={() => setEndingTarget(null)}
              >
                Keep assignment
              </button>
              <button
                type="button"
                className="hod-btn hod-btn--danger"
                disabled={endingBusy}
                onClick={confirmEndAssignment}
              >
                {endingBusy ? 'Ending…' : 'End assignment'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
