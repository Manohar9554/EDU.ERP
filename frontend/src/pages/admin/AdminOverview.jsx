import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { formatShortDateTime } from '../../lib/formatUtils';
import { useAuth } from '../../context/authUtils';
import Button from '../../shared/Button';
import CustomSelect from '../../shared/CustomSelect';
import Icon from '../../shared/icons';
import PageHeader from '../../shared/PageHeader';

export default function AdminOverview() {
  const { hasPermission } = useAuth();
  const canManageTerm = hasPermission('term:manage');
  const canReadWorkload = hasPermission('academic_year:read');
  const [state, setState] = useState({ status: 'loading', data: null, error: '' });
  const [termSwitch, setTermSwitch] = useState({ busy: false, error: '', notice: '' });
  const [workloadForm, setWorkloadForm] = useState({
    defaultMaxWeeklyHours: 18,
    enforceHardCap: true,
    busy: false,
    error: '',
    notice: '',
  });
  const navigate = useNavigate();

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setState((s) => ({ ...s, status: 'loading', error: '' }));
    try {
      const [data, wlData] = await Promise.all([
        apiFetch('/api/admin/overview'),
        canReadWorkload
          ? apiFetch('/api/admin/workload-settings').catch(() => null)
          : Promise.resolve(null),
      ]);
      if (wlData?.globalRule) {
        setWorkloadForm((prev) => ({
          ...prev,
          defaultMaxWeeklyHours: wlData.globalRule.defaultMaxWeeklyHours ?? 18,
          enforceHardCap: wlData.globalRule.enforceHardCap !== false,
        }));
      }
      setState({ status: 'ready', data, error: '' });
    } catch (err) {
      setState({ status: 'error', data: null, error: err?.message || 'Failed to load overview.' });
    }
  }, [canReadWorkload]);

  const saveWorkloadRule = async (e) => {
    e.preventDefault();
    if (!canManageTerm || workloadForm.busy) return;
    setWorkloadForm((prev) => ({ ...prev, busy: true, error: '', notice: '' }));
    try {
      const res = await apiFetch('/api/admin/workload-settings', {
        method: 'PUT',
        body: {
          defaultMaxWeeklyHours: Number(workloadForm.defaultMaxWeeklyHours),
          enforceHardCap: Boolean(workloadForm.enforceHardCap),
        },
      });
      setWorkloadForm((prev) => ({
        ...prev,
        defaultMaxWeeklyHours: res.rule?.defaultMaxWeeklyHours ?? prev.defaultMaxWeeklyHours,
        enforceHardCap: res.rule?.enforceHardCap !== false,
        busy: false,
        error: '',
        notice: `Updated institution workload cap to ${res.rule?.defaultMaxWeeklyHours ?? prev.defaultMaxWeeklyHours} hrs/wk.`,
      }));
    } catch (err) {
      setWorkloadForm((prev) => ({
        ...prev,
        busy: false,
        error: err?.message || 'Unable to update workload settings.',
        notice: '',
      }));
    }
  };

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) load();
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

  const switchActiveTerm = async (termId) => {
    if (!termId || termSwitch.busy) return;
    setTermSwitch({ busy: true, error: '', notice: '' });
    try {
      const res = await apiFetch('/api/admin/terms/active', {
        method: 'PUT',
        body: { termId: Number(termId) },
      });
      const term = res?.term;
      setTermSwitch({
        busy: false,
        error: '',
        notice: term
          ? `Active term set to ${term.academicYearLabel || 'academic year'} · ${term.termLabel}.`
          : 'Active term updated.',
      });
      await load({ silent: true });
    } catch (err) {
      setTermSwitch({
        busy: false,
        error: err?.message || 'Unable to switch the active term.',
        notice: '',
      });
    }
  };

  if (state.status === 'loading') {
    return (
      <div className="erp-page" aria-busy="true" aria-label="Loading admin overview">
        <div className="erp-skel h-12 max-w-sm" />
        <div className="adm-kpi-grid">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="erp-skel h-24" />
          ))}
        </div>
        <div className="erp-skel h-64" />
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div className="erp-page">
        <div role="alert" className="erp-card grid justify-items-center text-center gap-3 py-10">
          <Icon name="warn" size={22} />
          <h2 className="erp-section-title">Unable to load Admin overview</h2>
          <p className="text-[14px] text-[var(--ink-secondary)] m-0">{state.error}</p>
          <button type="button" onClick={load} className="erp-btn erp-btn--primary">
            Retry
          </button>
        </div>
      </div>
    );
  }

  const { counts, activeAcademicYear, activeTerm, terms = [], recentAuditLogs } = state.data;

  const kpis = [
    { label: 'Departments', val: counts.departments, sub: 'Institutional units', tone: 'primary' },
    { label: 'Programs', val: counts.programs, sub: `${counts.divisions} divisions · ${counts.teaching_groups} groups`, tone: 'slate' },
    { label: 'Subjects', val: counts.subjects, sub: 'Curriculum registry', tone: 'slate' },
    { label: 'Active Users', val: counts.active_users, sub: `${counts.faculty_count} faculty · ${counts.student_count} students`, tone: 'success' },
    { label: 'Class Allocations', val: counts.allocations, sub: activeAcademicYear ? `AY ${activeAcademicYear.label}` : 'No active year', tone: 'primary' },
  ];

  return (
    <section className="erp-page" aria-labelledby="adm-overview-heading">
      <PageHeader
        eyebrow="Administration"
        title="Admin Overview"
        titleId="adm-overview-heading"
        description="Master setup, user provisioning, RBAC policies, and audit trail"
        actions={
          <button
            type="button"
            onClick={() => navigate('/admin/allocations')}
            className="erp-btn erp-btn--primary"
          >
            <Icon name="plus" size={16} />
            Allocate Class
          </button>
        }
      />

      <div className="adm-body">
        {canManageTerm ? (
          <section className="erp-card adm-term-switch" aria-labelledby="adm-term-title">
            <div className="adm-term-switch__copy">
              <span className="adm-kpi__label" id="adm-term-title">
                Active academic term
              </span>
              <span className="adm-term-switch__value">
                {activeTerm
                  ? `${activeTerm.academicYearLabel || 'Academic year'} · ${activeTerm.termLabel}`
                  : 'No active term configured'}
              </span>
              <span className="text-[12px] text-[var(--ink-muted)] tabular-nums">
                {activeTerm?.semesters?.length
                  ? `Semesters ${activeTerm.semesters.join(', ')}`
                  : 'Term dates control HOD and faculty workspaces'}
              </span>
            </div>
            <div className="adm-term-switch__control">
              <CustomSelect
                label="Switch active term"
                inlineLabel
                value={activeTerm?.id || ''}
                options={terms.map((term) => ({
                  value: term.id,
                  label: `${term.academicYearLabel || 'Academic year'} · ${term.termLabel}${
                    term.isActive ? ' (Active)' : ''
                  }`,
                }))}
                placeholder={terms.length ? 'Select term' : 'No terms configured'}
                onChange={switchActiveTerm}
              />
            </div>
            {termSwitch.busy ? (
              <p className="adm-term-switch__message" role="status">
                Switching active term…
              </p>
            ) : termSwitch.error ? (
              <p className="adm-term-switch__message is-error" role="alert">
                {termSwitch.error}
              </p>
            ) : termSwitch.notice ? (
              <p className="adm-term-switch__message is-safe" role="status">
                {termSwitch.notice}
              </p>
            ) : null}
          </section>
        ) : null}

        <div className="adm-kpi-grid">
          {kpis.map((k) => (
            <div key={k.label} className={`erp-card adm-kpi adm-kpi--${k.tone}`}>
              <span className="adm-kpi__label">{k.label}</span>
              <span className="adm-kpi__val tabular-nums">{k.val}</span>
              <span className="adm-kpi__sub tabular-nums">{k.sub}</span>
            </div>
          ))}
        </div>

        {canReadWorkload && (
          <form className="erp-card grid gap-4" onSubmit={saveWorkloadRule}>
            <div className="adm-card-head">
              <div>
                <h2 className="erp-card-title">Faculty Workload Rule</h2>
                <p className="text-[13px] text-[var(--ink-secondary)] m-0">
                  Default weekly hour cap applied when provisioning faculty (per-faculty overrides can still be set by HOD).
                </p>
              </div>
              {canManageTerm && (
                <Button type="submit" variant="primary" loading={workloadForm.busy} loadingLabel="Saving...">
                  Save Workload Rule
                </Button>
              )}
            </div>
            <div className="adm-form-grid">
              <label className="adm-field">
                <span className="adm-label">Default Max Weekly Hours (1–48)</span>
                <input
                  type="number"
                  min={1}
                  max={48}
                  disabled={!canManageTerm}
                  className="adm-input"
                  value={workloadForm.defaultMaxWeeklyHours}
                  onChange={(e) =>
                    setWorkloadForm((prev) => ({ ...prev, defaultMaxWeeklyHours: e.target.value }))
                  }
                  required
                />
              </label>
              <label className="inline-flex items-center gap-2 text-[14px] text-[var(--ink-secondary)] cursor-pointer pb-2">
                <input
                  type="checkbox"
                  className="erp-checkbox"
                  disabled={!canManageTerm}
                  checked={workloadForm.enforceHardCap}
                  onChange={(e) =>
                    setWorkloadForm((prev) => ({ ...prev, enforceHardCap: e.target.checked }))
                  }
                />
                <span>Block HOD assignments that exceed faculty cap</span>
              </label>
            </div>
            {!workloadForm.enforceHardCap && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-[10px] border px-3.5 py-2.5 text-[13px]"
                style={{
                  backgroundColor: 'var(--warn-bg)',
                  color: 'var(--warn-fg)',
                  borderColor: 'var(--warn-border)',
                }}
              >
                <Icon name="warn" size={16} className="shrink-0 mt-0.5" />
                <span>
                  <strong>Warning: Hard cap enforcement is OFF.</strong> HODs can assign class hours above a
                  faculty member&apos;s weekly limit; over-allocated faculty will only be flagged in workload tables.
                </span>
              </div>
            )}
            {workloadForm.error ? (
              <p className="text-[13px] text-[var(--bad-fg)] m-0" role="alert">
                {workloadForm.error}
              </p>
            ) : workloadForm.notice ? (
              <p className="text-[13px] text-[var(--safe-fg)] m-0" role="status">
                {workloadForm.notice}
              </p>
            ) : null}
          </form>
        )}

        <section className="erp-card grid gap-4" aria-labelledby="adm-audit-title">
          <div className="adm-card-head">
            <h2 id="adm-audit-title" className="erp-card-title">
              Recent Audit Activity
            </h2>
            <div className="adm-actions">
              <span className="text-[12px] text-[var(--ink-muted)] tabular-nums">
                {recentAuditLogs.length} latest entries
              </span>
              {hasPermission('audit:read') && (
                <button
                  type="button"
                  className="erp-btn erp-btn--secondary"
                  onClick={() => navigate('/admin/audit-logs')}
                >
                  Open Full Audit Logs →
                </button>
              )}
            </div>
          </div>

          {recentAuditLogs.length === 0 ? (
            <p className="text-[14px] text-[var(--ink-muted)] m-0">No audit events recorded yet.</p>
          ) : (
            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th scope="col">Action</th>
                    <th scope="col">Entity</th>
                    <th scope="col">Actor</th>
                    <th scope="col">Timestamp</th>
                  </tr>
                </thead>
                <tbody>
                  {recentAuditLogs.map((log) => (
                    <tr key={log.id}>
                      <td>
                        <span className="font-mono-code text-[12px] erp-primary-cell">
                          {log.action}
                        </span>
                      </td>
                      <td>
                        <span className="text-[13px] text-[var(--ink-secondary)]">
                          {log.entity_type}
                          {log.entity_id ? ` #${log.entity_id}` : ''}
                        </span>
                      </td>
                      <td>
                        <span className="text-[13px] text-[var(--ink-primary)]">
                          {log.actor_name || log.actor_role || 'System'}
                        </span>
                      </td>
                      <td className="erp-date-cell text-[12px] text-[var(--ink-muted)]">
                        {formatShortDateTime(log.created_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </section>
  );
}
