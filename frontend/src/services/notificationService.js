import { apiRequest } from './api.js';

export const notificationService = {
  list: (page = 1, limit = 20, signal) => apiRequest(`/notifications?page=${page}&limit=${limit}`, { signal }),
  unreadCount: (signal) => apiRequest('/notifications/unread-count', { signal }),
  read: (id) => apiRequest(`/notifications/${id}/read`, { method: 'PATCH' }),
  readAll: () => apiRequest('/notifications/read-all', { method: 'PATCH' }),
  dismiss: (id) => apiRequest(`/notifications/${id}`, { method: 'DELETE' }),
};
