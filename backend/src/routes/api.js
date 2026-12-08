// Express routing: HTTP method + URL ko controller se map karna route kehlata hai.
// REST/CRUD: GET read, POST create, PATCH update, DELETE remove; requireAuth protected routes guard karta hai.
// asyncRoute Promise rejection ko next() se centralized error middleware tak bhejta hai.
import { Router } from 'express';
import mongoose from 'mongoose';
import { register, login, me, logout, updatePreferences } from '../controllers/authController.js';
import * as complaints from '../controllers/complaintController.js';
import * as departments from '../controllers/departmentController.js';
import * as adminUsers from '../controllers/adminUserController.js';
import { stats, notifications, readNotification, readAllNotifications, createFeedback, feedbackList } from '../controllers/otherController.js';
import { requireAuth, allowRoles } from '../middleware/auth.js';
import { complaintImages } from '../middleware/upload.js';
import { validateStatusUpdateBody } from '../utils/complaintRequestRules.js';

const router = Router();
const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const statusUpdateBody = (req, _res, next) => { try { validateStatusUpdateBody(req.body); next(); } catch (error) { next(error); } };
router.get('/health', (_req, res) => res.json({ success: true, data: { status: 'ok', database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected' } }));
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
router.get('/complaints', requireAuth, asyncRoute(complaints.list));
router.get('/complaints/:id/attachments/:filename', requireAuth, asyncRoute(complaints.getAttachment));
router.get('/complaints/:id', requireAuth, asyncRoute(complaints.getOne));
router.post('/complaints', requireAuth, allowRoles('student'), complaintImages, asyncRoute(complaints.create));
router.patch('/complaints/:id', requireAuth, asyncRoute(complaints.update));
router.delete('/complaints/:id', requireAuth, asyncRoute(complaints.remove));
router.get('/dashboard/stats', requireAuth, asyncRoute(stats));
router.get('/notifications', requireAuth, asyncRoute(notifications));
router.patch('/notifications/:id/read', requireAuth, asyncRoute(readNotification));
router.patch('/notifications/read-all', requireAuth, asyncRoute(readAllNotifications));
router.get('/feedback', requireAuth, asyncRoute(feedbackList));
router.post('/feedback', requireAuth, asyncRoute(createFeedback));
router.patch('/staff/complaints/:id/status', requireAuth, allowRoles('staff', 'admin'), statusUpdateBody, asyncRoute(complaints.updateStatus));
export default router;
