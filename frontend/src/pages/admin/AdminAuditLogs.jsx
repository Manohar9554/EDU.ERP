import { Fragment, useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { formatShortDateTime } from '../../lib/formatUtils';
import CustomSelect from '../../shared/CustomSelect';
import Icon from '../../shared/icons';
import PageHeader from '../../shared/PageHeader';

const LIMIT_OPTIONS = [
  { value: '50', label: '50 rows' },
  { value: '100', label: '100 rows' },
  { value: '200', label: '200 rows' },
];

export default function AdminAuditLogs() {
  const [state, setState] = useState({
    status: 'loading',
    auditLogs: [],
    filters: { actions: [], entityTypes: [], actorRoles: [] },
    error: '',
  });
  const [actionFilter, setActionFilter] = useState('ALL');
  const [entityFilter, setEntityFilter] = useState('ALL');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [limit, setLimit] = useState('100');
  const [query, setQuery] = useState('');
  const [expandedId, setExpandedId] = useState(null);

  const loadLogs = useCallback(async () => {
    setState((prev) => ({
      ...prev,
      status: prev.auditLogs.length ? prev.status : 'loading',
      error: '',
    }));
    try {
      const params = new URLSearchParams();
      params.set('limit', limit);
      if (actionFilter !== 'ALL') params.set('action', actionFilter);
      if (entityFilter !== 'ALL') params.set('entityType', entityFilter);
      if (roleFilter !== 'ALL') params.set('actorRole', roleFilter);
      if (query.trim()) params.set('q', query.trim());

      const data = await apiFetch(`/api/admin/audit-logs?${params.toString()}`);
      setState({
        status: 'ready',
        auditLogs: data.auditLogs || [],
        filters: data.filters || { actions: [], entityTypes: [], actorRoles: [] },
        error: '',
      });
    } catch (err) {
      setState((prev) => ({
        ...prev,
        status: 'error',
        error: err?.message || 'Unable to load audit logs.',
      }));
    }
  }, [actionFilter, entityFilter, roleFilter, limit, query]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadLogs();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [loadLogs]);

  const { auditLogs, filters } = state;

  return (
    <section className="erp-page" aria-labelledby="adm-audit-page-heading">
      <PageHeader
        eyebrow="Governance & security"
        title="Audit Logs"
        titleId="adm-audit-page-heading"
        description="Immutable system activity log across authentication, academic setup, assignments, scores, enrollments, and materials"
        actions={
          <button type="button" className="erp-btn erp-btn--secondary" onClick={loadLogs}>
            Refresh
          </button>
        }
      />

      <div className="adm-body">
        <div className="erp-card grid gap-4">
          <div className="adm-form-grid">
            <label className="adm-field adm-search-slot">
              <span className="adm-label">Search</span>
              <span className="erp-search">
                <Icon name="search" size={16} className="erp-search__icon" />
                <input
                  type="search"
                  className="erp-search__input"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Actor, action, entity, details…"
                />
              </span>
            </label>
            <CustomSelect
              label="Action"
              value={actionFilter}
              options={[
                { value: 'ALL', label: 'All actions' },
                ...(filters.actions || []).map((a) => ({ value: a, label: a })),
              ]}
              onChange={setActionFilter}
            />
            <CustomSelect
              label="Entity Type"
              value={entityFilter}
              options={[
                { value: 'ALL', label: 'All entities' },
                ...(filters.entityTypes || []).map((t) => ({ value: t, label: t })),
              ]}
              onChange={setEntityFilter}
            />
            <div className="grid grid-cols-2 gap-3">
              <CustomSelect
                label="Role"
                value={roleFilter}
                options={[
                  { value: 'ALL', label: 'All roles' },
                  ...(filters.actorRoles || []).map((r) => ({ value: r, label: r })),
                ]}
                onChange={setRoleFilter}
              />
              <CustomSelect
                label="Limit"
                value={limit}
                options={LIMIT_OPTIONS}
                onChange={setLimit}
              />
            </div>
          </div>
        </div>

        {state.status === 'loading' ? (
          <div className="erp-skel h-72" />
        ) : state.status === 'error' ? (
          <div role="alert" className="erp-card grid justify-items-center text-center gap-3 py-10">
            <Icon name="warn" size={22} />
            <h2 className="erp-section-title">Unable to load audit logs</h2>
            <p className="text-[14px] text-[var(--ink-secondary)] m-0">{state.error}</p>
            <button type="button" className="erp-btn erp-btn--primary" onClick={loadLogs}>
              Retry
            </button>
          </div>
        ) : auditLogs.length === 0 ? (
          <div className="erp-card py-10 text-center text-[14px] text-[var(--ink-muted)]">
            No audit log entries match your active filters.
          </div>
        ) : (
          <div className="erp-card grid gap-4">
            <div className="adm-card-head">
              <h2 className="erp-card-title">
                Recorded Events{' '}
                <span className="text-[var(--ink-muted)] font-normal tabular-nums">({auditLogs.length})</span>
              </h2>
            </div>
            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th scope="col">Timestamp</th>
                    <th scope="col">Action</th>
                    <th scope="col">Entity</th>
                    <th scope="col">Actor</th>
                    <th scope="col">IP</th>
                    <th scope="col" className="num">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.map((log) => {
                    const isOpen = expandedId === log.id;
                    return (
                      <Fragment key={log.id}>
                        <tr className={isOpen ? 'is-selected' : undefined}>
                          <td className="erp-date-cell text-[12px] text-[var(--ink-muted)]">
                            {formatShortDateTime(log.created_at)}
                          </td>
                          <td>
                            <span className="adm-pill is-info font-mono-code text-[11px]">{log.action}</span>
                          </td>
                          <td className="text-[13px] text-[var(--ink-secondary)]">
                            {log.entity_type}
                            {log.entity_id ? ` #${log.entity_id}` : ''}
                          </td>
                          <td>
                            <div className="erp-primary-cell text-[13px]">{log.actor_name || 'System'}</div>
                            <div className="text-[11px] text-[var(--ink-muted)]">
                              {log.actor_role || '—'}
                              {log.actor_email ? ` · ${log.actor_email}` : ''}
                            </div>
                          </td>
                          <td className="font-mono-code text-[12px] text-[var(--ink-muted)]">
                            {log.ip_address || '—'}
                          </td>
                          <td className="num">
                            <div className="erp-table-actions">
                              <button
                                type="button"
                                className={`erp-table-icon-btn erp-table-icon-btn--accent ${isOpen ? 'is-active' : ''}`}
                                onClick={() => setExpandedId(isOpen ? null : log.id)}
                                title={isOpen ? 'Hide event details' : 'Inspect event details'}
                                aria-label={isOpen ? `Hide details for ${log.action}` : `Inspect details for ${log.action}`}
                                aria-expanded={isOpen}
                              >
                                <Icon name={isOpen ? 'eyeOff' : 'eye'} size={15} />
                              </button>
                            </div>
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="erp-table-detail-row">
                            <td colSpan={6}>
                              <pre className="m-0 p-3 text-left text-[12px] font-mono-code rounded-[var(--radius-chip)] bg-[var(--bg-surface)] border border-[var(--table-row-border)] text-[var(--ink-primary)] overflow-x-auto">
                                {JSON.stringify(log.details || {}, null, 2)}
                              </pre>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
