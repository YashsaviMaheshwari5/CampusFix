import Complaint from '../models/Complaint.js';
import Department from '../models/Department.js';
import User from '../models/User.js';
import { AppError } from '../utils/AppError.js';
import { buildWorkloadMatch } from '../utils/workloadRequestRules.js';
import { getStaffAccessibleCategories } from './staffComplaintAccess.js';

const DAY = 86_400_000;
const BACKLOG = ['Submitted', 'Acknowledged', 'In Progress', 'Reopened'];
const STATUSES = ['Submitted', 'Acknowledged', 'In Progress', 'Resolved', 'Reopened', 'Closed', 'Rejected'];
const statusMap = (rows = []) => Object.fromEntries(rows.map(({ _id, count }) => [_id, count]));
const complaintCardProjection = { _id: 1, title: 1, category: 1, priority: 1, status: 1, createdAt: 1, updatedAt: 1 };
const getCount = (rows = []) => rows[0]?.count || 0;
const idString = (id) => id == null ? null : String(id);

function ageBucketExpression(field) {
  return { $switch: { branches: [
    { case: { $lt: [field, 1] }, then: '<1 day' },
    { case: { $lt: [field, 4] }, then: '1–3 days' },
    { case: { $lt: [field, 8] }, then: '4–7 days' },
    { case: { $lt: [field, 31] }, then: '8–30 days' },
  ], default: 'Over 30 days' } };
}

function recentAssignmentsPipeline(userId, since, limit = 8) {
  return [
    { $match: { assignedTo: userId } },
    { $set: { _matchingAssignmentEvents: { $filter: {
      input: { $ifNull: ['$assignmentHistory', []] },
      as: 'event', cond: { $eq: ['$$event.newAssignee', userId] },
    } } } },
    { $set: { _lastAssignedAt: { $max: { $map: { input: '$_matchingAssignmentEvents', as: 'event', in: '$$event.assignedAt' } } } } },
    { $set: { _lastAssignmentEvent: { $arrayElemAt: [{ $filter: { input: '$_matchingAssignmentEvents', as: 'event', cond: { $eq: ['$$event.assignedAt', '$_lastAssignedAt'] } } }, 0] } } },
    { $match: { _lastAssignedAt: { $gte: since } } },
    { $sort: { _lastAssignedAt: -1 } },
    { $limit: limit },
    { $project: { ...complaintCardProjection, assignedBy: '$_lastAssignmentEvent.assignedBy', assignedAt: '$_lastAssignedAt' } },
  ];
}

function recentAssignmentCountPipeline(userId, since) {
  return [
    ...recentAssignmentsPipeline(userId, since, 1000).slice(0, -3),
    { $count: 'count' },
  ];
}

function productivityPipeline(userId) {
  return [
    { $unwind: '$resolutionHistory' },
    { $match: { 'resolutionHistory.submittedBy': userId, 'resolutionHistory.submittedAt': { $type: 'date' } } },
    { $group: { _id: '$_id', createdAt: { $first: '$createdAt' }, firstSubmissionAt: { $min: '$resolutionHistory.submittedAt' }, resolutionCycles: { $sum: 1 }, confirmedCycles: { $sum: { $cond: [{ $eq: ['$resolutionHistory.decision', 'confirmed'] }, 1, 0] } }, reworkCycles: { $sum: { $cond: [{ $eq: ['$resolutionHistory.decision', 'rework_requested'] }, 1, 0] } } } },
    { $group: { _id: null, uniqueComplaints: { $sum: 1 }, resolutionCycles: { $sum: '$resolutionCycles' }, confirmedResolutionCycles: { $sum: '$confirmedCycles' }, uniqueComplaintsWithConfirmedCycles: { $sum: { $cond: [{ $gt: ['$confirmedCycles', 0] }, 1, 0] } }, reworkRequestedCycles: { $sum: '$reworkCycles' }, sampleCount: { $sum: { $cond: [{ $and: [{ $eq: [{ $type: '$createdAt' }, 'date'] }, { $gte: ['$firstSubmissionAt', '$createdAt'] }] }, 1, 0] } }, averageComplaintAgeAtFirstSubmissionMilliseconds: { $avg: { $cond: [{ $and: [{ $eq: [{ $type: '$createdAt' }, 'date'] }, { $gte: ['$firstSubmissionAt', '$createdAt'] }] }, { $subtract: ['$firstSubmissionAt', '$createdAt'] }, null] } } } },
  ];
}

