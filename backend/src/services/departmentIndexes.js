import Department from '../models/Department.js';
import { AppError } from '../utils/AppError.js';

export const activeCategoryIndexName = 'uniq_active_department_categoryCodes';
const departmentCodeIndexName = 'code_1';

function mapIndexDuplicate(error) {
  if (error.code === 11000 && (error.keyPattern?.categoryCodes || error.message?.includes(activeCategoryIndexName))) {
    throw new AppError('One or more categories are already assigned to another active department.', 409, 'DUPLICATE_CATEGORY_MAPPING');
  }
  if (error.code === 11000 && (error.keyPattern?.code || error.message?.includes(departmentCodeIndexName))) {
    throw new AppError('A department with this code already exists.', 409, 'DUPLICATE_DEPARTMENT_CODE');
  }
  throw error;
}

async function findDuplicateCodes() {
  const [duplicate] = await Department.aggregate([
    { $group: { _id: '$code', count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
    { $limit: 1 },
  ]);
  return duplicate;
}

async function findActiveCategoryConflict() {
  const [conflict] = await Department.aggregate([
    { $match: { active: true, categoryCodes: { $type: 'array' } } },
    { $unwind: '$categoryCodes' },
    { $group: { _id: '$categoryCodes', departmentIds: { $addToSet: '$_id' } } },
    { $project: { departmentCount: { $size: '$departmentIds' } } },
    { $match: { departmentCount: { $gt: 1 } } },
    { $limit: 1 },
  ]);
  return conflict;
}

/** Check existing data before creating any department unique index. */
export async function ensureDepartmentIndexes() {
  const [duplicateCode, categoryConflict] = await Promise.all([
    findDuplicateCodes(),
    findActiveCategoryConflict(),
  ]);
  if (duplicateCode) {
    throw new AppError(`Department code "${duplicateCode._id}" is duplicated; resolve it before creating the unique indexes.`, 409, 'DUPLICATE_DEPARTMENT_CODE');
  }
  if (categoryConflict) {
    throw new AppError(`Category "${categoryConflict._id}" is assigned to multiple active departments; resolve it before creating the unique indexes.`, 409, 'DUPLICATE_CATEGORY_MAPPING');
  }

  try {
    await Department.collection.createIndex({ code: 1 }, { unique: true, name: departmentCodeIndexName });
    await Department.collection.createIndex({ categoryCodes: 1 }, {
      unique: true,
      partialFilterExpression: { active: true },
      name: activeCategoryIndexName,
    });
  } catch (error) { mapIndexDuplicate(error); }
}
