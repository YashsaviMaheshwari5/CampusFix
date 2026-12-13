import { apiDownload, apiRequest } from './api.js';

function queryString(filters) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || value === null || value === '') continue;
    params.set(key, String(value));
  }
  return params.toString();
}

export const adminAnalyticsService = {
  overview: (filters, signal) => apiRequest(`/admin/analytics/overview?${queryString(filters)}`, { signal }),
  downloadCsv: (filters) => apiDownload(`/admin/reports/complaints.csv?${queryString(filters)}`),
  downloadPdf: (filters) => apiDownload(`/admin/reports/analytics.pdf?${queryString(filters)}`),
};

export function saveReportBlob(blob, filename) {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
