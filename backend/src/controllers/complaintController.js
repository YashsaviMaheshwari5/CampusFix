// Express controller: req me request data, res response bhejne ke liye, aur next(error) error middleware ke liye hota hai.
// Mongoose model methods complaint CRUD karte hain; async/await database Promise ka wait karta hai.
// populate related User details laata hai; fs/path uploads ki cleanup aur safe file serving me kaam aate hain.
// res.sendFile file ko response me bhejta hai; large file transfer me stream/chunks memory use ko kam rakhte hain.
import Complaint from '../models/Complaint.js';
import Department from '../models/Department.js';
import path from 'node:path';
import { unlink } from 'node:fs/promises';
import { AppError } from '../utils/AppError.js';
import { publishComplaintEvent } from '../services/notificationService.js';
import { isComplaintStatus, getComplaintTransitionAction, canTransitionComplaintStatus, canUseOrdinaryStatusEndpoint, canCreateComplaint, canUpdateComplaintStatus, canViewComplaint, canEditComplaint, canDeleteComplaint, complaintStatuses } from '../utils/complaintRules.js';
import { validateComplaintFields, validateStatusUpdateBody } from '../utils/complaintRequestRules.js';
import { uploadDirectory } from '../utils/uploadDirectory.js';
import { buildStaffComplaintScope, canStaffAccessComplaintCategory, guardStaffComplaintEligibility } from '../services/staffComplaintAccess.js';
import { withEligibilityTransaction } from '../services/eligibilityTransaction.js';

const plain = (doc, { includeAssignmentHistory = false, includeResolutionHistory = false, includeInterventionHistory = false } = {}) => {
  const result = doc.toObject({ versionKey: false });
  if (!includeAssignmentHistory) delete result.assignmentHistory;
  if (!includeResolutionHistory) delete result.resolutionHistory;
  if (!includeInterventionHistory) delete result.interventionHistory;
  for (const cycle of result.resolutionHistory || []) {
    cycle.evidence = (cycle.evidence || []).map(({ filename: _filename, ...safeMetadata }) => safeMetadata);
  }
  return result;
};
async function cleanupUploadedFiles(files = []) { await Promise.allSettled(files.map((file) => unlink(file.path))); }

async function assertComplaintAccess(req, complaint) {
  if (req.user.role === 'staff') {
    if (!await canStaffAccessComplaintCategory(req.user._id, complaint.category)) {
      throw new AppError('Complaint was not found.', 404, 'NOT_FOUND');
    }
    return;
  }
  if (!canViewComplaint(req.user.role, req.user._id, complaint.submittedBy?._id || complaint.submittedBy)) {
    throw new AppError('You do not have access to this complaint.', 403, 'FORBIDDEN');
  }
}

