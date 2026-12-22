import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../context/authUtils';
import {
  createHodTimetableSlot,
  deleteHodTimetableSlot,
  loadHodTimetable,
  publishHodTimetable,
  updateHodTimetableSlot,
} from '../../lib/hodApi';
import Button from '../../shared/Button';
import CustomSelect from '../../shared/CustomSelect';
import SegmentedControl from '../../shared/SegmentedControl';
import Icon from '../../shared/icons';
import HodPageHeader from './HodPageHeader';
import './hod.css';

const DAYS = [
  { value: 1, short: 'Mon', label: 'Monday' },
  { value: 2, short: 'Tue', label: 'Tuesday' },
  { value: 3, short: 'Wed', label: 'Wednesday' },
  { value: 4, short: 'Thu', label: 'Thursday' },
  { value: 5, short: 'Fri', label: 'Friday' },
  { value: 6, short: 'Sat', label: 'Saturday' },
];

const VIEW_OPTIONS = [
  { value: 'grid', label: 'Weekly Grid' },
  { value: 'list', label: 'List View' },
];

const SLOT_TYPES = [
  { value: 'LECTURE', label: 'Lecture' },
  { value: 'LAB', label: 'Lab' },
  { value: 'TUTORIAL', label: 'Tutorial' },
];

function toMins(hhmm) {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  return h * 60 + m;
}

function detectClientClashes(allSlots, form, editingId) {
  if (!form.dayOfWeek || !form.startTime || !form.endTime) return [];
  const candStart = toMins(form.startTime);
  const candEnd = toMins(form.endTime);
  if (candEnd <= candStart) return ['End time must be after start time.'];

  const messages = [];
  const candDay = Number(form.dayOfWeek);
  const candRoom = String(form.roomCode || '').trim().toUpperCase();
  const candGroup = form.teachingGroupId ? Number(form.teachingGroupId) : null;

  for (const s of allSlots) {
    if (editingId && Number(s.id) === Number(editingId)) continue;
    if (Number(s.dayOfWeek) !== candDay) continue;
    if (form.academicYearId && s.academicYearId && Number(form.academicYearId) !== Number(s.academicYearId)) {
      continue;
    }
    const overlap = toMins(s.startTime) < candEnd && candStart < toMins(s.endTime);
    if (!overlap) continue;

    if (form.facultyId && Number(s.facultyId) === Number(form.facultyId)) {
      messages.push(`Faculty clash: ${s.facultyName} teaches ${s.subjectCode} (${s.startTime}–${s.endTime}).`);
    }
    if (candRoom && String(s.roomCode || '').toUpperCase() === candRoom) {
      messages.push(`Room clash: ${candRoom} is booked for ${s.subjectCode} (${s.startTime}–${s.endTime}).`);
    }
    if (form.divisionId && Number(s.divisionId) === Number(form.divisionId)) {
      const slotGroup = s.teachingGroupId ? Number(s.teachingGroupId) : null;
      const parallelBatch = candGroup !== null && slotGroup !== null && candGroup !== slotGroup;
      if (!parallelBatch) {
        messages.push(`Division clash: ${s.divisionName} has ${s.subjectCode} (${s.startTime}–${s.endTime}).`);
      }
    }
  }
  return messages;
}

