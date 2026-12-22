import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { createHodFaculty, loadHodFacultyMeta, updateHodFaculty } from '../../lib/hodApi';
import { formatShortDate } from '../../lib/formatUtils';
import { useAuth } from '../../context/authUtils';
import Button from '../../shared/Button';
import CustomSelect from '../../shared/CustomSelect';
import Icon from '../../shared/icons';
import HodPageHeader from './HodPageHeader';

const STATUS_OPTIONS = [
  { value: 'all', label: 'All statuses' },
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
];

const ACTIVE_OPTIONS = [
  { value: 'true', label: 'Active' },
  { value: 'false', label: 'Inactive' },
];

const EMPTY_FORM = {
  name: '',
  email: '',
  shortCode: '',
  designation: 'Assistant Professor',
  maxWeeklyHours: 18,
  phone: '',
  isActive: true,
  password: '',
};

function initials(name = '') {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');
}

function formatDate(value) {
  return formatShortDate(value);
}

function EmptyState({ title, detail, icon = 'users' }) {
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

export default function FacultyAccounts() {
  const { hasPermission } = useAuth();
  const canCreate = hasPermission('user:create');
  const canEdit = hasPermission('user:update');

  const [faculty, setFaculty] = useState([]);
  const [activeTerm, setActiveTerm] = useState(null);
  const [workloadRule, setWorkloadRule] = useState({ defaultMaxWeeklyHours: 18 });
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [profile, setProfile] = useState(null);

  const searchId = useId();
  const formTitleId = useId();
  const profileTitleId = useId();

  const reload = useCallback(async () => {
    setStatus((prev) => (prev === 'ready' ? prev : 'loading'));
    setError('');
    try {
      const data = await loadHodFacultyMeta();
      const rows = data.faculty || [];
      setFaculty(rows);
      setActiveTerm(data.activeTerm || null);
      if (data.workloadRule) setWorkloadRule(data.workloadRule);
      setStatus(rows.length ? 'ready' : 'empty');
    } catch (err) {
      setStatus('error');
      setError(err?.message || 'Unable to load faculty accounts.');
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
    return faculty.filter((member) => {
      if (statusFilter === 'active' && !member.isActive) return false;
      if (statusFilter === 'inactive' && member.isActive) return false;
      if (!q) return true;
      return [member.name, member.email, member.shortCode, member.designation]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(q));
    });
  }, [faculty, query, statusFilter]);

  const openAdd = () => {
    setEditing(null);
    setForm({
      ...EMPTY_FORM,
      maxWeeklyHours: workloadRule?.defaultMaxWeeklyHours || 18,
    });
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (member) => {
    setEditing(member);
    setForm({
      name: member.name || '',
      email: member.email || '',
      shortCode: member.shortCode || '',
      designation: member.designation || 'Assistant Professor',
      maxWeeklyHours: member.maxWeeklyHours || 18,
      phone: member.phone || '',
      isActive: member.isActive !== false,
      password: '',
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

  const setField = (field, value) => setForm((prev) => ({ ...prev, [field]: value }));

  const submit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setFormError('');
    try {
      const payload = {
        name: form.name,
        email: form.email,
        shortCode: form.shortCode,
        designation: form.designation,
        maxWeeklyHours: Number(form.maxWeeklyHours),
        phone: form.phone || null,
        isActive: form.isActive,
      };
      if (editing) {
        if (form.password) payload.password = form.password;
        await updateHodFaculty(editing.id, payload);
      } else {
        payload.password = form.password;
        await createHodFaculty(payload);
      }
      setModalOpen(false);
      setEditing(null);
      setForm(EMPTY_FORM);
      await reload();
    } catch (err) {
      setFormError(err?.message || 'Unable to save this faculty account.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="erp-page">
      <HodPageHeader
        eyebrow="People & access"
        title="Faculty Accounts"
        description={
          activeTerm
            ? `Active term workload (${activeTerm.academicYearLabel || ''} · ${activeTerm.termLabel}) · Default cap ${workloadRule?.defaultMaxWeeklyHours || 18} hrs/wk`
            : 'Department directory, profiles, and active-term workload capacity'
        }
        actions={
          canCreate ? (
            <button type="button" onClick={openAdd} className="erp-btn erp-btn--primary">
              <Icon name="plus" size={16} />
              Add Faculty
            </button>
          ) : null
        }
      />

      <section className="erp-card grid gap-4" aria-label="Faculty directory">
        <div className="hod-toolbar">
          <label className="hod-search" htmlFor={searchId}>
            <Icon name="search" size={16} />
            <input
              id={searchId}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search name, email, code, designation"
            />
          </label>
          <CustomSelect
            label="Status filter"
            value={statusFilter}
            options={STATUS_OPTIONS}
            onChange={setStatusFilter}
          />
        </div>

        {status === 'loading' ? (
          <div className="grid gap-3" aria-busy="true" aria-label="Loading faculty accounts">
            {[0, 1, 2].map((item) => (
              <div key={item} className="erp-skel h-14 w-full rounded-[var(--radius-control)]" />
            ))}
          </div>
        ) : status === 'error' ? (
          <div className="grid justify-items-center gap-3 p-6 text-center">
            <Icon name="warn" size={22} />
            <p className="hod-empty__title">Faculty accounts unavailable</p>
            <p className="hod-empty__detail">{error}</p>
            <button type="button" onClick={reload} className="erp-btn erp-btn--secondary">
              Try again
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            title={faculty.length === 0 ? 'No faculty accounts yet' : 'No matching faculty'}
            detail={
              faculty.length === 0
                ? 'Add a faculty member or wait for department accounts to be provisioned.'
                : 'Try a different search term or status filter.'
            }
            icon="search"
          />
        ) : (
          <div className="hod-table-wrap">
            <table className="hod-table">
              <thead>
                <tr>
                  <th>Faculty</th>
                  <th>Code</th>
                  <th>Designation</th>
                  <th className="num">Workload</th>
                  <th>Phone</th>
                  <th>Status</th>
                  <th className="num">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((member) => (
                  <tr key={member.id}>
                    <td>
                      <button type="button" className="hod-person" onClick={() => setProfile(member)}>
                        <span className="hod-person__avatar" aria-hidden="true">
                          {initials(member.name)}
                        </span>
                        <span className="min-w-0">
                          <span className="hod-person__name erp-primary-cell">{member.name}</span>
                          <span className="hod-person__email">{member.email}</span>
                        </span>
                      </button>
                    </td>
                    <td className="hod-mono">{member.shortCode || '—'}</td>
                    <td>{member.designation || '—'}</td>
                    <td className="num tabular-nums">
                      {member.allocatedHours || 0} / {member.maxWeeklyHours || 0} hrs
                    </td>
                    <td className="tabular-nums">{member.phone || '—'}</td>
                    <td>
                      <span className={`hod-status ${member.isActive ? 'is-active' : 'is-inactive'}`}>
                        {member.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="num">
                      <div className="erp-table-actions">
                        <button
                          type="button"
                          onClick={() => setProfile(member)}
                          className="erp-table-icon-btn erp-table-icon-btn--accent"
                          title="View profile"
                          aria-label={`View profile for ${member.name}`}
                        >
                          <Icon name="eye" size={15} />
                        </button>
                        {canEdit ? (
                          <button
                            type="button"
                            onClick={() => openEdit(member)}
                            className="erp-table-icon-btn"
                            title="Edit faculty"
                            aria-label={`Edit ${member.name}`}
                          >
                            <Icon name="edit" size={15} />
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
          <div className="hod-modal" role="dialog" aria-modal="true" aria-labelledby={formTitleId}>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id={formTitleId} className="erp-card-title m-0">
                  {editing ? `Edit ${editing.name}` : 'Add Faculty'}
                </h2>
                <p className="hod-item__detail">
                  {editing ? 'Update profile, status, and access details.' : 'Create a FACULTY account in your department.'}
                </p>
              </div>
              <button type="button" onClick={closeModal} className="erp-icon-btn" aria-label="Close">
                <Icon name="close" size={18} />
              </button>
            </div>

            <form className="hod-form" onSubmit={submit}>
              <div className="hod-form-grid">
                <label className="hod-field">
                  <span>Full name</span>
                  <input
                    required
                    minLength={2}
                    maxLength={120}
                    value={form.name}
                    onChange={(event) => setField('name', event.target.value)}
                  />
                </label>
                <label className="hod-field">
                  <span>Email</span>
                  <input
                    required
                    type="email"
                    maxLength={160}
                    value={form.email}
                    onChange={(event) => setField('email', event.target.value)}
                  />
                </label>
                <label className="hod-field">
                  <span>Short code</span>
                  <input
                    required
                    maxLength={16}
                    value={form.shortCode}
                    onChange={(event) => setField('shortCode', event.target.value.toUpperCase())}
                  />
                </label>
                <label className="hod-field">
                  <span>Designation</span>
                  <input
                    required
                    maxLength={80}
                    value={form.designation}
                    onChange={(event) => setField('designation', event.target.value)}
                  />
                </label>
                <label className="hod-field">
                  <span>Max weekly hours</span>
                  <input
                    required
                    type="number"
                    min={1}
                    max={48}
                    value={form.maxWeeklyHours}
                    onChange={(event) => setField('maxWeeklyHours', event.target.value)}
                  />
                </label>
                <label className="hod-field">
                  <span>Phone</span>
                  <input
                    maxLength={20}
                    value={form.phone}
                    onChange={(event) => setField('phone', event.target.value)}
                  />
                </label>
                <CustomSelect
                  label="Account status"
                  value={form.isActive ? 'true' : 'false'}
                  options={ACTIVE_OPTIONS}
                  onChange={(value) => setField('isActive', value === 'true')}
                />
                <label className="hod-field">
                  <span>{editing ? 'Reset password (optional)' : 'Password'}</span>
                  <input
                    required={!editing}
                    type="password"
                    minLength={6}
                    maxLength={128}
                    value={form.password}
                    onChange={(event) => setField('password', event.target.value)}
                    autoComplete="new-password"
                  />
                </label>
              </div>

              {formError ? (
                <p className="hod-form-error" role="alert">
                  {formError}
                </p>
              ) : null}

              <div className="hod-form-actions">
                <button type="button" onClick={closeModal} className="erp-btn erp-btn--ghost" disabled={submitting}>
                  Cancel
                </button>
                <Button type="submit" variant="primary" loading={submitting} loadingLabel="Saving...">
                  {editing ? 'Save changes' : 'Add faculty'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {profile ? (
        <div className="hod-drawer-backdrop" role="presentation">
          <aside className="hod-drawer" role="dialog" aria-modal="true" aria-labelledby={profileTitleId}>
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <span className="hod-person__avatar" aria-hidden="true">
                  {initials(profile.name)}
                </span>
                <div className="min-w-0">
                  <h2 id={profileTitleId} className="erp-card-title m-0 truncate">
                    {profile.name}
                  </h2>
                  <p className="hod-item__detail truncate">{profile.email}</p>
                </div>
              </div>
              <button type="button" onClick={() => setProfile(null)} className="erp-icon-btn" aria-label="Close profile">
                <Icon name="close" size={18} />
              </button>
            </div>

            <dl className="hod-profile-list">
              <div><dt>Short code</dt><dd>{profile.shortCode || '—'}</dd></div>
              <div><dt>Designation</dt><dd>{profile.designation || '—'}</dd></div>
              <div><dt>Phone</dt><dd>{profile.phone || '—'}</dd></div>
              <div><dt>Account status</dt><dd>{profile.isActive ? 'Active' : 'Inactive'}</dd></div>
              <div><dt>Weekly capacity</dt><dd>{profile.maxWeeklyHours || 0} hrs</dd></div>
              <div><dt>Current allocation</dt><dd>{profile.allocatedHours || 0} hrs</dd></div>
              <div><dt>Subjects / classes</dt><dd>{profile.allocationCount || 0}</dd></div>
              <div><dt>Last login</dt><dd>{formatDate(profile.lastLoginAt)}</dd></div>
              <div><dt>Account created</dt><dd>{formatDate(profile.createdAt)}</dd></div>
            </dl>

            {canEdit ? (
              <button
                type="button"
                className="erp-btn erp-btn--primary"
                onClick={() => {
                  const member = profile;
                  setProfile(null);
                  openEdit(member);
                }}
              >
                Edit profile
              </button>
            ) : null}
          </aside>
        </div>
      ) : null}
    </div>
  );
}
