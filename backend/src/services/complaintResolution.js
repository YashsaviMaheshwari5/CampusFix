import mongoose from 'mongoose';
import Complaint from '../models/Complaint.js';
import { AppError } from '../utils/AppError.js';
import { withEligibilityTransaction } from './eligibilityTransaction.js';
import { guardStaffComplaintEligibility } from './staffComplaintAccess.js';
import { validateResolutionIds } from '../utils/resolutionRequestRules.js';
import { canTransitionComplaintStatus, getComplaintTransitionAction } from '../utils/complaintRules.js';

function versionMatch(complaint) {
  return Number.isInteger(complaint.__v) ? { __v: complaint.__v } : { __v: { $exists: false } };
}

export async function submitComplaintResolution({ complaintId, staffId, summary, evidence = [], now = new Date() }) {
  validateResolutionIds({ complaintId, userId: staffId });

  return withEligibilityTransaction(async (session) => {
    const complaint = await Complaint.findById(complaintId)
      .select('_id status category assignedTo __v')
      .session(session);
    if (!complaint) throw new AppError('Complaint was not found.', 404, 'NOT_FOUND');

    const departmentId = await guardStaffComplaintEligibility(staffId, complaint.category, session);
    if (!departmentId) throw new AppError('Complaint was not found.', 404, 'NOT_FOUND');
    if (String(complaint.assignedTo || '') !== String(staffId)) {
      throw new AppError('Only the currently assigned eligible staff member can submit a resolution.', 403, 'FORBIDDEN');
    }
    if (complaint.status !== 'In Progress') {
      throw new AppError('A resolution can only be submitted while the complaint is In Progress.', 409, 'INVALID_RESOLUTION_STATE');
    }

    const cycle = {
      _id: new mongoose.Types.ObjectId(),
      summary,
      submittedBy: staffId,
      submittedAt: now,
      evidence: evidence.map((item) => ({ ...item, _id: item._id || new mongoose.Types.ObjectId() })),
      decision: 'pending',
      respondedBy: null,
      respondedAt: null,
      reworkNote: '',
    };
    const updated = await Complaint.findOneAndUpdate(
      {
        _id: complaint._id,
        status: 'In Progress',
        category: complaint.category,
        assignedTo: staffId,
        ...versionMatch(complaint),
      },
      {
        $set: { status: 'Resolved' },
        $push: {
          resolutionHistory: cycle,
          statusHistory: { status: 'Resolved', changedBy: staffId, note: 'Staff submitted a resolution for student review.', changedAt: now },
        },
        $inc: { __v: 1 },
      },
      { new: true, runValidators: true, session },
    );
    if (!updated) throw new AppError('The complaint changed before the resolution could be submitted. Reload and try again.', 409, 'STALE_RESOLUTION');
    return updated;
  });
}

export async function createAdminIntervention({ complaintId, adminId, action, reason, now = new Date() }) {
  validateResolutionIds({ complaintId, userId: adminId });
  const complaint = await Complaint.findById(complaintId).select('_id status __v');
  if (!complaint) throw new AppError('Complaint was not found.', 404, 'NOT_FOUND');

  if (action === 'close') {
    throw new AppError('Administrative close overrides are not enabled; the complaint owner must confirm a pending resolution.', 409, 'ADMIN_CLOSE_NOT_SUPPORTED');
  }
  if (action !== 'reopen' || !['Closed', 'Rejected'].includes(complaint.status)
    || !canTransitionComplaintStatus(complaint.status, 'Reopened')
    || getComplaintTransitionAction(complaint.status, 'Reopened') !== 'admin-intervention') {
    throw new AppError('Administrators may reopen only Closed or Rejected complaints.', 409, 'INVALID_INTERVENTION_STATE');
  }

  const at = now;
  const updated = await Complaint.findOneAndUpdate(
    { _id: complaint._id, status: complaint.status, ...versionMatch(complaint) },
    {
      $set: { status: 'Reopened' },
      $push: {
        interventionHistory: { _id: new mongoose.Types.ObjectId(), action, reason, actor: adminId, at, previousStatus: complaint.status, resultingStatus: 'Reopened' },
        statusHistory: { status: 'Reopened', changedBy: adminId, note: 'An administrator reopened this complaint.', changedAt: at },
      },
      $inc: { __v: 1 },
    },
    { new: true, runValidators: true },
  );
  if (!updated) throw new AppError('The complaint changed before the intervention could be saved. Reload and try again.', 409, 'STALE_INTERVENTION');
  return updated;
}

