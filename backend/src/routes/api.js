// Express routing: HTTP method + URL ko controller se map karna route kehlata hai.
// REST/CRUD: GET read, POST create, PATCH update, DELETE remove; requireAuth protected routes guard karta hai.
// asyncRoute Promise rejection ko next() se centralized error middleware tak bhejta hai.
import { Router } from 'express';
import mongoose from 'mongoose';
import { register, login, me, logout, updatePreferences } from '../controllers/authController.js';
import * as complaints from '../controllers/complaintController.js';
import * as departments from '../controllers/departmentController.js';
import * as adminUsers from '../controllers/adminUserController.js';
import * as complaintAssignments from '../controllers/complaintAssignmentController.js';
import * as complaintResolutions from '../controllers/complaintResolutionController.js';
import { stats, notifications, notificationUnreadCount, readNotification, readAllNotifications, dismissNotification, createFeedback, feedbackList } from '../controllers/otherController.js';
import * as communication from '../controllers/communicationController.js';
import * as adminAnalytics from '../controllers/adminAnalyticsController.js';
import * as operationalDashboard from '../controllers/operationalDashboardController.js';
import * as ai from '../controllers/aiController.js';
import { requireAuth, allowRoles } from '../middleware/auth.js';
import { complaintImages, resolutionEvidenceImages } from '../middleware/upload.js';
import { validateStatusUpdateBody } from '../utils/complaintRequestRules.js';

const router = Router();
const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const statusUpdateBody = (req, _res, next) => { try { validateStatusUpdateBody(req.body); next(); } catch (error) { next(error); } };
export function getReadiness(readyState) {
  const connected = readyState === 1;
  return { statusCode: connected ? 200 : 503, body: { success: connected, data: { status: connected ? 'ready' : 'not_ready', database: connected ? 'connected' : 'disconnected' } } };
}
router.get('/health', (_req, res) => {
  const readiness = getReadiness(mongoose.connection.readyState);
  res.status(readiness.statusCode).json(readiness.body);
});
router.get('/health/live', (_req, res) => res.json({ success: true, data: { status: 'alive' } }));
router.get('/ai/status', requireAuth, asyncRoute(ai.status));
router.post('/ai/knowledge-answer', requireAuth, asyncRoute(ai.answerKnowledgeQuestion));
router.post('/admin/ai/insights', requireAuth, allowRoles('admin'), asyncRoute(ai.adminInsights));
router.post('/auth/register', asyncRoute(register));
router.post('/auth/login', asyncRoute(login));
router.get('/auth/me', requireAuth, asyncRoute(me));
router.patch('/auth/preferences', requireAuth, asyncRoute(updatePreferences));
router.post('/auth/logout', requireAuth, asyncRoute(logout));
router.get('/departments', requireAuth, asyncRoute(departments.listPublicDepartments));
router.get('/admin/departments', requireAuth, allowRoles('admin'), asyncRoute(departments.listDepartments));
router.post('/admin/departments', requireAuth, allowRoles('admin'), asyncRoute(departments.createDepartment));
router.patch('/admin/departments/:id', requireAuth, allowRoles('admin'), asyncRoute(departments.updateDepartment));
router.post('/admin/departments/:id/deactivate', requireAuth, allowRoles('admin'), asyncRoute(departments.deactivateDepartment));
router.get('/admin/users', requireAuth, allowRoles('admin'), asyncRoute(adminUsers.listStaff));
router.post('/admin/users', requireAuth, allowRoles('admin'), asyncRoute(adminUsers.createStaff));
router.patch('/admin/users/:id', requireAuth, allowRoles('admin'), asyncRoute(adminUsers.updateStaff));
router.post('/admin/users/:id/deactivate', requireAuth, allowRoles('admin'), asyncRoute(adminUsers.deactivateStaff));
router.patch('/admin/users/:id/departments', requireAuth, allowRoles('admin'), asyncRoute(departments.updateStaffDepartments));
router.get('/admin/analytics/overview', requireAuth, allowRoles('admin'), asyncRoute(adminAnalytics.overview));
router.get('/admin/reports/complaints.csv', requireAuth, allowRoles('admin'), asyncRoute(adminAnalytics.exportCsv));
router.get('/admin/reports/analytics.pdf', requireAuth, allowRoles('admin'), asyncRoute(adminAnalytics.exportPdf));
router.get('/admin/workload', requireAuth, allowRoles('admin'), asyncRoute(operationalDashboard.adminWorkload));
router.get('/staff/dashboard/operations', requireAuth, allowRoles('staff'), asyncRoute(operationalDashboard.staffOperations));
router.post('/admin/complaints/:id/interventions', requireAuth, allowRoles('admin'), asyncRoute(complaintResolutions.intervene));
router.get('/admin/complaints/:id/eligible-staff', requireAuth, allowRoles('admin'), asyncRoute(complaintAssignments.eligibleStaff));
router.patch('/admin/complaints/:id/assignment', requireAuth, allowRoles('admin'), asyncRoute(complaintAssignments.assign));
router.get('/complaints', requireAuth, asyncRoute(complaints.list));
router.get('/complaints/:id/attachments/:filename', requireAuth, asyncRoute(complaints.getAttachment));
router.get('/complaints/:id/resolutions/:resolutionId/evidence/:evidenceId', requireAuth, asyncRoute(complaintResolutions.getResolutionEvidence));
router.get('/complaints/:id', requireAuth, asyncRoute(complaints.getOne));
router.post('/complaints', requireAuth, allowRoles('student'), complaintImages, asyncRoute(complaints.create));
router.post('/complaints/:id/resolution-response', requireAuth, allowRoles('student'), asyncRoute(complaintResolutions.resolutionResponse));
router.patch('/complaints/:id', requireAuth, asyncRoute(complaints.update));
router.delete('/complaints/:id', requireAuth, asyncRoute(complaints.remove));
router.get('/dashboard/stats', requireAuth, asyncRoute(stats));
router.get('/notifications/unread-count', requireAuth, asyncRoute(notificationUnreadCount));
router.get('/notifications', requireAuth, asyncRoute(notifications));
router.patch('/notifications/:id/read', requireAuth, asyncRoute(readNotification));
router.patch('/notifications/read-all', requireAuth, asyncRoute(readAllNotifications));
router.delete('/notifications/:id', requireAuth, asyncRoute(dismissNotification));
router.get('/complaints/:id/messages', requireAuth, asyncRoute(communication.listMessages));
router.post('/complaints/:id/messages', requireAuth, asyncRoute(communication.createMessage));
router.get('/feedback', requireAuth, asyncRoute(feedbackList));
router.post('/feedback', requireAuth, asyncRoute(createFeedback));
router.patch('/staff/complaints/:id/status', requireAuth, allowRoles('staff', 'admin'), statusUpdateBody, asyncRoute(complaints.updateStatus));
router.post('/staff/complaints/:id/resolutions', requireAuth, allowRoles('staff'), complaintResolutions.authorizeResolutionSubmitter, resolutionEvidenceImages, asyncRoute(complaintResolutions.submitResolution));
export default router;
