import mongoose from 'mongoose';
import Department from '../models/Department.js';
import { AppError } from '../utils/AppError.js';

export async function setStaffDepartmentMemberships(staff, departmentIds, addedBy, session) {
  if (departmentIds.some((id) => !mongoose.isValidObjectId(id))) throw new AppError('One or more department IDs are invalid.', 400, 'INVALID_ID');
  const departments = departmentIds.length
    ? await Department.find({ _id: { $in: departmentIds }, active: true }).select('_id').session(session)
    : [];
  if (departments.length !== departmentIds.length) throw new AppError('Only active departments can receive active memberships.', 409, 'INACTIVE_DEPARTMENT');
  if (session && departmentIds.length) {
    const guarded = await Department.updateMany(
      { _id: { $in: departmentIds }, active: true },
      { $inc: { __v: 1 } },
      { session, timestamps: false },
    );
    if (guarded.matchedCount !== departmentIds.length) throw new AppError('A department changed while memberships were being updated. Reload and try again.', 409, 'ELIGIBILITY_CHANGED');
  }

  const requested = new Set(departmentIds.map(String));
  for (const membership of staff.departmentMemberships) {
    const departmentId = String(membership.department);
    membership.active = requested.delete(departmentId);
  }
  for (const departmentId of requested) staff.departmentMemberships.push({ department: departmentId, active: true, addedAt: new Date(), addedBy });
}
