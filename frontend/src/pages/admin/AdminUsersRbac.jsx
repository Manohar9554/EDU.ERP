import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../context/authUtils';
import { apiFetch, apiUpload } from '../../lib/api';
import Button from '../../shared/Button';
import ConfirmDialog from '../../shared/ConfirmDialog';
import CustomSelect from '../../shared/CustomSelect';
import Icon from '../../shared/icons';
import PageHeader from '../../shared/PageHeader';
import SegmentedControl from '../../shared/SegmentedControl';
import useDialogA11y from '../../shared/useDialogA11y';

const TABS = [
  { value: 'users', label: 'User Directory' },
  { value: 'enrollments', label: 'Enrollments & Promotion' },
  { value: 'rbac', label: 'Roles & Permissions' },
];

function deriveBatchFromRollNumber(roll) {
  const m = String(roll || '').trim().match(/^(\d{2})/);
  if (!m) return '';
  const yy = Number(m[1]);
  if (!Number.isInteger(yy)) return '';
  return `20${String(yy).padStart(2, '0')}-${String((yy + 1) % 100).padStart(2, '0')}`;
}

const STUDENT_IMPORT_HEADERS = [
  'name',
  'email',
  'roll_number',
  'program_code',
  'semester',
  'division_name',
  'teaching_group_name',
  'phone',
  'admission_batch',
];

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function downloadCsvFile(filename, rows) {
  const contents = `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
  const blob = new Blob([contents], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export default function AdminUsersRbac() {
  const { user: currentUser, hasPermission } = useAuth();
  const [tab, setTab] = useState('users');
  const [users, setUsers] = useState([]);
  const [roles, setRoles] = useState([]);
  const [allPerms, setAllPerms] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [divisions, setDivisions] = useState([]);
  const [academicYears, setAcademicYears] = useState([]);
  const [enrollments, setEnrollments] = useState([]);
  const [enrollStatusFilter, setEnrollStatusFilter] = useState('ACTIVE');
  const [selectedStudentIds, setSelectedStudentIds] = useState([]);
  const [promoForm, setPromoForm] = useState({
    targetAcademicYearId: '',
    targetDivisionId: '',
    targetTeachingGroupId: '',
    reason: '',
  });
  const [promoPreview, setPromoPreview] = useState(null);
  const [historyData, setHistoryData] = useState(null);
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [selectedUserIds, setSelectedUserIds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [confirm, setConfirm] = useState(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    roleCode: 'FACULTY',
    shortCode: '',
    departmentId: '',
    rollNumber: '',
    programId: '',
    semester: 3,
    divisionId: '',
    admissionBatch: '',
  });
  const [batchTouched, setBatchTouched] = useState(false);

  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState(null);
  const [importFileName, setImportFileName] = useState('');
  const [importPreview, setImportPreview] = useState(null);
  const [importResult, setImportResult] = useState(null);
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState('');
  const [sharedPasswordEnabled, setSharedPasswordEnabled] = useState(false);
  const [sharedPassword, setSharedPassword] = useState('');
  const [sharedPasswordError, setSharedPasswordError] = useState('');
  const importDialogRef = useRef(null);
  const importCloseRef = useRef(null);
  const importInputRef = useRef(null);

  useDialogA11y({
    open: importOpen,
    onClose: importBusy ? null : () => setImportOpen(false),
    containerRef: importDialogRef,
    initialFocusRef: importCloseRef,
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [uRes, rRes, pRes, dRes, progRes, divRes, ayRes, enrRes] = await Promise.all([
        hasPermission('user:read')
          ? apiFetch(`/api/admin/users?role=${encodeURIComponent(roleFilter)}&q=${encodeURIComponent(search)}`)
          : Promise.resolve({ users: [] }),
        hasPermission('rbac:read') ? apiFetch('/api/admin/roles') : Promise.resolve({ roles: [] }),
        hasPermission('rbac:read') ? apiFetch('/api/admin/permissions') : Promise.resolve({ permissions: [] }),
        hasPermission('department:read') ? apiFetch('/api/admin/departments') : Promise.resolve({ departments: [] }),
        hasPermission('program:read') ? apiFetch('/api/admin/programs') : Promise.resolve({ programs: [] }),
        hasPermission('division:read') ? apiFetch('/api/admin/divisions') : Promise.resolve({ divisions: [] }),
        hasPermission('academic_year:read') ? apiFetch('/api/admin/academic-years') : Promise.resolve({ academicYears: [] }),
        hasPermission('user:read') && hasPermission('division:read')
          ? apiFetch(`/api/admin/enrollments?status=${encodeURIComponent(enrollStatusFilter)}`)
          : Promise.resolve({ enrollments: [] }),
      ]);

      setUsers(uRes.users || []);
      setRoles(rRes.roles || []);
      setAllPerms(pRes.permissions || []);
      setDepartments(dRes.departments || []);
      setPrograms(progRes.programs || []);
      const divs = divRes.divisions || [];
      setDivisions(divs);
      const ays = ayRes.academicYears || [];
      setAcademicYears(ays);
      setEnrollments(enrRes.enrollments || []);

      const defaultDiv = divs[0] || null;
      setForm((f) => ({
        ...f,
        departmentId: f.departmentId || dRes.departments?.[0]?.id || '',
        programId: f.programId || progRes.programs?.[0]?.id || '',
        divisionId: f.divisionId || defaultDiv?.id || '',
      }));
      setPromoForm((pf) => ({
        ...pf,
        targetAcademicYearId: pf.targetAcademicYearId || ays.find((y) => y.is_active)?.id || ays[0]?.id || '',
        targetDivisionId: pf.targetDivisionId || defaultDiv?.id || '',
      }));
    } catch (err) {
      setFeedback({ type: 'bad', text: err?.message || 'Unable to load users & roles.' });
    } finally {
      setLoading(false);
    }
  }, [hasPermission, roleFilter, search, enrollStatusFilter]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) loadData();
    });
    return () => {
      cancelled = true;
    };
  }, [loadData]);

  const handleCreateUser = async (e) => {
    e.preventDefault();
    setFeedback({ type: '', text: '' });
    try {
      await apiFetch('/api/admin/users', {
        method: 'POST',
        body: {
          ...form,
          departmentId: form.departmentId ? Number(form.departmentId) : null,
          programId: form.programId ? Number(form.programId) : null,
          semester: form.semester ? Number(form.semester) : null,
          divisionId: form.divisionId ? Number(form.divisionId) : null,
          admissionBatch: form.admissionBatch ? form.admissionBatch.trim() : null,
        },
      });
      setFeedback({ type: 'safe', text: `Created ${form.roleCode} user ${form.email}.` });
      setBatchTouched(false);
      setForm((f) => ({ ...f, name: '', email: '', password: '', shortCode: '', rollNumber: '', admissionBatch: '' }));
      await loadData();
    } catch (err) {
      setFeedback({ type: 'bad', text: err?.message || 'Failed to create user.' });
    }
  };

  const selectedPromoDivision = useMemo(
    () => divisions.find((d) => Number(d.id) === Number(promoForm.targetDivisionId)) || null,
    [divisions, promoForm.targetDivisionId]
  );

  const targetGroupOptions = useMemo(() => {
    const groups = selectedPromoDivision?.teaching_groups || [];
    return [
      { value: '', label: 'No lab batch / Whole division' },
      ...groups.map((tg) => ({ value: String(tg.id), label: `${tg.code} (${tg.group_type})` })),
    ];
  }, [selectedPromoDivision]);

  const activeEnrollments = useMemo(
    () => enrollments.filter((e) => e.enrollmentStatus === 'ACTIVE'),
    [enrollments]
  );

  const canDeleteUsers = hasPermission('user:delete');
  const selectableUsers = useMemo(
    () => users.filter((u) => u.id !== currentUser?.id),
    [users, currentUser?.id]
  );
  const visibleSelectedUserIds = useMemo(() => {
    const allowed = new Set(selectableUsers.map((u) => u.id));
    return selectedUserIds.filter((id) => allowed.has(id));
  }, [selectableUsers, selectedUserIds]);
  const allUsersSelected =
    selectableUsers.length > 0 && visibleSelectedUserIds.length === selectableUsers.length;
  const someUsersSelected = visibleSelectedUserIds.length > 0 && !allUsersSelected;
  const selectAllUsersRef = useRef(null);

  useEffect(() => {
    if (selectAllUsersRef.current) {
      selectAllUsersRef.current.indeterminate = someUsersSelected;
    }
  }, [someUsersSelected]);

  const toggleUserSelection = (userId) => {
    setSelectedUserIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  };

  const toggleStudentSelection = (studentProfileId) => {
    setPromoPreview(null);
    setSelectedStudentIds((prev) =>
      prev.includes(studentProfileId)
        ? prev.filter((id) => id !== studentProfileId)
        : [...prev, studentProfileId]
    );
  };

  const handlePreviewPromotion = async (e) => {
    e.preventDefault();
    setFeedback({ type: '', text: '' });
    setPromoPreview(null);
    try {
      const preview = await apiFetch('/api/admin/enrollments/promote/preview', {
        method: 'POST',
        body: {
          studentIds: selectedStudentIds,
          targetAcademicYearId: promoForm.targetAcademicYearId ? Number(promoForm.targetAcademicYearId) : null,
          targetDivisionId: Number(promoForm.targetDivisionId),
          targetTeachingGroupId: promoForm.targetTeachingGroupId ? Number(promoForm.targetTeachingGroupId) : null,
          reason: promoForm.reason,
        },
      });
      setPromoPreview(preview);
    } catch (err) {
      setFeedback({ type: 'bad', text: err?.message || 'Unable to generate promotion preview.' });
    }
  };

  const openStudentHistory = async (studentProfileId) => {
    setFeedback({ type: '', text: '' });
    try {
      const detail = await apiFetch(`/api/admin/enrollments/${studentProfileId}/history`);
      setHistoryData(detail);
    } catch (err) {
      setFeedback({ type: 'bad', text: err?.message || 'Unable to load enrollment history.' });
    }
  };

  const toggleUserStatus = async (targetUser) => {
    setFeedback({ type: '', text: '' });
    try {
      await apiFetch(`/api/admin/users/${targetUser.id}`, {
        method: 'PUT',
        body: { isActive: !targetUser.is_active },
      });
      setFeedback({
        type: 'safe',
        text: `${targetUser.name} is now ${!targetUser.is_active ? 'Active' : 'Disabled'}.`,
      });
      await loadData();
    } catch (err) {
      setFeedback({ type: 'bad', text: err?.message || 'Unable to update account.' });
    }
  };

  const toggleRolePermission = async (role, permCode) => {
    if (!hasPermission('rbac:manage')) return;
    const hasIt = role.permissions.includes(permCode);
    const nextPerms = hasIt
      ? role.permissions.filter((p) => p !== permCode)
      : [...role.permissions, permCode];

    setFeedback({ type: '', text: '' });
    try {
      await apiFetch(`/api/admin/roles/${role.id}/permissions`, {
        method: 'PUT',
        body: { permissions: nextPerms },
      });
      setFeedback({ type: 'safe', text: `Updated ${role.name} permissions.` });
      await loadData();
    } catch (err) {
      setFeedback({ type: 'bad', text: err?.message || 'Permission change rejected.' });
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
      await loadData();
    } catch (err) {
      setFeedback({ type: 'bad', text: err?.message || 'Delete failed.' });
    } finally {
      setConfirm(null);
      setConfirmBusy(false);
    }
  };

  const resetImportState = () => {
    setImportFile(null);
    setImportFileName('');
    setImportPreview(null);
    setImportResult(null);
    setImportError('');
    setSharedPasswordEnabled(false);
    setSharedPassword('');
    setSharedPasswordError('');
  };

  const openImportModal = () => {
    resetImportState();
    setImportOpen(true);
  };

  const closeImportModal = () => {
    if (importBusy) return;
    setImportOpen(false);
    resetImportState();
  };

  const runImportPreview = async (file) => {
    setImportBusy(true);
    setImportError('');
    setImportPreview(null);
    setImportResult(null);
    try {
      const preview = await apiUpload('/api/admin/students/import/preview', file);
      setImportPreview(preview);
    } catch (err) {
      setImportError(err?.message || 'Unable to validate this CSV file.');
      if (Array.isArray(err?.details?.rows)) setImportPreview(err.details);
    } finally {
      setImportBusy(false);
    }
  };

  const handleImportFileChange = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv')) {
      setImportError('Choose a .csv file. Excel workbooks must be saved as CSV first.');
      return;
    }
    setImportFile(file);
    setImportFileName(file.name);
    await runImportPreview(file);
  };

  const handleCommitImport = async () => {
    if (!importFile || !importPreview || importPreview.errorCount > 0 || importPreview.validCount === 0) {
      return;
    }

    const shared = sharedPassword.trim();
    if (sharedPasswordEnabled && shared.length < 6) {
      setSharedPasswordError('Shared initial password must be at least 6 characters.');
      return;
    }

    setImportBusy(true);
    setImportError('');
    setSharedPasswordError('');
    try {
      const result = await apiUpload(
        '/api/admin/students/import',
        importFile,
        sharedPasswordEnabled ? { defaultPassword: shared } : {}
      );
      setImportResult(result);
      setImportPreview(null);
      await loadData();
    } catch (err) {
      setImportError(err?.message || 'Bulk import failed. No students were imported.');
      if (Array.isArray(err?.details?.rows)) setImportPreview(err.details);
    } finally {
      setImportBusy(false);
    }
  };

  const handleDownloadTemplate = () => {
    downloadCsvFile('student-import-template.csv', [
      STUDENT_IMPORT_HEADERS,
      [
        'Aarav Shah',
        'aarav.shah@college.edu.in',
        '26032211001',
        'BCA',
        '3',
        'III-A',
        'B1',
        '9876543210',
        '2026-27',
      ],
    ]);
  };

  const handleDownloadCredentials = () => {
    if (!importResult?.credentials?.length) return;
    downloadCsvFile(`student-import-credentials-${new Date().toISOString().slice(0, 10)}.csv`, [
      ['roll_number', 'name', 'email', 'temporary_password'],
      ...importResult.credentials.map((credential) => [
        credential.rollNumber,
        credential.name,
        credential.email,
        credential.temporaryPassword,
      ]),
    ]);
  };

  const roleOptions = [
    { value: 'SUPER_ADMIN', label: 'Admin' },
    { value: 'PRINCIPAL', label: 'Principal' },
    { value: 'HOD', label: 'HOD' },
    { value: 'FACULTY', label: 'Faculty' },
    { value: 'STUDENT', label: 'Student' },
  ];

  return (
    <section className="erp-page" aria-labelledby="adm-users-heading">
      <PageHeader
        eyebrow="People & access"
        title="Users & RBAC"
        titleId="adm-users-heading"
        description="Manage faculty, staff, student accounts, and role permission flags"
      />

      <div className="adm-body">
        <SegmentedControl
          label="User and RBAC sections"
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

        {tab === 'users' && (
          <div className="grid gap-6">
            {hasPermission('user:create') && (
              <form className="erp-card grid gap-4" onSubmit={handleCreateUser}>
                <h2 className="erp-card-title">Provision New User</h2>
                <div className="adm-form-grid">
                  <label className="adm-field">
                    <span className="adm-label">Full Name</span>
                    <input
                      className="adm-input"
                      value={form.name}
                      onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                      placeholder="Swati V Patel"
                      required
                    />
                  </label>
                  <label className="adm-field">
                    <span className="adm-label">Email</span>
                    <input
                      type="email"
                      className="adm-input"
                      value={form.email}
                      onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                      placeholder="faculty@college.edu"
                      required
                    />
                  </label>
                  <label className="adm-field">
                    <span className="adm-label">Initial Password</span>
                    <input
                      type="password"
                      minLength={6}
                      className="adm-input"
                      value={form.password}
                      onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                      placeholder="Minimum 6 characters"
                      required
                    />
                  </label>
                  <CustomSelect
                    label="Role"
                    value={form.roleCode}
                    options={roleOptions}
                    onChange={(v) => setForm((f) => ({ ...f, roleCode: v }))}
                  />

                  {['FACULTY', 'HOD'].includes(form.roleCode) && (
                    <>
                      <label className="adm-field">
                        <span className="adm-label">Faculty Short Code</span>
                        <input
                          className="adm-input"
                          value={form.shortCode}
                          onChange={(e) => setForm((f) => ({ ...f, shortCode: e.target.value }))}
                          placeholder="SVP"
                          required
                        />
                      </label>
                      <CustomSelect
                        label="Department"
                        value={form.departmentId}
                        options={departments.map((d) => ({ value: d.id, label: d.code }))}
                        onChange={(v) => setForm((f) => ({ ...f, departmentId: v }))}
                      />
                    </>
                  )}

                  {form.roleCode === 'STUDENT' && (
                    <>
                      <label className="adm-field">
                        <span className="adm-label">Enrollment / Roll No</span>
                        <input
                          className="adm-input"
                          value={form.rollNumber}
                          onChange={(e) => {
                            const rollVal = e.target.value;
                            const derived = deriveBatchFromRollNumber(rollVal);
                            setForm((f) => ({
                              ...f,
                              rollNumber: rollVal,
                              admissionBatch: !batchTouched && derived ? derived : f.admissionBatch,
                            }));
                          }}
                          placeholder="24032211046 or 25032211001"
                          required
                        />
                      </label>
                      <CustomSelect
                        label="Program"
                        value={form.programId}
                        options={programs.map((p) => ({ value: p.id, label: p.name }))}
                        onChange={(v) => setForm((f) => ({ ...f, programId: v }))}
                      />
                      <CustomSelect
                        label="Division"
                        value={form.divisionId}
                        options={divisions.map((d) => ({
                          value: d.id,
                          label: `${d.program_name} Sem ${d.semester} · ${d.name}${d.admission_batch ? ` (${d.admission_batch})` : ''}`,
                        }))}
                        onChange={(v) => {
                          const picked = divisions.find((d) => Number(d.id) === Number(v));
                          setForm((f) => ({
                            ...f,
                            divisionId: v,
                            semester: picked?.semester ?? f.semester,
                            programId: picked?.program_id ?? f.programId,
                            admissionBatch: f.admissionBatch || picked?.admission_batch || '',
                          }));
                        }}
                      />
                      <label className="adm-field">
                        <span className="adm-label">Semester</span>
                        <input
                          type="number"
                          min={1}
                          max={12}
                          className="adm-input"
                          value={form.semester}
                          onChange={(e) => setForm((f) => ({ ...f, semester: e.target.value }))}
                          required
                        />
                      </label>
                      <label className="adm-field">
                        <span className="adm-label">
                          Admission Batch{' '}
                          {deriveBatchFromRollNumber(form.rollNumber) && (
                            <span className="text-[var(--ink-muted)] font-normal">
                              (prefix: {deriveBatchFromRollNumber(form.rollNumber)})
                            </span>
                          )}
                        </span>
                        <input
                          className="adm-input"
                          value={form.admissionBatch}
                          onChange={(e) => {
                            setBatchTouched(Boolean(e.target.value.trim()));
                            setForm((f) => ({ ...f, admissionBatch: e.target.value }));
                          }}
                          placeholder="2025-26 (auto from roll)"
                        />
                      </label>
                    </>
                  )}
                </div>
                <div>
                  <button type="submit" className="erp-btn erp-btn--primary">
                    Create Account
                  </button>
                </div>
              </form>
            )}

            {hasPermission('user:create') && (
              <div className="erp-card adm-import-cta">
                <div>
                  <h2 className="erp-card-title">Bulk Student Onboarding</h2>
                  <p className="adm-import-help">
                    Import 100–500 students from a CSV with a dry-run preview first. Nothing is written
                    until every row passes validation.
                  </p>
                </div>
                <button type="button" className="erp-btn erp-btn--primary" onClick={openImportModal}>
                  <Icon name="upload" size={15} />
                  <span>Bulk Import Students (CSV)</span>
                </button>
              </div>
            )}

            <div className="erp-card grid gap-4">
              <div className="adm-card-head">
                <h2 className="erp-card-title">User Accounts</h2>
                <div className="flex flex-wrap items-center gap-3 flex-1 justify-end min-w-0">
                  <div className="erp-search adm-user-search">
                    <Icon name="search" size={16} className="erp-search__icon" />
                    <input
                      type="search"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search name, email, code…"
                      className="erp-search__input"
                      aria-label="Search users"
                    />
                  </div>
                  <CustomSelect
                    label="Filter role"
                    inlineLabel
                    value={roleFilter}
                    options={[{ value: 'ALL', label: 'All roles' }, ...roleOptions]}
                    onChange={setRoleFilter}
                    className="w-40"
                  />
                </div>
              </div>

              {canDeleteUsers && visibleSelectedUserIds.length > 0 && (
                <div className="adm-banner is-bad" role="region" aria-label="Selected user actions">
                  <span className="tabular-nums">
                    {visibleSelectedUserIds.length} user{visibleSelectedUserIds.length === 1 ? '' : 's'} selected
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className="erp-btn erp-btn--ghost"
                      onClick={() => setSelectedUserIds([])}
                    >
                      <Icon name="close" size={14} />
                      <span>Clear selection</span>
                    </button>
                    <button
                      type="button"
                      className="erp-btn erp-btn--danger"
                      onClick={() =>
                        requestConfirm({
                          title: `Delete ${visibleSelectedUserIds.length} user${visibleSelectedUserIds.length === 1 ? '' : 's'}?`,
                          description: `Permanently remove the ${visibleSelectedUserIds.length} selected account${visibleSelectedUserIds.length === 1 ? '' : 's'}. They will no longer be able to sign in.`,
                          confirmLabel: `Delete ${visibleSelectedUserIds.length} user${visibleSelectedUserIds.length === 1 ? '' : 's'}`,
                          action: async () => {
                            await apiFetch('/api/admin/users/bulk-delete', {
                              method: 'POST',
                              body: { ids: visibleSelectedUserIds },
                            });
                            setSelectedUserIds([]);
                          },
                          successMsg: `Removed ${visibleSelectedUserIds.length} selected user${visibleSelectedUserIds.length === 1 ? '' : 's'}.`,
                        })
                      }
                    >
                      <Icon name="trash" size={14} />
                      <span>Delete selected ({visibleSelectedUserIds.length})</span>
                    </button>
                  </div>
                </div>
              )}

              {loading ? (
                <div className="erp-skel h-48" />
              ) : (
                <div className="adm-table-wrap">
                  <table className="adm-table">
                    <thead>
                      <tr>
                        {canDeleteUsers && (
                          <th scope="col" className="col-check">
                            <input
                              ref={selectAllUsersRef}
                              type="checkbox"
                              className="erp-checkbox"
                              aria-label="Select all users"
                              disabled={selectableUsers.length === 0}
                              checked={allUsersSelected}
                              onChange={(e) =>
                                setSelectedUserIds(
                                  e.target.checked ? selectableUsers.map((row) => row.id) : []
                                )
                              }
                            />
                          </th>
                        )}
                        <th scope="col">Name</th>
                        <th scope="col">Email</th>
                        <th scope="col">Role</th>
                        <th scope="col">Identifier</th>
                        <th scope="col">Status</th>
                        <th scope="col" className="num">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {users.map((u) => {
                        const isSelf = u.id === currentUser?.id;
                        const isSelected = canDeleteUsers && !isSelf && selectedUserIds.includes(u.id);
                        return (
                          <tr key={u.id} className={isSelected ? 'is-selected' : undefined}>
                            {canDeleteUsers && (
                              <td className="col-check">
                                {!isSelf ? (
                                  <input
                                    type="checkbox"
                                    className="erp-checkbox"
                                    aria-label={`Select ${u.name}`}
                                    checked={isSelected}
                                    onChange={() => toggleUserSelection(u.id)}
                                  />
                                ) : null}
                              </td>
                            )}
                            <td className="erp-primary-cell">{u.name}</td>
                            <td className="text-[var(--ink-secondary)]">{u.email}</td>
                            <td>
                              <span className="adm-pill is-info">{u.role_name}</span>
                            </td>
                            <td className="font-mono-code text-[12px] text-[var(--ink-muted)]">
                              {u.short_code || u.roll_number || '—'}
                            </td>
                            <td>
                              <span className={`adm-pill ${u.is_active ? 'is-safe' : 'is-bad'}`}>
                                <span
                                  className={`erp-dot ${u.is_active ? 'erp-dot--safe' : 'erp-dot--bad'}`}
                                  aria-hidden="true"
                                />
                                {u.is_active ? 'Active' : 'Disabled'}
                              </span>
                            </td>
                            <td className="num">
                              <div className="erp-table-actions">
                                {hasPermission('user:update') && !isSelf && (
                                  <button
                                    type="button"
                                    className={`erp-table-icon-btn ${u.is_active ? 'erp-table-icon-btn--danger' : 'erp-table-icon-btn--safe'}`}
                                    title={u.is_active ? 'Disable account' : 'Enable account'}
                                    aria-label={u.is_active ? `Disable ${u.name}` : `Enable ${u.name}`}
                                    onClick={() => toggleUserStatus(u)}
                                  >
                                    <Icon name={u.is_active ? 'userX' : 'userCheck'} size={15} />
                                  </button>
                                )}
                                {canDeleteUsers && !isSelf && (
                                  <button
                                    type="button"
                                    className="erp-table-icon-btn erp-table-icon-btn--danger"
                                    title="Delete user"
                                    aria-label={`Delete ${u.name}`}
                                    onClick={() =>
                                      requestConfirm({
                                        title: 'Delete user?',
                                        description: `Permanently remove ${u.name} (${u.email}). This account will no longer be able to sign in.`,
                                        confirmLabel: 'Delete user',
                                        action: async () => {
                                          await apiFetch(`/api/admin/users/${u.id}`, { method: 'DELETE' });
                                          setSelectedUserIds((prev) => prev.filter((id) => id !== u.id));
                                        },
                                        successMsg: `Removed ${u.email}.`,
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
              )}
            </div>
          </div>
        )}

        {tab === 'enrollments' && (
          <div className="grid gap-6">
            {hasPermission('user:update') && (
              <form className="erp-card grid gap-4" onSubmit={handlePreviewPromotion}>
                <div className="adm-card-head">
                  <div>
                    <h2 className="erp-card-title">Promote or Reassign Selected Students</h2>
                    <p className="text-[13px] text-[var(--ink-secondary)] m-0">
                      Transitions create a new enrollment record and log promotion history without duplicating student profiles or altering past marks/attendance.
                    </p>
                  </div>
                  <span className="adm-pill is-info tabular-nums">
                    {selectedStudentIds.length} selected
                  </span>
                </div>

                <div className="adm-form-grid">
                  <CustomSelect
                    label="Target Academic Year"
                    value={promoForm.targetAcademicYearId}
                    options={academicYears.map((y) => ({
                      value: y.id,
                      label: `${y.label}${y.is_active ? ' (Active)' : ''}`,
                    }))}
                    onChange={(v) => {
                      setPromoPreview(null);
                      setPromoForm((f) => ({ ...f, targetAcademicYearId: v }));
                    }}
                  />
                  <CustomSelect
                    label="Target Division / Semester"
                    value={promoForm.targetDivisionId}
                    options={divisions.map((d) => ({
                      value: d.id,
                      label: `${d.program_name} Sem ${d.semester} · ${d.name}${d.admission_batch ? ` (${d.admission_batch})` : ''}`,
                    }))}
                    onChange={(v) => {
                      setPromoPreview(null);
                      setPromoForm((f) => ({ ...f, targetDivisionId: v, targetTeachingGroupId: '' }));
                    }}
                  />
                  <CustomSelect
                    label="Target Lab Batch (Optional)"
                    value={promoForm.targetTeachingGroupId}
                    options={targetGroupOptions}
                    onChange={(v) => {
                      setPromoPreview(null);
                      setPromoForm((f) => ({ ...f, targetTeachingGroupId: v }));
                    }}
                  />
                  <label className="adm-field">
                    <span className="adm-label">Reason / Note</span>
                    <input
                      className="adm-input"
                      value={promoForm.reason}
                      onChange={(e) => setPromoForm((f) => ({ ...f, reason: e.target.value }))}
                      placeholder="Annual semester promotion / batch adjustment"
                    />
                  </label>
                </div>

                <div className="adm-actions" style={{ justifyContent: 'flex-start' }}>
                  <button
                    type="submit"
                    className={`erp-btn ${promoPreview ? 'erp-btn--secondary' : 'erp-btn--primary'}`}
                    disabled={selectedStudentIds.length === 0 || !promoForm.targetDivisionId}
                  >
                    <Icon name="eye" size={15} />
                    <span>Preview Transition</span>
                  </button>
                </div>

                {promoPreview && (
                  <div className="grid gap-3 pt-2 border-t border-[var(--border-subtle)]">
                    <div className="adm-card-head">
                      <span className="text-[13px] font-medium text-[var(--ink-primary)]">
                        Preview → {promoPreview.target.programCode} Sem {promoPreview.target.semester} ·{' '}
                        {promoPreview.target.divisionName} ({promoPreview.target.academicYearLabel || 'Default AY'})
                      </span>
                      <div className="adm-chip-list">
                        <span className="adm-pill is-safe tabular-nums">{promoPreview.eligibleCount} eligible</span>
                        {promoPreview.ineligibleCount > 0 && (
                          <span className="adm-pill is-bad tabular-nums">{promoPreview.ineligibleCount} blocked</span>
                        )}
                      </div>
                    </div>

                    <div className="adm-table-wrap">
                      <table className="adm-table">
                        <thead>
                          <tr>
                            <th scope="col">Roll No</th>
                            <th scope="col">Student</th>
                            <th scope="col">Current</th>
                            <th scope="col">Action</th>
                            <th scope="col">Validation</th>
                          </tr>
                        </thead>
                        <tbody>
                          {promoPreview.items.map((item) => (
                            <tr key={item.studentProfileId}>
                              <td className="font-mono-code text-[12px]">{item.rollNumber}</td>
                              <td className="erp-primary-cell">{item.studentName}</td>
                              <td>
                                Sem {item.currentSemester} · {item.currentDivisionName || 'No div'}
                              </td>
                              <td>
                                <span className="adm-pill is-info">{item.transitionKind}</span>
                              </td>
                              <td>
                                {item.eligible ? (
                                  <span className="adm-pill is-safe">Eligible</span>
                                ) : (
                                  <span className="adm-pill is-bad">{item.reason}</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="adm-actions" style={{ justifyContent: 'flex-start' }}>
                      <button
                        type="button"
                        className="erp-btn erp-btn--primary"
                        disabled={promoPreview.ineligibleCount > 0 || promoPreview.eligibleCount === 0}
                        onClick={() =>
                          requestConfirm({
                            title: 'Confirm student enrollment transition?',
                            description: `Update ${promoPreview.eligibleCount} student(s) to ${promoPreview.target.programCode} Sem ${promoPreview.target.semester} (${promoPreview.target.divisionName}). Past semester enrollments and marks stay preserved.`,
                            confirmLabel: 'Confirm & Execute',
                            action: async () => {
                              await apiFetch('/api/admin/enrollments/promote', {
                                method: 'POST',
                                body: {
                                  studentIds: selectedStudentIds,
                                  targetAcademicYearId: promoPreview.target.academicYearId,
                                  targetDivisionId: promoPreview.target.divisionId,
                                  targetTeachingGroupId: promoPreview.target.teachingGroupId,
                                  reason: promoForm.reason,
                                },
                              });
                              setSelectedStudentIds([]);
                              setPromoPreview(null);
                            },
                            successMsg: `Updated ${promoPreview.eligibleCount} student enrollment(s).`,
                          })
                        }
                      >
                        <Icon name="checkCircle" size={15} />
                        <span>Confirm &amp; Execute</span>
                      </button>
                      <button type="button" className="erp-btn erp-btn--ghost" onClick={() => setPromoPreview(null)}>
                        <Icon name="close" size={15} />
                        <span>Dismiss Preview</span>
                      </button>
                    </div>
                  </div>
                )}
              </form>
            )}

            <div className="erp-card grid gap-4">
              <div className="adm-card-head">
                <div>
                  <h2 className="erp-card-title">
                    Enrollment Records <span className="text-[var(--ink-muted)] font-normal tabular-nums">({enrollments.length})</span>
                  </h2>
                  <p className="text-[13px] text-[var(--ink-secondary)] m-0">
                    Active and historical semester enrollments. Select active students above to preview promotion or division reassignment.
                  </p>
                </div>
                <CustomSelect
                  label="Status"
                  inlineLabel
                  value={enrollStatusFilter}
                  options={[
                    { value: 'ACTIVE', label: 'Active enrollments' },
                    { value: 'ALL', label: 'All (incl. history)' },
                    { value: 'PROMOTED', label: 'Promoted history' },
                    { value: 'REASSIGNED', label: 'Reassigned history' },
                  ]}
                  onChange={setEnrollStatusFilter}
                />
              </div>

              {enrollments.length === 0 ? (
                <p className="text-[14px] text-[var(--ink-muted)] m-0">
                  No enrollment records match this filter. When students are added under User Directory, their active enrollment and promotion timeline will appear here.
                </p>
              ) : (
                <div className="adm-table-wrap">
                  <table className="adm-table">
                    <thead>
                      <tr>
                        <th scope="col" className="col-check">
                          <input
                            type="checkbox"
                            className="erp-checkbox"
                            aria-label="Select all active students"
                            checked={
                              activeEnrollments.length > 0 &&
                              activeEnrollments.every((e) => selectedStudentIds.includes(e.studentProfileId))
                            }
                            onChange={(e) =>
                              setSelectedStudentIds(
                                e.target.checked ? activeEnrollments.map((row) => row.studentProfileId) : []
                              )
                            }
                          />
                        </th>
                        <th scope="col">Roll No</th>
                        <th scope="col">Student</th>
                        <th scope="col">Program · Sem</th>
                        <th scope="col">Division · Batch</th>
                        <th scope="col">Academic Year</th>
                        <th scope="col">Status</th>
                        <th scope="col" className="num">History</th>
                      </tr>
                    </thead>
                    <tbody>
                      {enrollments.map((enr) => {
                        const isActiveRow = enr.enrollmentStatus === 'ACTIVE';
                        const isSelected = isActiveRow && selectedStudentIds.includes(enr.studentProfileId);
                        const statusChipClass =
                          enr.enrollmentStatus === 'ACTIVE'
                            ? 'is-safe'
                            : enr.enrollmentStatus === 'PROMOTED'
                              ? 'is-info'
                              : enr.enrollmentStatus === 'REASSIGNED'
                                ? 'is-warn'
                                : 'is-neutral';
                        return (
                          <tr key={enr.id} className={isSelected ? 'is-selected' : undefined}>
                            <td className="col-check">
                              {isActiveRow ? (
                                <input
                                  type="checkbox"
                                  className="erp-checkbox"
                                  aria-label={`Select ${enr.rollNumber}`}
                                  checked={isSelected}
                                  onChange={() => toggleStudentSelection(enr.studentProfileId)}
                                />
                              ) : null}
                            </td>
                            <td className="font-mono-code text-[12px]">{enr.rollNumber}</td>
                            <td className="erp-primary-cell">{enr.studentName}</td>
                            <td>
                              {enr.programCode} · Sem {enr.semester}
                            </td>
                            <td>
                              {enr.divisionName || '—'}
                              {enr.teachingGroupCode ? ` (${enr.teachingGroupCode})` : ''}
                              {enr.admissionBatch ? ` · ${enr.admissionBatch}` : ''}
                            </td>
                            <td className="tabular-nums">
                              {enr.academicYearLabel || '—'}
                              {enr.termType ? ` · ${enr.termType}` : ''}
                            </td>
                            <td>
                              <span className={`adm-pill ${statusChipClass}`}>
                                {enr.enrollmentStatus}
                              </span>
                            </td>
                            <td className="num">
                              <div className="erp-table-actions">
                                <button
                                  type="button"
                                  className="erp-table-icon-btn erp-table-icon-btn--accent"
                                  title="View enrollment timeline"
                                  aria-label={`View enrollment timeline for ${enr.studentName}`}
                                  onClick={() => openStudentHistory(enr.studentProfileId)}
                                >
                                  <Icon name="clock" size={15} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {historyData && (
              <section className="erp-card grid gap-4" aria-label="Student promotion timeline">
                <div className="adm-card-head">
                  <div>
                    <h2 className="erp-card-title">
                      {historyData.student.name} ({historyData.student.rollNumber})
                    </h2>
                    <p className="text-[13px] text-[var(--ink-secondary)] m-0">
                      {historyData.student.programName} · Current Sem {historyData.student.semester} ·{' '}
                      {historyData.student.divisionName || 'Unassigned'} · Batch {historyData.student.admissionBatch || '—'}
                    </p>
                  </div>
                  <button type="button" className="erp-btn erp-btn--ghost" onClick={() => setHistoryData(null)}>
                    Close Timeline
                  </button>
                </div>

                <div className="adm-table-wrap">
                  <table className="adm-table">
                    <thead>
                      <tr>
                        <th scope="col">Action</th>
                        <th scope="col">From</th>
                        <th scope="col">To</th>
                        <th scope="col">Reason</th>
                        <th scope="col">Approved By</th>
                      </tr>
                    </thead>
                    <tbody>
                      {historyData.promotionHistory.map((h) => (
                        <tr key={h.id}>
                          <td>
                            <span className="adm-pill is-info">{h.actionType}</span>
                          </td>
                          <td>
                            {h.fromSemester ? `Sem ${h.fromSemester} · ${h.fromDivisionName || '—'}` : 'Initial'}
                          </td>
                          <td className="erp-primary-cell">
                            Sem {h.toSemester} · {h.toDivisionName || '—'}
                            {h.toTeachingGroupCode ? ` (${h.toTeachingGroupCode})` : ''}
                          </td>
                          <td>{h.reason || '—'}</td>
                          <td>{h.approvedByName}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </div>
        )}

        {tab === 'rbac' && (
          <div className="grid gap-6">
            {roles.map((r) => (
              <section key={r.id} className="erp-card grid gap-4">
                <div className="adm-card-head">
                  <div>
                    <h2 className="erp-card-title">{r.name}</h2>
                    <p className="text-[13px] text-[var(--ink-secondary)] m-0">{r.description}</p>
                  </div>
                  <span className="adm-pill is-neutral tabular-nums">
                    {r.user_count} users · {r.permissions.length} permissions
                  </span>
                </div>

                <div className="adm-chip-list">
                  {allPerms.map((p) => {
                    const enabled = r.permissions.includes(p.code);
                    const lockedOutForAdmin =
                      r.code === 'SUPER_ADMIN' &&
                      ['attendance:mark', 'scores:manage', 'scores:verify'].includes(p.code);

                    return (
                      <button
                        key={p.code}
                        type="button"
                        disabled={!hasPermission('rbac:manage') || lockedOutForAdmin}
                        onClick={() => toggleRolePermission(r, p.code)}
                        aria-pressed={enabled}
                        title={
                          lockedOutForAdmin
                            ? 'Super Admin cannot be granted attendance or marks execution permissions'
                            : p.description
                        }
                        className={`adm-perm-chip adm-perm-toggle ${enabled ? 'is-on' : ''}`}
                      >
                        {p.code}
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>

      {importOpen && (
        <div
          className="erp-dialog-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget && !importBusy) closeImportModal();
          }}
        >
          <div
            ref={importDialogRef}
            className="adm-import-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="adm-import-title"
            tabIndex={-1}
          >
            <div className="adm-import-head">
              <div>
                <h2 className="erp-card-title" id="adm-import-title">
                  Bulk Import Students (CSV)
                </h2>
                <p className="adm-import-help">
                  Upload a CSV (maximum 500 students / 2 MB). Preview validation writes nothing;
                  the actual import is all-or-nothing.
                </p>
              </div>
              <button
                ref={importCloseRef}
                type="button"
                className="erp-btn erp-btn--ghost"
                onClick={closeImportModal}
                disabled={importBusy}
              >
                Close
              </button>
            </div>

            {importError && (
              <div className="adm-banner is-bad" role="alert">
                <span>{importError}</span>
              </div>
            )}

            {importResult ? (
              <div className="grid gap-4">
                <div className="adm-banner is-safe" role="status">
                  <span>
                    {importResult.usedSharedPassword
                      ? `${importResult.importedCount} student${
                          importResult.importedCount === 1 ? '' : 's'
                        } imported with the shared initial password.`
                      : `Imported ${importResult.importedCount} student${
                          importResult.importedCount === 1 ? '' : 's'
                        } successfully.`}
                  </span>
                </div>
                {importResult.usedSharedPassword ? (
                  <div className="adm-import-once-note" role="note">
                    Share the password you set with students through your usual secure channel.
                    Students can change it at any time from the Student portal&apos;s{' '}
                    <strong>Change password</strong> action.
                  </div>
                ) : (
                  <div className="adm-import-once-note" role="note">
                    <strong>Temporary passwords are shown only once.</strong> Download the
                    credentials CSV now and share each password securely. Closing this dialog
                    discards them.
                  </div>
                )}
                <div className="adm-import-actions">
                  {!importResult.usedSharedPassword && (
                    <button
                      type="button"
                      className="erp-btn erp-btn--primary"
                      onClick={handleDownloadCredentials}
                    >
                      <Icon name="download" size={15} />
                      <span>Download Credentials CSV</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className={`erp-btn ${importResult.usedSharedPassword ? 'erp-btn--primary' : 'erp-btn--ghost'}`}
                    onClick={closeImportModal}
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid gap-4">
                <div className="adm-import-actions">
                  <button
                    type="button"
                    className="erp-btn erp-btn--secondary"
                    onClick={handleDownloadTemplate}
                    disabled={importBusy}
                  >
                    <Icon name="download" size={15} />
                    <span>Download CSV Template</span>
                  </button>
                  <button
                    type="button"
                    className={`erp-btn ${importPreview ? 'erp-btn--secondary' : 'erp-btn--primary'}`}
                    onClick={() => importInputRef.current?.click()}
                    disabled={importBusy}
                  >
                    <Icon name="upload" size={15} />
                    <span>Choose CSV File</span>
                  </button>
                  <input
                    ref={importInputRef}
                    type="file"
                    accept=".csv,text/csv"
                    hidden
                    onChange={handleImportFileChange}
                  />
                  {importFileName && <span className="adm-import-filename">{importFileName}</span>}
                </div>

                <p className="adm-import-help">
                  Required columns: name, email, roll_number, program_code, semester. Optional:
                  division_name, teaching_group_name, phone, admission_batch. Blank admission batches
                  are derived from the roll number&apos;s 2-digit year prefix.
                </p>

                <div className="adm-import-shared">
                  <label className="adm-import-check" htmlFor="adm-import-shared-password-toggle">
                    <input
                      id="adm-import-shared-password-toggle"
                      type="checkbox"
                      className="erp-checkbox"
                      checked={sharedPasswordEnabled}
                      onChange={(event) => {
                        setSharedPasswordEnabled(event.target.checked);
                        setSharedPasswordError('');
                      }}
                      disabled={importBusy}
                    />
                    <span>Set same initial password for all imported students</span>
                  </label>

                  {sharedPasswordEnabled && (
                    <div className="adm-import-shared-field">
                      <label
                        className="adm-import-shared-label"
                        htmlFor="adm-import-shared-password"
                      >
                        Shared initial password
                      </label>
                      <input
                        id="adm-import-shared-password"
                        type="text"
                        className="adm-input"
                        value={sharedPassword}
                        onChange={(event) => {
                          setSharedPassword(event.target.value);
                          setSharedPasswordError('');
                        }}
                        placeholder="e.g. edu001"
                        minLength={6}
                        maxLength={128}
                        autoComplete="new-password"
                        spellCheck={false}
                        disabled={importBusy}
                        aria-invalid={sharedPasswordError ? 'true' : 'false'}
                        aria-describedby="adm-import-shared-password-hint"
                      />
                      <span className="adm-import-hint" id="adm-import-shared-password-hint">
                        At least 6 characters. Students can change it later from their portal.
                      </span>
                      {sharedPasswordError && (
                        <span className="adm-import-inline-error" role="alert">
                          {sharedPasswordError}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {importBusy && !importPreview && (
                  <div className="erp-skel h-24" aria-label="Validating CSV" />
                )}

                {importPreview && (
                  <>
                    <div className="adm-import-summary" role="status">
                      <span className="adm-pill is-safe tabular-nums">
                        {importPreview.validCount} valid
                      </span>
                      <span
                        className={`adm-pill tabular-nums ${
                          importPreview.errorCount > 0 ? 'is-bad' : 'is-neutral'
                        }`}
                      >
                        {importPreview.errorCount} errors
                      </span>
                      <span className="adm-pill is-neutral tabular-nums">
                        {importPreview.totalRows} rows
                      </span>
                    </div>

                    <div className="adm-import-table-wrap">
                      <table className="adm-import-table">
                        <thead>
                          <tr>
                            <th scope="col" className="num">
                              Row
                            </th>
                            <th scope="col">Status</th>
                            <th scope="col">Student</th>
                            <th scope="col">Roll No</th>
                            <th scope="col">Program · Sem</th>
                            <th scope="col">Division · Batch</th>
                            <th scope="col">Errors</th>
                          </tr>
                        </thead>
                        <tbody>
                          {importPreview.rows.map((row) => (
                            <tr
                              key={row.rowNumber}
                              className={row.status === 'ERROR' ? 'is-error' : ''}
                            >
                              <td className="num tabular-nums">{row.rowNumber}</td>
                              <td>
                                <span
                                  className={`adm-pill ${
                                    row.status === 'VALID' ? 'is-safe' : 'is-bad'
                                  }`}
                                >
                                  {row.status}
                                </span>
                              </td>
                              <td>
                                <span className="adm-import-primary">{row.data.name || '—'}</span>
                                <span className="adm-import-secondary">{row.data.email || '—'}</span>
                              </td>
                              <td className="font-mono-code text-[12px]">
                                {row.data.rollNumber || '—'}
                              </td>
                              <td>
                                {row.data.programCode || '—'} · Sem {row.data.semester || '—'}
                              </td>
                              <td>
                                {row.data.divisionName || '—'}
                                {row.data.admissionBatch ? ` · ${row.data.admissionBatch}` : ''}
                              </td>
                              <td>
                                {row.errors.length > 0 ? (
                                  <ul className="adm-import-errors">
                                    {row.errors.map((message, errorIndex) => (
                                      <li key={`${row.rowNumber}-${errorIndex}`}>{message}</li>
                                    ))}
                                  </ul>
                                ) : (
                                  '—'
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="adm-import-actions adm-import-actions--end">
                      <Button
                        variant="primary"
                        loading={importBusy}
                        loadingLabel="Saving..."
                        onClick={handleCommitImport}
                        disabled={
                          importPreview.errorCount > 0 ||
                          importPreview.validCount === 0 ||
                          (sharedPasswordEnabled && sharedPassword.trim().length < 6)
                        }
                      >
                        {`Import ${importPreview.validCount} Student${
                          importPreview.validCount === 1 ? '' : 's'
                        }`}
                      </Button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}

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
