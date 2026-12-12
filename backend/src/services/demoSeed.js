import { hashPassword } from '../utils/password.js';

export const DEMO_PASSWORD = 'CampusFix-Demo-Only-2026!';
export const DEMO_ACCOUNTS = Object.freeze([
  { name: 'CampusFix Demo Admin', email: 'admin.demo@campusfix.local', role: 'admin' },
  { name: 'CampusFix Demo Staff', email: 'staff.demo@campusfix.local', role: 'staff' },
  { name: 'CampusFix Demo Student', email: 'student.demo@campusfix.local', role: 'student' },
]);

const localHosts = new Set(['localhost', '127.0.0.1', '::1']);
const categoryCodes = ['Maintenance', 'Cleanliness', 'Electricity', 'Internet', 'Water', 'Other'];

function parseTarget(mongoUri) {
  if (typeof mongoUri !== 'string' || !mongoUri) throw new Error('MONGODB_URI is required.');
  let uri;
  try { uri = new URL(mongoUri); } catch { throw new Error('MONGODB_URI must be a valid MongoDB URI.'); }
  if (!['mongodb:', 'mongodb+srv:'].includes(uri.protocol)) throw new Error('MONGODB_URI must use MongoDB.');
  const hostname = uri.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const pathnameDatabase = decodeURIComponent(uri.pathname.replace(/^\//, ''));
  const databaseName = uri.searchParams.get('dbName') || pathnameDatabase;
  if (!hostname || !databaseName) throw new Error('MONGODB_URI must identify a hostname and database name.');
  return { hostname, databaseName, isLocal: localHosts.has(hostname) };
}

/** Local development is the default. Remote development targets require explicit hostname/database confirmation. */
export function validateDemoSeedTarget({ nodeEnv, mongoUri, args = [] }) {
  if (nodeEnv === 'production') throw new Error('Demo account seeding is prohibited in production.');
  if (nodeEnv !== 'development') throw new Error('Demo account seeding is permitted only in development mode.');
  const target = parseTarget(mongoUri);
  if (target.isLocal) {
    if (target.databaseName !== 'campusfix') throw new Error('Local demo seeding is restricted to the campusfix database.');
    return { ...target, confirmation: `${target.hostname}/${target.databaseName}` };
  }

  const allowRemote = args.includes('--allow-nonlocal-demo-db');
  const confirmIndex = args.indexOf('--confirm-target');
  const confirmation = confirmIndex >= 0 ? args[confirmIndex + 1] : '';
  if (!allowRemote || confirmation !== `${target.hostname}/${target.databaseName}`) {
    throw new Error('Non-local demo databases require --allow-nonlocal-demo-db and --confirm-target <hostname/database>. Production is never allowed.');
  }
  return { ...target, confirmation };
}

function select(query, fields) {
  return query?.select ? query.select(fields) : query;
}

async function getExistingDemoUsers(UserModel) {
  const entries = await Promise.all(DEMO_ACCOUNTS.map(async (account) => {
    const user = await select(UserModel.findOne({ email: account.email }), '+demoAccount');
    if (user && user.demoAccount !== true) {
      const error = new Error(`Reserved demo email ${account.email} is already used by a non-demo account. No account was modified.`);
      error.code = 'DEMO_EMAIL_IN_USE';
      throw error;
    }
    if (user && user.role !== account.role) {
      const error = new Error(`Reserved demo email ${account.email} has an unexpected role. No account was modified.`);
      error.code = 'DEMO_ROLE_CONFLICT';
      throw error;
    }
    return [account.email, user];
  }));
  return new Map(entries);
}

async function saveDemoUser({ account, existing, UserModel, passwordHash }) {
  const fields = {
    name: account.name,
    email: account.email,
    passwordHash,
    role: account.role,
    active: true,
    demoAccount: true,
  };
  if (!existing) return UserModel.create(fields);
  Object.assign(existing, fields);
  await existing.save();
  return existing;
}

async function resolveDemoDepartment({ DepartmentModel, adminId, reserved }) {
  if (reserved && reserved.demoDepartment !== true) {
    const error = new Error('Department code DEMOOPS is already used by a non-demo department. No department was modified.');
    error.code = 'DEMO_DEPARTMENT_CODE_IN_USE';
    throw error;
  }
  if (reserved) {
    if (!Array.isArray(reserved.categoryCodes) || reserved.categoryCodes.length === 0) {
      const mapped = await DepartmentModel.find({ active: true }).select('categoryCodes');
      const used = new Set(mapped.flatMap((department) => department.categoryCodes || []));
      const available = categoryCodes.find((category) => !used.has(category));
      if (!available) throw new Error('No available category mapping exists for the demo department.');
      reserved.categoryCodes = [available];
    }
    reserved.active = true;
    reserved.updatedBy = adminId;
    await reserved.save();
    return reserved;
  }

  const activeDepartments = await DepartmentModel.find({ active: true }).select('categoryCodes');
  const usable = activeDepartments.find((department) => department.categoryCodes?.length);
  if (usable) return usable;

  const used = new Set(activeDepartments.flatMap((department) => department.categoryCodes || []));
  const category = categoryCodes.find((candidate) => !used.has(candidate));
  if (!category) throw new Error('No available category mapping exists for the demo department.');
  return DepartmentModel.create({
    code: 'DEMOOPS',
    name: 'CampusFix Demo Operations',
    description: 'Local development department for the CampusFix demo staff account.',
    categoryCodes: [category],
    active: true,
    demoDepartment: true,
    createdBy: adminId,
    updatedBy: adminId,
  });
}

async function attachStaffToDepartment(staff, department, adminId) {
  staff.departmentMemberships ||= [];
  for (const membership of staff.departmentMemberships) {
    if (membership.active && String(membership.department?._id || membership.department) !== String(department._id)) {
      membership.active = false;
    }
  }
  let membership = staff.departmentMemberships.find((item) => String(item.department?._id || item.department) === String(department._id));
  if (!membership) {
    membership = { department: department._id, active: true, addedAt: new Date(), addedBy: adminId };
    staff.departmentMemberships.push(membership);
  } else {
    membership.active = true;
    membership.addedAt = new Date();
    membership.addedBy = adminId;
  }
  await staff.save();
}

/** Creates/updates only marker-owned demo identities and the marker-owned demo department. */
export async function seedDemoAccounts({ UserModel, DepartmentModel, password = DEMO_PASSWORD, hash = hashPassword }) {
  const existing = await getExistingDemoUsers(UserModel);
  const reservedDepartment = await select(DepartmentModel.findOne({ code: 'DEMOOPS' }), '+demoDepartment');
  if (reservedDepartment && reservedDepartment.demoDepartment !== true) {
    const error = new Error('Department code DEMOOPS is already used by a non-demo department. No department was modified.');
    error.code = 'DEMO_DEPARTMENT_CODE_IN_USE';
    throw error;
  }
  const hashes = await Promise.all(DEMO_ACCOUNTS.map(() => hash(password)));
  const [adminAccount, staffAccount, studentAccount] = DEMO_ACCOUNTS;
  const admin = await saveDemoUser({ account: adminAccount, existing: existing.get(adminAccount.email), UserModel, passwordHash: hashes[0] });
  const department = await resolveDemoDepartment({ DepartmentModel, adminId: admin._id, reserved: reservedDepartment });
  const staff = await saveDemoUser({ account: staffAccount, existing: existing.get(staffAccount.email), UserModel, passwordHash: hashes[1] });
  await attachStaffToDepartment(staff, department, admin._id);
  const student = await saveDemoUser({ account: studentAccount, existing: existing.get(studentAccount.email), UserModel, passwordHash: hashes[2] });
  return {
    accounts: DEMO_ACCOUNTS.map(({ email, role }) => ({ email, role })),
    department: { code: department.code, active: department.active },
    createdOrUpdated: [admin, staff, student].length,
  };
}