function staffOperationsPipeline(scope, userId, now, newAssignmentSince) {
  const assigned = { assignedTo: userId };
  const safeDate = { $ifNull: ['$createdAt', now] };
  const safeUpdateDate = { $ifNull: ['$updatedAt', safeDate] };
  const cardList = (match, limit = 6, sort = { updatedAt: -1, createdAt: -1 }) => [
    { $match: match }, { $sort: sort }, { $limit: limit }, { $project: complaintCardProjection },
  ];
  return [
    { $match: scope },
    { $set: {
      _ageDays: { $max: [0, { $floor: { $divide: [{ $subtract: [now, safeDate] }, DAY] } }] },
      _updateAgeDays: { $max: [0, { $floor: { $divide: [{ $subtract: [now, safeUpdateDate] }, DAY] } }] },
    } },
    { $facet: {
      summary: [{ $match: assigned }, { $group: { _id: '$status', count: { $sum: 1 } } }],
      totalAssigned: [{ $match: assigned }, { $count: 'count' }],
      assigned: cardList(assigned, 8, { priorityOrder: 1, createdAt: -1 }),
      recentlyUpdated: cardList(assigned, 8),
      pendingAcknowledgement: cardList({ ...assigned, status: 'Submitted' }),
      acknowledged: cardList({ ...assigned, status: 'Acknowledged' }),
      inProgress: cardList({ ...assigned, status: 'In Progress' }),
      awaitingConfirmation: cardList({ ...assigned, status: 'Resolved' }),
      reopened: cardList({ ...assigned, status: 'Reopened' }),
      newAssignmentCount: recentAssignmentCountPipeline(userId, newAssignmentSince),
      newAssignments: recentAssignmentsPipeline(userId, newAssignmentSince, 8),
      ageing: [{ $match: assigned }, { $group: { _id: ageBucketExpression('$_ageDays'), count: { $sum: 1 } } }, { $sort: { _id: 1 } }],
      lastUpdateAgeing: [{ $match: assigned }, { $group: { _id: ageBucketExpression('$_updateAgeDays'), count: { $sum: 1 } } }, { $sort: { _id: 1 } }],
      productivity: productivityPipeline(userId),
      priority: [{ $match: assigned }, { $group: { _id: '$priority', count: { $sum: 1 } } }, { $sort: { _id: 1 } }],
    } },
  ];
}

