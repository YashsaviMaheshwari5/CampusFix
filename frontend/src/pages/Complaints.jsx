import { useEffect, useMemo, useState } from "react";
import { complaintService } from "../services/complaintService";
import { complaintStatusDisplayLabel } from "../utils/complaintStatus.js";
import { complaintListParams } from "../utils/dashboardData.js";

const STATUSES = ["All", "Submitted", "Acknowledged", "In Progress", "Resolved", "Reopened", "Closed", "Rejected"];
const CATEGORIES = ["Maintenance", "Cleanliness", "Electricity", "Internet", "Water", "Other"];
const PRIORITIES = ["Low", "Medium", "High"];
const initialFilterState = (filters = {}) => ({
  search: filters.search || "", status: filters.status || "All", category: filters.category || "",
  priority: filters.priority || "", from: filters.from || "", to: filters.to || "", assignment: filters.assignment || "",
  department: filters.department || "", unmappedDepartment: filters.unmappedDepartment === true,
  resolutionDecision: filters.resolutionDecision || "", statusGroup: filters.statusGroup || "",
  resolutionSubmittedBy: filters.resolutionSubmittedBy || "", assignedTo: filters.assignedTo || "", assignedSince: filters.assignedSince || "",
});
const idOf = (complaint) => String(complaint?._id || complaint?.id || "");

