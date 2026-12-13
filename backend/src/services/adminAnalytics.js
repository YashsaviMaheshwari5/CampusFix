import Complaint from '../models/Complaint.js';
import Department from '../models/Department.js';
import User from '../models/User.js';
import { AppError } from '../utils/AppError.js';
import { buildAnalyticsMatch, previousPeriod } from '../utils/analyticsRequestRules.js';

const BACKLOG_STATUSES = ['Submitted', 'Acknowledged', 'In Progress', 'Reopened'];
const STATUS_ORDER = ['Submitted', 'Acknowledged', 'In Progress', 'Resolved', 'Reopened', 'Closed', 'Rejected'];

function bucketExpression(bucket) {
  const format = { day: '%Y-%m-%d', week: '%G-W%V', month: '%Y-%m' }[bucket];
  return { $dateToString: { format, date: '$createdAt', timezone: 'UTC' } };
}

export function analyticsPipeline(match, bucket) {
  return [
    { $match: match },
    { $set: {
      _acknowledgementTimes: {
        $map: {
          input: { $filter: { input: { $ifNull: ['$statusHistory', []] }, as: 'event', cond: { $eq: ['$$event.status', 'Acknowledged'] } } },
          as: 'event', in: '$$event.changedAt',
        },
      },
      _resolutionTimes: { $map: { input: { $ifNull: ['$resolutionHistory', []] }, as: 'cycle', in: '$$cycle.submittedAt' } },
    } },
    { $set: { _firstAcknowledgedAt: { $arrayElemAt: ['$_acknowledgementTimes', 0] }, _firstResolutionAt: { $arrayElemAt: ['$_resolutionTimes', 0] } } },
    { $facet: {
      total: [{ $count: 'count' }],
      statuses: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
      category: [{ $group: { _id: '$category', count: { $sum: 1 } } }, { $sort: { _id: 1 } }],
      priority: [{ $group: { _id: '$priority', count: { $sum: 1 } } }, { $sort: { _id: 1 } }],
      categoryStatus: [{ $group: { _id: { category: '$category', status: '$status' }, count: { $sum: 1 } } }],
      trend: [{ $group: { _id: bucketExpression(bucket), count: { $sum: 1 } } }, { $sort: { _id: 1 } }],
      categoryTrend: [{ $group: { _id: { category: '$category', bucket: bucketExpression(bucket) }, count: { $sum: 1 } } }, { $sort: { '_id.bucket': 1, '_id.category': 1 } }],
      currentWorkload: [
        { $group: { _id: { assignee: { $ifNull: ['$assignedTo', null] }, status: '$status' }, count: { $sum: 1 } } },
        { $sort: { '_id.assignee': 1, '_id.status': 1 } },
      ],
      resolutionOutcomes: [{ $unwind: '$resolutionHistory' }, { $group: { _id: '$resolutionHistory.decision', cycles: { $sum: 1 } } }, { $sort: { _id: 1 } }],
      staffContributions: [
        { $unwind: '$resolutionHistory' },
        { $group: {
          _id: { staff: '$resolutionHistory.submittedBy', complaint: '$_id' },
          cycles: { $sum: 1 },
          confirmedCycles: { $sum: { $cond: [{ $eq: ['$resolutionHistory.decision', 'confirmed'] }, 1, 0] } },
          reworkCycles: { $sum: { $cond: [{ $eq: ['$resolutionHistory.decision', 'rework_requested'] }, 1, 0] } },
        } },
        { $group: {
          _id: '$_id.staff', uniqueComplaintsWithSubmissions: { $sum: 1 },
          resolutionCycles: { $sum: '$cycles' }, confirmedResolutionCycles: { $sum: '$confirmedCycles' },
          reworkRequestedCycles: { $sum: '$reworkCycles' },
          uniqueComplaintsWithConfirmedCycles: { $sum: { $cond: [{ $gt: ['$confirmedCycles', 0] }, 1, 0] } },
        } },
        { $sort: { confirmedResolutionCycles: -1, resolutionCycles: -1 } },
      ],
      acknowledgementTime: [
        { $match: { _firstAcknowledgedAt: { $type: 'date' } } },
        { $match: { $expr: { $gte: ['$_firstAcknowledgedAt', '$createdAt'] } } },
        { $group: { _id: null, sampleCount: { $sum: 1 }, averageMilliseconds: { $avg: { $subtract: ['$_firstAcknowledgedAt', '$createdAt'] } } } },
      ],
      resolutionTime: [
        { $match: { _firstResolutionAt: { $type: 'date' } } },
        { $match: { $expr: { $gte: ['$_firstResolutionAt', '$createdAt'] } } },
        { $group: { _id: null, sampleCount: { $sum: 1 }, averageMilliseconds: { $avg: { $subtract: ['$_firstResolutionAt', '$createdAt'] } } } },
      ],
    } },
  ];
}

