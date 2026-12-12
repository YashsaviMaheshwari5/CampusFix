import User from '../models/User.js';
import Session from '../models/Session.js';
import { AppError } from '../utils/AppError.js';
import { hashPassword } from '../utils/password.js';
import { setStaffDepartmentMemberships } from '../services/staffMemberships.js';
import { validateStaffCreateBody, validateStaffUpdateBody } from '../utils/staffRequestRules.js';
import { withEligibilityTransaction } from '../services/eligibilityTransaction.js';

function staffResponse(user) {
  return {
    _id: user._id,
    name: user.name,
    email: user.email,
    role: 'staff',
    active: user.active !== false,
    departmentMemberships: (user.departmentMemberships || []).map((membership) => ({
      department: membership.department?.code !== undefined
        ? { _id: membership.department._id, code: membership.department.code, name: membership.department.name, active: membership.department.active }
        : membership.department == null
          ? null
          : { _id: String(membership.department), active: membership.active },
      active: membership.active,
      addedAt: membership.addedAt,
    })),
  };
}

function mapEmailDuplicate(error) {
  if (error.code === 11000 && (error.keyPattern?.email || error.message?.includes('email_1'))) {
    throw new AppError('An account with this email already exists.', 409, 'DUPLICATE_EMAIL');
  }
  throw error;
}

export async function createStaff(req, res) {
  const fields = validateStaffCreateBody(req.body);
  if (await User.exists({ email: fields.email })) throw new AppError('An account with this email already exists.', 409, 'DUPLICATE_EMAIL');
  const passwordHash = await hashPassword(fields.password);
  let staff;
  try {
    if (fields.departmentIds.length) {
      await withEligibilityTransaction(async (session) => {
        staff = new User({ name: fields.name, email: fields.email, passwordHash, role: 'staff', active: true });
        await setStaffDepartmentMemberships(staff, fields.departmentIds, req.user._id, session);
        await staff.save({ session });
      });
    } else {
      staff = new User({ name: fields.name, email: fields.email, passwordHash, role: 'staff', active: true });
      await staff.save();
    }
  } catch (error) { return mapEmailDuplicate(error); }
  res.status(201).json({ success: true, data: { user: staffResponse(staff) } });
}

export async function listStaff(_req, res) {
  const users = await User.find({ role: 'staff' })
    .select('name email role active departmentMemberships')
    .populate('departmentMemberships.department', 'code name active')
    .sort({ name: 1 })
    .lean();
  res.json({ success: true, data: { users: users.map(staffResponse) } });
}

export async function updateStaff(req, res) {
  const fields = validateStaffUpdateBody(req.body);
  if (fields.departmentIds !== undefined) {
    let staff;
    try {
      await withEligibilityTransaction(async (session) => {
        staff = await User.findOne({ _id: req.params.id, role: 'staff' }).session(session);
        if (!staff) throw new AppError('Staff account was not found.', 404, 'NOT_FOUND');
        if (fields.email !== undefined && await User.exists({ email: fields.email, _id: { $ne: staff._id } }).session(session)) {
          throw new AppError('An account with this email already exists.', 409, 'DUPLICATE_EMAIL');
        }
        if (fields.name !== undefined) staff.name = fields.name;
        if (fields.email !== undefined) staff.email = fields.email;
        if (staff.active === false && fields.departmentIds.length) throw new AppError('Inactive staff accounts cannot receive active memberships.', 409, 'INACTIVE_STAFF');
        await setStaffDepartmentMemberships(staff, fields.departmentIds, req.user._id, session);
        await staff.save({ session });
      });
    } catch (error) { return mapEmailDuplicate(error); }
    return res.json({ success: true, data: { user: staffResponse(staff) } });
  }
  const staff = await User.findOne({ _id: req.params.id, role: 'staff' });
  if (!staff) throw new AppError('Staff account was not found.', 404, 'NOT_FOUND');
  if (fields.email !== undefined && await User.exists({ email: fields.email, _id: { $ne: staff._id } })) {
    throw new AppError('An account with this email already exists.', 409, 'DUPLICATE_EMAIL');
  }
  if (fields.name !== undefined) staff.name = fields.name;
  if (fields.email !== undefined) staff.email = fields.email;
  if (fields.departmentIds !== undefined) {
    if (staff.active === false && fields.departmentIds.length) throw new AppError('Inactive staff accounts cannot receive active memberships.', 409, 'INACTIVE_STAFF');
    await setStaffDepartmentMemberships(staff, fields.departmentIds, req.user._id);
  }
  try { await staff.save(); } catch (error) { return mapEmailDuplicate(error); }
  res.json({ success: true, data: { user: staffResponse(staff) } });
}

export async function deactivateStaff(req, res) {
  let staff;
  await withEligibilityTransaction(async (session) => {
    staff = await User.findOne({ _id: req.params.id, role: 'staff' }).session(session);
    if (!staff) throw new AppError('Staff account was not found.', 404, 'NOT_FOUND');
    if (staff.active !== false) {
      staff.active = false;
      for (const membership of staff.departmentMemberships) membership.active = false;
      await staff.save({ session });
      await Session.updateMany({ user: staff._id, revokedAt: null }, { $set: { revokedAt: new Date() } }, { session });
    }
  });
  res.json({ success: true, data: { user: staffResponse(staff) } });
}
