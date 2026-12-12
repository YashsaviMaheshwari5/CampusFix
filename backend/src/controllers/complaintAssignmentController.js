
import { assignComplaint, getEligibleStaffForComplaint } from '../services/complaintAssignment.js';
import { validateAssignmentBody } from '../utils/assignmentRequestRules.js';
import { publishComplaintEvent } from '../services/notificationService.js';

const safeAssignmentUser = (user) => {
  if (!user) return null;
  const id = user._id || user.id || user;
  return {
    id: String(id),
    ...(user.name ? { name: user.name } : {}),
    ...(user.email ? { email: user.email } : {}),
    ...(user.role ? { role: user.role } : {}),
  };
};

function safeAssignmentHistory(entries = []) {
  return entries.map((entry) => ({
    previousAssignee: safeAssignmentUser(entry.previousAssignee),
    newAssignee: safeAssignmentUser(entry.newAssignee),
    assignedBy: safeAssignmentUser(entry.assignedBy),
    assignedAt: entry.assignedAt,
  }));
}

export async function eligibleStaff(req, res) {
  const staff = await getEligibleStaffForComplaint(req.params.id);
  res.json({ success: true, data: { staff } });
}

export async function assign(req, res) {
  const { staffId } = validateAssignmentBody(req.body);
  const complaint = await assignComplaint({
    complaintId: req.params.id,
    staffId,
    adminId: req.user._id,
  });

  const previousAssignee = complaint.assignmentHistory.at(-1)?.previousAssignee;

  await publishComplaintEvent({
    event: previousAssignee ? 'reassigned' : 'assigned',
    eventKey: `assignment:${complaint._id}:${complaint.assignmentHistory.at(-1)?.assignedAt?.toISOString?.() || complaint.assignmentHistory.at(-1)?.assignedAt}`,
    complaint,
    actorId: req.user._id,
    formerStaffId: previousAssignee,
  });

  const object = complaint.toObject({ versionKey: false });
  object.assignedTo = safeAssignmentUser(object.assignedTo);
  object.assignmentHistory = safeAssignmentHistory(object.assignmentHistory);

  for (const cycle of object.resolutionHistory || []) {
    cycle.evidence = (cycle.evidence || []).map(
      ({ filename: _filename, ...safeMetadata }) => safeMetadata
    );
  }

  res.json({ success: true, data: { complaint: object } });
}
