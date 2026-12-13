import { AppError } from '../utils/AppError.js';

export async function authorizeComplaintMessage({ role, userId, complaint, action = 'read', staffCanAccess = async () => false }) {
  if (role === 'admin') return true;
  if (role === 'student') {
    if (String(complaint.submittedBy?._id || complaint.submittedBy) !== String(userId)) {
      throw new AppError('Complaint was not found.', 404, 'NOT_FOUND');
    }
    return true;
  }
  if (role === 'staff') {
    if (!await staffCanAccess(userId, complaint.category)) throw new AppError('Complaint was not found.', 404, 'NOT_FOUND');
    if (action === 'send' && String(complaint.assignedTo?._id || complaint.assignedTo || '') !== String(userId)) {
      throw new AppError('Only the assigned staff member can reply to this complaint.', 403, 'FORBIDDEN');
    }
    return true;
  }
  throw new AppError('You do not have access to this conversation.', 403, 'FORBIDDEN');
}
