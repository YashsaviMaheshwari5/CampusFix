export const complaintStatuses = ['Submitted', 'Acknowledged', 'In Progress', 'Resolved', 'Closed', 'Reopened', 'Rejected'];

export function complaintStatusDisplayLabel(status) {
  return status === 'Resolved' ? 'Resolved (Awaiting Student Confirmation)' : status || 'Unknown';
}

const transitionActions = {
  Submitted: { Acknowledged: 'status', 'In Progress': 'status', Rejected: 'status' },
  Acknowledged: { 'In Progress': 'status', Rejected: 'status' },
  'In Progress': { Resolved: 'resolution-submission', Rejected: 'status' },
  Resolved: { Closed: 'student-resolution-response', Reopened: 'student-resolution-response' },
  Closed: { Reopened: 'admin-intervention' },
  Reopened: { 'In Progress': 'resume' },
  Rejected: { Reopened: 'admin-intervention' },
};

export function getComplaintTransitionAction(from, to) {
  if (from === to && complaintStatuses.includes(from)) return 'no-op';
  return transitionActions[from]?.[to] || null;
}

export function canManageComplaints(role) {
  return role === 'staff' || role === 'admin';
}

export function getAllowedStatusTransitions(status, role = 'staff') {
  return Object.entries(transitionActions[status] || {})
    .filter(([, action]) => (
      (action === 'status' && canManageComplaints(role))
      || (action === 'resume' && role === 'staff')
    ))
    .map(([nextStatus]) => nextStatus);
}