export async function getStaffOperationalDashboard(userId, now = new Date()) {
  const scope = { category: { $in: await getStaffAccessibleCategories(userId) } };
  const newAssignmentSince = new Date(now.getTime() - 7 * DAY);
  const [result] = await Complaint.aggregate(staffOperationsPipeline(scope, userId, now, newAssignmentSince));
  const data = result || {};
  const summarizedStatuses = statusMap(data.summary);
  const byStatus = Object.fromEntries(STATUSES.map((status) => [status, summarizedStatuses[status] || 0]));
  const total = getCount(data.totalAssigned);
  const productivity = data.productivity?.[0] || {};
  const actorIds = [...new Set((data.newAssignments || []).map((row) => idString(row.assignedBy)).filter(Boolean))];
  const actors = actorIds.length ? await User.find({ _id: { $in: actorIds } }).select('name role').lean() : [];
  const actorNames = new Map(actors.map((row) => [String(row._id), row.name]));
  const staffAssignments = (data.newAssignments || []).map(({ assignedBy, ...row }) => ({ ...row, assignedByName: actorNames.get(idString(assignedBy)) || 'Administrator' }));
  return {
    generatedAt: now.toISOString(),
    newAssignmentWindow: { from: newAssignmentSince.toISOString(), to: now.toISOString(), days: 7 },
    summary: {
      total, byStatus, backlog: BACKLOG.reduce((sum, status) => sum + byStatus[status], 0),
      assigned: total, assignedToMe: total, unassigned: 0,
      pendingAcknowledgement: byStatus.Submitted, inProgress: byStatus['In Progress'],
      pendingResolutionConfirmation: byStatus.Resolved, reopened: byStatus.Reopened,
      newAssignments: getCount(data.newAssignmentCount),
    },
    breakdowns: { priority: (data.priority || []).map(({ _id: name, count }) => ({ name, count })) },
    worklists: {
      assigned: data.assigned || [], recentlyUpdated: data.recentlyUpdated || [],
      newAssignments: staffAssignments, pendingAcknowledgement: data.pendingAcknowledgement || [],
      acknowledged: data.acknowledged || [], inProgress: data.inProgress || [], awaitingConfirmation: data.awaitingConfirmation || [], reopened: data.reopened || [],
    },
    ageing: (data.ageing || []).map(({ _id: bucket, count }) => ({ bucket, count })),
    lastUpdateAgeing: (data.lastUpdateAgeing || []).map(({ _id: bucket, count }) => ({ bucket, count })),
    productivity: {
      uniqueComplaintsWithSubmissions: productivity.uniqueComplaints || 0,
      resolutionSubmissions: productivity.resolutionCycles || 0,
      confirmedResolutionCycles: productivity.confirmedResolutionCycles || 0,
      uniqueComplaintsWithConfirmedCycles: productivity.uniqueComplaintsWithConfirmedCycles || 0,
      reworkRequestedCycles: productivity.reworkRequestedCycles || 0,
      averageComplaintAgeAtFirstSubmissionMilliseconds: Math.round(productivity.averageComplaintAgeAtFirstSubmissionMilliseconds || 0),
      sampleCount: productivity.sampleCount || 0,
    },
    metricNotes: { age: 'Ageing is based on complaint creation and does not imply an SLA breach.', lastUpdate: 'Time since updatedAt; legacy records without it use createdAt.', productivity: 'Resolution cycles are attributed by submittedBy; unique issue counts avoid counting cycles as complaints. Rework is a workflow outcome, not an employee fault.' },
  };
}

function adminWorkloadPipeline(match, now) {
  const safeDate = { $ifNull: ['$createdAt', now] };
  return [
    { $match: match },
    { $set: { _ageDays: { $max: [0, { $floor: { $divide: [{ $subtract: [now, safeDate] }, DAY] } }] } } },
    { $facet: {
      status: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
      workload: [{ $group: { _id: { staff: { $ifNull: ['$assignedTo', null] }, status: '$status' }, count: { $sum: 1 } } }],
      department: [{ $group: { _id: { category: '$category', status: '$status', assigned: { $cond: [{ $ifNull: ['$assignedTo', false] }, 'assigned', 'unassigned'] } }, count: { $sum: 1 } } }],
      ageing: [{ $group: { _id: ageBucketExpression('$_ageDays'), count: { $sum: 1 } } }, { $sort: { _id: 1 } }],
      contributions: [
        { $unwind: '$resolutionHistory' },
        { $match: { 'resolutionHistory.submittedBy': { $type: 'objectId' }, 'resolutionHistory.submittedAt': { $type: 'date' } } },
        { $group: { _id: { staff: '$resolutionHistory.submittedBy', complaint: '$_id' }, createdAt: { $first: '$createdAt' }, firstSubmissionAt: { $min: '$resolutionHistory.submittedAt' }, cycles: { $sum: 1 }, rework: { $sum: { $cond: [{ $eq: ['$resolutionHistory.decision', 'rework_requested'] }, 1, 0] } } } },
        { $group: { _id: '$_id.staff', uniqueComplaintsWithSubmissions: { $sum: 1 }, resolutionCycles: { $sum: '$cycles' }, reworkRequestedCycles: { $sum: '$rework' }, sampleCount: { $sum: { $cond: [{ $and: [{ $eq: [{ $type: '$createdAt' }, 'date'] }, { $gte: ['$firstSubmissionAt', '$createdAt'] }] }, 1, 0] } }, averageComplaintAgeAtFirstSubmissionMilliseconds: { $avg: { $cond: [{ $and: [{ $eq: [{ $type: '$createdAt' }, 'date'] }, { $gte: ['$firstSubmissionAt', '$createdAt'] }] }, { $subtract: ['$firstSubmissionAt', '$createdAt'] }, null] } } } },
      ],
      assignmentActivity: [{ $unwind: '$assignmentHistory' }, { $sort: { 'assignmentHistory.assignedAt': -1 } }, { $limit: 12 }, { $project: { _id: 0, complaintId: '$_id', title: 1, category: 1, assignedAt: '$assignmentHistory.assignedAt', previousAssignee: '$assignmentHistory.previousAssignee', newAssignee: '$assignmentHistory.newAssignee', assignedBy: '$assignmentHistory.assignedBy' } }],
    } },
  ];
}