export async function respondToComplaintResolution({ complaintId, studentId, resolutionId, decision, reworkNote, now = new Date() }) {
  validateResolutionIds({ complaintId, userId: studentId, resolutionId });
  const cycleId = new mongoose.Types.ObjectId(resolutionId);
  const complaint = await Complaint.findById(complaintId).select('submittedBy status resolutionHistory __v');
  if (!complaint) throw new AppError('Complaint was not found.', 404, 'NOT_FOUND');
  if (String(complaint.submittedBy) !== String(studentId)) {
    throw new AppError('You do not have access to this complaint.', 403, 'FORBIDDEN');
  }
  if (complaint.status !== 'Resolved') {
    throw new AppError('A resolution response is only available while the complaint is Resolved.', 409, 'INVALID_RESOLUTION_STATE');
  }
  const cycle = complaint.resolutionHistory.find((entry) => String(entry._id) === String(cycleId));
  if (!cycle) throw new AppError('The requested resolution was not found.', 404, 'NOT_FOUND');
  if (cycle.decision !== 'pending') {
    throw new AppError('This resolution has already received a response.', 409, 'RESOLUTION_ALREADY_DECIDED');
  }

  const status = decision === 'confirm' ? 'Closed' : 'Reopened';
  const decisionValue = decision === 'confirm' ? 'confirmed' : 'rework_requested';
  const statusNote = decision === 'confirm'
    ? 'Student confirmed the resolution.'
    : 'Student requested additional work.';
  const updated = await Complaint.findOneAndUpdate(
    {
      _id: complaint._id,
      submittedBy: studentId,
      status: 'Resolved',
      ...versionMatch(complaint),
      resolutionHistory: { $elemMatch: { _id: cycleId, decision: 'pending' } },
    },
    {
      $set: {
        status,
        'resolutionHistory.$.decision': decisionValue,
        'resolutionHistory.$.respondedBy': studentId,
        'resolutionHistory.$.respondedAt': now,
        'resolutionHistory.$.reworkNote': decision === 'request_rework' ? reworkNote : '',
      },
      $push: { statusHistory: { status, changedBy: studentId, note: statusNote, changedAt: now } },
      $inc: { __v: 1 },
    },
    { new: true, runValidators: true },
  );
  if (!updated) throw new AppError('The resolution changed before your response was saved. Reload and try again.', 409, 'STALE_RESOLUTION_RESPONSE');
  return updated;
}

export async function adminResolveComplaint({ complaintId, adminId, summary, now = new Date() }) {
  validateResolutionIds({ complaintId, userId: adminId });
  const complaint = await Complaint.findById(complaintId).select('_id status __v');
  if (!complaint) throw new AppError('Complaint was not found.', 404, 'NOT_FOUND');
  if (!['Submitted', 'Acknowledged', 'In Progress', 'Reopened'].includes(complaint.status)) {
    throw new AppError('Only active complaints can be marked as Resolved.', 409, 'INVALID_RESOLUTION_STATE');
  }

  const cycle = {
    _id: new mongoose.Types.ObjectId(),
    summary,
    submittedBy: adminId,
    submittedAt: now,
    evidence: [],
    decision: 'pending',
    respondedBy: null,
    respondedAt: null,
    reworkNote: '',
  };
  const updated = await Complaint.findOneAndUpdate(
    { _id: complaint._id, status: complaint.status, ...versionMatch(complaint) },
    {
      $set: { status: 'Resolved' },
      $push: {
        resolutionHistory: cycle,
        statusHistory: { status: 'Resolved', changedBy: adminId, note: summary, changedAt: now },
      },
      $inc: { __v: 1 },
    },
    { new: true, runValidators: true },
  );
  if (!updated) throw new AppError('The complaint changed before it could be marked as Resolved. Reload and try again.', 409, 'STALE_RESOLUTION');
  return updated;
}
