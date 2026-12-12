import { useEffect, useMemo, useState } from "react";
import { complaintService } from "../services/complaintService";
import { complaintStatusDisplayLabel } from "../utils/complaintStatus.js";
import { dashboardStatusCount, monthDateRange } from "../utils/dashboardData.js";
import { operationalDashboardService } from "../services/operationalDashboardService.js";
import AdminWorkloadPanel from "../components/AdminWorkloadPanel.jsx";

const STATUS_CARDS = [
  ["Submitted", "📨"], ["Acknowledged", "👀"], ["In Progress", "🔧"],
  ["Resolved", "✅", "Awaiting Confirmation"], ["Reopened", "↩️"], ["Closed", "✔️"], ["Rejected", "⛔"],
];
const valueOf = dashboardStatusCount;
const complaintId = (item) => String(item?._id || item?.id || "");

function MetricCard({ label, value, icon, onClick, description }) {
  return <button type="button" className="dashboard-metric" onClick={onClick}>
    <span className="dashboard-metric-icon" aria-hidden="true">{icon}</span>
    <span className="dashboard-metric-copy"><span>{label}</span><strong>{value}</strong><small>{description || "View matching complaints"}</small></span>
  </button>;
}

function Chart({ title, rows, onSelect, empty = "No data yet" }) {
  const max = Math.max(1, ...rows.map((row) => Number(row.count) || 0));
  return <section className="dashboard-panel">
    <h2>{title}</h2>
    {rows.length ? <div className="dashboard-chart-list">{rows.map((row) => <button type="button" className="dashboard-chart-row" key={row.name} onClick={() => onSelect?.(row.filter || {})}>
      <span className="dashboard-chart-label">{row.name}</span><span className="dashboard-chart-track"><span style={{ width: `${Math.max(row.count ? 3 : 0, (Number(row.count) / max) * 100)}%` }} /></span><strong>{row.count ?? "—"}</strong>
    </button>)}</div> : <p className="dashboard-empty-inline">{empty}</p>}
  </section>;
}

function ComplaintRows({ title, rows, onSelectComplaint, empty = "Nothing needs attention here." }) {
  return <section className="dashboard-panel dashboard-worklist"><div className="dashboard-panel-heading"><h2>{title}</h2><span>{rows.length}</span></div>
    {rows.length ? rows.map((item) => <button type="button" className="dashboard-work-row" key={complaintId(item)} onClick={() => onSelectComplaint(item)}>
      <span><strong>{item.title || "Untitled complaint"}</strong><small>{item.category || "Uncategorized"} · {item.priority || "Priority unavailable"}{item.assignedTo?.name ? ` · Assigned to ${item.assignedTo.name}` : ""}</small></span>
      <span className={`status-chip status-${String(item.status || "").toLowerCase().replaceAll(" ", "-")}`}>{complaintStatusDisplayLabel(item.status)}</span>
    </button>) : <p className="dashboard-empty-inline">{empty}</p>}
  </section>;
}

function ComplaintProgress({ status }) {
  if (status === "Rejected") return <span className="complaint-progress-rejected">Rejected</span>;
  const step = { Submitted: 1, Acknowledged: 2, "In Progress": 3, Reopened: 3, Resolved: 4, Closed: 5 }[status] || 1;
  return <span className="complaint-progress" role="progressbar" aria-label={`Complaint progress: ${status}`} aria-valuemin="1" aria-valuemax="5" aria-valuenow={step}>
    <span className="complaint-progress-track"><span style={{ width: `${(step / 5) * 100}%` }} /></span><small>{status === "Resolved" ? "Awaiting student confirmation" : status}</small>
  </span>;
}

