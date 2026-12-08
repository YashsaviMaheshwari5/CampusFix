import mongoose from 'mongoose';
import Department from '../models/Department.js';
import { AppError } from '../utils/AppError.js';

export async function setStaffDepartmentMemberships(staff, departmentIds, addedBy) {
  if (departmentIds.some((id) => !mongoose.isValidObjectId(id))) throw new AppError('One or more department IDs are invalid.', 400, 'INVALID_ID');
  const departments = departmentIds.length
    ? await Department.find({ _id: { $in: departmentIds }, active: true }).select('_id')
    : [];
  if (departments.length !== departmentIds.length) throw new AppError('Only active departments can receive active memberships.', 409, 'INACTIVE_DEPARTMENT');

  const requested = new Set(departmentIds.map(String));
  for (const membership of staff.departmentMemberships) {
    const departmentId = String(membership.department);
    membership.active = requested.delete(departmentId);
  }
  for (const departmentId of requested) staff.departmentMemberships.push({ department: departmentId, active: true, addedAt: new Date(), addedBy });
}
