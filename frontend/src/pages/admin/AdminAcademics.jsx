import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../context/authUtils';
import { apiFetch } from '../../lib/api';
import ConfirmDialog from '../../shared/ConfirmDialog';
import CustomSelect from '../../shared/CustomSelect';
import Icon from '../../shared/icons';
import PageHeader from '../../shared/PageHeader';
import SegmentedControl from '../../shared/SegmentedControl';

const TABS = [
  { value: 'departments', label: 'Departments' },
  { value: 'years', label: 'Years' },
  { value: 'programs', label: 'Programs' },
  { value: 'divisions', label: 'Divisions' },
  { value: 'subjects', label: 'Subjects' },
];

const COURSE_TYPES = [
  { value: 'MAJOR', label: 'MAJOR' },
  { value: 'MINOR', label: 'MINOR' },
  { value: 'IDC', label: 'IDC' },
  { value: 'AEC', label: 'AEC' },
  { value: 'IKS', label: 'IKS' },
  { value: 'SEC', label: 'SEC' },
  { value: 'VAC', label: 'VAC' },
];

const EXAM_PATTERNS = {
  'theory-50': {
    label: 'Theory 50 (CE 25 / SEE 25)',
    shortLabel: 'Theory 50',
    hasPractical: false,
    ceMax: 25,
    seeMax: 25,
    totalMarks: 50,
    lectureCredits: 2,
    practicalCredits: 0,
    lectureHours: 2,
    practicalHours: 0,
  },
  'theory-100': {
    label: 'Theory 100 (CE 50 / SEE 50)',
    shortLabel: 'Theory 100',
    hasPractical: false,
    ceMax: 50,
    seeMax: 50,
    totalMarks: 100,
    lectureCredits: 4,
    practicalCredits: 0,
    lectureHours: 4,
    practicalHours: 0,
  },
  practical: {
    label: 'Practical 100 (CE 50 / SEE 50)',
    shortLabel: 'Practical 100',
    hasPractical: true,
    ceMax: 50,
    seeMax: 50,
    totalMarks: 100,
    lectureCredits: 2,
    practicalCredits: 2,
    lectureHours: 2,
    practicalHours: 4,
  },
};

const EXAM_PATTERN_OPTIONS = Object.entries(EXAM_PATTERNS).map(([value, cfg]) => ({
  value,
  label: cfg.label,
}));

function derivePatternFromCredits(lectureCredits, practicalCredits, fallback = 'theory-100') {
  const lec = Number(lectureCredits || 0);
  const prac = Number(practicalCredits || 0);
  if (prac > 0) return 'practical';
  if (lec === 4) return 'theory-100';
  if (lec === 2) return 'theory-50';
  return fallback;
}

function subjectPatternCode(subject) {
  if (subject?.profile_code && EXAM_PATTERNS[subject.profile_code]) {
    return subject.profile_code;
  }
  if (subject?.has_practical) return 'practical';
  return Number(subject?.total_marks) === 50 || Number(subject?.ce_max) === 25
    ? 'theory-50'
    : 'theory-100';
}

