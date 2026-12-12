import { useEffect, useState } from 'react';
import { operationalDashboardService } from '../services/operationalDashboardService.js';

const statuses = ['Submitted', 'Acknowledged', 'In Progress', 'Resolved', 'Reopened', 'Closed', 'Rejected'];
const categories = ['Maintenance', 'Cleanliness', 'Electricity', 'Internet', 'Water', 'Other'];
const pad = (value) => String(value).padStart(2, '0');
const utcToday = () => { const date = new Date(); return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`; };

function AgeingRows({ rows }) {
  const max = Math.max(1, ...rows.map((row) => row.count));
  return <section className="dashboard-panel m6-workload-panel"><h2>Complaint ageing</h2><p className="m6-muted">Based on creation time. These are ageing buckets, not SLA breaches.</p>{rows.length ? rows.map((row) => <div className="m6-age-row" key={row.bucket}><span>{row.bucket}</span><span className="m6-age-track"><i style={{ width: `${row.count / max * 100}%` }} /></span><strong>{row.count}</strong></div>) : <p className="dashboard-empty-inline">No complaints in this filter.</p>}</section>;
}

export default function AdminWorkloadPanel({ onOpenComplaints, onNavigate }) {
  const [filters, setFilters] = useState({ departmentId: '', category: '', status: '', from: '', to: '' });
  const [applied, setApplied] = useState({});
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    operationalDashboardService.admin(applied, controller.signal)
      .then((result) => { setData(result); setError(''); })
      .catch((failure) => { if (failure.name !== 'AbortError') setError(failure.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [applied]);

  const change = (key, value) => setFilters((current) => ({ ...current, [key]: value }));
  const apply = (event) => {
    event.preventDefault();
    if (Boolean(filters.from) !== Boolean(filters.to)) { setError('Choose both start and end dates.'); return; }
    if (filters.from) {
      const from = new Date(`${filters.from}T00:00:00.000Z`);
      const to = new Date(`${filters.to}T00:00:00.000Z`);
      if (from > to || (to - from) / 86400000 >= 365) { setError('Choose a valid UTC range of no more than 365 days.'); return; }
    }
    setError(''); setLoading(true); setApplied({ ...filters });
  };
  const reset = () => { const clean = { departmentId: '', category: '', status: '', from: '', to: '' }; setFilters(clean); setError(''); setLoading(true); setApplied({}); };
  const open = (extra) => {
    const next = { ...applied, ...extra };
    if (extra.statusGroup) next.status = '';
    if (extra.departmentId) { next.department = extra.departmentId; delete next.departmentId; }
    if (extra.unmappedDepartment) { next.department = ''; next.category = ''; next.unmappedDepartment = true; }
    onOpenComplaints?.(next);
  };
  const maxDept = Math.max(1, ...(data?.departments || []).map((department) => department.total));
  const categoryChoices = filters.departmentId
    ? data?.departmentOptions?.find((department) => department.id === filters.departmentId)?.categoryCodes || []
    : categories;

  return <section className="m6-admin-workload">
    <div className="admin-dashboard-section"><div><span className="dashboard-label">OPERATIONS</span><h2>Staff workload monitoring</h2><p>Current assignments, department distribution and historical resolution activity.</p></div><button type="button" className="resolution-secondary-button" onClick={() => onNavigate?.('admin-staff')}>Manage staff accounts</button></div>
    <form className="m6-workload-filters" onSubmit={apply}>
      <label><span>Department</span><select value={filters.departmentId} onChange={(event) => { change('departmentId', event.target.value); change('category', ''); }}><option value="">All departments</option>{(data?.departmentOptions || []).map((department) => <option key={department.id} value={department.id}>{department.name} ({department.code})</option>)}</select></label>
      <label><span>Category</span><select value={filters.category} onChange={(event) => change('category', event.target.value)}><option value="">All categories</option>{categoryChoices.map((category) => <option key={category}>{category}</option>)}</select></label>
      <label><span>Status</span><select value={filters.status} onChange={(event) => change('status', event.target.value)}><option value="">All statuses</option>{statuses.map((status) => <option key={status}>{status}</option>)}</select></label>
      <label><span>Created from (UTC)</span><input type="date" value={filters.from} max={filters.to || utcToday()} onChange={(event) => change('from', event.target.value)} /></label>
      <label><span>Created to (UTC)</span><input type="date" value={filters.to} min={filters.from || undefined} max={utcToday()} onChange={(event) => change('to', event.target.value)} /></label>
      <div className="m6-filter-actions"><button className="submit-btn" type="submit" disabled={loading}>Apply</button><button className="resolution-secondary-button" type="button" onClick={reset}>Reset</button></div>
      <small>Optional date filtering uses complaint creation cohort, not assignment date.</small>
    </form>
    {error && <div role="alert" className="login-error">{error} <button type="button" onClick={() => { setLoading(true); setApplied({ ...applied }); }}>Retry</button></div>}
    {loading && <div className="dashboard-list-skeleton" role="status">Loading workload…</div>}
    {!loading && !error && data && <>
      <p className="m6-muted" role="status">Workload successfully refreshed {new Date(data.generatedAt).toLocaleString()}.</p>
      <div className="dashboard-metrics m6-summary-grid">
        <button type="button" className="dashboard-metric" onClick={() => open({ assignment: 'assigned' })}><span className="dashboard-metric-icon">👤</span><span className="dashboard-metric-copy"><span>Assigned</span><strong>{data.summary.assigned}</strong><small>Current assignee in filtered cohort</small></span></button>
        <button type="button" className="dashboard-metric" onClick={() => open({ assignment: 'unassigned' })}><span className="dashboard-metric-icon">📥</span><span className="dashboard-metric-copy"><span>Unassigned</span><strong>{data.summary.unassigned}</strong><small>Visible to admins</small></span></button>
        <button type="button" className="dashboard-metric" onClick={() => open({ statusGroup: 'openBacklog' })}><span className="dashboard-metric-icon">⏳</span><span className="dashboard-metric-copy"><span>Open backlog</span><strong>{data.summary.backlog}</strong><small>Submitted through reopened</small></span></button>
        <button type="button" className="dashboard-metric" onClick={() => open({ status: 'Resolved' })}><span className="dashboard-metric-icon">✅</span><span className="dashboard-metric-copy"><span>Awaiting confirmation</span><strong>{data.summary.pendingResolutionConfirmation}</strong><small>Resolved, student response pending</small></span></button>
      </div>
      {data.summary.total === 0 && <div className="analytics-empty-state"><h2>No complaints match these filters</h2><p>Clear filters or widen the date range.</p></div>}
      <div className="dashboard-analytics-grid m6-workload-grid">
        <section className="dashboard-panel m6-workload-panel"><h2>Staff availability and current workload</h2><p className="m6-muted">No employee rankings. Imbalance flags are prompts for review only.</p>{data.staff.length ? <div className="m6-table-scroll"><table className="m6-workload-table"><thead><tr><th>Staff member</th><th>Availability</th><th>Assigned</th><th>Backlog</th><th>In progress</th><th>Awaiting confirmation</th><th>Reopened</th><th>Issues with proposals</th><th>Confirmed cycles · unique issues</th><th>Rework</th><th>Avg complaint age at first proposal</th><th>Workload signal</th></tr></thead><tbody>{data.staff.map((staff) => <tr key={staff.id}><th scope="row"><button type="button" className="resolution-text-button" onClick={() => open({ assignedTo: staff.id })}>{staff.name}</button><small>{staff.activeMemberships.length ? staff.activeMemberships.map((department) => department.name).join(', ') : 'No active department membership'}</small></th><td><span className={`m6-availability ${staff.membershipActive ? 'is-available' : 'is-unavailable'}`}>{staff.active && staff.membershipActive ? 'Available' : staff.active ? 'Membership inactive' : 'Account inactive'}</span></td><td><button type="button" className="resolution-text-button" onClick={() => open({ assignedTo: staff.id })}>{staff.currentAssigned}</button></td><td>{staff.currentBacklog}</td><td>{staff.inProgress}</td><td>{staff.pendingResolutionConfirmation}</td><td>{staff.reopened}</td><td>{staff.uniqueComplaintsWithSubmissions}</td><td>{staff.confirmedResolutionCycles} · {staff.uniqueComplaintsWithConfirmedCycles}</td><td>{staff.reworkRequestedCycles}</td><td>{staff.sampleCount ? `${(staff.averageComplaintAgeAtFirstSubmissionMilliseconds / 86400000).toFixed(1)} days (n=${staff.sampleCount})` : 'No sample'}</td><td>{staff.workloadImbalance ? 'Review balance' : '—'}</td></tr>)}</tbody></table></div> : <p className="dashboard-empty-inline">No active staff memberships or assigned work in this filter.</p>}</section>
        <section className="dashboard-panel m6-workload-panel"><h2>Department workload distribution</h2><p className="m6-muted">Uses current active category mappings. Unassigned records are included for admin planning.</p>{data.departments.length ? data.departments.map((department) => <button type="button" className="m6-department-row" key={department.id || 'unmapped'} onClick={() => open(department.id ? { departmentId: department.id } : { unmappedDepartment: true })}><span><strong>{department.name}</strong><small>{department.assigned} assigned · {department.unassigned} unassigned · {department.reopened} reopened</small></span><span className="m6-age-track"><i style={{ width: `${department.total / maxDept * 100}%` }} /></span><b>{department.total}</b></button>) : <p className="dashboard-empty-inline">No department workload.</p>}</section>
        <AgeingRows rows={data.ageing} />
        <section className="dashboard-panel m6-workload-panel"><h2>Recent assignment activity</h2><p className="m6-muted">Latest assignment or reassignment events within the selected complaint cohort.</p>{data.assignmentActivity.length ? data.assignmentActivity.map((event, index) => <button type="button" className="m6-activity-row" key={`${event.complaintId}-${event.assignedAt}-${index}`} onClick={() => open({ search: event.complaintId })}><span><strong>{event.title}</strong><small>{event.previousAssignee?.name || 'Unassigned'} → {event.newAssignee?.name || 'Unassigned'} · by {event.assignedBy?.name || 'Administrator'}</small></span><time>{event.assignedAt ? new Date(event.assignedAt).toLocaleString() : 'Date unavailable'}</time></button>) : <p className="dashboard-empty-inline">No assignment history in this filter.</p>}</section>
      </div>
      <p className="dashboard-data-note">{data.metricNotes.workload} {data.metricNotes.department}</p>
    </>}
  </section>;
}
