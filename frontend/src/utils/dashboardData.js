export const DASHBOARD_STATUSES = ["Submitted", "Acknowledged", "In Progress", "Resolved", "Reopened", "Closed", "Rejected"];
const statusKeys = { Submitted: "submitted", Acknowledged: "acknowledged", "In Progress": "inProgress", Resolved: "resolved", Reopened: "reopened", Closed: "closed", Rejected: "rejected" };

/** Read exact server counts; callers must not fall back to counts from a paginated list. */
export function dashboardStatusCount(stats, status) {
  if (!stats) return null;
  return stats.byStatus?.[status] ?? stats[statusKeys[status]] ?? 0;
}

export function complaintListParams(filters, page = 1, limit = 10) {
  const params = {
    search: filters.search.trim(),
    status: filters.status === "All" ? "" : filters.status,
    category: filters.category,
    priority: filters.priority,
    from: filters.from,
    to: filters.to,
    assignment: filters.assignment,
    department: filters.department,
    unmappedDepartment: filters.unmappedDepartment ? "true" : "",
    resolutionDecision: filters.resolutionDecision,
    page,
    limit,
    sort: "priority",
  };
  if (filters.statusGroup) params.statusGroup = filters.statusGroup;
  if (filters.assignedTo) params.assignedTo = filters.assignedTo;
  if (filters.resolutionSubmittedBy) params.resolutionSubmittedBy = filters.resolutionSubmittedBy;
  if (filters.assignedSince) params.assignedSince = filters.assignedSince;
  return params;
}

export function monthDateRange(month) {
  const [year, monthNumber] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(lastDay).padStart(2, "0")}` };
}

export function analyticsBucketDateRange(bucket, from, to, granularity) {
  let start;
  let end;
  if (granularity === 'month') {
    const [year, month] = bucket.split('-').map(Number);
    start = new Date(Date.UTC(year, month - 1, 1));
    end = new Date(Date.UTC(year, month, 0));
  } else if (granularity === 'week') {
    const match = /^(\d{4})-W(\d{2})$/.exec(bucket);
    if (!match) return { from, to };
    const year = Number(match[1]);
    const week = Number(match[2]);
    const januaryFourth = new Date(Date.UTC(year, 0, 4));
    const weekday = januaryFourth.getUTCDay() || 7;
    start = new Date(januaryFourth.getTime() - (weekday - 1) * 86400000 + (week - 1) * 7 * 86400000);
    end = new Date(start.getTime() + 6 * 86400000);
  } else {
    start = new Date(`${bucket}T00:00:00.000Z`);
    end = new Date(`${bucket}T00:00:00.000Z`);
  }
  const lower = new Date(`${from}T00:00:00.000Z`);
  const upper = new Date(`${to}T00:00:00.000Z`);
  if (start < lower) start = lower;
  if (end > upper) end = upper;
  const date = (value) => value.toISOString().slice(0, 10);
  return { from: date(start), to: date(end) };
}
