import mongoose from 'mongoose';

const departmentSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, trim: true, uppercase: true, match: /^[A-Z0-9][A-Z0-9_-]{1,19}$/ },
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
  description: { type: String, trim: true, maxlength: 1000, default: '' },
  categoryCodes: { type: [{ type: String, enum: ['Maintenance', 'Cleanliness', 'Electricity', 'Internet', 'Water', 'Other'] }], default: [] },
  active: { type: Boolean, default: true },
  // Allows the local demo seed to manage only the department it created.
  demoDepartment: { type: Boolean, default: false, select: false },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true, autoIndex: false });

departmentSchema.index({ categoryCodes: 1 }, {
  unique: true,
  partialFilterExpression: { active: true },
  name: 'uniq_active_department_categoryCodes',
});

export default mongoose.model('Department', departmentSchema);
