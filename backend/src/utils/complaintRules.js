export const complaintStatuses = ['Submitted', 'Acknowledged', 'In Progress', 'Resolved', 'Rejected'];

// Complaint authorization policy:
// - Students create complaints and can read/edit/delete only their own, while the
//   existing early-status edit/delete rules allow it.
// - Staff can read all complaints under the current approved policy and change
//   status only through the dedicated staff status endpoint. They cannot create
//   complaints or edit student-authored content through the generic endpoint.
// - Admins can read all complaints, use the dedicated status endpoint, and retain
//   the existing explicit ability to delete any complaint. They cannot create a
//   student complaint or use the generic endpoint to rewrite complaint content.
// - Frontend role selection is never an authorization input; callers pass the
//   role loaded from the persisted user record by requireAuth.

const statusTransitions = {
  Submitted: ['Acknowledged', 'Rejected'],
  Acknowledged: ['In Progress', 'Rejected'],
  'In Progress': ['Resolved', 'Rejected'],
  Resolved: [],
  Rejected: [],
};

export function isComplaintStatus(value) { return complaintStatuses.includes(value); }
export function canTransitionComplaintStatus(from, to) { return from === to || Boolean(statusTransitions[from]?.includes(to)); }
export function canCreateComplaint(role) { return role === 'student'; }
export function canViewComplaint(role, userId, ownerId) {
  if (role === 'student') return String(userId) === String(ownerId);
  return ['staff', 'admin'].includes(role);
}
export function canEditComplaint(role, userId, ownerId, status) {
  return role === 'student' && String(userId) === String(ownerId) && ['Submitted', 'Acknowledged'].includes(status);
}
export function canDeleteComplaint(role, userId, ownerId, status) {
  return role === 'admin' || (role === 'student' && String(userId) === String(ownerId) && ['Submitted', 'Acknowledged'].includes(status));
}
export function canUpdateComplaintStatus(role) { return ['staff', 'admin'].includes(role); }
