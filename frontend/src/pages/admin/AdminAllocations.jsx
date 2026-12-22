import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../context/authUtils';
import { apiFetch } from '../../lib/api';
import ConfirmDialog from '../../shared/ConfirmDialog';
import CustomSelect from '../../shared/CustomSelect';
import Icon from '../../shared/icons';
import PageHeader from '../../shared/PageHeader';

export default function AdminAllocations() {
  const { hasPermission } = useAuth();
  const [allocations, setAllocations] = useState([]);
  const [academicYears, setAcademicYears] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [divisions, setDivisions] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [facultyList, setFacultyList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [confirm, setConfirm] = useState(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Form selections (5-level cascading hierarchy)
  const [programId, setProgramId] = useState('');
  const [semester, setSemester] = useState(3);
  const [divisionId, setDivisionId] = useState('');
  const [teachingGroupId, setTeachingGroupId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [facultyId, setFacultyId] = useState('');
  const [role, setRole] = useState('PRIMARY');
  const [roomCode, setRoomCode] = useState('');
  const [weeklyHours, setWeeklyHours] = useState(4);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [allocRes, ayRes, pRes, divRes, subRes, usrRes] = await Promise.all([
        apiFetch('/api/admin/allocations'),
        apiFetch('/api/admin/academic-years'),
        apiFetch('/api/admin/programs'),
        apiFetch('/api/admin/divisions'),
        apiFetch('/api/admin/subjects'),
        apiFetch('/api/admin/users'),
      ]);

      const progs = pRes.programs || [];
      const divs = divRes.divisions || [];
      const subs = subRes.subjects || [];
      const facs = (usrRes.users || []).filter((u) => ['FACULTY', 'HOD'].includes(u.role) && u.is_active);

      setAllocations(allocRes.allocations || []);
      setAcademicYears(ayRes.academicYears || []);
      setPrograms(progs);
      setDivisions(divs);
      setSubjects(subs);
      setFacultyList(facs);

      setProgramId((prev) => prev || progs[0]?.id || '');
      setFacultyId((prev) => prev || facs[0]?.id || '');
    } catch (err) {
      setFeedback({ type: 'bad', text: err?.message || 'Unable to load allocations.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) loadAll();
    });
    return () => {
      cancelled = true;
    };
  }, [loadAll]);

  const filteredDivisions = useMemo(
    () => divisions.filter((d) => (!programId || d.program_id === Number(programId)) && d.semester === Number(semester)),
    [divisions, programId, semester]
  );

  const filteredSubjects = useMemo(
    () => subjects.filter((s) => (!programId || s.program_id === Number(programId)) && s.semester === Number(semester)),
    [subjects, programId, semester]
  );

  const activeDivision = filteredDivisions.find((d) => d.id === Number(divisionId)) || filteredDivisions[0] || null;
  const activeGroups = activeDivision?.teaching_groups || [];
  const effectiveDivisionId = activeDivision?.id || '';
  const effectiveSubjectId =
    filteredSubjects.some((s) => s.id === Number(subjectId)) ? subjectId : filteredSubjects[0]?.id || '';

  const activeYear = academicYears.find((y) => y.is_active) || academicYears[0] || null;

  const handleAssign = async (e) => {
    e.preventDefault();
    setFeedback({ type: '', text: '' });
    if (!effectiveDivisionId || !effectiveSubjectId || !facultyId) {
      setFeedback({ type: 'bad', text: 'Select a valid division, subject, and faculty member.' });
      return;
    }

    try {
      await apiFetch('/api/admin/allocations', {
        method: 'POST',
        body: {
          academicYearId: activeYear?.id || null,
          facultyId: Number(facultyId),
          subjectId: Number(effectiveSubjectId),
          divisionId: Number(effectiveDivisionId),
          teachingGroupId: teachingGroupId ? Number(teachingGroupId) : null,
          role,
          roomCode: roomCode.trim() || null,
          weeklyHours: Number(weeklyHours),
        },
      });
      setFeedback({ type: 'safe', text: 'Class allocation saved and logged.' });
      setRoomCode('');
      setTeachingGroupId('');
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'bad', text: err?.message || 'Allocation failed.' });
    }
  };

  const handleDelete = async (id) => {
    setFeedback({ type: '', text: '' });
    try {
      await apiFetch(`/api/admin/allocations/${id}`, { method: 'DELETE' });
      setFeedback({ type: 'safe', text: 'Class allocation ended. History preserved.' });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'bad', text: err?.message || 'Unable to end allocation.' });
    }
  };

  const requestConfirm = ({ title, description, confirmLabel, action, successMsg }) => {
    setConfirm({ title, description, confirmLabel, action, successMsg });
  };

  const handleConfirm = async () => {
    const job = confirm;
    if (!job) return;
    setConfirmBusy(true);
    try {
      await job.action();
    } finally {
      setConfirm(null);
      setConfirmBusy(false);
    }
  };

  const maxSemesters = programs.find((p) => p.id === Number(programId))?.total_semesters || 6;
  const semesterOptions = Array.from({ length: maxSemesters }, (_, i) => ({
    value: i + 1,
    label: `Semester ${i + 1}`,
  }));

  return (
    <section className="erp-page" aria-labelledby="adm-alloc-heading">
      <PageHeader
        eyebrow="Teaching operations"
        title="Class Allocations"
        titleId="adm-alloc-heading"
        description="Assign faculty to subjects, divisions, and lab or elective teaching groups"
      />

      <div className="adm-body">
        {feedback.text && (
          <div className={`adm-banner is-${feedback.type}`} role="status">
            <span>{feedback.text}</span>
          </div>
        )}

        {hasPermission('allocation:create') && (
          <form className="erp-card grid gap-4" onSubmit={handleAssign}>
            <div className="adm-card-head">
              <h2 className="erp-card-title">Assign Faculty to Class</h2>
              {activeYear && (
                <span className="adm-pill is-neutral tabular-nums">AY {activeYear.label}</span>
              )}
            </div>

            <div className="adm-form-grid">
              <CustomSelect
                label="Program"
                value={Number(programId) || ''}
                options={programs.map((p) => ({ value: p.id, label: p.name }))}
                onChange={(v) => {
                  setProgramId(v);
                  setDivisionId('');
                  setTeachingGroupId('');
                }}
              />
              <CustomSelect
                label="Semester"
                value={Number(semester)}
                options={semesterOptions}
                onChange={(v) => {
                  setSemester(v);
                  setDivisionId('');
                  setTeachingGroupId('');
                }}
              />
              <CustomSelect
                label="Division"
                value={effectiveDivisionId}
                placeholder="No divisions in sem"
                options={filteredDivisions.map((d) => ({ value: d.id, label: d.name }))}
                onChange={(v) => {
                  setDivisionId(v);
                  setTeachingGroupId('');
                }}
              />
              <CustomSelect
                label="Teaching Group (Optional)"
                value={teachingGroupId}
                options={[
                  { value: '', label: 'Whole Division' },
                  ...activeGroups.map((tg) => ({ value: tg.id, label: `${tg.code} (${tg.group_type})` })),
                ]}
                onChange={setTeachingGroupId}
              />
              <CustomSelect
                label="Subject"
                value={effectiveSubjectId}
                placeholder="No subjects in sem"
                options={filteredSubjects.map((s) => ({ value: s.id, label: `${s.code} · ${s.name}` }))}
                onChange={setSubjectId}
              />
              <CustomSelect
                label="Faculty"
                value={Number(facultyId) || ''}
                options={facultyList.map((f) => ({
                  value: f.id,
                  label: `${f.name} (${f.short_code || f.role})`,
                }))}
                onChange={setFacultyId}
              />
              <CustomSelect
                label="Assignment Role"
                value={role}
                options={[
                  { value: 'PRIMARY', label: 'Primary Teacher' },
                  { value: 'CO_TEACHER', label: 'Co-Teacher' },
                ]}
                onChange={setRole}
              />
              <label className="adm-field">
                <span className="adm-label">Room / Lab Code</span>
                <input
                  className="adm-input"
                  value={roomCode}
                  onChange={(e) => setRoomCode(e.target.value)}
                  placeholder="L7 / P1 / C4"
                />
              </label>
              <label className="adm-field">
                <span className="adm-label">Weekly Hours</span>
                <input
                  type="number"
                  min={1}
                  max={24}
                  className="adm-input"
                  value={weeklyHours}
                  onChange={(e) => setWeeklyHours(e.target.value)}
                />
              </label>
            </div>

            <div>
              <button type="submit" className="erp-btn erp-btn--primary">
                Allocate Class
              </button>
            </div>
          </form>
        )}

        <section className="erp-card grid gap-4" aria-labelledby="adm-alloc-list">
          <div className="adm-card-head">
            <h2 id="adm-alloc-list" className="erp-card-title">
              Active Class Allocations
            </h2>
            <span className="text-[12px] text-[var(--ink-muted)] tabular-nums">
              {allocations.length} allocation{allocations.length === 1 ? '' : 's'}
            </span>
          </div>

          {loading ? (
            <div className="erp-skel h-48" />
          ) : allocations.length === 0 ? (
            <p className="text-[14px] text-[var(--ink-muted)] m-0">No class allocations yet.</p>
          ) : (
            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th scope="col">Faculty</th>
                    <th scope="col">Subject</th>
                    <th scope="col">Program</th>
                    <th scope="col" className="num">Sem</th>
                    <th scope="col">Division / Group</th>
                    <th scope="col">Room</th>
                    <th scope="col" className="num">Hrs/Wk</th>
                    <th scope="col" className="num">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {allocations.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <div className="erp-primary-cell">{row.faculty_name}</div>
                        <div className="flex items-center gap-2 flex-wrap mt-0.5">
                          {row.faculty_code && (
                            <span className="font-mono-code text-[11px] text-[var(--ink-muted)]">
                              {row.faculty_code}
                            </span>
                          )}
                          <span className={`adm-pill ${row.role === 'CO_TEACHER' ? 'is-neutral' : 'is-info'}`}>
                            {row.role === 'CO_TEACHER' ? 'Co-Teacher' : 'Primary'}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className="erp-primary-cell">{row.subject_name}</div>
                        <div className="font-mono-code text-[11px] text-[var(--ink-muted)]">
                          {row.subject_code}
                        </div>
                      </td>
                      <td>{row.program_name}</td>
                      <td className="num tabular-nums">{row.semester}</td>
                      <td>
                        <span>{row.division_name}</span>
                        {row.teaching_group_code && (
                          <span className="ml-2 adm-perm-chip">{row.teaching_group_code}</span>
                        )}
                      </td>
                      <td className="font-mono-code text-[12px]">{row.room_code || '—'}</td>
                      <td className="num tabular-nums">{row.weekly_hours}</td>
                      <td className="num">
                        {hasPermission('allocation:delete') && (
                          <div className="erp-table-actions">
                            <button
                              type="button"
                              className="erp-table-icon-btn erp-table-icon-btn--danger"
                              title="End assignment"
                              aria-label={`End assignment for ${row.faculty_name} — ${row.subject_code} (${row.division_name})`}
                              onClick={() =>
                                requestConfirm({
                                  title: 'End class allocation?',
                                  description: `End the ${row.faculty_name} → ${row.subject_code} (${row.division_name}) assignment? Historical attendance, marks, and materials remain preserved.`,
                                  confirmLabel: 'End assignment',
                                  action: () => handleDelete(row.id),
                                  successMsg: 'Class allocation ended.',
                                })
                              }
                            >
                              <Icon name="trash" size={15} />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm?.title}
        description={confirm?.description}
        confirmLabel={confirm?.confirmLabel}
        busy={confirmBusy}
        onCancel={() => {
          if (!confirmBusy) setConfirm(null);
        }}
        onConfirm={handleConfirm}
      />
    </section>
  );
}
