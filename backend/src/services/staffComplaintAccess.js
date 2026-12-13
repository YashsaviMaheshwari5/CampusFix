import mongoose from 'mongoose';
import User from '../models/User.js';
import Department from '../models/Department.js';

/** Return categories backed by persisted active staff memberships and active departments. */
export async function getStaffAccessibleCategories(userId) {
  if (!mongoose.isValidObjectId(userId)) return [];

  const staff = await User.findOne({ _id: userId, role: 'staff' })
    .select('active departmentMemberships');
  if (!staff || staff.active === false) return [];

  const departmentIds = [...new Set((staff.departmentMemberships || [])
    .filter((membership) => membership.active !== false && mongoose.isValidObjectId(membership.department))
    .map((membership) => String(membership.department)))];
  if (!departmentIds.length) return [];

  const departments = await Department.find({ _id: { $in: departmentIds }, active: true })
    .select('categoryCodes')
    .lean();

  return [...new Set(departments.flatMap((department) => department.categoryCodes || []))];
}

/** Build a Mongo filter that limits staff complaint queries to their current category scope. */
export async function buildStaffComplaintScope(userId) {
  return { category: { $in: await getStaffAccessibleCategories(userId) } };
}

export async function canStaffAccessComplaintCategory(userId, category) {
  if (typeof category !== 'string') return false;
  const categories = await getStaffAccessibleCategories(userId);
  return categories.includes(category);
}

/**
 * Within an eligibility transaction, write the department and staff version keys
 * before a protected mutation. Assignment, revocation, and staff status writes
 * then conflict on these same persisted documents instead of relying on a
 * read-then-write eligibility check.
 */
export async function guardStaffComplaintEligibility(userId, category, session) {
  const department = await Department.findOne({ active: true, categoryCodes: category })
    .select('_id')
    .session(session);
  if (!department) return null;

  const guardedDepartment = await Department.findOneAndUpdate(
    { _id: department._id, active: true, categoryCodes: category },
    { $inc: { __v: 1 } },
    { new: false, session, timestamps: false },
  ).select('_id');
  if (!guardedDepartment) return null;

  const staff = await User.findOneAndUpdate(
    {
      _id: userId,
      role: 'staff',
      active: true,
      departmentMemberships: { $elemMatch: { department: department._id, active: true } },
    },
    { $inc: { __v: 1 } },
    { new: false, session, timestamps: false },
  ).select('_id');
  return staff ? department._id : null;
}
