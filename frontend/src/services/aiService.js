import { apiRequest } from './api.js';

export const aiService = {
  status: (signal) => apiRequest('/ai/status', { signal }),
  answerKnowledge: (body, signal) => apiRequest('/ai/knowledge-answer', { method: 'POST', body, signal }),
  adminInsights: (body, signal) => apiRequest('/admin/ai/insights', { method: 'POST', body, signal }),
};
