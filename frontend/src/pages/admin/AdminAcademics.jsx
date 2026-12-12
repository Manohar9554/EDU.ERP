import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/authUtils';
import { apiFetch } from '../../lib/api';
import ConfirmDialog from '../../shared/ConfirmDialog';
import CustomSelect from '../../shared/CustomSelect';
import PageHeader from '../../shared/PageHeader';
import SegmentedControl from '../../shared/SegmentedControl';

const TABS = [
  { value: 'departments', label: 'Departments' },
  { value: 'years', label: 'Years' },
  { value: 'programs', label: 'Programs' },
  { value: 'divisions', label: 'Divisions' },
  { value: 'subjects', label: 'Subjects' },
];

export default function AdminAcademics() {
  const { hasPermission } = useAuth();
  const [tab, setTab] = useState('departments');
  const [data, setData] = useState({
    departments: [],
    academicYears: [],
    programs: [],
    divisions: [],
    subjects: [],
    facultyUsers: [],
  });
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [confirm, setConfirm] = useState(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Forms state
  const [deptForm, setDeptForm] = useState({ code: '', name: '', hodUserId: '' });
  const [ayForm, setAyForm] = useState({ label: '', startsOn: '', endsOn: '', isActive: false });
  const [progForm, setProgForm] = useState({ departmentId: '', code: '', name: '', totalSemesters: 6 });
  const [divForm, setDivForm] = useState({ programId: '', semester: 1, name: '', stream: '' });
  const [tgForm, setTgForm] = useState({ divisionId: '', code: '', groupType: 'LAB_BATCH', roomCode: '' });
  const [subForm, setSubForm] = useState({
    code: '',
    name: '',
    departmentId: '',
    programId: '',
    semester: 3,
    credits: 4,
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [dRes, ayRes, pRes, divRes, sRes, uRes] = await Promise.all([
        apiFetch('/api/admin/departments'),
        apiFetch('/api/admin/academic-years'),
        apiFetch('/api/admin/programs'),
        apiFetch('/api/admin/divisions'),
        apiFetch('/api/admin/subjects'),
        hasPermission('user:read') ? apiFetch('/api/admin/users') : Promise.resolve({ users: [] }),
      ]);

      const depts = dRes.departments || [];
      const progs = pRes.programs || [];
      const divs = divRes.divisions || [];
      const facultyUsers = (uRes.users || []).filter((u) => ['FACULTY', 'HOD'].includes(u.role));

      setData({
        departments: depts,
        academicYears: ayRes.academicYears || [],
        programs: progs,
        divisions: divs,
        subjects: sRes.subjects || [],
        facultyUsers,
      });

      setProgForm((f) => ({ ...f, departmentId: f.departmentId || depts[0]?.id || '' }));
      setDivForm((f) => ({ ...f, programId: f.programId || progs[0]?.id || '' }));
      setTgForm((f) => ({ ...f, divisionId: f.divisionId || divs[0]?.id || '' }));
      setSubForm((f) => ({
        ...f,
        departmentId: f.departmentId || depts[0]?.id || '',
        programId: f.programId || progs[0]?.id || '',
      }));
    } catch (err) {
      setFeedback({ type: 'bad', text: err?.message || 'Unable to load academic structure.' });
    } finally {
      setLoading(false);
    }
  }, [hasPermission]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) loadAll();
    });
    return () => {
      cancelled = true;
    };
  }, [loadAll]);

  const runAction = async (fn, successMsg) => {
    setFeedback({ type: '', text: '' });
    try {
      await fn();
      setFeedback({ type: 'safe', text: successMsg });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'bad', text: err?.message || 'Operation failed.' });
    }
  };

  const requestConfirm = ({ title, description, confirmLabel, action, successMsg }) => {
    setConfirm({ title, description, confirmLabel, action, successMsg });
  };

  const handleConfirm = async () => {
    const job = confirm;
    if (!job) return;
    setConfirmBusy(true);
    setFeedback({ type: '', text: '' });
    try {
      await job.action();
      setFeedback({ type: 'safe', text: job.successMsg });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'bad', text: err?.message || 'Operation failed.' });
    } finally {
      setConfirm(null);
      setConfirmBusy(false);
    }
  };

  return (
    <section className="erp-page" aria-labelledby="adm-acad-heading">
      <PageHeader
        eyebrow="Administration"
        title="Academic Setup"
        titleId="adm-acad-heading"
        description="Departments, academic years, programs, divisions, groups, and subjects"
      />

      <div className="adm-body">
        <SegmentedControl
          label="Academic setup sections"
          value={tab}
          options={TABS}
          onChange={setTab}
          className="w-full lg:w-[620px]"
        />

        {feedback.text && (
          <div className={`adm-banner is-${feedback.type}`} role="status">
            <span>{feedback.text}</span>
          </div>
        )}

        {loading ? (
          <div className="erp-skel h-64" />
        ) : (
          <>
            {tab === 'departments' && (
              <div className="grid gap-6">
                {hasPermission('department:create') && (
                  <form
                    className="erp-card grid gap-4"
                    onSubmit={(e) => {
                      e.preventDefault();
                      runAction(
                        () =>
                          apiFetch('/api/admin/departments', {
                            method: 'POST',
                            body: {
                              code: deptForm.code,
                              name: deptForm.name,
                              hodUserId: deptForm.hodUserId || null,
                            },
                          }).then(() => setDeptForm({ code: '', name: '', hodUserId: '' })),
                        'Department created.'
                      );
                    }}
                  >
                    <h2 className="erp-card-title">Add Department</h2>
                    <div className="adm-form-grid">
                      <label className="adm-field">
                        <span className="adm-label">Code</span>
                        <input
                          className="adm-input"
                          value={deptForm.code}
                          onChange={(e) => setDeptForm((f) => ({ ...f, code: e.target.value }))}
                          placeholder="CS"
                          required
                        />
                      </label>
                      <label className="adm-field">
                        <span className="adm-label">Department Name</span>
                        <input
                          className="adm-input"
                          value={deptForm.name}
                          onChange={(e) => setDeptForm((f) => ({ ...f, name: e.target.value }))}
                          placeholder="Computer Studies"
                          required
                        />
                      </label>
                      <CustomSelect
                        label="HOD (Optional)"
                        value={deptForm.hodUserId}
                        options={[
                          { value: '', label: 'Unassigned' },
                          ...data.facultyUsers.map((u) => ({ value: u.id, label: `${u.name} (${u.short_code || u.role})` })),
                        ]}
                        onChange={(v) => setDeptForm((f) => ({ ...f, hodUserId: v }))}
                      />
                      <button type="submit" className="adm-btn adm-btn--primary">
                        Create Department
                      </button>
                    </div>
                  </form>
                )}

                <div className="erp-card grid gap-4">
                  <h2 className="erp-card-title">Departments</h2>
                  <div className="adm-table-wrap">
                    <table className="adm-table">
                      <thead>
                        <tr>
                          <th scope="col">Code</th>
                          <th scope="col">Name</th>
                          <th scope="col">HOD</th>
                          <th scope="col" className="num">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.departments.map((d) => (
                          <tr key={d.id}>
                            <td className="font-mono-code text-[12px]">{d.code}</td>
                            <td className="font-medium">{d.name}</td>
                            <td>{d.hod_name || 'Unassigned'}</td>
                            <td className="num">
                              {hasPermission('department:delete') && (
                                <button
                                  type="button"
                                  className="adm-btn adm-btn--danger adm-btn--sm"
                                  onClick={() =>
                                    requestConfirm({
                                      title: 'Delete department?',
                                      description: `Permanently remove ${d.code} — ${d.name}. Existing assignments may be affected.`,
                                      confirmLabel: 'Delete department',
                                      action: () => apiFetch(`/api/admin/departments/${d.id}`, { method: 'DELETE' }),
                                      successMsg: `Removed ${d.code}.`,
                                    })
                                  }
                                >
                                  Remove
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {tab === 'years' && (
              <div className="grid gap-6">
                {hasPermission('academic_year:create') && (
                  <form
                    className="erp-card grid gap-4"
                    onSubmit={(e) => {
                      e.preventDefault();
                      runAction(
                        () =>
                          apiFetch('/api/admin/academic-years', {
                            method: 'POST',
                            body: ayForm,
                          }).then(() => setAyForm({ label: '', startsOn: '', endsOn: '', isActive: false })),
                        'Academic year saved.'
                      );
                    }}
                  >
                    <h2 className="erp-card-title">Add Academic Year</h2>
                    <div className="adm-form-grid">
                      <label className="adm-field">
                        <span className="adm-label">Label</span>
                        <input
                          className="adm-input"
                          value={ayForm.label}
                          onChange={(e) => setAyForm((f) => ({ ...f, label: e.target.value }))}
                          placeholder="2027-28"
                          required
                        />
                      </label>
                      <label className="adm-field">
                        <span className="adm-label">Starts On</span>
                        <input
                          type="date"
                          className="adm-input"
                          value={ayForm.startsOn}
                          onChange={(e) => setAyForm((f) => ({ ...f, startsOn: e.target.value }))}
                        />
                      </label>
                      <label className="adm-field">
                        <span className="adm-label">Ends On</span>
                        <input
                          type="date"
                          className="adm-input"
                          value={ayForm.endsOn}
                          onChange={(e) => setAyForm((f) => ({ ...f, endsOn: e.target.value }))}
                        />
                      </label>
                      <button type="submit" className="adm-btn adm-btn--primary">
                        Create Academic Year
                      </button>
                    </div>
                  </form>
                )}

                <div className="erp-card grid gap-4">
                  <h2 className="erp-card-title">Academic Years</h2>
                  <div className="adm-table-wrap">
                    <table className="adm-table">
                      <thead>
                        <tr>
                          <th scope="col">Label</th>
                          <th scope="col">Status</th>
                          <th scope="col" className="num">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.academicYears.map((ay) => (
                          <tr key={ay.id}>
                            <td className="font-medium tabular-nums">{ay.label}</td>
                            <td>
                              <span className={`adm-pill ${ay.is_active ? 'is-safe' : 'is-neutral'}`}>
                                {ay.is_active ? 'Active' : 'Inactive'}
                              </span>
                            </td>
                            <td className="num">
                              <div className="adm-actions">
                                {!ay.is_active && hasPermission('academic_year:update') && (
                                  <button
                                    type="button"
                                    className="adm-btn adm-btn--ghost adm-btn--sm"
                                    onClick={() =>
                                      runAction(
                                        () =>
                                          apiFetch(`/api/admin/academic-years/${ay.id}`, {
                                            method: 'PUT',
                                            body: { label: ay.label, isActive: true },
                                          }),
                                        `Activated ${ay.label}.`
                                      )
                                    }
                                  >
                                    Set Active
                                  </button>
                                )}
                                {hasPermission('academic_year:delete') && (
                                  <button
                                    type="button"
                                    className="adm-btn adm-btn--danger adm-btn--sm"
                                    onClick={() =>
                                      requestConfirm({
                                        title: 'Delete academic year?',
                                        description: `Permanently remove ${ay.label}. Existing assignments may be affected.`,
                                        confirmLabel: 'Delete academic year',
                                        action: () => apiFetch(`/api/admin/academic-years/${ay.id}`, { method: 'DELETE' }),
                                        successMsg: `Deleted ${ay.label}.`,
                                      })
                                    }
                                  >
                                    Remove
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {tab === 'programs' && (
              <div className="grid gap-6">
                {hasPermission('program:create') && (
                  <form
                    className="erp-card grid gap-4"
                    onSubmit={(e) => {
                      e.preventDefault();
                      runAction(
                        () =>
                          apiFetch('/api/admin/programs', {
                            method: 'POST',
                            body: { ...progForm, departmentId: Number(progForm.departmentId), totalSemesters: Number(progForm.totalSemesters) },
                          }).then(() => setProgForm((f) => ({ ...f, code: '', name: '' }))),
                        'Program created.'
                      );
                    }}
                  >
                    <h2 className="erp-card-title">Add Program</h2>
                    <div className="adm-form-grid">
                      <CustomSelect
                        label="Department"
                        value={progForm.departmentId}
                        options={data.departments.map((d) => ({ value: d.id, label: d.code }))}
                        onChange={(v) => setProgForm((f) => ({ ...f, departmentId: v }))}
                      />
                      <label className="adm-field">
                        <span className="adm-label">Code</span>
                        <input
                          className="adm-input"
                          value={progForm.code}
                          onChange={(e) => setProgForm((f) => ({ ...f, code: e.target.value }))}
                          placeholder="BCA_HONS"
                          required
                        />
                      </label>
                      <label className="adm-field">
                        <span className="adm-label">Program Name</span>
                        <input
                          className="adm-input"
                          value={progForm.name}
                          onChange={(e) => setProgForm((f) => ({ ...f, name: e.target.value }))}
                          placeholder="BCA (Hons)"
                          required
                        />
                      </label>
                      <label className="adm-field">
                        <span className="adm-label">Semesters</span>
                        <input
                          type="number"
                          min={1}
                          max={12}
                          className="adm-input"
                          value={progForm.totalSemesters}
                          onChange={(e) => setProgForm((f) => ({ ...f, totalSemesters: e.target.value }))}
                          required
                        />
                      </label>
                    </div>
                    <div>
                      <button type="submit" className="adm-btn adm-btn--primary">
                        Create Program
                      </button>
                    </div>
                  </form>
                )}

                <div className="erp-card grid gap-4">
                  <h2 className="erp-card-title">Programs</h2>
                  <div className="adm-table-wrap">
                    <table className="adm-table">
                      <thead>
                        <tr>
                          <th scope="col">Code</th>
                          <th scope="col">Program</th>
                          <th scope="col">Department</th>
                          <th scope="col" className="num">Semesters</th>
                          <th scope="col" className="num">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.programs.map((p) => (
                          <tr key={p.id}>
                            <td className="font-mono-code text-[12px]">{p.code}</td>
                            <td className="font-medium">{p.name}</td>
                            <td>{p.department_code}</td>
                            <td className="num tabular-nums">{p.total_semesters}</td>
                            <td className="num">
                              {hasPermission('program:delete') && (
                                <button
                                  type="button"
                                  className="adm-btn adm-btn--danger adm-btn--sm"
                                  onClick={() =>
                                    requestConfirm({
                                      title: 'Delete program?',
                                      description: `Permanently remove ${p.code} — ${p.name}. Existing divisions and subjects may be affected.`,
                                      confirmLabel: 'Delete program',
                                      action: () => apiFetch(`/api/admin/programs/${p.id}`, { method: 'DELETE' }),
                                      successMsg: `Removed ${p.name}.`,
                                    })
                                  }
                                >
                                  Remove
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {tab === 'divisions' && (
              <div className="grid gap-6">
                {hasPermission('division:create') && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <form
                      className="erp-card grid gap-4"
                      onSubmit={(e) => {
                        e.preventDefault();
                        runAction(
                          () =>
                            apiFetch('/api/admin/divisions', {
                              method: 'POST',
                              body: { ...divForm, programId: Number(divForm.programId), semester: Number(divForm.semester) },
                            }).then(() => setDivForm((f) => ({ ...f, name: '', stream: '' }))),
                          'Division created.'
                        );
                      }}
                    >
                      <h2 className="erp-card-title">Add Division</h2>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <CustomSelect
                          label="Program"
                          value={divForm.programId}
                          options={data.programs.map((p) => ({ value: p.id, label: p.name }))}
                          onChange={(v) => setDivForm((f) => ({ ...f, programId: v }))}
                        />
                        <label className="adm-field">
                          <span className="adm-label">Semester</span>
                          <input
                            type="number"
                            min={1}
                            max={12}
                            className="adm-input"
                            value={divForm.semester}
                            onChange={(e) => setDivForm((f) => ({ ...f, semester: e.target.value }))}
                            required
                          />
                        </label>
                        <label className="adm-field">
                          <span className="adm-label">Division Name</span>
                          <input
                            className="adm-input"
                            value={divForm.name}
                            onChange={(e) => setDivForm((f) => ({ ...f, name: e.target.value }))}
                            placeholder="I-A (GEN)"
                            required
                          />
                        </label>
                        <label className="adm-field">
                          <span className="adm-label">Stream</span>
                          <input
                            className="adm-input"
                            value={divForm.stream}
                            onChange={(e) => setDivForm((f) => ({ ...f, stream: e.target.value }))}
                            placeholder="Core / AI & ML"
                          />
                        </label>
                      </div>
                      <div>
                        <button type="submit" className="adm-btn adm-btn--primary">
                          Create Division
                        </button>
                      </div>
                    </form>

                    <form
                      className="erp-card grid gap-4"
                      onSubmit={(e) => {
                        e.preventDefault();
                        runAction(
                          () =>
                            apiFetch('/api/admin/teaching-groups', {
                              method: 'POST',
                              body: { ...tgForm, divisionId: Number(tgForm.divisionId) },
                            }).then(() => setTgForm((f) => ({ ...f, code: '', roomCode: '' }))),
                          'Teaching group added.'
                        );
                      }}
                    >
                      <h2 className="erp-card-title">Add Lab Batch / Elective Group</h2>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <CustomSelect
                          label="Division"
                          value={tgForm.divisionId}
                          options={data.divisions.map((d) => ({
                            value: d.id,
                            label: `${d.program_name} Sem ${d.semester} · ${d.name}`,
                          }))}
                          onChange={(v) => setTgForm((f) => ({ ...f, divisionId: v }))}
                        />
                        <CustomSelect
                          label="Group Type"
                          value={tgForm.groupType}
                          options={[
                            { value: 'LAB_BATCH', label: 'Lab Batch (B1/B2)' },
                            { value: 'ELECTIVE_GROUP', label: 'Elective Group' },
                            { value: 'DIVISION_CORE', label: 'Division Core' },
                          ]}
                          onChange={(v) => setTgForm((f) => ({ ...f, groupType: v }))}
                        />
                        <label className="adm-field">
                          <span className="adm-label">Group Code</span>
                          <input
                            className="adm-input"
                            value={tgForm.code}
                            onChange={(e) => setTgForm((f) => ({ ...f, code: e.target.value }))}
                            placeholder="B1 or AI-G1"
                            required
                          />
                        </label>
                        <label className="adm-field">
                          <span className="adm-label">Default Room</span>
                          <input
                            className="adm-input"
                            value={tgForm.roomCode}
                            onChange={(e) => setTgForm((f) => ({ ...f, roomCode: e.target.value }))}
                            placeholder="L8"
                          />
                        </label>
                      </div>
                      <div>
                        <button type="submit" className="adm-btn adm-btn--primary">
                          Add Teaching Group
                        </button>
                      </div>
                    </form>
                  </div>
                )}

                <div className="erp-card grid gap-4">
                  <h2 className="erp-card-title">Divisions &amp; Teaching Groups</h2>
                  <div className="adm-table-wrap">
                    <table className="adm-table">
                      <thead>
                        <tr>
                          <th scope="col">Division</th>
                          <th scope="col">Program</th>
                          <th scope="col" className="num">Sem</th>
                          <th scope="col">Teaching Groups</th>
                          <th scope="col" className="num">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.divisions.map((d) => (
                          <tr key={d.id}>
                            <td className="font-medium">{d.name}</td>
                            <td>{d.program_name}</td>
                            <td className="num tabular-nums">{d.semester}</td>
                            <td>
                              <div className="adm-chip-list">
                                {(d.teaching_groups || []).length === 0 ? (
                                  <span className="text-[12px] text-[var(--ink-muted)]">Whole division</span>
                                ) : (
                                  d.teaching_groups.map((tg) => (
                                    <span key={tg.id} className="adm-perm-chip">
                                      {tg.code}
                                      {tg.room_code ? ` · ${tg.room_code}` : ''}
                                    </span>
                                  ))
                                )}
                              </div>
                            </td>
                            <td className="num">
                              {hasPermission('division:delete') && (
                                <button
                                  type="button"
                                  className="adm-btn adm-btn--danger adm-btn--sm"
                                  onClick={() =>
                                    requestConfirm({
                                      title: 'Delete division?',
                                      description: `Permanently remove ${d.name}. Existing allocations may be affected.`,
                                      confirmLabel: 'Delete division',
                                      action: () => apiFetch(`/api/admin/divisions/${d.id}`, { method: 'DELETE' }),
                                      successMsg: `Deleted ${d.name}.`,
                                    })
                                  }
                                >
                                  Remove
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {tab === 'subjects' && (
              <div className="grid gap-6">
                {hasPermission('subject:create') && (
                  <form
                    className="erp-card grid gap-4"
                    onSubmit={(e) => {
                      e.preventDefault();
                      runAction(
                        () =>
                          apiFetch('/api/admin/subjects', {
                            method: 'POST',
                            body: {
                              ...subForm,
                              departmentId: Number(subForm.departmentId),
                              programId: Number(subForm.programId),
                              semester: Number(subForm.semester),
                              credits: Number(subForm.credits),
                            },
                          }).then(() => setSubForm((f) => ({ ...f, code: '', name: '' }))),
                        'Subject created.'
                      );
                    }}
                  >
                    <h2 className="erp-card-title">Add Subject</h2>
                    <div className="adm-form-grid">
                      <label className="adm-field">
                        <span className="adm-label">Subject Code</span>
                        <input
                          className="adm-input"
                          value={subForm.code}
                          onChange={(e) => setSubForm((f) => ({ ...f, code: e.target.value }))}
                          placeholder="U33E6SM"
                          required
                        />
                      </label>
                      <label className="adm-field">
                        <span className="adm-label">Subject Title</span>
                        <input
                          className="adm-input"
                          value={subForm.name}
                          onChange={(e) => setSubForm((f) => ({ ...f, name: e.target.value }))}
                          placeholder="System Maintenance"
                          required
                        />
                      </label>
                      <CustomSelect
                        label="Program"
                        value={subForm.programId}
                        options={data.programs.map((p) => ({ value: p.id, label: p.name }))}
                        onChange={(v) => setSubForm((f) => ({ ...f, programId: v }))}
                      />
                      <label className="adm-field">
                        <span className="adm-label">Semester</span>
                        <input
                          type="number"
                          min={1}
                          max={12}
                          className="adm-input"
                          value={subForm.semester}
                          onChange={(e) => setSubForm((f) => ({ ...f, semester: e.target.value }))}
                          required
                        />
                      </label>
                    </div>
                    <div>
                      <button type="submit" className="adm-btn adm-btn--primary">
                        Create Subject
                      </button>
                    </div>
                  </form>
                )}

                <div className="erp-card grid gap-4">
                  <h2 className="erp-card-title">Subjects</h2>
                  <div className="adm-table-wrap">
                    <table className="adm-table">
                      <thead>
                        <tr>
                          <th scope="col">Code</th>
                          <th scope="col">Title</th>
                          <th scope="col">Program</th>
                          <th scope="col" className="num">Sem</th>
                          <th scope="col" className="num">Credits</th>
                          <th scope="col" className="num">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.subjects.map((s) => (
                          <tr key={s.id}>
                            <td className="font-mono-code text-[12px]">{s.code}</td>
                            <td className="font-medium">{s.name}</td>
                            <td>{s.program_name}</td>
                            <td className="num tabular-nums">{s.semester}</td>
                            <td className="num tabular-nums">{s.credits}</td>
                            <td className="num">
                              {hasPermission('subject:delete') && (
                                <button
                                  type="button"
                                  className="adm-btn adm-btn--danger adm-btn--sm"
                                  onClick={() =>
                                    requestConfirm({
                                      title: 'Delete subject?',
                                      description: `Permanently remove ${s.code} — ${s.name}. Existing allocations may be affected.`,
                                      confirmLabel: 'Delete subject',
                                      action: () => apiFetch(`/api/admin/subjects/${s.id}`, { method: 'DELETE' }),
                                      successMsg: `Removed ${s.code}.`,
                                    })
                                  }
                                >
                                  Remove
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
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