function Dashboard({ complaints = [], onSelectComplaint, user, onNavigate, onOpenComplaints }) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [serverStats, setServerStats] = useState(null);
  const [recentUpdated, setRecentUpdated] = useState([]);
  const [assignmentRows, setAssignmentRows] = useState({ assigned: [], unassigned: [], reopened: [], pending: [] });
  const [staffOperations, setStaffOperations] = useState(null);
  const [statsError, setStatsError] = useState("");
  const [statsLoading, setStatsLoading] = useState(true);
  const [retryKey, setRetryKey] = useState(0);
  const role = user?.role || "student";
  const displayName = typeof user?.name === "string" ? user.name.trim() : "";
  const userName = displayName || "CampusFix user";
  const initials = displayName ? displayName.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase() : "U";

  useEffect(() => {
    const controller = new AbortController();
    const requests = role === "staff"
      ? [operationalDashboardService.staff(controller.signal).then((data) => {
        setStaffOperations(data);
        setServerStats({ total: data.summary.total, byStatus: data.summary.byStatus, assigned: data.summary.assigned, assignedToMe: data.summary.assignedToMe, unassigned: 0, breakdowns: data.breakdowns });
        setRecentUpdated(data.worklists.recentlyUpdated || []);
        setAssignmentRows({ assigned: data.worklists.assigned || [], unassigned: [], reopened: data.worklists.reopened || [], pending: data.worklists.pendingAcknowledgement || [] });
      })]
      : [complaintService.stats(controller.signal).then(setServerStats)];
    if (role === "admin") requests.push(
      complaintService.list({ limit: 6, sort: "updated" }, controller.signal).then((data) => setRecentUpdated(data.complaints || [])),
      complaintService.list({ assignment: "unassigned", limit: 6, sort: "updated" }, controller.signal).then((data) => setAssignmentRows((current) => ({ ...current, unassigned: data.complaints || [] }))),
      complaintService.list({ status: "Reopened", limit: 6, sort: "updated" }, controller.signal).then((data) => setAssignmentRows((current) => ({ ...current, reopened: data.complaints || [] }))),
    );
    Promise.all(requests).catch((error) => { if (error.name !== "AbortError") setStatsError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setStatsLoading(false); });
    return () => controller.abort();
  }, [role, retryKey]);

  const retryDashboard = () => { setStatsError(''); setStatsLoading(true); setRetryKey((value) => value + 1); };

  const openFiltered = (filters = {}) => onOpenComplaints?.(filters);
  const recent = role === "staff" ? recentUpdated : complaints;
  const recentVisible = useMemo(() => recent.filter((item) => {
    const text = `${item.title || ""} ${complaintId(item)}`.toLowerCase();
    return text.includes(search.trim().toLowerCase()) && (statusFilter === "All" || item.status === statusFilter);
  }), [recent, search, statusFilter]);
  const stats = serverStats;
  const metrics = STATUS_CARDS.map(([status, icon, hint]) => ({ status, icon, value: valueOf(stats, status), hint }));
  const statusChart = STATUS_CARDS.map(([name]) => ({ name: name === "Resolved" ? "Awaiting Confirmation" : name, count: valueOf(stats, name), filter: { status: name } }));
  const breakdowns = stats?.breakdowns || {};
  const admin = role === "admin";
  const staff = role === "staff";
  const priorityRows = (breakdowns.priority || []).map((row) => ({ ...row, filter: { priority: row.name } }));

  return <div className="dashboard">
    <div className="dashboard-header"><div><span className="dashboard-label">CAMPUSFIX {role.toUpperCase()} DASHBOARD</span><h1>Welcome back, {userName}! 👋</h1><p>{staff ? "Your authorized department workload, ready to act on." : admin ? "Campus-wide complaint activity and operational follow-up." : "A clear view of your campus reports and what happens next."}</p></div>
      <div className="profile"><div className="profile-avatar">{initials}</div><div className="profile-info"><strong>{userName}</strong><span>{role}</span></div></div>
    </div>

    {admin && <section className="admin-dashboard-section"><div><span className="dashboard-label">ADMINISTRATION</span><h2>Manage CampusFix</h2><p>Manage staff access, memberships and department category coverage.</p></div><div className="dashboard-admin-actions"><button type="button" className="submit-btn" onClick={() => onNavigate?.("admin-staff")}>Manage staff</button><button type="button" className="resolution-secondary-button" onClick={() => onNavigate?.("admin-departments")}>Departments</button></div></section>}
    {role === "student" && <div className="dashboard-quick-actions"><button type="button" className="submit-btn" onClick={() => onNavigate?.("report")}>＋ Submit a complaint</button><button type="button" className="resolution-secondary-button" onClick={() => openFiltered({ status: "Resolved" })}>Review pending resolutions · {statsLoading ? "…" : valueOf(stats, "Resolved") ?? "—"}</button></div>}

    {statsError && <div role="alert" className="login-error">Dashboard data could not be fully loaded: {statsError}<button type="button" className="retry-inline-button" onClick={retryDashboard}>Retry dashboard data</button></div>}
    <section className="dashboard-metrics" aria-label="Complaint totals">
      <MetricCard label={staff ? "Assigned complaints" : "Total complaints"} value={statsLoading ? "…" : stats?.total ?? "—"} icon="📋" description={staff ? "Currently assigned to you in your authorized scope" : "All complaints in your authorized view"} onClick={() => openFiltered(staff ? { assignment: 'mine' } : {})} />
      {metrics.map((item) => <MetricCard key={item.status} label={item.hint || item.status} value={statsLoading ? "…" : item.value ?? "—"} icon={item.icon} onClick={() => openFiltered({ status: item.status })} />)}
      {admin && <>
        <MetricCard label="Assigned" value={statsLoading ? "…" : stats?.assigned ?? "—"} icon="👤" onClick={() => openFiltered({ assignment: "assigned" })} />
        <MetricCard label="Unassigned" value={statsLoading ? "…" : stats?.unassigned ?? "—"} icon="📥" onClick={() => openFiltered({ assignment: "unassigned" })} />
      </>}
      {staff && <MetricCard label="Assigned to me" value={statsLoading ? "…" : stats?.assignedToMe ?? 0} icon="🧰" description="Open your assigned workload" onClick={() => openFiltered({ assignment: "mine" })} />}
      {staff && <MetricCard label="New assignments · 7 days" value={statsLoading ? "…" : staffOperations?.summary.newAssignments ?? 0} icon="🆕" description="Recently assigned to you" onClick={() => openFiltered({ assignment: "mine", assignedSince: staffOperations?.newAssignmentWindow.from })} />}
    </section>

    <div className="dashboard-analytics-grid">
      <Chart title="Complaints by status" rows={statusChart} onSelect={openFiltered} />
      {(admin || staff) && <Chart title="Priority distribution" rows={priorityRows} onSelect={openFiltered} />}
      {admin && <>
        <Chart title="Complaints by category" rows={(breakdowns.category || []).map((row) => ({ ...row, filter: { category: row.name } }))} onSelect={openFiltered} />
        <Chart title="Department activity" rows={(breakdowns.department || []).map((row) => ({ name: row.name, count: row.count, filter: row.id ? { department: row.id } : { unmappedDepartment: true } }))} onSelect={openFiltered} empty="No active department mappings." />
        <Chart title="Resolution outcomes" rows={(breakdowns.resolutionOutcomes || []).map((row) => ({ ...row, name: row.name.replaceAll("_", " "), filter: { resolutionDecision: row.name } }))} onSelect={openFiltered} />
        <Chart title="Monthly complaint trend" rows={(breakdowns.monthly || []).map((row) => ({ name: row.month, count: row.count, filter: monthDateRange(row.month) }))} onSelect={openFiltered} />
      </>}
    </div>

    {admin && <AdminWorkloadPanel onOpenComplaints={openFiltered} onNavigate={onNavigate} />}

    {(admin || staff) && <div className="dashboard-worklists">
      {staff ? <>
        <ComplaintRows title="My assigned complaints" rows={assignmentRows.assigned} onSelectComplaint={onSelectComplaint} empty="No active assigned complaints." />
        <ComplaintRows title="New assignments · last 7 days" rows={staffOperations?.worklists.newAssignments || []} onSelectComplaint={onSelectComplaint} empty="No recent assignments." />
        <ComplaintRows title="Submitted · pending acknowledgement" rows={staffOperations?.worklists.pendingAcknowledgement || []} onSelectComplaint={onSelectComplaint} empty="No submitted complaints awaiting acknowledgement." />
        <ComplaintRows title="Acknowledged" rows={staffOperations?.worklists.acknowledged || []} onSelectComplaint={onSelectComplaint} empty="No acknowledged complaints." />
        <ComplaintRows title="In progress" rows={staffOperations?.worklists.inProgress || []} onSelectComplaint={onSelectComplaint} empty="No complaints in progress." />
        <ComplaintRows title="Resolved · awaiting confirmation" rows={staffOperations?.worklists.awaitingConfirmation || []} onSelectComplaint={onSelectComplaint} empty="No pending student confirmations." />
        <ComplaintRows title="Reopened · needs attention" rows={staffOperations?.worklists.reopened || []} onSelectComplaint={onSelectComplaint} empty="No reopened complaints." />
        <ComplaintRows title="Recently updated assigned complaints" rows={staffOperations?.worklists.recentlyUpdated || []} onSelectComplaint={onSelectComplaint} empty="No recently updated assigned complaints." />
      </> : <>
        <ComplaintRows title="Recently updated complaints" rows={recentUpdated} onSelectComplaint={onSelectComplaint} empty="No complaints in this list." />
        <ComplaintRows title="Reopened, needs attention" rows={assignmentRows.reopened} onSelectComplaint={onSelectComplaint} empty="No reopened complaints." />
        <ComplaintRows title="Unassigned complaints" rows={assignmentRows.unassigned} onSelectComplaint={onSelectComplaint} empty="No unassigned complaints." />
      </>}
    </div>}
    {staff && staffOperations && <><p className="m6-muted" role="status">Your operations data refreshed {new Date(staffOperations.generatedAt).toLocaleString()}.</p><section className="m6-staff-insights"><section className="dashboard-panel m6-workload-panel"><h2>Ageing and update recency</h2><p className="m6-muted">Ageing is operational context, not an SLA/overdue determination.</p>{staffOperations.ageing.length ? staffOperations.ageing.map((row) => <div className="m6-age-row" key={row.bucket}><span>Complaint age · {row.bucket}</span><strong>{row.count}</strong></div>) : <p className="dashboard-empty-inline">No assigned complaints.</p>}{staffOperations.lastUpdateAgeing.map((row) => <div className="m6-age-row" key={`updated-${row.bucket}`}><span>No update · {row.bucket}</span><strong>{row.count}</strong></div>)}</section><section className="dashboard-panel m6-workload-panel"><h2>Resolution activity</h2><div className="m6-productivity-grid"><span>Unique complaints with proposals<strong>{staffOperations.productivity.uniqueComplaintsWithSubmissions}</strong></span><span>Resolution cycles<strong>{staffOperations.productivity.resolutionSubmissions}</strong></span><span>Confirmed cycles · unique issues<strong>{staffOperations.productivity.confirmedResolutionCycles} · {staffOperations.productivity.uniqueComplaintsWithConfirmedCycles}</strong></span><span>Rework requested<strong>{staffOperations.productivity.reworkRequestedCycles}</strong><small>Workflow outcome; not individual fault.</small></span><span>Avg. complaint age at first proposal<strong>{staffOperations.productivity.sampleCount ? `${(staffOperations.productivity.averageComplaintAgeAtFirstSubmissionMilliseconds / 86400000).toFixed(1)} days` : 'No sample'}</strong><small>Sample: {staffOperations.productivity.sampleCount} unique complaints</small></span></div></section></section></>}

    {admin && <p className="dashboard-data-note">Summary totals and chart breakdowns come from the role-scoped dashboard API. Complaint lists show the latest six records for each worklist.</p>}
    {staff && <p className="dashboard-data-note">Counts and worklists include only complaints currently assigned to you within your active department/category scope. Ageing is not an SLA measurement.</p>}

    <section className="recent-section"><div className="section-header"><div><h2>{staff ? "Recently updated in your scope" : admin ? "Recently submitted" : "Recent complaints"}</h2><p className="section-subtitle">Open a complaint to see its current status and history.</p></div><label className="dashboard-search-label">Search recent complaints<input type="search" aria-label="Search recent complaints by title or ID" placeholder="Title or complaint ID" value={search} onChange={(event) => setSearch(event.target.value)} className="search-box" /></label></div>
      <div className="status-filters">{["All", "Submitted", "Acknowledged", "In Progress", "Resolved", "Reopened", "Closed", "Rejected"].map((status) => <button type="button" key={status} className={statusFilter === status ? "active-filter" : ""} onClick={() => setStatusFilter(status)}>{status === "Resolved" ? "Awaiting Confirmation" : status}</button>)}</div>
      <div className="complaints-list">{recentVisible.length ? recentVisible.slice(0, 8).map((item) => <button type="button" className="complaint-card dashboard-complaint-button" key={complaintId(item)} onClick={() => onSelectComplaint?.(item)}><span className="complaint-icon">🔧</span><span className="complaint-info"><strong>{item.title || "Untitled complaint"}</strong><span>{item.category || "Uncategorized"} · {item.priority || "Priority unavailable"}{item.assignedTo?.name ? ` · Assigned to ${item.assignedTo.name}` : ""}</span><ComplaintProgress status={item.status} /></span><span className="status-chip">{complaintStatusDisplayLabel(item.status)}</span></button>) : <div className="no-results"><h3>{complaints.length ? "No complaints match this view" : "No complaints yet"}</h3><p>{role === "student" ? "Submit a complaint to start tracking campus issues here." : "There are no complaints in the currently loaded view."}</p></div>}</div>
      {role === "student" && complaints.length === 0 && <button type="button" className="submit-btn" onClick={() => onNavigate?.("report")}>Submit your first complaint</button>}
    </section>
  </div>;
}

export default Dashboard;