async function loadActiveDepartments() {
  return Department.find({ active: true }).select('name code categoryCodes').sort({ name: 1 }).lean();
}

function departmentForCategory(category, departments) {
  return departments.find((department) => department.categoryCodes?.includes(category));
}

export async function getAdminWorkload(filters = {}, now = new Date()) {
  const departments = await loadActiveDepartments();
  let categoryCodes = null;
  if (filters.departmentId) {
    const department = departments.find((row) => String(row._id) === String(filters.departmentId));
    if (!department) throw new AppError('The selected department is inactive or does not exist.', 400, 'VALIDATION_ERROR');
    if (filters.category && !department.categoryCodes.includes(filters.category)) throw new AppError('The category is not mapped to this active department.', 400, 'VALIDATION_ERROR');
    if (!filters.category) categoryCodes = department.categoryCodes;
  }
  const match = buildWorkloadMatch(filters, categoryCodes);
  const [data] = await Complaint.aggregate(adminWorkloadPipeline(match, now));
  const result = data || {};
  const statusCounts = statusMap(result.status);
  const total = Object.values(statusCounts).reduce((sum, count) => sum + count, 0);
  const workloadByStaff = new Map();
  let unassigned = 0;
  for (const row of result.workload || []) {
    const staffId = idString(row._id.staff);
    if (!staffId) { unassigned += row.count; continue; }
    const staff = workloadByStaff.get(staffId) || { id: staffId, currentAssigned: 0, currentBacklog: 0, inProgress: 0, pendingResolutionConfirmation: 0, reopened: 0, statusCounts: {} };
    staff.currentAssigned += row.count;
    staff.statusCounts[row._id.status] = row.count;
    if (BACKLOG.includes(row._id.status)) staff.currentBacklog += row.count;
    if (row._id.status === 'In Progress') staff.inProgress += row.count;
    if (row._id.status === 'Resolved') staff.pendingResolutionConfirmation += row.count;
    if (row._id.status === 'Reopened') staff.reopened += row.count;
    workloadByStaff.set(staffId, staff);
  }
  const contributionByStaff = new Map((result.contributions || []).map((row) => [String(row._id), row]));
  const assignedIds = [...workloadByStaff.keys()];
  const contributionIds = (result.contributions || []).map((row) => String(row._id));
  const activityIds = (result.assignmentActivity || []).flatMap((event) => [event.previousAssignee, event.newAssignee, event.assignedBy]).filter(Boolean).map(String);
  const eligibleDepartmentIds = filters.departmentId ? [filters.departmentId] : departments.filter((row) => !filters.category || row.categoryCodes.includes(filters.category)).map((row) => row._id);
  const staffQuery = { $or: [
    { _id: { $in: [...assignedIds, ...activityIds, ...contributionIds] } },
    { role: 'staff', departmentMemberships: { $elemMatch: { department: { $in: eligibleDepartmentIds }, active: true } } },
  ] };
  const staffUsers = await User.find(staffQuery).select('name role active departmentMemberships').lean();
  const userMap = new Map(staffUsers.map((row) => [String(row._id), row]));
  const activeDeptMap = new Map(departments.map((department) => [String(department._id), department]));
  for (const staff of staffUsers) {
    if (staff.role !== 'staff' || staff.active !== true) continue;
    const available = (staff.departmentMemberships || []).some((membership) => membership.active !== false && eligibleDepartmentIds.some((departmentId) => String(departmentId) === String(membership.department)) && activeDeptMap.has(String(membership.department)));
    if (!available || workloadByStaff.has(String(staff._id))) continue;
    workloadByStaff.set(String(staff._id), { id: String(staff._id), name: staff.name || 'Staff member', active: true, activeMemberships: (staff.departmentMemberships || []).filter((membership) => membership.active !== false && activeDeptMap.has(String(membership.department))).map((membership) => activeDeptMap.get(String(membership.department))).map(({ _id, name, code }) => ({ id: String(_id), name, code })), membershipActive: true, currentAssigned: 0, currentBacklog: 0, inProgress: 0, pendingResolutionConfirmation: 0, reopened: 0, statusCounts: {}, uniqueComplaintsWithSubmissions: 0, resolutionCycles: 0, confirmedResolutionCycles: 0, uniqueComplaintsWithConfirmedCycles: 0, reworkRequestedCycles: 0, sampleCount: 0, averageComplaintAgeAtFirstSubmissionMilliseconds: 0 });
  }
  for (const [id, workload] of workloadByStaff) {
    const contribution = contributionByStaff.get(id) || {};
    const staff = userMap.get(id);
    const activeMemberships = (staff?.departmentMemberships || []).filter((membership) => membership.active !== false && activeDeptMap.has(String(membership.department))).map((membership) => activeDeptMap.get(String(membership.department)));
    const relevantMemberships = activeMemberships.filter((department) => eligibleDepartmentIds.some((departmentId) => String(departmentId) === String(department._id)));
    Object.assign(workload, {
      name: staff?.name || 'Former staff account', active: staff?.active === true,
      activeMemberships: activeMemberships.map(({ _id, name, code }) => ({ id: String(_id), name, code })),
      membershipActive: staff?.active === true && relevantMemberships.length > 0,
      ...Object.fromEntries(['uniqueComplaintsWithSubmissions', 'resolutionCycles', 'confirmedResolutionCycles', 'uniqueComplaintsWithConfirmedCycles', 'reworkRequestedCycles', 'sampleCount', 'averageComplaintAgeAtFirstSubmissionMilliseconds'].map((key) => [key, contribution[key] || 0])),
    });
  }
  for (const [id, contribution] of contributionByStaff) {
    if (workloadByStaff.has(id)) continue;
    const staff = userMap.get(id);
    const activeMemberships = (staff?.departmentMemberships || []).filter((membership) => membership.active !== false && activeDeptMap.has(String(membership.department))).map((membership) => activeDeptMap.get(String(membership.department)));
    workloadByStaff.set(id, {
      id, name: staff?.name || 'Former staff account', active: staff?.active === true,
      activeMemberships: activeMemberships.map(({ _id, name, code }) => ({ id: String(_id), name, code })),
      membershipActive: staff?.active === true && activeMemberships.some((department) => eligibleDepartmentIds.some((departmentId) => String(departmentId) === String(department._id))),
      currentAssigned: 0, currentBacklog: 0, inProgress: 0, pendingResolutionConfirmation: 0, reopened: 0, statusCounts: {},
      ...Object.fromEntries(['uniqueComplaintsWithSubmissions', 'resolutionCycles', 'confirmedResolutionCycles', 'uniqueComplaintsWithConfirmedCycles', 'reworkRequestedCycles', 'sampleCount', 'averageComplaintAgeAtFirstSubmissionMilliseconds'].map((key) => [key, contribution[key] || 0])),
    });
  }
  const byDepartment = new Map(departments.map((department) => [String(department._id), { id: String(department._id), name: department.name, code: department.code, total: 0, assigned: 0, unassigned: 0, backlog: 0, inProgress: 0, pendingResolutionConfirmation: 0, reopened: 0 }]));
  const unmapped = { id: null, name: 'Unmapped / inactive', code: null, total: 0, assigned: 0, unassigned: 0, backlog: 0, inProgress: 0, pendingResolutionConfirmation: 0, reopened: 0 };
  for (const row of result.department || []) {
    const department = departmentForCategory(row._id.category, departments);
    if (filters.departmentId && String(department?._id) !== String(filters.departmentId)) continue;
    const target = department ? byDepartment.get(String(department._id)) : unmapped;
    target.total += row.count;
    target[row._id.assigned] += row.count;
    if (BACKLOG.includes(row._id.status)) target.backlog += row.count;
    if (row._id.status === 'In Progress') target.inProgress += row.count;
    if (row._id.status === 'Resolved') target.pendingResolutionConfirmation += row.count;
    if (row._id.status === 'Reopened') target.reopened += row.count;
  }
  const events = (result.assignmentActivity || []).map((event) => ({
    complaintId: String(event.complaintId), title: event.title, category: event.category, assignedAt: event.assignedAt,
    previousAssignee: event.previousAssignee ? { id: String(event.previousAssignee), name: userMap.get(String(event.previousAssignee))?.name || 'Former staff account' } : null,
    newAssignee: event.newAssignee ? { id: String(event.newAssignee), name: userMap.get(String(event.newAssignee))?.name || 'Former staff account' } : null,
    assignedBy: event.assignedBy ? { id: String(event.assignedBy), name: userMap.get(String(event.assignedBy))?.name || 'Administrator' } : null,
  }));
  const status = Object.fromEntries(STATUSES.map((key) => [key, statusCounts[key] || 0]));
  const busiest = [...workloadByStaff.values()].filter((row) => row.active && row.membershipActive).map((row) => row.currentBacklog).sort((a, b) => a - b);
  const medianLoad = busiest.length ? busiest[Math.floor(busiest.length / 2)] : 0;
  return {
    generatedAt: now.toISOString(),
    filters: { departmentId: filters.departmentId || '', category: filters.category || '', status: filters.status || '', from: filters.from?.toISOString().slice(0, 10) || '', to: filters.to?.toISOString().slice(0, 10) || '' },
    summary: { total, assigned: total - unassigned, unassigned, backlog: BACKLOG.reduce((sum, key) => sum + (status[key] || 0), 0), pendingResolutionConfirmation: status.Resolved || 0, reopened: status.Reopened || 0, byStatus: status, eligibleStaff: [...workloadByStaff.values()].filter((row) => row.active && row.membershipActive).length },
    staff: [...workloadByStaff.values()].map((row) => ({ ...row, workloadImbalance: row.active && row.membershipActive && row.currentBacklog + row.pendingResolutionConfirmation > medianLoad * 2 })).sort((a, b) => a.name.localeCompare(b.name)),
    departments: [...byDepartment.values(), unmapped].filter((row) => row.total > 0 || row.id !== null || !departments.length),
    ageing: (result.ageing || []).map(({ _id: bucket, count }) => ({ bucket, count })),
    assignmentActivity: events,
    departmentOptions: departments.map(({ _id, name, code, categoryCodes }) => ({ id: String(_id), name, code, categoryCodes })),
    metricNotes: { department: 'Current category mappings are used; historical department ownership is unavailable.', workload: 'Current complaint assignees are separate from resolution-cycle contributions. Inactive assignments remain visible for admin follow-up.', availability: 'Available means an active staff account has an active membership in a currently active department included by the selected department/category filter.', imbalance: 'Flagged only when an eligible staff member’s current backlog is greater than twice the median eligible staff backlog; this is a review signal, not a performance ranking.', productivity: 'Resolution cycles are attributed by submittedBy; average time is complaint creation to the staff member’s first resolution submission per unique complaint.' },
  };
}

export const operationalDashboardInternals = { staffOperationsPipeline, adminWorkloadPipeline, productivityPipeline, recentAssignmentsPipeline };
