// REST API consumption: helper methods complaint resource ko GET/POST/PATCH/DELETE se access karte hain.
// Promise chaining/async-await multiple network steps ko sequence me chalate hain; catch refresh failure sambhalta hai.
import { apiDownload, apiRequest } from './api.js';
export const complaintService = {
  list: (params = {}, signal) => { const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value)); return apiRequest(`/complaints${query.size ? `?${query}` : ''}`, { signal }); },
  get: (id, signal) => apiRequest(`/complaints/${id}`, { signal }),
  create: (formData) => apiRequest('/complaints', { method: 'POST', body: formData }),
  update: (id, changes) => apiRequest(`/complaints/${id}`, { method: 'PATCH', body: changes }),
  updateStatus: (id, changes) => apiRequest(`/staff/complaints/${id}/status`, { method: 'PATCH', body: changes }),
  submitResolution: (id, { summary, evidence = [] }) => {
    const body = new FormData();
    body.set('summary', summary);
    for (const file of evidence) body.append('evidence', file, file.name);
    return apiRequest(`/staff/complaints/${id}/resolutions`, { method: 'POST', body });
  },
  respondToResolution: (id, { resolutionId, decision, reworkNote }) => apiRequest(`/complaints/${id}/resolution-response`, {
    method: 'POST', body: { resolutionId, decision, ...(reworkNote === undefined ? {} : { reworkNote }) },
  }),
  intervene: (id, { action, reason }) => apiRequest(`/admin/complaints/${id}/interventions`, { method: 'POST', body: { action, reason } }),
  adminResolve: (id, { summary }) => apiRequest(`/admin/complaints/${id}/resolve`, { method: 'POST', body: { summary } }),
  downloadResolutionEvidence: (complaintId, resolutionId, evidenceId) => apiDownload(
    `/complaints/${complaintId}/resolutions/${resolutionId}/evidence/${evidenceId}`,
  ),
  eligibleStaff: (id, signal) => apiRequest(`/admin/complaints/${id}/eligible-staff`, { signal }),
  assign: (id, staffId) => apiRequest(`/admin/complaints/${id}/assignment`, { method: 'PATCH', body: { staffId } }),
  remove: (id) => apiRequest(`/complaints/${id}`, { method: 'DELETE' }),
  stats: (signal) => apiRequest('/dashboard/stats', { signal }),
  messages: (id, page = 1, limit = 30, signal) => apiRequest(`/complaints/${id}/messages?page=${page}&limit=${limit}`, { signal }),
  sendMessage: (id, body) => apiRequest(`/complaints/${id}/messages`, { method: 'POST', body: { body } }),
};

export async function updateStatusAndRefresh(id, changes) {
  const { complaint: savedComplaint } = await complaintService.updateStatus(id, changes);
  try {
    const { complaint } = await complaintService.get(id);
    return { complaint, refreshed: true, refreshError: null };
  } catch (refreshError) {
    return { complaint: savedComplaint, refreshed: false, refreshError };
  }
}