export async function list(req, res) {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 10));
  const staffScope = req.user.role === 'staff' ? await buildStaffComplaintScope(req.user._id) : null;
  const filter = req.user.role === 'student'
    ? { submittedBy: req.user._id }
    : staffScope || {};
  const queryEnums = { status: complaintStatuses, category: ['Maintenance', 'Cleanliness', 'Electricity', 'Internet', 'Water', 'Other'], priority: ['Low', 'Medium', 'High'] };
  for (const [key, values] of Object.entries(queryEnums)) if (req.query[key]) {
    const value = String(req.query[key]);
    if (!values.includes(value)) throw new AppError(`Choose a valid ${key} filter.`, 400, 'VALIDATION_ERROR');
    if (key === 'category' && staffScope) {
      filter.category = staffScope.category.$in.includes(value) ? value : { $in: [] };
    } else {
      filter[key] = value;
    }
  }
  if (req.query.statusGroup) {
    if (req.query.statusGroup !== 'openBacklog' || req.query.status) throw new AppError('Choose a valid status group filter.', 400, 'VALIDATION_ERROR');
    filter.status = { $in: ['Submitted', 'Acknowledged', 'In Progress', 'Reopened'] };
  }
  if (req.query.department) {
    if (req.user.role !== 'admin' || !/^[a-f\d]{24}$/i.test(String(req.query.department))) {
      throw new AppError('Choose a valid department filter.', 400, 'VALIDATION_ERROR');
    }
    const department = await Department.findOne({ _id: req.query.department, active: true }).select('categoryCodes').lean();
    const departmentCategories = department?.categoryCodes || [];
    const selectedCategories = req.query.category ? [String(req.query.category)] : departmentCategories;
    filter.category = { $in: departmentCategories.filter((category) => selectedCategories.includes(category)) };
  }
  if (req.query.unmappedDepartment === 'true') {
    if (req.user.role !== 'admin' || req.query.department || req.query.category) throw new AppError('Choose a valid department filter.', 400, 'VALIDATION_ERROR');
    const activeDepartments = await Department.find({ active: true }).select('categoryCodes').lean();
    filter.category = { $nin: activeDepartments.flatMap((department) => department.categoryCodes || []) };
  }
  if (req.query.resolutionDecision) {
    const decision = String(req.query.resolutionDecision);
    if (!['pending', 'confirmed', 'rework_requested'].includes(decision)) throw new AppError('Choose a valid resolution decision filter.', 400, 'VALIDATION_ERROR');
    filter['resolutionHistory.decision'] = decision;
  }
  if (req.query.resolutionSubmittedBy) {
    if (req.user.role !== 'admin' || typeof req.query.resolutionSubmittedBy !== 'string' || !/^[a-f\d]{24}$/i.test(req.query.resolutionSubmittedBy)) {
      throw new AppError('Choose a valid resolution contributor filter.', 400, 'VALIDATION_ERROR');
    }
    filter['resolutionHistory.submittedBy'] = req.query.resolutionSubmittedBy;
  }
  if (req.query.search) {
    const search = String(req.query.search).trim().slice(0, 100);
    if (/^[a-f\d]{24}$/i.test(search)) filter._id = search;
    else filter.$text = { $search: search };
  }
  if (req.query.from || req.query.to) {
    const dateOnly = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value)) && !Number.isNaN(new Date(value).getTime()) && new Date(value).toISOString().slice(0, 10) === String(value);
    if ((req.query.from && !dateOnly(req.query.from)) || (req.query.to && !dateOnly(req.query.to))) {
      throw new AppError('Choose dates in YYYY-MM-DD format.', 400, 'VALIDATION_ERROR');
    }
    const from = req.query.from ? new Date(req.query.from) : null;
    const to = req.query.to ? new Date(req.query.to) : null;
    if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime())) || (from && to && from > to)) {
      throw new AppError('Choose a valid date range.', 400, 'VALIDATION_ERROR');
    }
    filter.createdAt = {};
    if (from) filter.createdAt.$gte = from;
    if (to) { to.setUTCHours(23, 59, 59, 999); filter.createdAt.$lte = to; }
  }
  if (req.query.assignment) {
    if (!['admin', 'staff'].includes(req.user.role) || !['assigned', 'unassigned', 'mine'].includes(String(req.query.assignment))) {
      throw new AppError('Choose a valid assignment filter.', 400, 'VALIDATION_ERROR');
    }
    if (req.query.assignment === 'unassigned') filter.assignedTo = null;
    if (req.query.assignment === 'mine') filter.assignedTo = req.user._id;
    if (req.query.assignment === 'assigned') filter.assignedTo = { $ne: null };
  }
  if (req.query.assignedTo) {
    if (req.user.role !== 'admin' || typeof req.query.assignedTo !== 'string' || !/^[a-f\d]{24}$/i.test(req.query.assignedTo) || req.query.assignment) {
      throw new AppError('Choose a valid assignee filter.', 400, 'VALIDATION_ERROR');
    }
    filter.assignedTo = req.query.assignedTo;
  }
  if (req.query.assignedSince) {
    const timestamp = new Date(req.query.assignedSince);
    if (!['staff', 'admin'].includes(req.user.role) || Number.isNaN(timestamp.getTime()) || timestamp.toISOString() !== req.query.assignedSince) {
      throw new AppError('Choose a valid assignment date filter.', 400, 'VALIDATION_ERROR');
    }
    if (req.query.assignment === 'mine') filter.assignedTo = req.user._id;
    else if (req.user.role === 'admin' && req.query.assignedTo) filter.assignedTo = req.query.assignedTo;
    else throw new AppError('An assignment date filter requires an assignee-scoped list.', 400, 'VALIDATION_ERROR');
    filter.assignmentHistory = { $elemMatch: { newAssignee: filter.assignedTo, assignedAt: { $gte: timestamp } } };
  }
  const sort = req.query.sort === 'priority'
    ? { priorityOrder: 1, createdAt: -1 }
    : req.query.sort === 'updated' ? { updatedAt: -1, createdAt: -1 } : { createdAt: -1 };
  const [items, total] = await Promise.all([Complaint.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).populate('submittedBy', 'name email').populate('assignedTo', 'name email'), Complaint.countDocuments(filter)]);
  res.json({ success: true, data: { complaints: items.map((item) => plain(item)), pagination: { page, limit, total, pages: Math.ceil(total / limit) } } });
}
export async function getOne(req, res) {
  let query = Complaint.findById(req.params.id)
    .populate('submittedBy', 'name email')
    .populate('assignedTo', 'name email')
    .populate('statusHistory.changedBy', 'name role');
  if (req.user.role !== 'student') {
    query = query
      .populate('assignmentHistory.previousAssignee', 'name email')
      .populate('assignmentHistory.newAssignee', 'name email')
      .populate('assignmentHistory.assignedBy', 'name email role');
  }
  if (req.user.role === 'admin') query = query.populate('interventionHistory.actor', 'name email role');
  const item = await query;
  if (!item) throw new AppError('Complaint was not found.', 404, 'NOT_FOUND');
  await assertComplaintAccess(req, item);
  res.json({ success: true, data: { complaint: plain(item, {
    includeAssignmentHistory: req.user.role !== 'student',
    includeResolutionHistory: true,
    includeInterventionHistory: req.user.role === 'admin',
  }) } });
}
export async function getAttachment(req, res, next) {
  const complaint = await Complaint.findById(req.params.id).select('submittedBy attachments category');
  if (!complaint) throw new AppError('Complaint was not found.', 404, 'NOT_FOUND');
  await assertComplaintAccess(req, complaint);
  const attachment = complaint.attachments.find((item) => item.filename === req.params.filename);
  if (!attachment || path.basename(attachment.filename) !== attachment.filename) throw new AppError('Attachment was not found.', 404, 'NOT_FOUND');
  res.type(attachment.mimeType);
  res.sendFile(path.resolve(uploadDirectory, attachment.filename), (error) => {
    if (error) next(error.code === 'ENOENT' ? new AppError('Attachment file is no longer available.', 404, 'NOT_FOUND') : error);
  });
}
export async function create(req, res) {
  if (!canCreateComplaint(req.user?.role)) throw new AppError('Only students can create complaints.', 403, 'FORBIDDEN');
  let fields;
  try {
    fields = validateComplaintFields(req.body);
  } catch (error) {
    await cleanupUploadedFiles(req.files);
    throw error;
  }
  let complaint;
  try {
    complaint = await Complaint.create({ ...fields, submittedBy: req.user._id, attachments: (req.files || []).map((file) => ({ filename: file.filename, originalName: file.originalname, mimeType: file.mimetype, size: file.size })), statusHistory: [{ status: 'Submitted', changedBy: req.user._id, note: 'Complaint submitted.' }] });
  } catch (error) { await cleanupUploadedFiles(req.files); throw error; }
  await publishComplaintEvent({ event: 'submitted', eventKey: `submitted:${complaint._id}`, complaint: plain(complaint) });
  res.status(201).json({ success: true, data: { complaint: plain(complaint) } });
}
export async function update(req, res) {
  const complaint = await Complaint.findById(req.params.id);
  if (!complaint) throw new AppError('Complaint was not found.', 404, 'NOT_FOUND');
  if (!canViewComplaint(req.user.role, req.user._id, complaint.submittedBy)) throw new AppError('You do not have access to this complaint.', 403, 'FORBIDDEN');
  if (!canEditComplaint(req.user.role, req.user._id, complaint.submittedBy, complaint.status)) throw new AppError('This complaint can no longer be edited.', 403, 'FORBIDDEN');
  const fields = validateComplaintFields(req.body, { partial: true });
  if (fields.category !== undefined && fields.category !== complaint.category) {
    if (complaint.assignedTo) {
      throw new AppError('This complaint is assigned. Reassign it through the controlled workflow before changing its category.', 409, 'ASSIGNMENT_REQUIRES_REASSIGNMENT');
    }
    const versionMatch = Number.isInteger(complaint.__v) ? { __v: complaint.__v } : { __v: { $exists: false } };
    const updated = await Complaint.findOneAndUpdate(
      {
        _id: complaint._id,
        submittedBy: req.user._id,
        status: complaint.status,
        category: complaint.category,
        assignedTo: null,
        ...versionMatch,
      },
      { $set: fields, $inc: { __v: 1 } },
      { new: true, runValidators: true },
    );
    if (!updated) throw new AppError('The complaint changed while you were editing it. Reload and try again.', 409, 'STALE_COMPLAINT');
    return res.json({ success: true, data: { complaint: plain(updated) } });
  }
  for (const [key, value] of Object.entries(fields)) complaint[key] = value;
  await complaint.save();
  res.json({ success: true, data: { complaint: plain(complaint) } });
}

