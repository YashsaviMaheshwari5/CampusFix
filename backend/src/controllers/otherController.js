import Complaint from '../models/Complaint.js';
import Notification from '../models/Notification.js';
import Feedback from '../models/Feedback.js';
import { AppError } from '../utils/AppError.js';
import { isValidFeedback } from '../utils/feedbackRules.js';
import { buildStaffComplaintScope } from '../services/staffComplaintAccess.js';
import Department from '../models/Department.js';
import { parseNotificationPage } from '../utils/notificationRules.js';
import { getStaffAccessibleCategories, canStaffAccessComplaintCategory } from '../services/staffComplaintAccess.js';
export async function stats(req, res) {
  const match = req.user.role === 'student'
    ? { submittedBy: req.user._id }
    : req.user.role === 'staff'
      ? await buildStaffComplaintScope(req.user._id)
      : {};
  const [facets, departments] = await Promise.all([
    Complaint.aggregate([
      { $match: match },
      { $facet: {
        total: [{ $count: 'count' }],
        status: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
        category: [{ $group: { _id: '$category', count: { $sum: 1 } } }, { $sort: { _id: 1 } }],
        priority: [{ $group: { _id: '$priority', count: { $sum: 1 } } }, { $sort: { _id: 1 } }],
        assignment: [{ $group: { _id: { $cond: [{ $ifNull: ['$assignedTo', false] }, 'assigned', 'unassigned'] }, count: { $sum: 1 } } }],
        assignmentByUser: [{ $match: { assignedTo: req.user._id } }, { $group: { _id: '$assignedTo', count: { $sum: 1 } } }],
        monthly: [{ $match: { createdAt: { $type: 'date' } } }, { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } }, count: { $sum: 1 } } }, { $sort: { _id: 1 } }],
        resolutionOutcomes: [{ $unwind: '$resolutionHistory' }, { $group: { _id: '$resolutionHistory.decision', count: { $sum: 1 } } }, { $sort: { _id: 1 } }],
      } },
    ]),
    Department.find({ active: true }).select('name code categoryCodes').lean(),
  ]);
  const result = facets[0] || {};
  const statusCounts = Object.fromEntries((result.status || []).map(({ _id, count }) => [_id, count]));
  const categories = result.category || [];
  const departmentByCategory = new Map(departments.flatMap((department) => (department.categoryCodes || []).map((category) => [category, department])));
  const departmentCounts = new Map(departments.map((department) => [String(department._id), { id: String(department._id), name: department.name, code: department.code, count: 0 }]));
  departmentCounts.set('unmapped', { id: null, name: 'Unmapped / inactive department', code: null, count: 0 });
  for (const { _id: category, count } of categories) {
    const department = departmentByCategory.get(category);
    departmentCounts.get(department ? String(department._id) : 'unmapped').count += count;
  }
  const assigned = (result.assignment || []).find((row) => row._id === 'assigned')?.count || 0;
  const unassigned = (result.assignment || []).find((row) => row._id === 'unassigned')?.count || 0;
  const assignedToMe = (result.assignmentByUser || []).find((row) => String(row._id) === String(req.user._id))?.count || 0;
  const total = result.total?.[0]?.count ?? Object.values(statusCounts).reduce((sum, count) => sum + count, 0);
  res.json({ success: true, data: {
    total, submitted: statusCounts.Submitted || 0, acknowledged: statusCounts.Acknowledged || 0,
    inProgress: statusCounts['In Progress'] || 0, resolved: statusCounts.Resolved || 0,
    rejected: statusCounts.Rejected || 0, reopened: statusCounts.Reopened || 0, closed: statusCounts.Closed || 0,
    assigned, unassigned, assignedToMe, byStatus: statusCounts,
    breakdowns: {
      category: categories.map(({ _id: name, count }) => ({ name, count })),
      priority: (result.priority || []).map(({ _id: name, count }) => ({ name, count })),
      department: [...departmentCounts.values()],
      resolutionOutcomes: (result.resolutionOutcomes || []).map(({ _id: name, count }) => ({ name, count })),
      monthly: (result.monthly || []).slice(-6).map(({ _id: month, count }) => ({ month, count })),
    },
  } });
}
async function visibleNotificationStages(req) {
  const stages = [
    { $match: { user: req.user._id, dismissedAt: null } },
    { $lookup: { from: Complaint.collection.name, localField: 'complaint', foreignField: '_id', as: 'complaintDoc' } },
    { $unwind: { path: '$complaintDoc', preserveNullAndEmptyArrays: true } },
  ];
  if (req.user.role === 'student') {
    stages.push({ $match: { $or: [{ complaint: null }, { complaint: { $exists: false } }, { 'complaintDoc.submittedBy': req.user._id }] } });
  } else if (req.user.role === 'staff') {
    const categories = await getStaffAccessibleCategories(req.user._id);
    stages.push({ $match: { $or: [{ complaint: null }, { complaint: { $exists: false } }, { 'complaintDoc.category': { $in: categories } }] } });
  }
  return stages;
}

