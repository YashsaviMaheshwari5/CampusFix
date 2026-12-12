import Notification from '../models/Notification.js';
import User from '../models/User.js';
import { canStaffAccessComplaintCategory } from './staffComplaintAccess.js';

export const notificationsEnabled = (preferences) => preferences?.notifications !== false;

async function eligibleRecipients(ids, { exclude = [], complaint, includeAdmins = false, UserModel = User, staffCanAccess = canStaffAccessComplaintCategory } = {}) {
  const excluded = new Set(exclude.map(String));
  const normalized = [...new Set(ids.filter(Boolean).map(String))].filter((id) => !excluded.has(id));
  const users = normalized.length ? await UserModel.find({ _id: { $in: normalized }, active: true }).select('preferences role active').lean() : [];
  let recipients = users.filter((user) => notificationsEnabled(user.preferences));
  if (complaint) {
    const staff = [];
    for (const user of recipients) {
      if (user.role === 'staff' && await staffCanAccess(user._id, complaint.category)) staff.push(user);
      else if (user.role !== 'staff') staff.push(user);
    }
    recipients = staff;
  }
  if (includeAdmins) {
    const admins = await UserModel.find({ role: 'admin', active: true, 'preferences.notifications': { $ne: false } }).select('_id').lean();
    recipients.push(...admins.filter((user) => !excluded.has(String(user._id))));
  }
  return [...new Map(recipients.map((user) => [String(user._id), user])).values()];
}

/** Idempotent, persistent event delivery. Unique (user,eventKey) protects retries and duplicate emitters. */
export function createComplaintNotificationPublisher({ NotificationModel = Notification, UserModel = User, staffCanAccess = canStaffAccessComplaintCategory } = {}) {
  return async function publishComplaintEvent({ eventKey, event, complaint, actorId = null, staffId = null, formerStaffId = null }) {
  if (!complaint?._id || !eventKey || !event) return { upserted: 0 };
  // Unit controllers can be exercised without MongoDB; real complaint writes already require a ready connection.
  if (NotificationModel === Notification && NotificationModel.db?.readyState !== 1) return { upserted: 0, skipped: true };
  const titleText = String(complaint.title || 'Complaint').slice(0, 120);
  const student = complaint.submittedBy?._id || complaint.submittedBy;
  const assignee = staffId || complaint.assignedTo?._id || complaint.assignedTo;
  let recipientIds = [];
  let title = '';
  let message = '';
  let type = 'complaint';
  let includeAdmins = false;

  switch (event) {
    case 'submitted':
      recipientIds = [student]; title = 'New complaint submitted'; message = `“${titleText}” was submitted and is awaiting review.`; includeAdmins = true; break;
    case 'acknowledged':
      recipientIds = [student, assignee]; title = 'Complaint acknowledged'; message = `“${titleText}” has been acknowledged.`; break;
    case 'assigned':
    case 'reassigned':
      recipientIds = [student, assignee, formerStaffId]; title = 'Complaint assignment updated'; message = `The assignment for “${titleText}” has been updated.`; type = 'assignment'; break;
    case 'status':
      recipientIds = [student, assignee]; title = 'Complaint status updated'; message = `“${titleText}” is now ${String(complaint.status || '').slice(0, 40)}.`;
      if (complaint.status === 'Reopened') { type = 'operations'; includeAdmins = true; }
      break;
    case 'resolution_submitted':
      recipientIds = [student]; title = 'Resolution ready for review'; message = `A resolution was submitted for “${titleText}”.`; type = 'resolution'; break;
    case 'resolution_confirmed':
      recipientIds = [assignee]; title = 'Resolution confirmed'; message = `The resolution for “${titleText}” was confirmed by the student.`; type = 'resolution'; break;
    case 'rework_requested':
      recipientIds = [assignee]; title = 'More work requested'; message = `The student requested more work on “${titleText}”.`; type = 'resolution'; includeAdmins = true; break;
    case 'intervention':
      recipientIds = [student, assignee]; title = 'Administrator reopened a complaint'; message = `An administrator reopened “${titleText}”.`; type = 'operations'; includeAdmins = true; break;
    case 'message':
      recipientIds = [student, assignee]; title = 'New complaint message'; message = `There is a new message in “${titleText}”.`; type = 'message'; break;
    default:
      return { upserted: 0 };
  }
  try {
    const recipients = await eligibleRecipients(recipientIds, { exclude: [actorId], complaint, includeAdmins, UserModel, staffCanAccess });
    let upserted = 0;
    for (const user of recipients) {
      const isCurrentAssignee = String(user._id) === String(assignee);
      const isFormerAssignee = formerStaffId && String(user._id) === String(formerStaffId);
      const recipientTitle = event === 'assigned' && user.role === 'staff' && isCurrentAssignee
        ? 'Complaint assigned to you'
        : event === 'reassigned' && user.role === 'staff' && isFormerAssignee ? 'Complaint reassigned' : title;
      const recipientMessage = event === 'assigned' && user.role === 'staff' && isCurrentAssignee
        ? `“${titleText}” was assigned to you.`
        : event === 'reassigned' && user.role === 'staff' && isFormerAssignee
          ? `“${titleText}” was reassigned to another staff member.`
          : event === 'reassigned' && user.role === 'staff' && isCurrentAssignee
            ? `“${titleText}” was reassigned to you.` : message;
      const result = await NotificationModel.updateOne(
        { user: user._id, eventKey },
        { $setOnInsert: { user: user._id, complaint: complaint._id, eventKey, type, title: recipientTitle, message: recipientMessage } },
        { upsert: true },
      );
      if (result.upsertedCount) upserted += 1;
    }
    return { upserted };
  } catch (error) {
    // The complaint action has already committed; avoid turning it into a misleading failure.
    console.error('Could not persist complaint notifications:', error.message);
    return { upserted: 0, failed: true };
  }
};
}

export const publishComplaintEvent = createComplaintNotificationPublisher();
