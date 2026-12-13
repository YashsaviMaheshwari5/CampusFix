import mongoose from 'mongoose';
import Complaint from '../models/Complaint.js';
import Department from '../models/Department.js';
import User from '../models/User.js';
import { AppError } from '../utils/AppError.js';
import { withEligibilityTransaction } from './eligibilityTransaction.js';
import { guardStaffComplaintEligibility } from './staffComplaintAccess.js';

const safeUserFields = 'name email';

function validateObjectId(id, label) {
  if (!mongoose.isValidObjectId(id)) throw new AppError(`A valid ${label} is required.`, 400, 'INVALID_ID');
}

async function departmentForCategory(category, session) {
  let query = Department.findOne({ active: true, categoryCodes: category }).select('_id');
  if (session) query = query.session(session);
  const department = await query;
  if (!department) throw new AppError('No active department is mapped to this complaint category.', 409, 'NO_ACTIVE_DEPARTMENT');
  return department;
}

async function complaintForAssignment(complaintId) {
  validateObjectId(complaintId, 'complaint ID');
  const complaint = await Complaint.findById(complaintId).select('category assignedTo __v');
  if (!complaint) throw new AppError('Complaint was not found.', 404, 'NOT_FOUND');
  return complaint;
}

export async function getEligibleStaffForComplaint(complaintId) {
  const complaint = await complaintForAssignment(complaintId);
  const department = await departmentForCategory(complaint.category);
  const users = await User.find({
    role: 'staff',
    active: true,
    departmentMemberships: { $elemMatch: { department: department._id, active: true } },
  }).select(`_id ${safeUserFields}`).sort({ name: 1 }).lean();

  return users.map(({ _id, name, email }) => ({ id: String(_id), name, email }));
}

export async function assignComplaint({ complaintId, staffId, adminId, now = new Date() }) {
  validateObjectId(complaintId, 'complaint ID');
  validateObjectId(staffId, 'staff ID');
  validateObjectId(adminId, 'administrator ID');

  return withEligibilityTransaction(async (session) => {
    const complaint = await Complaint.findById(complaintId).select('category assignedTo __v').session(session);
    if (!complaint) throw new AppError('Complaint was not found.', 404, 'NOT_FOUND');
    await departmentForCategory(complaint.category, session);
    const departmentId = await guardStaffComplaintEligibility(staffId, complaint.category, session);
    if (!departmentId) throw new AppError('Choose an active staff member with an active membership in this complaint department.', 409, 'INELIGIBLE_ASSIGNEE');
    const previousAssignee = complaint.assignedTo || null;
    if (previousAssignee && String(previousAssignee) === String(staffId)) {
      throw new AppError('This complaint is already assigned to that staff member.', 409, 'ALREADY_ASSIGNED');
    }

    const versionMatch = Number.isInteger(complaint.__v)
      ? { __v: complaint.__v }
      : { __v: { $exists: false } };
    const updated = await Complaint.findOneAndUpdate(
      { _id: complaint._id, category: complaint.category, assignedTo: previousAssignee, ...versionMatch },
      {
        $set: { assignedTo: staffId },
        $push: { assignmentHistory: { previousAssignee, newAssignee: staffId, assignedBy: adminId, assignedAt: now } },
        $inc: { __v: 1 },
      },
      { new: true, runValidators: true, session },
    )
      .populate('assignedTo', safeUserFields)
      .populate('assignmentHistory.previousAssignee', safeUserFields)
      .populate('assignmentHistory.newAssignee', safeUserFields)
      .populate('assignmentHistory.assignedBy', 'name email role');

    if (!updated) throw new AppError('The complaint assignment changed concurrently. Reload it and try again.', 409, 'STALE_ASSIGNMENT');
    return updated;
  });
}