async function activeDepartments() {
  return Department.find({ active: true }).select('name code categoryCodes').sort({ name: 1 }).lean();
}

async function resolveFilter(filters, departments) {
  if (!filters.departmentId) return { ...filters, categoryCodes: null };
  const department = departments.find((row) => String(row._id) === String(filters.departmentId));
  if (!department) throw new AppError('The selected department is not active or does not exist.', 400, 'VALIDATION_ERROR');
  if (filters.category && !(department.categoryCodes || []).includes(filters.category)) {
    throw new AppError('The selected category is not mapped to this active department.', 400, 'VALIDATION_ERROR');
  }
  return { ...filters, categoryCodes: filters.category ? null : (department.categoryCodes || []) };
}

function mapSummary(result = {}) {
  const byStatus = Object.fromEntries((result.statuses || []).map(({ _id, count }) => [_id, count]));
  const total = result.total?.[0]?.count || 0;
  const closed = byStatus.Closed || 0;
  const resolutionRate = total ? closed / total : 0;
  const acknowledgement = result.acknowledgementTime?.[0];
  const resolution = result.resolutionTime?.[0];
  return {
    total,
    byStatus: Object.fromEntries(STATUS_ORDER.map((status) => [status, byStatus[status] || 0])),
    backlog: BACKLOG_STATUSES.reduce((sum, status) => sum + (byStatus[status] || 0), 0),
    awaitingConfirmation: byStatus.Resolved || 0,
    closed,
    rejected: byStatus.Rejected || 0,
    reopened: byStatus.Reopened || 0,
    resolutionRate,
    resolutionRatePercent: Number((resolutionRate * 100).toFixed(1)),
    averageAcknowledgementMilliseconds: Math.round(acknowledgement?.averageMilliseconds || 0),
    acknowledgementSampleCount: acknowledgement?.sampleCount || 0,
    averageTimeToFirstResolutionMilliseconds: Math.round(resolution?.averageMilliseconds || 0),
    resolutionTimeSampleCount: resolution?.sampleCount || 0,
  };
}

function buildDepartmentRows(categoryStatus, departments) {
  const departmentMap = new Map(departments.map((department) => [String(department._id), {
    id: String(department._id), code: department.code, name: department.name, total: 0,
    closed: 0, pending: 0, awaitingConfirmation: 0, rejected: 0,
  }]));
  const unmapped = { id: null, code: null, name: 'Unmapped / inactive department', total: 0, closed: 0, pending: 0, awaitingConfirmation: 0, rejected: 0 };
  const byCategory = new Map(departments.flatMap((department) => (department.categoryCodes || []).map((category) => [category, departmentMap.get(String(department._id))])));
  for (const { _id, count } of categoryStatus) {
    const row = byCategory.get(_id.category) || unmapped;
    row.total += count;
    if (_id.status === 'Closed') row.closed += count;
    if (_id.status === 'Resolved') row.awaitingConfirmation += count;
    if (BACKLOG_STATUSES.includes(_id.status)) row.pending += count;
    if (_id.status === 'Rejected') row.rejected += count;
  }
  const rows = [...departmentMap.values(), unmapped];
  for (const row of rows) row.resolutionRatePercent = row.total ? Number((row.closed / row.total * 100).toFixed(1)) : 0;
  return rows.filter((row) => row.total > 0 || row.id !== null || !departments.length);
}