const DEFAULT_SUBJECT_FORM = {
  code: '',
  name: '',
  departmentId: '',
  programId: '',
  semester: 3,
  courseType: 'MAJOR',
  examPattern: 'theory-100',
  lectureCredits: 4,
  practicalCredits: 0,
  lectureHours: 4,
  practicalHours: 0,
  admissionBatch: '2025-26',
  isElective: false,
};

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
  const [divForm, setDivForm] = useState({
    programId: '',
    academicYearId: '',
    semester: 1,
    name: '',
    stream: '',
    admissionBatch: '',
  });
  const [editingDivId, setEditingDivId] = useState(null);
  const [tgForm, setTgForm] = useState({ divisionId: '', code: '', groupType: 'LAB_BATCH', roomCode: '' });
  const [subForm, setSubForm] = useState(DEFAULT_SUBJECT_FORM);
  const [editingSubId, setEditingSubId] = useState(null);
  const [subFilterBatch, setSubFilterBatch] = useState('ALL');
  const [subFilterSem, setSubFilterSem] = useState('ALL');

  const activePattern = EXAM_PATTERNS[subForm.examPattern] || EXAM_PATTERNS['theory-100'];

  const batchSuggestions = useMemo(() => {
    const set = new Set(['2024-25', '2025-26']);
    for (const s of data.subjects) {
      if (s.admission_batch) set.add(s.admission_batch);
    }
    for (const ay of data.academicYears) {
      if (ay.label) set.add(ay.label);
    }
    return Array.from(set).sort().reverse();
  }, [data.subjects, data.academicYears]);

  const semesterFilterOptions = useMemo(() => {
    const sems = Array.from(new Set(data.subjects.map((s) => Number(s.semester)).filter(Boolean))).sort(
      (a, b) => a - b
    );
    return [{ value: 'ALL', label: 'All semesters' }, ...sems.map((sem) => ({ value: String(sem), label: `Sem ${sem}` }))];
  }, [data.subjects]);

  const batchFilterOptions = useMemo(() => {
    const batches = Array.from(new Set(data.subjects.map((s) => s.admission_batch).filter(Boolean))).sort().reverse();
    return [
      { value: 'ALL', label: 'All batches' },
      ...batches.map((b) => ({ value: b, label: `Batch ${b}` })),
      { value: '__NONE__', label: 'Unbatched' },
    ];
  }, [data.subjects]);

  const filteredSubjects = useMemo(() => {
    return data.subjects.filter((s) => {
      if (subFilterSem !== 'ALL' && String(s.semester) !== subFilterSem) return false;
      if (subFilterBatch === '__NONE__' && s.admission_batch) return false;
      if (subFilterBatch !== 'ALL' && subFilterBatch !== '__NONE__' && s.admission_batch !== subFilterBatch) {
        return false;
      }
      return true;
    });
  }, [data.subjects, subFilterBatch, subFilterSem]);

  const resetDivisionForm = useCallback(() => {
    setEditingDivId(null);
    setDivForm((f) => ({
      programId: f.programId || data.programs[0]?.id || '',
      academicYearId: f.academicYearId || data.academicYears.find((y) => y.is_active)?.id || '',
      semester: f.semester || 1,
      name: '',
      stream: '',
      admissionBatch: '',
    }));
  }, [data.programs, data.academicYears]);

  const startEditDivision = (division) => {
    setEditingDivId(division.id);
    setDivForm({
      programId: division.program_id || data.programs[0]?.id || '',
      academicYearId: division.academic_year_id || '',
      semester: division.semester || 1,
      name: division.name || '',
      stream: division.stream || '',
      admissionBatch: division.admission_batch || '',
    });
    setFeedback({ type: '', text: '' });
  };

  const resetSubjectForm = useCallback(() => {
    setEditingSubId(null);
    setSubForm((f) => ({
      ...DEFAULT_SUBJECT_FORM,
      departmentId: f.departmentId || data.departments[0]?.id || '',
      programId: f.programId || data.programs[0]?.id || '',
      semester: f.semester || 3,
      admissionBatch: f.admissionBatch || '2025-26',
    }));
  }, [data.departments, data.programs]);

  const handlePatternChange = (nextPattern) => {
    const preset = EXAM_PATTERNS[nextPattern] || EXAM_PATTERNS['theory-100'];
    setSubForm((f) => ({
      ...f,
      examPattern: nextPattern,
      lectureCredits: preset.lectureCredits,
      practicalCredits: preset.practicalCredits,
      lectureHours: preset.lectureHours,
      practicalHours: preset.practicalHours,
    }));
  };

  const handleCreditChange = (field, rawVal) => {
    const clean = rawVal === '' ? '' : Math.max(0, Math.min(12, Number(rawVal) || 0));
    setSubForm((f) => {
      const nextLec = field === 'lectureCredits' ? clean : f.lectureCredits;
      const nextPrac = field === 'practicalCredits' ? clean : f.practicalCredits;
      const derivedPattern =
        nextLec === '' || nextPrac === ''
          ? f.examPattern
          : derivePatternFromCredits(nextLec, nextPrac, f.examPattern);
      const nextHours =
        field === 'lectureCredits' && nextLec !== ''
          ? { lectureHours: Number(nextLec) }
          : field === 'practicalCredits' && nextPrac !== ''
            ? { practicalHours: Number(nextPrac) * 2 }
            : {};
      return {
        ...f,
        [field]: clean,
        examPattern: derivedPattern,
        ...nextHours,
      };
    });
  };

  const startEditSubject = (subject) => {
    const pattern = subjectPatternCode(subject);
    setEditingSubId(subject.id);
    setSubForm({
      code: subject.code || '',
      name: subject.name || '',
      departmentId: subject.department_id || data.departments[0]?.id || '',
      programId: subject.program_id || data.programs[0]?.id || '',
      semester: subject.semester || 1,
      courseType: subject.course_type || 'MAJOR',
      examPattern: pattern,
      lectureCredits: subject.lecture_credits ?? EXAM_PATTERNS[pattern].lectureCredits,
      practicalCredits: subject.practical_credits ?? EXAM_PATTERNS[pattern].practicalCredits,
      lectureHours: subject.lecture_hours ?? EXAM_PATTERNS[pattern].lectureHours,
      practicalHours: subject.practical_hours ?? EXAM_PATTERNS[pattern].practicalHours,
      admissionBatch: subject.admission_batch || '',
      isElective: Boolean(subject.is_elective),
    });
    setFeedback({ type: '', text: '' });
  };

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
          className="w-full"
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
            <datalist id="adm-subject-batches">
              {batchSuggestions.map((b) => (
                <option key={b} value={b} />
              ))}
            </datalist>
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
                      <button type="submit" className="erp-btn erp-btn--primary">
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
                            <td className="erp-primary-cell">{d.name}</td>
                            <td>{d.hod_name || 'Unassigned'}</td>
                            <td className="num">
                              {hasPermission('department:delete') && (
                                <div className="erp-table-actions">
                                  <button
                                    type="button"
                                    className="erp-table-icon-btn erp-table-icon-btn--danger"
                                    title="Remove department"
                                    aria-label={`Remove department ${d.code} — ${d.name}`}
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
                      <button type="submit" className="erp-btn erp-btn--primary">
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
                            <td className="erp-primary-cell tabular-nums">{ay.label}</td>
                            <td>
                              <span className={`adm-pill ${ay.is_active ? 'is-safe' : 'is-neutral'}`}>
                                {ay.is_active ? 'Active' : 'Inactive'}
                              </span>
                            </td>
                            <td className="num">
                              <div className="erp-table-actions">
                                {!ay.is_active && hasPermission('academic_year:update') && (
                                  <button
                                    type="button"
                                    className="erp-table-icon-btn erp-table-icon-btn--safe"
                                    title="Set active"
                                    aria-label={`Set academic year ${ay.label} active`}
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
                                    <Icon name="checkCircle" size={15} />
                                  </button>
                                )}
                                {hasPermission('academic_year:delete') && (
                                  <button
                                    type="button"
                                    className="erp-table-icon-btn erp-table-icon-btn--danger"
                                    title="Remove academic year"
                                    aria-label={`Remove academic year ${ay.label}`}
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
                                    <Icon name="trash" size={15} />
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
                      <button type="submit" className="erp-btn erp-btn--primary">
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
                            <td className="erp-primary-cell">{p.name}</td>
                            <td>{p.department_code}</td>
                            <td className="num tabular-nums">{p.total_semesters}</td>
                            <td className="num">
                              {hasPermission('program:delete') && (
                                <div className="erp-table-actions">
                                  <button
                                    type="button"
                                    className="erp-table-icon-btn erp-table-icon-btn--danger"
                                    title="Remove program"
                                    aria-label={`Remove program ${p.code} — ${p.name}`}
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
                </div>
              </div>
            )}

            {tab === 'divisions' && (
              <div className="grid gap-6">
                {(editingDivId ? hasPermission('division:update') : hasPermission('division:create')) && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <form
                      className="erp-card grid gap-4"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const isEdit = Boolean(editingDivId);
                        runAction(
                          () =>
                            apiFetch(
                              isEdit ? `/api/admin/divisions/${editingDivId}` : '/api/admin/divisions',
                              {
                                method: isEdit ? 'PUT' : 'POST',
                                body: {
                                  ...divForm,
                                  programId: Number(divForm.programId),
                                  academicYearId: divForm.academicYearId ? Number(divForm.academicYearId) : null,
                                  semester: Number(divForm.semester),
                                  admissionBatch: divForm.admissionBatch.trim() || null,
                                },
                              }
                            ).then(() => resetDivisionForm()),
                          isEdit ? `Updated division ${divForm.name}.` : 'Division created.'
                        );
                      }}
                    >
                      <h2 className="erp-card-title">
                        {editingDivId ? `Edit Division — ${divForm.name}` : 'Add Division'}
                      </h2>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <CustomSelect
                          label="Program"
                          value={divForm.programId}
                          options={data.programs.map((p) => ({ value: p.id, label: p.name }))}
                          onChange={(v) => setDivForm((f) => ({ ...f, programId: v }))}
                        />
                        <CustomSelect
                          label="Academic Year"
                          value={divForm.academicYearId}
                          options={[
                            { value: '', label: 'Default / Any year' },
                            ...data.academicYears.map((y) => ({
                              value: y.id,
                              label: `${y.label}${y.is_active ? ' (Active)' : ''}`,
                            })),
                          ]}
                          onChange={(v) => setDivForm((f) => ({ ...f, academicYearId: v }))}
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
                        <label className="adm-field">
                          <span className="adm-label">Admission Batch</span>
                          <input
                            className="adm-input"
                            list="adm-subject-batches"
                            value={divForm.admissionBatch}
                            onChange={(e) => setDivForm((f) => ({ ...f, admissionBatch: e.target.value }))}
                            placeholder="2025-26 (optional)"
                          />
                        </label>
                      </div>
                      <div className="adm-actions" style={{ justifyContent: 'flex-start' }}>
                        <button type="submit" className="erp-btn erp-btn--primary">
                          {editingDivId ? 'Save Division' : 'Create Division'}
                        </button>
                        {editingDivId && (
                          <button type="button" className="erp-btn erp-btn--ghost" onClick={resetDivisionForm}>
                            Cancel
                          </button>
                        )}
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
                        <button type="submit" className="erp-btn erp-btn--secondary">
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
                          <th scope="col">Batch</th>
                          <th scope="col" className="num">Sem</th>
                          <th scope="col">Teaching Groups</th>
                          <th scope="col" className="num">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.divisions.map((d) => (
                          <tr key={d.id}>
                            <td className="erp-primary-cell">{d.name}</td>
                            <td>{d.program_name}</td>
                            <td className="tabular-nums">{d.admission_batch || 'All / Unassigned'}</td>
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
                              <div className="erp-table-actions">
                                {hasPermission('division:update') && (
                                  <button
                                    type="button"
                                    className="erp-table-icon-btn"
                                    title="Edit division"
                                    aria-label={`Edit division ${d.name}`}
                                    onClick={() => startEditDivision(d)}
                                  >
                                    <Icon name="edit" size={15} />
                                  </button>
                                )}
                                {hasPermission('division:delete') && (
                                  <button
                                    type="button"
                                    className="erp-table-icon-btn erp-table-icon-btn--danger"
                                    title="Remove division"
                                    aria-label={`Remove division ${d.name}`}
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
                                    <Icon name="trash" size={15} />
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

            {tab === 'subjects' && (
              <div className="grid gap-6">
                {(editingSubId ? hasPermission('subject:update') : hasPermission('subject:create')) && (
                  <form
                    className="erp-card grid gap-4"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const lecCr = Number(subForm.lectureCredits || 0);
                      const pracCr = Number(subForm.practicalCredits || 0);
                      const lecHr = Number(subForm.lectureHours || 0);
                      const pracHr = Number(subForm.practicalHours || 0);
                      const payload = {
                        code: subForm.code,
                        name: subForm.name,
                        departmentId: Number(subForm.departmentId),
                        programId: Number(subForm.programId),
                        semester: Number(subForm.semester),
                        courseType: subForm.courseType,
                        examPattern: subForm.examPattern,
                        lectureCredits: lecCr,
                        practicalCredits: pracCr,
                        credits: lecCr + pracCr,
                        lectureHours: lecHr,
                        practicalHours: pracHr,
                        hasPractical: activePattern.hasPractical,
                        ceMax: activePattern.ceMax,
                        seeMax: activePattern.seeMax,
                        totalMarks: activePattern.totalMarks,
                        admissionBatch: subForm.admissionBatch.trim() || null,
                        isElective: Boolean(subForm.isElective),
                      };
                      const isEdit = Boolean(editingSubId);
                      runAction(
                        () =>
                          apiFetch(
                            isEdit ? `/api/admin/subjects/${editingSubId}` : '/api/admin/subjects',
                            {
                              method: isEdit ? 'PUT' : 'POST',
                              body: payload,
                            }
                          ).then(() => resetSubjectForm()),
                        isEdit ? `Updated subject ${subForm.code}.` : 'Subject created.'
                      );
                    }}
                  >
                    <div className="adm-card-head">
                      <h2 className="erp-card-title">
                        {editingSubId ? `Edit Subject — ${subForm.code}` : 'Add Subject'}
                      </h2>
                      <div className="adm-chip-list">
                        <span className="adm-pill is-accent">{activePattern.shortLabel}</span>
                        <span className="adm-pill is-neutral tabular-nums">
                          CE {activePattern.ceMax} / SEE {activePattern.seeMax} · Total {activePattern.totalMarks}
                        </span>
                        <span className="adm-pill is-neutral tabular-nums">
                          {Number(subForm.lectureCredits || 0) + Number(subForm.practicalCredits || 0)} cr
                          {' '}(L{subForm.lectureCredits || 0}+P{subForm.practicalCredits || 0})
                        </span>
                      </div>
                    </div>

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
                        label="Department"
                        value={subForm.departmentId}
                        options={data.departments.map((d) => ({ value: d.id, label: `${d.code} — ${d.name}` }))}
                        onChange={(v) => setSubForm((f) => ({ ...f, departmentId: v }))}
                      />
                      <CustomSelect
                        label="Program"
                        value={subForm.programId}
                        options={data.programs.map((p) => ({ value: p.id, label: p.name }))}
                        onChange={(v) => setSubForm((f) => ({ ...f, programId: v }))}
                      />
                      <CustomSelect
                        label="Exam Pattern / Profile"
                        value={subForm.examPattern}
                        options={EXAM_PATTERN_OPTIONS}
                        onChange={handlePatternChange}
                      />
                      <CustomSelect
                        label="Course Type"
                        value={subForm.courseType}
                        options={COURSE_TYPES}
                        onChange={(v) => setSubForm((f) => ({ ...f, courseType: v }))}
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
                      <label className="adm-field">
                        <span className="adm-label">Admission Batch</span>
                        <input
                          className="adm-input"
                          list="adm-subject-batches"
                          value={subForm.admissionBatch}
                          onChange={(e) => setSubForm((f) => ({ ...f, admissionBatch: e.target.value }))}
                          placeholder="2025-26"
                        />
                      </label>
                      <label className="adm-field">
                        <span className="adm-label">Lecture Credits</span>
                        <input
                          type="number"
                          min={0}
                          max={12}
                          className="adm-input"
                          value={subForm.lectureCredits}
                          onChange={(e) => handleCreditChange('lectureCredits', e.target.value)}
                          required
                        />
                      </label>
                      <label className="adm-field">
                        <span className="adm-label">Practical Credits</span>
                        <input
                          type="number"
                          min={0}
                          max={12}
                          className="adm-input"
                          value={subForm.practicalCredits}
                          onChange={(e) => handleCreditChange('practicalCredits', e.target.value)}
                          required
                        />
                      </label>
                      <label className="adm-field">
                        <span className="adm-label">Lecture Hrs / Wk</span>
                        <input
                          type="number"
                          min={0}
                          max={24}
                          className="adm-input"
                          value={subForm.lectureHours}
                          onChange={(e) => setSubForm((f) => ({ ...f, lectureHours: e.target.value }))}
                          required
                        />
                      </label>
                      <label className="adm-field">
                        <span className="adm-label">Practical Hrs / Wk</span>
                        <input
                          type="number"
                          min={0}
                          max={24}
                          className="adm-input"
                          value={subForm.practicalHours}
                          onChange={(e) => setSubForm((f) => ({ ...f, practicalHours: e.target.value }))}
                          required
                        />
                      </label>
                    </div>

                    <div className="adm-card-head">
                      <label className="inline-flex items-center gap-2 text-[14px] text-[var(--ink-secondary)] cursor-pointer">
                        <input
                          type="checkbox"
                          className="erp-checkbox"
                          checked={Boolean(subForm.isElective)}
                          onChange={(e) => setSubForm((f) => ({ ...f, isElective: e.target.checked }))}
                        />
                        <span>Elective course option</span>
                      </label>
                      <div className="adm-actions">
                        {editingSubId && (
                          <button type="button" className="erp-btn erp-btn--ghost" onClick={resetSubjectForm}>
                            Cancel Edit
                          </button>
                        )}
                        <button type="submit" className="erp-btn erp-btn--primary">
                          {editingSubId ? 'Save Changes' : 'Create Subject'}
                        </button>
                      </div>
                    </div>
                  </form>
                )}

                <div className="erp-card grid gap-4">
                  <div className="adm-card-head">
                    <h2 className="erp-card-title">
                      Subjects <span className="text-[var(--ink-muted)] font-normal tabular-nums">({filteredSubjects.length})</span>
                    </h2>
                    <div className="adm-actions">
                      <CustomSelect
                        inlineLabel
                        label="Batch"
                        value={subFilterBatch}
                        options={batchFilterOptions}
                        onChange={setSubFilterBatch}
                      />
                      <CustomSelect
                        inlineLabel
                        label="Semester"
                        value={subFilterSem}
                        options={semesterFilterOptions}
                        onChange={setSubFilterSem}
                      />
                    </div>
                  </div>
                  <div className="adm-table-wrap">
                    <table className="adm-table">
                      <thead>
                        <tr>
                          <th scope="col">Code</th>
                          <th scope="col">Title</th>
                          <th scope="col">Type</th>
                          <th scope="col">Pattern</th>
                          <th scope="col">Batch</th>
                          <th scope="col" className="num">Sem</th>
                          <th scope="col" className="num">Credits / Hrs</th>
                          <th scope="col" className="num">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredSubjects.map((s) => {
                          const pCode = subjectPatternCode(s);
                          const pMeta = EXAM_PATTERNS[pCode];
                          return (
                            <tr key={s.id}>
                              <td className="font-mono-code text-[12px]">{s.code}</td>
                              <td className="erp-primary-cell">
                                <span>{s.name}</span>
                                {s.is_elective ? (
                                  <span className="adm-pill is-warn ml-2">Elective</span>
                                ) : null}
                              </td>
                              <td>
                                <span className="adm-pill is-neutral">{s.course_type || 'MAJOR'}</span>
                              </td>
                              <td>
                                <span className={`adm-pill ${pCode === 'practical' ? 'is-info' : 'is-safe'}`}>
                                  {pMeta?.shortLabel || pCode} · {s.ce_max}/{s.see_max}
                                </span>
                              </td>
                              <td className="tabular-nums">{s.admission_batch || 'All / Unbatched'}</td>
                              <td className="num tabular-nums">{s.semester}</td>
                              <td className="num tabular-nums">
                                {s.credits} cr (L{s.lecture_credits ?? s.credits}+P{s.practical_credits ?? 0} · {s.lecture_hours ?? s.credits}+{s.practical_hours ?? 0}h)
                              </td>
                              <td className="num">
                                <div className="erp-table-actions">
                                  {hasPermission('subject:update') && (
                                    <button
                                      type="button"
                                      className="erp-table-icon-btn"
                                      title="Edit subject"
                                      aria-label={`Edit subject ${s.code} — ${s.name}`}
                                      onClick={() => startEditSubject(s)}
                                    >
                                      <Icon name="edit" size={15} />
                                    </button>
                                  )}
                                  {hasPermission('subject:delete') && (
                                    <button
                                      type="button"
                                      className="erp-table-icon-btn erp-table-icon-btn--danger"
                                      title="Remove subject"
                                      aria-label={`Remove subject ${s.code} — ${s.name}`}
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
                                      <Icon name="trash" size={15} />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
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