async function assertNotificationVisible(req, notificationId) {
  const row = await Notification.findOne({ _id: notificationId, user: req.user._id, dismissedAt: null });
  if (!row) throw new AppError('Notification was not found.', 404, 'NOT_FOUND');
  if (!row.complaint || req.user.role === 'admin') return;
  const complaint = await Complaint.findById(row.complaint).select('submittedBy category');
  if (!complaint) throw new AppError('Notification was not found.', 404, 'NOT_FOUND');
  if (req.user.role === 'student' && String(complaint.submittedBy) !== String(req.user._id)) throw new AppError('Notification was not found.', 404, 'NOT_FOUND');
  if (req.user.role === 'staff' && !await canStaffAccessComplaintCategory(req.user._id, complaint.category)) throw new AppError('Notification was not found.', 404, 'NOT_FOUND');
}

export async function notifications(req, res) {
  const { page, limit } = parseNotificationPage(req.query);
  const stages = await visibleNotificationStages(req);
  const [result = {}] = await Notification.aggregate([...stages, { $facet: {
    rows: [{ $sort: { createdAt: -1, _id: -1 } }, { $skip: (page - 1) * limit }, { $limit: limit }, { $project: { complaintDoc: 0 } }],
    total: [{ $count: 'count' }],
    unread: [{ $match: { readAt: null } }, { $count: 'count' }],
  } }]);
  const rows = result.rows || [];
  const total = result.total?.[0]?.count || 0;
  const unread = result.unread?.[0]?.count || 0;
  res.json({ success: true, data: { notifications: rows, unread, pagination: { page, limit, total, pages: Math.ceil(total / limit) } } });
}
export async function notificationUnreadCount(req, res) {
  const [result = {}] = await Notification.aggregate([...await visibleNotificationStages(req), { $match: { readAt: null } }, { $count: 'count' }]);
  const count = result.count || 0;
  res.json({ success: true, data: { unread: count } });
}
export async function readNotification(req, res) {
  await assertNotificationVisible(req, req.params.id);
  const row = await Notification.findOneAndUpdate({ _id: req.params.id, user: req.user._id, dismissedAt: null }, { $set: { readAt: new Date() } }, { new: true });
  if (!row) throw new AppError('Notification was not found.', 404, 'NOT_FOUND');
  res.json({ success: true, data: { notification: row } });
}
export async function readAllNotifications(req, res) {
  const result = await Notification.updateMany({ user: req.user._id, readAt: null, dismissedAt: null }, { $set: { readAt: new Date() } });
  res.json({ success: true, data: { updated: result.modifiedCount } });
}
export async function dismissNotification(req, res) {
  await assertNotificationVisible(req, req.params.id);
  const row = await Notification.findOneAndUpdate({ _id: req.params.id, user: req.user._id, dismissedAt: null }, { $set: { dismissedAt: new Date() } }, { new: true });
  if (!row) throw new AppError('Notification was not found.', 404, 'NOT_FOUND');
  res.json({ success: true, data: { dismissed: true } });
}
export async function createFeedback(req, res) { const { rating, message } = req.body || {}; if (!isValidFeedback(rating, message)) throw new AppError('Select a rating and enter 3–2000 characters of feedback.', 400, 'VALIDATION_ERROR'); const feedback = await Feedback.create({ user: req.user._id, rating, message: message.trim() }); res.status(201).json({ success: true, data: { feedback } }); }
export async function feedbackList(req, res) { const items = await Feedback.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(50); res.json({ success: true, data: { feedback: items } }); }
