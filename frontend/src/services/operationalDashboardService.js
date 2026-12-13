import { apiRequest } from './api.js';

function query(filters = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  return params.toString();
}

export const operationalDashboardService = {
  staff: (signal) => apiRequest('/staff/dashboard/operations', { signal }),
  admin: (filters, signal) => apiRequest(`/admin/workload?${query(filters)}`, { signal }),
};
