export const MAX_RESOLUTION_SUMMARY = 3000;
export const MAX_REWORK_NOTE = 1000;
export const MAX_EVIDENCE_FILES = 3;
export const MAX_EVIDENCE_FILE_SIZE = 5 * 1024 * 1024;

export function canStartResolutionRequest(isSaving) { return !isSaving; }

const allowedImageTypes = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/gif': ['.gif'],
  'image/webp': ['.webp'],
};

export function entityId(value) {
  if (value && typeof value === 'object') return value.id || value._id || '';
  return value || '';
}

export function latestPendingResolution(complaint) {
  return [...(complaint?.resolutionHistory || [])].reverse().find((cycle) => cycle.decision === 'pending') || null;
}

export function isComplaintOwner(complaint, user) {
  return Boolean(user?.role === 'student'
    && String(entityId(complaint?.submittedBy))
    && String(entityId(complaint?.submittedBy)) === String(entityId(user)));
}

export function canRespondToResolution(complaint, user) {
  return isComplaintOwner(complaint, user)
    && complaint?.status === 'Resolved'
    && Boolean(latestPendingResolution(complaint));
}

export function canSubmitResolution(complaint, user) {
  return user?.role === 'staff'
    && complaint?.status === 'In Progress'
    && String(entityId(complaint?.assignedTo)) !== ''
    && String(entityId(complaint?.assignedTo)) === String(entityId(user));
}

export function canAdminIntervene(complaint, user) {
  return user?.role === 'admin' && ['Closed', 'Rejected'].includes(complaint?.status);
}

export function complaintStatusLabel(status, complaint) {
  if (status === 'Resolved' && complaint?.status === 'Resolved' && latestPendingResolution(complaint)) {
    return 'Resolved (Awaiting Student Confirmation)';
  }
  return status || 'Unknown';
}

export function validateResolutionSummary(summary) {
  if (typeof summary !== 'string' || summary.trim().length === 0) return 'Enter a resolution summary.';
  if (summary.trim().length > MAX_RESOLUTION_SUMMARY) return `Summary must be ${MAX_RESOLUTION_SUMMARY} characters or fewer.`;
  return '';
}

export function validateReworkNote(note) {
  const value = typeof note === 'string' ? note.trim() : '';
  if (value.length < 3) return 'Explain what still needs attention (at least 3 characters).';
  if (value.length > MAX_REWORK_NOTE) return `Rework note must be ${MAX_REWORK_NOTE} characters or fewer.`;
  return '';
}

export function validateInterventionReason(reason) {
  const value = typeof reason === 'string' ? reason.trim() : '';
  if (value.length < 3) return 'Enter a meaningful reason (at least 3 characters).';
  if (value.length > MAX_REWORK_NOTE) return `Reason must be ${MAX_REWORK_NOTE} characters or fewer.`;
  return '';
}

export function validateEvidenceFiles(files) {
  if (files.length > MAX_EVIDENCE_FILES) return `Choose no more than ${MAX_EVIDENCE_FILES} evidence images.`;
  for (const file of files) {
    const extension = `.${file.name.split('.').pop()}`.toLowerCase();
    if (!allowedImageTypes[file.type]?.includes(extension)) return 'Evidence must be a matching JPEG, PNG, GIF, or WebP image.';
    if (file.size > MAX_EVIDENCE_FILE_SIZE) return 'Each evidence image must be 5 MiB or smaller.';
  }
  return '';
}

export function resolutionApiError(error, action = 'save this resolution') {
  if (error?.status === 401) return 'Your session has expired. Sign in again.';
  if (error?.status === 403) return 'Your account is not authorized to perform this action.';
  if (error?.status === 404) return 'This complaint or evidence is no longer available to your account.';
  if (error?.status === 409) return error.message || 'The complaint changed. Reload the latest details and try again.';
  if (error?.code === 'NETWORK_ERROR') return error.message;
  return error?.message || `Could not ${action}.`;
}
