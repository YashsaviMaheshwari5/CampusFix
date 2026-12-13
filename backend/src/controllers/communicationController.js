import mongoose from 'mongoose';
import Complaint from '../models/Complaint.js';
import ComplaintMessage from '../models/ComplaintMessage.js';
import { canStaffAccessComplaintCategory } from '../services/staffComplaintAccess.js';
import { authorizeComplaintMessage } from '../services/messageAccess.js';
import { publishComplaintEvent } from '../services/notificationService.js';
import { AppError } from '../utils/AppError.js';
import { parseNotificationPage, validateMessageBody } from '../utils/notificationRules.js';

async function accessibleComplaint(req) {
  if (!mongoose.isValidObjectId(req.params.id)) throw new AppError('The requested complaint ID is invalid.', 400, 'INVALID_ID');
  const complaint = await Complaint.findById(req.params.id).select('_id title submittedBy assignedTo category');
  if (!complaint) throw new AppError('Complaint was not found.', 404, 'NOT_FOUND');
  await authorizeComplaintMessage({ role: req.user.role, userId: req.user._id, complaint, staffCanAccess: canStaffAccessComplaintCategory });
  return complaint;
}

export async function listMessages(req, res) {
  const complaint = await accessibleComplaint(req);
  const { page, limit } = parseNotificationPage(req.query);
  const filter = { complaint: complaint._id };
  const [items, total] = await Promise.all([
    ComplaintMessage.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).populate('sender', 'name role').lean(),
    ComplaintMessage.countDocuments(filter),
  ]);
  res.json({ success: true, data: { messages: items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } } });
}

export async function createMessage(req, res) {
  const body = validateMessageBody(req.body);
  const complaint = await accessibleComplaint(req);
  await authorizeComplaintMessage({ role: req.user.role, userId: req.user._id, complaint, action: 'send', staffCanAccess: canStaffAccessComplaintCategory });
  const item = await ComplaintMessage.create({ complaint: complaint._id, sender: req.user._id, body });
  const safeMessage = await ComplaintMessage.findById(item._id).populate('sender', 'name role').lean();
  await publishComplaintEvent({ event: 'message', eventKey: `message:${item._id}`, complaint, actorId: req.user._id });
  res.status(201).json({ success: true, data: { message: safeMessage } });
}