function Complaints({ complaints = [], onSelectComplaint, staffView = false, user, initialFilters = {} }) {
  const [filters, setFilters] = useState(() => initialFilterState(initialFilters));
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState(complaints);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: complaints.length });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retryKey, setRetryKey] = useState(0);
  const role = user?.role || (staffView ? "staff" : "student");

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const params = complaintListParams(filters, page, 10);
      complaintService.list(params, controller.signal)
        .then((data) => { setRows(data.complaints || []); setPagination(data.pagination || { page, pages: 1, total: 0 }); setError(""); })
        .catch((err) => { if (err.name !== "AbortError") setError(err.message); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, filters.search ? 250 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [filters, page, retryKey]);

  const hasFilters = Object.entries(filters).some(([key, value]) => key === "status" ? value !== "All" : Boolean(value));
  const analyticsFilterLabel = filters.department ? "selected department" : filters.unmappedDepartment ? "unmapped or inactive department" : filters.resolutionDecision ? `resolution outcome: ${filters.resolutionDecision.replaceAll("_", " ")}` : filters.resolutionSubmittedBy ? "complaints with a resolution from the selected staff member" : filters.assignedTo ? "complaints assigned to the selected staff member" : filters.assignedSince ? "recently assigned complaints" : filters.statusGroup === 'openBacklog' ? "open backlog" : "";
  const statusOptions = useMemo(() => STATUSES, []);
  const setFilter = (key, value) => { setFilters((current) => ({ ...current, [key]: value })); setPage(1); setLoading(true); };
  const clearFilters = () => { setFilters(initialFilterState()); setPage(1); setLoading(true); };

  return <div className="complaints-page">
    <div className="page-header"><div><h1>{staffView ? "Manage Complaints 🛠️" : "All Complaints 📋"}</h1><p>{staffView ? "Review complaints within your authorized department scope." : "Search, filter and track campus complaints."}</p></div></div>

    <section className="complaints-filter-panel" aria-label="Complaint filters">
      <label className="complaint-search-field"><span>Search by title or complaint ID</span><input type="search" placeholder="Enter title or ID" value={filters.search} onChange={(event) => setFilter("search", event.target.value)} /></label>
      <label><span>Category</span><select value={filters.category} onChange={(event) => setFilter("category", event.target.value)}><option value="">All categories</option>{CATEGORIES.map((category) => <option key={category}>{category}</option>)}</select></label>
      <label><span>Priority</span><select value={filters.priority} onChange={(event) => setFilter("priority", event.target.value)}><option value="">All priorities</option>{PRIORITIES.map((priority) => <option key={priority}>{priority}</option>)}</select></label>
      <label><span>Created from</span><input type="date" value={filters.from} max={filters.to || undefined} onChange={(event) => setFilter("from", event.target.value)} /></label>
      <label><span>Created to</span><input type="date" value={filters.to} min={filters.from || undefined} onChange={(event) => setFilter("to", event.target.value)} /></label>
      {role !== "student" && <label><span>Assignment</span><select value={filters.assignment} onChange={(event) => setFilter("assignment", event.target.value)}><option value="">All assignments</option>{role === "staff" && <option value="mine">Assigned to me</option>}<option value="assigned">Assigned</option><option value="unassigned">Unassigned</option></select></label>}
      <button type="button" className="resolution-secondary-button clear-complaint-filters" onClick={clearFilters} disabled={!hasFilters}>Clear filters</button>
    </section>

    <div className="complaints-filter-toolbar"><div className="status-filters" role="group" aria-label="Filter by status">{statusOptions.map((status) => <button type="button" key={status} aria-pressed={filters.status === status} className={filters.status === status ? "active-filter" : ""} onClick={() => setFilter("status", status)}>{status === "Resolved" ? "Awaiting Confirmation" : status}</button>)}</div><span className="complaint-result-count">{loading ? "Loading…" : `${pagination.total} complaints`}</span></div>
    {analyticsFilterLabel && <p className="dashboard-data-note">Showing complaints for {analyticsFilterLabel}. <button type="button" className="resolution-text-button" onClick={() => { setFilters((current) => ({ ...current, department: '', unmappedDepartment: false, resolutionDecision: '', resolutionSubmittedBy: '', assignedTo: '', assignedSince: '', statusGroup: '' })); setPage(1); setLoading(true); }}>Remove analytics filter</button></p>}

    {error && <div role="alert" className="login-error">{error}<button type="button" className="retry-inline-button" onClick={() => { setError(""); setLoading(true); setRetryKey((value) => value + 1); }}>Retry loading complaints</button></div>}
    <div className="complaints-list" aria-live="polite">
      {loading ? <div className="dashboard-list-skeleton" role="status">Loading complaints…</div> : error ? null : rows.length === 0 ? <div className="no-results"><div className="empty-icon">🔍</div><h3>{hasFilters ? "No complaints match these filters" : "No complaints yet"}</h3><p>{hasFilters ? "Try changing or clearing your filters." : "New complaints will appear here."}</p>{hasFilters && <button type="button" className="resolution-secondary-button" onClick={clearFilters}>Clear filters</button>}</div> : rows.map((complaint) => <button type="button" className="complaint-card complaint-list-button" key={idOf(complaint)} onClick={() => onSelectComplaint?.(complaint)}>
        <span className="complaint-icon">🔧</span><span className="complaint-info"><strong>{complaint.title || "Untitled complaint"}</strong><span>📍 {complaint.location || "Location not specified"}</span><span className="complaint-meta"><span>{complaint.category || "Uncategorized"}</span><span>Priority: {complaint.priority || "Unknown"}</span>{complaint.assignedTo?.name && <span>Assigned to: {complaint.assignedTo.name}</span>}</span><small>Complaint ID: {idOf(complaint)}</small></span><span className={`status-chip status-${String(complaint.status || "").toLowerCase().replaceAll(" ", "-")}`}>{complaintStatusDisplayLabel(complaint.status)}</span>
      </button>)}
    </div>

    {!loading && !error && pagination.pages > 1 && <nav className="pagination-controls" aria-label="Complaint pages"><button type="button" disabled={page <= 1} onClick={() => { setLoading(true); setPage((value) => Math.max(1, value - 1)); }}>Previous</button><span>Page {pagination.page} of {pagination.pages} · {pagination.total} complaints</span><button type="button" disabled={page >= pagination.pages} onClick={() => { setLoading(true); setPage((value) => Math.min(pagination.pages, value + 1)); }}>Next</button></nav>}
  </div>;
}

export default Complaints;