export async function updateStatus(req, res) {
  if (!canUpdateComplaintStatus(req.user?.role)) throw new AppError('Only staff or administrators can update complaint status.', 403, 'FORBIDDEN');
  const { status, note } = validateStatusUpdateBody(req.body);
  if (!isComplaintStatus(status)) throw new AppError('Choose a valid status.', 400, 'VALIDATION_ERROR');
  const perform = async (session) => {
    let query = Complaint.findById(req.params.id);
    if (session) query = query.session(session);
    const complaint = await query;
    if (!complaint) throw new AppError('Complaint was not found.', 404, 'NOT_FOUND');
    if (req.user.role === 'staff') {
      const departmentId = await guardStaffComplaintEligibility(req.user._id, complaint.category, session);
      if (!departmentId) throw new AppError('Complaint was not found.', 404, 'NOT_FOUND');
      if (String(complaint.assignedTo || '') !== String(req.user._id)) {
        throw new AppError('Only the currently assigned staff member can update this complaint status.', 403, 'FORBIDDEN');
      }
    } else {
      await assertComplaintAccess(req, complaint);
    }
    if (!canTransitionComplaintStatus(complaint.status, status)) {
      throw new AppError(`A complaint cannot move from ${complaint.status} to ${status}.`, 400, 'INVALID_STATUS_TRANSITION');
    }
    const transitionAction = getComplaintTransitionAction(complaint.status, status);
    if (['resolution-submission', 'student-resolution-response', 'admin-intervention'].includes(transitionAction)) {
      throw new AppError('This lifecycle transition must use its dedicated workflow.', 409, 'LIFECYCLE_ACTION_REQUIRED');
    }
    if (transitionAction === 'resume' && req.user.role !== 'staff') {
      throw new AppError('Only the assigned eligible staff member can resume a reopened complaint.', 403, 'FORBIDDEN');
    }
    if (!canUseOrdinaryStatusEndpoint(req.user.role, complaint.status, status)) {
      throw new AppError('Your account cannot perform this complaint status transition.', 403, 'FORBIDDEN');
    }
    const statusChanged = status !== complaint.status;
    if (!statusChanged) return { complaint, statusChanged };
    const versionMatch = Number.isInteger(complaint.__v) ? { __v: complaint.__v } : { __v: { $exists: false } };
    const filter = {
      _id: complaint._id,
      status: complaint.status,
      category: complaint.category,
      assignedTo: complaint.assignedTo || null,
      ...versionMatch,
    };
    const updateOptions = { new: true, runValidators: true };
    if (session) updateOptions.session = session;
    const updated = await Complaint.findOneAndUpdate(filter, {
      $set: { status },
      $push: { statusHistory: { status, changedBy: req.user._id, note } },
      $inc: { __v: 1 },
    }, updateOptions);
    if (!updated) throw new AppError('The complaint status or assignment changed concurrently. Reload and try again.', 409, 'STALE_STATUS');
    return { complaint: updated, statusChanged };
  };
  const result = req.user.role === 'staff'
    ? await withEligibilityTransaction(perform)
    : await perform(null);
  if (result.statusChanged) {
    const event = status === 'Acknowledged' ? 'acknowledged' : 'status';
    const changedAt = String(result.complaint.statusHistory?.at(-1)?.changedAt || new Date().toISOString());
    await publishComplaintEvent({ event, eventKey: `status:${result.complaint._id}:${changedAt}`, complaint: plain(result.complaint), actorId: req.user._id });
  }
  res.json({ success: true, data: { complaint: plain(result.complaint, { includeAssignmentHistory: true }) } });
}
export async function remove(req, res) {
  const complaint = await Complaint.findById(req.params.id);
  if (!complaint) throw new AppError('Complaint was not found.', 404, 'NOT_FOUND');
  if (!canDeleteComplaint(req.user.role, req.user._id, complaint.submittedBy, complaint.status)) throw new AppError('You cannot delete this complaint.', 403, 'FORBIDDEN');
  await complaint.deleteOne();
  const storedFiles = [
    ...complaint.attachments.map((item) => item.filename),
    ...(complaint.resolutionHistory || []).flatMap((cycle) => (cycle.evidence || []).map((item) => item.filename)),
  ];
  const safeNames = [...new Set(storedFiles.filter((filename) => typeof filename === 'string'
    && filename && !filename.includes('/') && !filename.includes('\\') && path.basename(filename) === filename))];
  await Promise.allSettled(safeNames.map((filename) => unlink(path.resolve(uploadDirectory, filename))));
  res.status(204).end();
}
