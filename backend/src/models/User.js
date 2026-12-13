// Mongoose User schema/model account fields aur database validation define karta hai; model se CRUD queries chalti hain.
// passwordHash select:false hai, taaki password ka hash bhi normal queries me by default return na ho.
import mongoose from 'mongoose';

const departmentMembershipSchema = new mongoose.Schema({
  department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true },
  active: { type: Boolean, default: true },
  addedAt: { type: Date, default: Date.now },
  addedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { _id: false });

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['student', 'staff', 'admin'], default: 'student' },
  active: { type: Boolean, default: true },
  // Internal seed ownership marker; excluded from ordinary User queries and public responses.
  demoAccount: { type: Boolean, default: false, select: false },
  departmentMemberships: { type: [departmentMembershipSchema], default: [] },
  preferences: { notifications: { type: Boolean, default: true } },
}, { timestamps: true });

userSchema.pre('validate', function validateDepartmentMembershipRole() {
  const hasActiveMembership = Array.isArray(this.departmentMemberships)
    && this.departmentMemberships.some((membership) => membership.active);
  if (hasActiveMembership && this.role !== 'staff') {
    this.invalidate('departmentMemberships', 'Only staff users may have active department memberships.');
  } else if (hasActiveMembership && this.active === false) {
    this.invalidate('departmentMemberships', 'Inactive staff users may not have active department memberships.');
  }
});

export default mongoose.model('User', userSchema);
