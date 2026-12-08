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