export default function Timetable() {
  const { hasPermission } = useAuth();
  const canCreate = hasPermission('timetable:create');
  const canUpdate = hasPermission('timetable:update');
  const canDelete = hasPermission('timetable:delete');
  const canPublish = hasPermission('timetable:publish');

  const [state, setState] = useState({ status: 'loading', data: null, error: '' });
  const [banner, setBanner] = useState(null);
  const [view, setView] = useState('grid');

  // Filters
  const [programFilter, setProgramFilter] = useState('');
  const [semesterFilter, setSemesterFilter] = useState('');
  const [divisionFilter, setDivisionFilter] = useState('');
  const [facultyFilter, setFacultyFilter] = useState('');

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingSlot, setEditingSlot] = useState(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const [form, setForm] = useState({
    allocationId: '',
    academicYearId: '',
    programId: '',
    semester: '',
    divisionId: '',
    teachingGroupId: '',
    subjectId: '',
    facultyId: '',
    dayOfWeek: '1',
    startTime: '09:00',
    endTime: '10:00',
    roomCode: '',
    slotType: 'LECTURE',
  });

  const fetchTimetable = useCallback(async () => {
    setState((s) => ({ ...s, status: s.data ? s.status : 'loading', error: '' }));
    try {
      const data = await loadHodTimetable({
        programId: programFilter || undefined,
        semester: semesterFilter || undefined,
        divisionId: divisionFilter || undefined,
        facultyId: facultyFilter || undefined,
      });
      setState({ status: 'ready', data, error: '' });
    } catch (err) {
      setState({ status: 'error', data: null, error: err.message || 'Unable to load timetable.' });
    }
  }, [programFilter, semesterFilter, divisionFilter, facultyFilter]);

  useEffect(() => {
    Promise.resolve().then(() => {
      fetchTimetable();
    });
  }, [fetchTimetable]);

  const rawMeta = state.data?.meta;
  const meta = useMemo(() => {
    const base = rawMeta || {};
    const divisions = base.divisions || [];
    // The API nests teaching groups under divisions; flatten for the form pickers.
    const teachingGroups =
      base.teachingGroups && base.teachingGroups.length
        ? base.teachingGroups
        : divisions.flatMap((division) =>
            (division.teachingGroups || []).map((group) => ({
              ...group,
              divisionId: group.divisionId ?? division.id,
            }))
          );
    return {
      academicYears: base.academicYears || [],
      programs: base.programs || [],
      divisions,
      teachingGroups,
      subjects: base.subjects || [],
      faculty: base.faculty || [],
    };
  }, [rawMeta]);
  const slots = state.data?.slots || [];
  const allSlots = useMemo(() => state.data?.allSlots || [], [state.data?.allSlots]);
  const allocations = useMemo(() => state.data?.allocations || [], [state.data?.allocations]);

  const programOptions = useMemo(
    () => [{ value: '', label: 'All programs' }, ...meta.programs.map((p) => ({ value: String(p.id), label: `${p.code} · ${p.name}` }))],
    [meta.programs]
  );

  const semesterOptions = useMemo(() => {
    const sems = [...new Set(meta.divisions.map((d) => d.semester))].sort((a, b) => a - b);
    return [{ value: '', label: 'All semesters' }, ...sems.map((s) => ({ value: String(s), label: `Semester ${s}` }))];
  }, [meta.divisions]);

  const divisionFilterOptions = useMemo(
    () => [
      { value: '', label: 'All divisions' },
      ...meta.divisions
        .filter((d) => (!programFilter || String(d.programId) === programFilter) && (!semesterFilter || String(d.semester) === semesterFilter))
        .map((d) => ({ value: String(d.id), label: `${d.programCode} Sem ${d.semester} · ${d.name}` })),
    ],
    [meta.divisions, programFilter, semesterFilter]
  );

  const facultyFilterOptions = useMemo(
    () => [
      { value: '', label: 'All faculty' },
      ...meta.faculty.map((f) => ({ value: String(f.id), label: `${f.shortCode} · ${f.name}` })),
    ],
    [meta.faculty]
  );

  // Form cascading lists
  const formSemesters = useMemo(() => {
    const progId = Number(form.programId);
    const list = meta.subjects
      .filter((s) => !progId || s.programId === progId)
      .map((s) => s.semester);
    return [...new Set(list)].sort((a, b) => a - b).map((s) => ({ value: String(s), label: `Semester ${s}` }));
  }, [meta.subjects, form.programId]);

  const formSubjects = useMemo(() => {
    return meta.subjects
      .filter((s) => (!form.programId || String(s.programId) === form.programId) && (!form.semester || String(s.semester) === form.semester))
      .map((s) => ({ value: String(s.id), label: `${s.code} · ${s.name}` }));
  }, [meta.subjects, form.programId, form.semester]);

  const formDivisions = useMemo(() => {
    return meta.divisions
      .filter((d) => (!form.programId || String(d.programId) === form.programId) && (!form.semester || String(d.semester) === form.semester))
      .map((d) => ({ value: String(d.id), label: `Div ${d.name}` }));
  }, [meta.divisions, form.programId, form.semester]);

  const formGroups = useMemo(() => {
    return [
      { value: '', label: 'Whole division' },
      ...meta.teachingGroups
        .filter((tg) => String(tg.divisionId) === form.divisionId)
        .map((tg) => ({ value: String(tg.id), label: `${tg.code} (${tg.groupType.replace('_', ' ')})` })),
    ];
  }, [meta.teachingGroups, form.divisionId]);

  const allocationOptions = useMemo(
    () => [
      { value: '', label: 'Custom / pick manually' },
      ...allocations.map((a) => ({
        value: String(a.id),
        label: `${a.subjectCode} · Div ${a.divisionName}${a.teachingGroupCode ? ` (${a.teachingGroupCode})` : ''} — ${a.facultyCode}`,
      })),
    ],
    [allocations]
  );

  const liveClashes = useMemo(
    () => (modalOpen ? detectClientClashes(allSlots, form, editingSlot?.id || null) : []),
    [modalOpen, allSlots, form, editingSlot]
  );

  const openCreateModal = (defaultDay = 1) => {
    const defaultYear = meta.academicYears.find((y) => y.isActive) || meta.academicYears[0];
    const firstAlloc = allocations[0];
    setEditingSlot(null);
    setFormError('');
    setForm({
      allocationId: firstAlloc ? String(firstAlloc.id) : '',
      academicYearId: defaultYear ? String(defaultYear.id) : '',
      programId: firstAlloc ? String(firstAlloc.programId) : meta.programs[0] ? String(meta.programs[0].id) : '',
      semester: firstAlloc ? String(firstAlloc.semester) : '3',
      divisionId: firstAlloc ? String(firstAlloc.divisionId) : '',
      teachingGroupId: firstAlloc?.teachingGroupId ? String(firstAlloc.teachingGroupId) : '',
      subjectId: firstAlloc ? String(firstAlloc.subjectId) : '',
      facultyId: firstAlloc ? String(firstAlloc.facultyId) : '',
      dayOfWeek: String(defaultDay),
      startTime: '09:00',
      endTime: '10:00',
      roomCode: firstAlloc?.roomCode || 'L7',
      slotType: 'LECTURE',
    });
    setModalOpen(true);
  };

  const openEditModal = (slot) => {
    setEditingSlot(slot);
    setFormError('');
    setForm({
      allocationId: slot.allocationId ? String(slot.allocationId) : '',
      academicYearId: slot.academicYearId ? String(slot.academicYearId) : '',
      programId: String(slot.programId),
      semester: String(slot.semester),
      divisionId: String(slot.divisionId),
      teachingGroupId: slot.teachingGroupId ? String(slot.teachingGroupId) : '',
      subjectId: String(slot.subjectId),
      facultyId: String(slot.facultyId),
      dayOfWeek: String(slot.dayOfWeek),
      startTime: slot.startTime,
      endTime: slot.endTime,
      roomCode: slot.roomCode,
      slotType: slot.slotType,
    });
    setModalOpen(true);
  };

  const applyAllocationPreset = (allocId) => {
    const found = allocations.find((a) => String(a.id) === allocId);
    if (!found) {
      setForm((f) => ({ ...f, allocationId: '' }));
      return;
    }
    setForm((f) => ({
      ...f,
      allocationId: allocId,
      academicYearId: found.academicYearId ? String(found.academicYearId) : f.academicYearId,
      programId: String(found.programId),
      semester: String(found.semester),
      divisionId: String(found.divisionId),
      teachingGroupId: found.teachingGroupId ? String(found.teachingGroupId) : '',
      subjectId: String(found.subjectId),
      facultyId: String(found.facultyId),
      roomCode: found.roomCode || f.roomCode,
    }));
  };

  const handleSaveSlot = async (e) => {
    e.preventDefault();
    setSaving(true);
    setFormError('');
    try {
      const payload = {
        allocationId: form.allocationId ? Number(form.allocationId) : null,
        academicYearId: form.academicYearId ? Number(form.academicYearId) : null,
        subjectId: Number(form.subjectId),
        divisionId: Number(form.divisionId),
        teachingGroupId: form.teachingGroupId ? Number(form.teachingGroupId) : null,
        facultyId: Number(form.facultyId),
        dayOfWeek: Number(form.dayOfWeek),
        startTime: form.startTime,
        endTime: form.endTime,
        roomCode: form.roomCode,
        slotType: form.slotType,
      };
      if (editingSlot) {
        await updateHodTimetableSlot(editingSlot.id, payload);
        setBanner({ tone: 'safe', text: 'Timetable slot updated as draft. Publish when ready.' });
      } else {
        await createHodTimetableSlot(payload);
        setBanner({ tone: 'safe', text: 'Timetable slot added to draft. Publish when ready.' });
      }
      setModalOpen(false);
      await fetchTimetable();
    } catch (err) {
      setFormError(err.message || 'Unable to save slot.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteHodTimetableSlot(deleteTarget.id);
      setDeleteTarget(null);
      setBanner({ tone: 'safe', text: 'Timetable slot removed. Publish changes to update live schedule.' });
      await fetchTimetable();
    } catch (err) {
      setBanner({ tone: 'bad', text: err.message || 'Unable to remove slot.' });
    } finally {
      setDeleting(false);
    }
  };

  const handlePublish = async () => {
    setPublishing(true);
    try {
      const res = await publishHodTimetable();
      setBanner({
        tone: 'safe',
        text: `Department timetable published (${res.publishedCount} draft slot(s) finalized).`,
      });
      await fetchTimetable();
    } catch (err) {
      setBanner({ tone: 'bad', text: err.message || 'Failed to publish timetable.' });
    } finally {
      setPublishing(false);
    }
  };

  if (state.status === 'loading') {
    return (
      <div className="erp-page">
        <div className="erp-skel h-12 w-60" />
        <div className="erp-skel h-72 mt-6" />
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div className="erp-page">
        <div className="erp-card hod-state" role="alert">
          <h2 className="erp-card-title">Unable to load Timetable</h2>
          <p>{state.error}</p>
          <button type="button" className="erp-btn erp-btn--primary" onClick={fetchTimetable}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  const unpublishedChanges = Boolean(state.data?.unpublishedChanges);
  const draftCount = Number(state.data?.draftCount || 0);

  return (
    <div className="erp-page hod-page">
      <HodPageHeader
        eyebrow="Scheduling"
        title="Timetable"
        description="Weekly schedule, live faculty and room clash checks, and publishing"
        actions={
          <div className="hod-row-actions">
            {canPublish && (
              <Button
                variant="secondary"
                loading={publishing}
                loadingLabel="Saving..."
                disabled={!unpublishedChanges}
                onClick={handlePublish}
              >
                <Icon name="checkCircle" size={16} />
                <span>Publish Timetable</span>
              </Button>
            )}
            {canCreate && (
              <button type="button" className="erp-btn erp-btn--primary" onClick={() => openCreateModal(1)}>
                <Icon name="plus" size={16} />
                <span>Add Slot</span>
              </button>
            )}
          </div>
        }
      />

      {unpublishedChanges && (
        <div className="hod-banner is-warn" role="status">
          <span>
            Unpublished timetable changes ({draftCount} draft slot{draftCount === 1 ? '' : 's'} pending).
          </span>
          {canPublish && (
            <button
              type="button"
              className="erp-btn erp-btn--secondary"
              disabled={publishing}
              onClick={handlePublish}
            >
              Publish now
            </button>
          )}
        </div>
      )}

      {banner && (
        <div className={`hod-banner ${banner.tone === 'safe' ? 'is-safe' : 'is-bad'}`} role="status">
          <span>{banner.text}</span>
          <button type="button" className="erp-icon-btn" onClick={() => setBanner(null)} aria-label="Dismiss">
            <Icon name="close" size={14} />
          </button>
        </div>
      )}

      {/* Filter & View Bar */}
      <section className="erp-card hod-section">
        <div className="hod-tt-toolbar">
          <div className="hod-tt-filters">
            <CustomSelect label="Program" value={programFilter} options={programOptions} onChange={setProgramFilter} />
            <CustomSelect label="Semester" value={semesterFilter} options={semesterOptions} onChange={setSemesterFilter} />
            <CustomSelect label="Division" value={divisionFilter} options={divisionFilterOptions} onChange={setDivisionFilter} />
            <CustomSelect label="Faculty" value={facultyFilter} options={facultyFilterOptions} onChange={setFacultyFilter} />
          </div>
          <SegmentedControl label="Timetable view" value={view} options={VIEW_OPTIONS} onChange={setView} />
        </div>
      </section>

      {view === 'grid' ? (
        <div className="hod-tt-grid">
          {DAYS.map((day) => {
            const daySlots = slots.filter((s) => s.dayOfWeek === day.value);
            return (
              <section key={day.value} className="erp-card hod-tt-col" aria-label={day.label}>
                <div className="hod-tt-col__head">
                  <div>
                    <h2 className="erp-card-title">{day.label}</h2>
                    <span className="hod-subtext tabular-nums">{daySlots.length} slot(s)</span>
                  </div>
                  {canCreate && (
                    <button
                      type="button"
                      className="erp-icon-btn"
                      onClick={() => openCreateModal(day.value)}
                      aria-label={`Add slot on ${day.label}`}
                    >
                      <Icon name="plus" size={15} />
                    </button>
                  )}
                </div>

                <div className="hod-tt-col__list">
                  {daySlots.length === 0 ? (
                    <p className="hod-subtext">No classes scheduled.</p>
                  ) : (
                    daySlots.map((slot) => (
                      <article
                        key={slot.id}
                        className={`hod-tt-card ${slot.status === 'DRAFT' ? 'is-draft' : ''}`}
                      >
                        <div className="hod-tt-card__top">
                          <span className="hod-mono hod-tt-time tabular-nums">
                            {slot.startTime}–{slot.endTime}
                          </span>
                          <span className={`hod-status ${slot.status === 'PUBLISHED' ? 'is-safe' : 'is-warn'}`}>
                            {slot.status === 'PUBLISHED' ? 'Live' : 'Draft'}
                          </span>
                        </div>
                        <strong className="hod-tt-subj">
                          {slot.subjectCode} · {slot.subjectName}
                        </strong>
                        <div className="hod-tt-meta">
                          <span>
                            {slot.programCode} Sem {slot.semester} · Div {slot.divisionName}
                            {slot.teachingGroupCode ? ` (${slot.teachingGroupCode})` : ''}
                          </span>
                          <span>
                            {slot.facultyCode || slot.facultyName} · Room {slot.roomCode} · {slot.slotType}
                          </span>
                        </div>
                        {(canUpdate || canDelete) && (
                          <div className="hod-tt-card__actions">
                            {canUpdate && (
                              <button
                                type="button"
                                className="erp-btn erp-btn--secondary"
                                onClick={() => openEditModal(slot)}
                              >
                                Edit
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                className="erp-btn erp-btn--ghost"
                                onClick={() => setDeleteTarget(slot)}
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        )}
                      </article>
                    ))
                  )}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <section className="erp-card hod-section">
          {slots.length === 0 ? (
            <p className="hod-subtext">No timetable slots match the selected filters.</p>
          ) : (
            <div className="hod-table-wrap">
              <table className="hod-table">
                <thead>
                  <tr>
                    <th>Day</th>
                    <th>Time</th>
                    <th>Subject</th>
                    <th>Class</th>
                    <th>Faculty</th>
                    <th>Room</th>
                    <th>Status</th>
                    {(canUpdate || canDelete) && <th className="num">Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {slots.map((s) => (
                    <tr key={s.id}>
                      <td>{s.dayName}</td>
                      <td className="hod-mono tabular-nums">
                        {s.startTime}–{s.endTime}
                      </td>
                      <td>
                        <strong className="erp-primary-cell">{s.subjectCode}</strong>
                        <div className="hod-cell-sub">{s.subjectName}</div>
                      </td>
                      <td>
                        {s.programCode} Sem {s.semester} · Div {s.divisionName}
                        {s.teachingGroupCode ? ` (${s.teachingGroupCode})` : ''}
                      </td>
                      <td>{s.facultyCode ? `${s.facultyCode} · ${s.facultyName}` : s.facultyName}</td>
                      <td className="hod-mono">{s.roomCode}</td>
                      <td>
                        <span className={`hod-status ${s.status === 'PUBLISHED' ? 'is-safe' : 'is-warn'}`}>
                          {s.status}
                        </span>
                      </td>
                      {(canUpdate || canDelete) && (
                        <td className="num">
                          <div className="erp-table-actions">
                            {canUpdate && (
                              <button
                                type="button"
                                className="erp-table-icon-btn"
                                onClick={() => openEditModal(s)}
                                title="Edit slot"
                                aria-label={`Edit ${s.subjectCode} slot on ${s.dayName} ${s.startTime}`}
                              >
                                <Icon name="edit" size={15} />
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                className="erp-table-icon-btn erp-table-icon-btn--danger"
                                onClick={() => setDeleteTarget(s)}
                                title="Delete slot"
                                aria-label={`Delete ${s.subjectCode} slot on ${s.dayName} ${s.startTime}`}
                              >
                                <Icon name="trash" size={15} />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Add / Edit Slot Modal */}
      {modalOpen && (
        <div className="hod-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="tt-modal-title">
          <div className="hod-modal">
            <div className="hod-modal__head">
              <h2 className="erp-card-title" id="tt-modal-title">
                {editingSlot ? 'Edit timetable slot' : 'Add timetable slot'}
              </h2>
              <button type="button" className="erp-icon-btn" onClick={() => setModalOpen(false)} aria-label="Close">
                <Icon name="close" size={16} />
              </button>
            </div>

            <form className="hod-form" onSubmit={handleSaveSlot}>
              <div className="hod-field">
                <CustomSelect
                  label="Prefill from allocation"
                  value={form.allocationId}
                  options={allocationOptions}
                  onChange={applyAllocationPreset}
                />
              </div>

              <div className="hod-grid-2">
                <CustomSelect
                  label="Program"
                  value={form.programId}
                  options={meta.programs.map((p) => ({ value: String(p.id), label: `${p.code} · ${p.name}` }))}
                  onChange={(val) =>
                    setForm((f) => ({ ...f, programId: val, subjectId: '', divisionId: '', teachingGroupId: '' }))
                  }
                />
                <CustomSelect
                  label="Semester"
                  value={form.semester}
                  options={formSemesters}
                  onChange={(val) =>
                    setForm((f) => ({ ...f, semester: val, subjectId: '', divisionId: '', teachingGroupId: '' }))
                  }
                />
              </div>

              <div className="hod-grid-2">
                <CustomSelect
                  label="Subject"
                  value={form.subjectId}
                  options={formSubjects}
                  placeholder="Select subject"
                  onChange={(val) => setForm((f) => ({ ...f, subjectId: val }))}
                />
                <CustomSelect
                  label="Division"
                  value={form.divisionId}
                  options={formDivisions}
                  placeholder="Select division"
                  onChange={(val) => setForm((f) => ({ ...f, divisionId: val, teachingGroupId: '' }))}
                />
              </div>

              <div className="hod-grid-2">
                <CustomSelect
                  label="Batch / Group"
                  value={form.teachingGroupId}
                  options={formGroups}
                  onChange={(val) => setForm((f) => ({ ...f, teachingGroupId: val }))}
                />
                <CustomSelect
                  label="Faculty"
                  value={form.facultyId}
                  options={meta.faculty.map((f) => ({ value: String(f.id), label: `${f.shortCode} · ${f.name}` }))}
                  placeholder="Select faculty"
                  onChange={(val) => setForm((f) => ({ ...f, facultyId: val }))}
                />
              </div>

              <div className="hod-grid-2">
                <CustomSelect
                  label="Day"
                  value={form.dayOfWeek}
                  options={DAYS.map((d) => ({ value: String(d.value), label: d.label }))}
                  onChange={(val) => setForm((f) => ({ ...f, dayOfWeek: val }))}
                />
                <CustomSelect
                  label="Session Type"
                  value={form.slotType}
                  options={SLOT_TYPES}
                  onChange={(val) => setForm((f) => ({ ...f, slotType: val }))}
                />
              </div>

              <div className="hod-grid-3">
                <label className="hod-field">
                  <span>Start</span>
                  <input
                    type="time"
                    className="hod-input hod-mono"
                    value={form.startTime}
                    onChange={(e) => setForm((f) => ({ ...f, startTime: e.target.value }))}
                    required
                  />
                </label>
                <label className="hod-field">
                  <span>End</span>
                  <input
                    type="time"
                    className="hod-input hod-mono"
                    value={form.endTime}
                    onChange={(e) => setForm((f) => ({ ...f, endTime: e.target.value }))}
                    required
                  />
                </label>
                <label className="hod-field">
                  <span>Room</span>
                  <input
                    type="text"
                    className="hod-input hod-mono"
                    placeholder="L7"
                    value={form.roomCode}
                    onChange={(e) => setForm((f) => ({ ...f, roomCode: e.target.value.toUpperCase() }))}
                    required
                  />
                </label>
              </div>

              {liveClashes.length > 0 && (
                <div className="hod-form-error" role="alert">
                  {liveClashes.map((msg, i) => (
                    <div key={i}>{msg}</div>
                  ))}
                </div>
              )}

              {formError && <p className="hod-form-error" role="alert">{formError}</p>}

              <div className="hod-form-actions">
                <button type="button" className="erp-btn erp-btn--ghost" onClick={() => setModalOpen(false)}>
                  Cancel
                </button>
                <Button
                  type="submit"
                  variant="primary"
                  loading={saving}
                  loadingLabel="Saving..."
                  disabled={liveClashes.length > 0 || !form.subjectId || !form.divisionId || !form.facultyId}
                >
                  {editingSlot ? 'Update Slot' : 'Save Draft Slot'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="hod-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="tt-del-title">
          <div className="hod-modal">
            <div className="hod-modal__head">
              <h2 className="erp-card-title" id="tt-del-title">
                Delete timetable slot?
              </h2>
              <button type="button" className="erp-icon-btn" onClick={() => setDeleteTarget(null)} aria-label="Close">
                <Icon name="close" size={16} />
              </button>
            </div>
            <p className="hod-subtext">
              Remove <strong>{deleteTarget.subjectCode}</strong> ({deleteTarget.dayName} {deleteTarget.startTime}–{deleteTarget.endTime}, Room {deleteTarget.roomCode})?
            </p>
            <div className="hod-form-actions">
              <button type="button" className="erp-btn erp-btn--ghost" onClick={() => setDeleteTarget(null)}>
                Cancel
              </button>
              <Button
                variant="danger"
                loading={deleting}
                loadingLabel="Saving..."
                onClick={handleConfirmDelete}
              >
                Delete Slot
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
