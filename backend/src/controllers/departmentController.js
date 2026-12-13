import Department from '../models/Department.js';
import User from '../models/User.js';
import { AppError } from '../utils/AppError.js';
import { validateDepartmentBody, validateMembershipBody } from '../utils/departmentRules.js';
import { ensureDepartmentIndexes } from '../services/departmentIndexes.js';
import { setStaffDepartmentMemberships } from '../services/staffMemberships.js';
import { withEligibilityTransaction } from '../services/eligibilityTransaction.js';

const publicFields = 'code name description categoryCodes';
function mapDepartmentDuplicate(error) {
  if (error.code === 11000 && error.keyPattern?.categoryCodes) throw new AppError('One or more categories are already assigned to another active department.', 409, 'DUPLICATE_CATEGORY_MAPPING');
  if (error.code === 11000 && error.keyPattern?.code) throw new AppError('A department with this code already exists.', 409, 'DUPLICATE_DEPARTMENT_CODE');
  throw error;
}
async function assertCategoriesAvailable(categoryCodes, excludeId, session) {
  if (!categoryCodes?.length) return;
  const filter = { active: true, categoryCodes: { $in: categoryCodes } };
  if (excludeId) filter._id = { $ne: excludeId };
  let query = Department.findOne(filter).select('name categoryCodes');
  if (session) query = query.session(session);
  const conflict = await query;
  if (conflict) throw new AppError(`One or more categories are already mapped to ${conflict.name}.`, 409, 'DUPLICATE_CATEGORY_MAPPING');
}

export async function listPublicDepartments(_req, res) {
  const departments = await Department.find({ active: true }).select(publicFields).sort({ name: 1 }).lean();
  res.json({ success: true, data: { departments } });
}
export async function listDepartments(_req, res) {
  const departments = await Department.find().select(`${publicFields} active createdBy updatedBy createdAt updatedAt`).sort({ name: 1 }).lean();
  res.json({ success: true, data: { departments } });
}
export async function createDepartment(req, res) {
  const fields = validateDepartmentBody(req.body);
  await ensureDepartmentIndexes();
  await assertCategoriesAvailable(fields.categoryCodes);
  try {
    const department = await Department.create({ ...fields, createdBy: req.user._id, updatedBy: req.user._id });
    return res.status(201).json({ success: true, data: { department } });
  } catch (error) { return mapDepartmentDuplicate(error); }
}
export async function updateDepartment(req, res) {
  const fields = validateDepartmentBody(req.body, { partial: true });
  if (!Object.keys(fields).length) throw new AppError('Provide at least one department field to update.', 400, 'VALIDATION_ERROR');
  if (fields.code !== undefined || fields.categoryCodes !== undefined) await ensureDepartmentIndexes();
  let department;
  try {
    const update = async (session) => {
      let query = Department.findById(req.params.id);
      if (session) query = query.session(session);
      department = await query;
      if (!department) throw new AppError('Department was not found.', 404, 'NOT_FOUND');
      if (department.active && fields.categoryCodes !== undefined) await assertCategoriesAvailable(fields.categoryCodes, department._id, session);
      Object.assign(department, fields, { updatedBy: req.user._id });
      await department.save(session ? { session } : undefined);
    };
    if (fields.categoryCodes !== undefined) await withEligibilityTransaction(update);
    else await update(null);
  } catch (error) { return mapDepartmentDuplicate(error); }
  res.json({ success: true, data: { department } });
}
export async function deactivateDepartment(req, res) {
  let department;
  await withEligibilityTransaction(async (session) => {
    department = await Department.findById(req.params.id).session(session);
    if (!department) throw new AppError('Department was not found.', 404, 'NOT_FOUND');
    if (department.active) {
      department.active = false;
      department.updatedBy = req.user._id;
      await department.save({ session });
    }
  });
  res.json({ success: true, data: { department } });
}
export async function updateStaffDepartments(req, res) {
  const ids = validateMembershipBody(req.body);
  let staff;
  await withEligibilityTransaction(async (session) => {
    staff = await User.findOne({ _id: req.params.id, role: 'staff' }).session(session);
    if (!staff) throw new AppError('Staff account was not found.', 404, 'NOT_FOUND');
    if (staff.active === false && ids.length) throw new AppError('Inactive staff accounts cannot receive active memberships.', 409, 'INACTIVE_STAFF');
    await setStaffDepartmentMemberships(staff, ids, req.user._id, session);
    await staff.save({ session });
  });
  const result = await User.findById(staff._id).select('name email active departmentMemberships').populate('departmentMemberships.department', 'code name active');
  res.json({ success: true, data: { user: result } });
}
