import path from 'node:path';
import Complaint from '../models/Complaint.js';
import { AppError } from '../utils/AppError.js';
import { publishComplaintEvent } from '../services/notificationService.js';
import { adminResolveComplaint, createAdminIntervention, respondToComplaintResolution, submitComplaintResolution } from '../services/complaintResolution.js';
import { validateResolutionResponseBody, validateResolutionSubmissionBody } from '../utils/resolutionRequestRules.js';
import { validateInterventionBody } from '../utils/interventionRequestRules.js';
import { canViewComplaint } from '../utils/complaintRules.js';
import { canStaffAccessComplaintCategory } from '../services/staffComplaintAccess.js';
import { removeUploadedFiles } from '../middleware/upload.js';
import { uploadDirectory } from '../utils/uploadDirectory.js';

const safeComplaint = (complaint) => {
  const result = complaint.toObject({ versionKey: false });
  for (const cycle of result.resolutionHistory || []) {
    cycle.evidence = (cycle.evidence || []).map(({ filename: _filename, ...safeMetadata }) => safeMetadata);
  }
  return result;
};

function safeDisplayName(originalName) {
  const leaf = String(originalName || '').replaceAll('\\', '/').split('/').pop()
    .replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 255);
  return leaf || 'evidence';
}

export async function authorizeResolutionSubmitter(req, _res, next) {
  try {
    if (req.user?.role !== 'staff') throw new AppError('Only staff can submit complaint resolutions.', 403, 'FORBIDDEN');
    const complaint = await Complaint.findById(req.params.id).select('status category assignedTo');
    if (!complaint) throw new AppError('Complaint was not found.', 404, 'NOT_FOUND');
    if (!await canStaffAccessComplaintCategory(req.user._id, complaint.category)) {
      throw new AppError('Complaint was not found.', 404, 'NOT_FOUND');
    }
    if (String(complaint.assignedTo || '') !== String(req.user._id)) {
      throw new AppError('Only the currently assigned eligible staff member can submit a resolution.', 403, 'FORBIDDEN');
    }
    if (complaint.status !== 'In Progress') {
      throw new AppError('A resolution can only be submitted while the complaint is In Progress.', 409, 'INVALID_RESOLUTION_STATE');
    }
    next();
  } catch (error) {
    next(error);
  }
}

export async function submitResolution(req, res) {
  if (req.user?.role !== 'staff') throw new AppError('Only staff can submit complaint resolutions.', 403, 'FORBIDDEN');
  let complaint;
  try {
    const { summary } = validateResolutionSubmissionBody(req.body);
    const evidence = (req.files || []).map((file) => ({
      filename: file.filename,
      originalName: safeDisplayName(file.originalname),
      mimeType: file.mimetype,
      size: file.size,
      uploadedAt: new Date(),
    }));
    complaint = await submitComplaintResolution({ complaintId: req.params.id, staffId: req.user._id, summary, evidence });
  } catch (error) {
    await removeUploadedFiles(req.files);
    throw error;
  }
  const result = safeComplaint(complaint);
  delete result.assignmentHistory;
  delete result.interventionHistory;
  await publishComplaintEvent({ event: 'resolution_submitted', eventKey: `resolution:${result._id}:${result.resolutionHistory?.at(-1)?._id}`, complaint: result, actorId: req.user._id });
  res.status(200).json({ success: true, data: { complaint: result } });
}

export async function resolutionResponse(req, res) {
  if (req.user?.role !== 'student') throw new AppError('Only the complaint owner can respond to a resolution.', 403, 'FORBIDDEN');
  const body = validateResolutionResponseBody(req.body);
  const complaint = await respondToComplaintResolution({
    complaintId: req.params.id,
    studentId: req.user._id,
    ...body,
  });
  const result = safeComplaint(complaint);
  delete result.assignmentHistory;
  delete result.interventionHistory;
  const event = body.decision === 'confirm' ? 'resolution_confirmed' : 'rework_requested';
  await publishComplaintEvent({ event, eventKey: `resolution-response:${result._id}:${body.resolutionId}`, complaint: result, actorId: req.user._id });
  res.json({ success: true, data: { complaint: result } });
}

export async function getResolutionEvidence(req, res, next) {
  const complaint = await Complaint.findById(req.params.id).select('submittedBy category resolutionHistory');
  if (!complaint) throw new AppError('Complaint was not found.', 404, 'NOT_FOUND');
  if (req.user.role === 'staff') {
    if (!await canStaffAccessComplaintCategory(req.user._id, complaint.category)) {
      throw new AppError('Complaint was not found.', 404, 'NOT_FOUND');
    }
  } else if (!canViewComplaint(req.user.role, req.user._id, complaint.submittedBy)) {
    throw new AppError('You do not have access to this evidence.', 403, 'FORBIDDEN');
  }

  const cycle = complaint.resolutionHistory.find((entry) => String(entry._id) === req.params.resolutionId);
  const evidence = cycle?.evidence.find((item) => String(item._id) === req.params.evidenceId);
  if (!evidence || typeof evidence.filename !== 'string'
    || evidence.filename.includes('/') || evidence.filename.includes('\\')
    || path.basename(evidence.filename) !== evidence.filename) {
    throw new AppError('Resolution evidence was not found.', 404, 'NOT_FOUND');
  }
  const filePath = path.resolve(uploadDirectory, evidence.filename);
  if (path.dirname(filePath) !== path.resolve(uploadDirectory)) throw new AppError('Resolution evidence was not found.', 404, 'NOT_FOUND');
  res.type(evidence.mimeType);
  res.sendFile(filePath, (error) => {
    if (error) next(error.code === 'ENOENT' ? new AppError('Resolution evidence is no longer available.', 404, 'NOT_FOUND') : error);
  });
}

export async function intervene(req, res) {
  if (req.user?.role !== 'admin') throw new AppError('Only administrators can intervene in complaint lifecycle.', 403, 'FORBIDDEN');
  const { action, reason } = validateInterventionBody(req.body);
  const complaint = await createAdminIntervention({ complaintId: req.params.id, adminId: req.user._id, action, reason });
  const result = safeComplaint(complaint);
  await publishComplaintEvent({ event: 'intervention', eventKey: `intervention:${result._id}:${result.interventionHistory?.at(-1)?._id}`, complaint: result, actorId: req.user._id });
  res.json({ success: true, data: { complaint: result } });
}

export async function adminResolve(req, res) {
  if (req.user?.role !== 'admin') throw new AppError('Only administrators can resolve complaints via this endpoint.', 403, 'FORBIDDEN');
  const { summary } = validateResolutionSubmissionBody(req.body);
  const complaint = await adminResolveComplaint({ complaintId: req.params.id, adminId: req.user._id, summary });
  const result = safeComplaint(complaint);
  await publishComplaintEvent({ event: 'resolution_submitted', eventKey: `resolution:${result._id}:${result.resolutionHistory?.at(-1)?._id}`, complaint: result, actorId: req.user._id });
  res.status(200).json({ success: true, data: { complaint: result } });
}
