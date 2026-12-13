export const complaintStatuses = ['Submitted', 'Acknowledged', 'In Progress', 'Resolved', 'Closed', 'Reopened', 'Rejected'];

// Complaint authorization policy:
// - Students create complaints and can read/edit/delete only their own, while the
//   existing early-status edit/delete rules allow it.
// - Staff can read only complaints in their active department/category scope.
//   Only the currently assigned eligible staff member can use the dedicated
//   ordinary status endpoint. They cannot create complaints or edit
//   student-authored content through the generic endpoint.
// - Admins can read all complaints, use the dedicated status endpoint, and retain
//   the existing explicit ability to delete any complaint. They cannot create a
//   student complaint or use the generic endpoint to rewrite complaint content.
// - Frontend role selection is never an authorization input; callers pass the
//   role loaded from the persisted user record by requireAuth.

// Each transition is tagged with the workflow that owns it. Specialized
// lifecycle transitions must not be reachable through the ordinary status API.
const transitionActions = {
  Submitted: { Acknowledged: 'status', 'In Progress': 'status', Rejected: 'status' },
  Acknowledged: { 'In Progress': 'status', Rejected: 'status' },
  'In Progress': { Resolved: 'resolution-submission', Rejected: 'status' },
  Resolved: { Closed: 'student-resolution-response', Reopened: 'student-resolution-response' },
  Closed: { Reopened: 'admin-intervention' },
  Reopened: { 'In Progress': 'resume' },
  Rejected: { Reopened: 'admin-intervention' },
};

export function isComplaintStatus(value) { return complaintStatuses.includes(value); }
export function getComplaintTransitionAction(from, to) {
  return from === to ? 'no-op' : transitionActions[from]?.[to] || null;
}
export function canTransitionComplaintStatus(from, to) {
  return getComplaintTransitionAction(from, to) !== null;
}
export function canUseOrdinaryStatusEndpoint(role, from, to) {
  const action = getComplaintTransitionAction(from, to);
  if (action === 'no-op' || action === 'status') return canUpdateComplaintStatus(role);
  return action === 'resume' && role === 'staff';
}
export function canPerformLifecycleTransition(role, from, to, action) {
  if (getComplaintTransitionAction(from, to) !== action) return false;
  const allowedRoles = {
    'resolution-submission': ['staff'],
    'student-resolution-response': ['student'],
    resume: ['staff'],
    'admin-intervention': ['admin'],
    status: ['staff', 'admin'],
    'no-op': ['staff', 'admin'],
  };
  return allowedRoles[action]?.includes(role) === true;
}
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
