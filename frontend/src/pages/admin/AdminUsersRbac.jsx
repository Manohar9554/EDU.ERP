import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/authUtils';
import { apiFetch } from '../../lib/api';
import ConfirmDialog from '../../shared/ConfirmDialog';
import CustomSelect from '../../shared/CustomSelect';
import PageHeader from '../../shared/PageHeader';
import SegmentedControl from '../../shared/SegmentedControl';

const TABS = [
  { value: 'users', label: 'User Directory' },
  { value: 'rbac', label: 'Roles & Permissions' },
];

export default function AdminUsersRbac() {
  const { user: currentUser, hasPermission } = useAuth();
  const [tab, setTab] = useState('users');
  const [users, setUsers] = useState([]);
  const [roles, setRoles] = useState([]);
  const [allPerms, setAllPerms] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [divisions, setDivisions] = useState([]);
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [search, setSearch] = useState('');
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
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [uRes, rRes, pRes, dRes, progRes, divRes] = await Promise.all([
        hasPermission('user:read')
          ? apiFetch(`/api/admin/users?role=${encodeURIComponent(roleFilter)}&q=${encodeURIComponent(search)}`)
          : Promise.resolve({ users: [] }),
        hasPermission('rbac:read') ? apiFetch('/api/admin/roles') : Promise.resolve({ roles: [] }),
        hasPermission('rbac:read') ? apiFetch('/api/admin/permissions') : Promise.resolve({ permissions: [] }),
        hasPermission('department:read') ? apiFetch('/api/admin/departments') : Promise.resolve({ departments: [] }),
        hasPermission('program:read') ? apiFetch('/api/admin/programs') : Promise.resolve({ programs: [] }),
        hasPermission('division:read') ? apiFetch('/api/admin/divisions') : Promise.resolve({ divisions: [] }),
      ]);

      setUsers(uRes.users || []);
      setRoles(rRes.roles || []);
      setAllPerms(pRes.permissions || []);
      setDepartments(dRes.departments || []);
      setPrograms(progRes.programs || []);
      setDivisions(divRes.divisions || []);

      setForm((f) => ({
        ...f,
        departmentId: f.departmentId || dRes.departments?.[0]?.id || '',
        programId: f.programId || progRes.programs?.[0]?.id || '',
        divisionId: f.divisionId || divRes.divisions?.[0]?.id || '',
      }));
    } catch (err) {
      setFeedback({ type: 'bad', text: err?.message || 'Unable to load users & roles.' });
    } finally {
      setLoading(false);
    }
  }, [hasPermission, roleFilter, search]);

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
        },
      });
      setFeedback({ type: 'safe', text: `Created ${form.roleCode} user ${form.email}.` });
      setForm((f) => ({ ...f, name: '', email: '', password: '', shortCode: '', rollNumber: '' }));
      await loadData();
    } catch (err) {
      setFeedback({ type: 'bad', text: err?.message || 'Failed to create user.' });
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

  const roleOptions = [
    { value: 'SUPER_ADMIN', label: 'Super Admin' },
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
          className="w-full sm:w-[380px]"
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
                          onChange={(e) => setForm((f) => ({ ...f, rollNumber: e.target.value }))}
                          placeholder="T26032211001"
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
                          label: `${d.program_name} Sem ${d.semester} · ${d.name}`,
                        }))}
                        onChange={(v) => setForm((f) => ({ ...f, divisionId: v }))}
                      />
                    </>
                  )}
                </div>
                <div>
                  <button type="submit" className="adm-btn adm-btn--primary">
                    Create Account
                  </button>
                </div>
              </form>
            )}

            <div className="erp-card grid gap-4">
              <div className="adm-card-head">
                <h2 className="erp-card-title">User Accounts</h2>
                <div className="flex flex-wrap gap-3">
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search name, email, code…"
                    className="adm-input w-56"
                    aria-label="Search users"
                  />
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

              {loading ? (
                <div className="erp-skel h-48" />
              ) : (
                <div className="adm-table-wrap">
                  <table className="adm-table">
                    <thead>
                      <tr>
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
                        return (
                          <tr key={u.id}>
                            <td className="font-medium">{u.name}</td>
                            <td className="text-[var(--ink-secondary)]">{u.email}</td>
                            <td>
                              <span className="adm-pill is-accent">{u.role_name}</span>
                            </td>
                            <td className="font-mono-code text-[12px] text-[var(--ink-muted)]">
                              {u.short_code || u.roll_number || '—'}
                            </td>
                            <td>
                              <span className={`adm-pill ${u.is_active ? 'is-safe' : 'is-bad'}`}>
                                {u.is_active ? 'Active' : 'Disabled'}
                              </span>
                            </td>
                            <td className="num">
                              <div className="adm-actions">
                                {hasPermission('user:update') && !isSelf && (
                                  <button
                                    type="button"
                                    className="adm-btn adm-btn--ghost adm-btn--sm"
                                    onClick={() => toggleUserStatus(u)}
                                  >
                                    {u.is_active ? 'Disable' : 'Enable'}
                                  </button>
                                )}
                                {hasPermission('user:delete') && !isSelf && (
                                  <button
                                    type="button"
                                    className="adm-btn adm-btn--danger adm-btn--sm"
                                    onClick={() =>
                                      requestConfirm({
                                        title: 'Delete user?',
                                        description: `Permanently remove ${u.name} (${u.email}). This account will no longer be able to sign in.`,
                                        confirmLabel: 'Delete user',
                                        action: () => apiFetch(`/api/admin/users/${u.id}`, { method: 'DELETE' }),
                                        successMsg: `Removed ${u.email}.`,
                                      })
                                    }
                                  >
                                    Delete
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