function isoDate(date) { return date.toISOString().slice(0, 10); }

function formatPeriodSeries(rows) { return rows.map(({ _id: bucket, count }) => ({ bucket, count })); }

async function aggregatePeriod(filters) {
  const result = await Complaint.aggregate(analyticsPipeline(buildAnalyticsMatch(filters, filters.categoryCodes), filters.bucket));
  return result[0] || {};
}

export async function getAdminAnalytics(filters) {
  const departments = await activeDepartments();
  const resolvedFilters = await resolveFilter(filters, departments);
  const [aggregate, previousAggregate] = await Promise.all([
    aggregatePeriod(resolvedFilters),
    resolvedFilters.compare ? aggregatePeriod({ ...previousPeriod(resolvedFilters) }) : Promise.resolve(null),
  ]);
  const summary = mapSummary(aggregate);
  const previousSummary = previousAggregate ? mapSummary(previousAggregate) : null;
  const previousPeriodComparison = previousSummary ? {
    from: isoDate(previousPeriod(resolvedFilters).from),
    to: isoDate(previousPeriod(resolvedFilters).to),
    total: { current: summary.total, previous: previousSummary.total, difference: summary.total - previousSummary.total },
    closed: { current: summary.closed, previous: previousSummary.closed, difference: summary.closed - previousSummary.closed },
    resolutionRatePercent: { current: summary.resolutionRatePercent, previous: previousSummary.resolutionRatePercent, difference: Number((summary.resolutionRatePercent - previousSummary.resolutionRatePercent).toFixed(1)) },
    averageAcknowledgementMilliseconds: { current: summary.averageAcknowledgementMilliseconds, previous: previousSummary.averageAcknowledgementMilliseconds, difference: summary.averageAcknowledgementMilliseconds - previousSummary.averageAcknowledgementMilliseconds },
    averageTimeToFirstResolutionMilliseconds: { current: summary.averageTimeToFirstResolutionMilliseconds, previous: previousSummary.averageTimeToFirstResolutionMilliseconds, difference: summary.averageTimeToFirstResolutionMilliseconds - previousSummary.averageTimeToFirstResolutionMilliseconds },
  } : null;

  const currentWorkloadGroups = aggregate.currentWorkload || [];
  const contributorGroups = aggregate.staffContributions || [];
  const staffIds = [...new Set([
    ...currentWorkloadGroups.map((row) => row._id.assignee).filter(Boolean).map(String),
    ...contributorGroups.map((row) => String(row._id)),
  ])];
  const staffUsers = staffIds.length ? await User.find({ _id: { $in: staffIds }, role: 'staff' }).select('name role active').lean() : [];
  const staffById = new Map(staffUsers.map((staff) => [String(staff._id), {
    id: String(staff._id), name: staff.name, active: staff.active !== false,
    currentAssigned: 0, currentBacklog: 0, currentClosed: 0,
    currentReopened: 0,
    uniqueComplaintsWithSubmissions: 0, resolutionCycles: 0, confirmedResolutionCycles: 0,
    reworkRequestedCycles: 0, uniqueComplaintsWithConfirmedCycles: 0,
  }]));
  const unassigned = { id: null, name: 'Unassigned', currentAssigned: 0, currentBacklog: 0, currentClosed: 0, currentReopened: 0 };
  for (const row of currentWorkloadGroups) {
    const id = row._id.assignee ? String(row._id.assignee) : null;
    const target = id ? staffById.get(id) : unassigned;
    if (!target) continue;
    if (id) target.currentAssigned += row.count;
    if (BACKLOG_STATUSES.includes(row._id.status)) target.currentBacklog += row.count;
    if (row._id.status === 'Closed') target.currentClosed += row.count;
    if (row._id.status === 'Reopened') target.currentReopened += row.count;
  }
  for (const row of contributorGroups) {
    const target = staffById.get(String(row._id));
    if (target) Object.assign(target, {
      uniqueComplaintsWithSubmissions: row.uniqueComplaintsWithSubmissions,
      resolutionCycles: row.resolutionCycles,
      confirmedResolutionCycles: row.confirmedResolutionCycles,
      reworkRequestedCycles: row.reworkRequestedCycles,
      uniqueComplaintsWithConfirmedCycles: row.uniqueComplaintsWithConfirmedCycles,
    });
  }

  const categoryRows = aggregate.category || [];
  const mappedCategories = new Map(departments.flatMap((department) => (department.categoryCodes || []).map((category) => [category, department])));
  const departmentRows = buildDepartmentRows(aggregate.categoryStatus || [], departments);
  return {
    filters: {
      from: isoDate(resolvedFilters.from), to: isoDate(resolvedFilters.to), bucket: resolvedFilters.bucket,
      departmentId: resolvedFilters.departmentId || null, category: resolvedFilters.category || null,
      status: resolvedFilters.status || null, priority: resolvedFilters.priority || null, compare: resolvedFilters.compare,
    },
    summary,
    previousPeriodComparison,
    trends: {
      newComplaints: formatPeriodSeries(aggregate.trend || []),
      byCategory: (aggregate.categoryTrend || []).map(({ _id, count }) => ({ bucket: _id.bucket, category: _id.category, count })),
    },
    statusDistribution: Object.entries(summary.byStatus).map(([status, count]) => ({ status, count })),
    categoryDistribution: categoryRows.map(({ _id: category, count }) => ({ category, count, currentDepartment: mappedCategories.get(category)?.name || 'Unmapped / inactive department' })),
    priorityDistribution: (aggregate.priority || []).map(({ _id: priority, count }) => ({ priority, count })),
    departmentComparison: departmentRows,
    resolutionOutcomes: (aggregate.resolutionOutcomes || []).map(({ _id: decision, cycles }) => ({ decision, cycles })),
    staff: [...staffById.values()].sort((a, b) => b.currentAssigned - a.currentAssigned || b.confirmedResolutionCycles - a.confirmedResolutionCycles),
    unassigned,
    departmentOptions: departments.map(({ _id, code, name }) => ({ id: String(_id), code, name })),
    metricDefinitions: {
      closed: 'Current Closed complaints have a student-confirmed resolution; Resolved is awaiting student confirmation.',
      resolutionRate: 'Unique current Closed complaints divided by unique complaints created in the selected cohort.',
      averageAcknowledgement: 'CreatedAt to the first Acknowledged status-history event, once per complaint.',
      averageResolution: 'CreatedAt to the first staff resolution submission, once per complaint (not per cycle).',
      staff: 'Current assignment workload and historical resolution-cycle authorship are reported separately.',
      department: 'Department/category classification uses current active category mappings; unavailable historical ownership is grouped as unmapped.',
    },
  };
}

export function buildAdminComplaintMatch(filters, departments) {
  const department = filters.departmentId ? departments.find((row) => String(row._id) === String(filters.departmentId)) : null;
  if (filters.departmentId && !department) throw new AppError('The selected department is not active or does not exist.', 400, 'VALIDATION_ERROR');
  if (department && filters.category && !(department.categoryCodes || []).includes(filters.category)) throw new AppError('The selected category is not mapped to this active department.', 400, 'VALIDATION_ERROR');
  return buildAnalyticsMatch(filters, department ? (filters.category ? null : department.categoryCodes || []) : null);
}

export const analyticsBacklogStatuses = BACKLOG_STATUSES;
