// Mongoose schema fields, types, defaults aur validation rules define karta hai; model collection par CRUD operations deta hai.
// ref fields related document IDs rakhte hain; controller ka populate() un IDs ke selected user details fetch karta hai.
import mongoose from 'mongoose';

const attachmentSchema = new mongoose.Schema({ filename: String, originalName: String, mimeType: String, size: Number }, { _id: false });
const historySchema = new mongoose.Schema({ status: { type: String, required: true }, note: { type: String, default: '' }, changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, changedAt: { type: Date, default: Date.now } });
const resolutionEvidenceSchema = new mongoose.Schema({
  _id: { type: mongoose.Schema.Types.ObjectId, auto: true },
  filename: { type: String, required: true, trim: true, maxlength: 255 },
  originalName: { type: String, trim: true, maxlength: 255, default: '' },
  mimeType: { type: String, trim: true, maxlength: 100, default: '' },
  size: { type: Number, min: 0, default: 0 },
  uploadedAt: { type: Date, default: Date.now },
});
const interventionSchema = new mongoose.Schema({
  action: { type: String, enum: ['reopen'], required: true },
  reason: { type: String, required: true, trim: true, minlength: 3, maxlength: 1000 },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  at: { type: Date, default: Date.now },
  previousStatus: { type: String, required: true },
  resultingStatus: { type: String, required: true },
});
const resolutionCycleSchema = new mongoose.Schema({
  summary: { type: String, required: true, trim: true, minlength: 1, maxlength: 3000 },
  submittedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  submittedAt: { type: Date, default: Date.now },
  evidence: { type: [resolutionEvidenceSchema], default: [] },
  decision: { type: String, enum: ['pending', 'confirmed', 'rework_requested'], default: 'pending', required: true },
  respondedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  respondedAt: { type: Date, default: null },
  reworkNote: { type: String, trim: true, maxlength: 1000, default: '' },
});
resolutionCycleSchema.pre('validate', function validateResolutionDecision() {
  const hasResponder = this.respondedBy != null;
  const hasResponseTime = this.respondedAt != null;
  if (this.decision === 'pending' && (hasResponder || hasResponseTime)) {
    this.invalidate('decision', 'Pending resolutions cannot have a student response.');
  }
  if (this.decision !== 'pending' && (!hasResponder || !hasResponseTime)) {
    this.invalidate('decision', 'A decided resolution requires response attribution and a timestamp.');
  }
  if (this.decision !== 'rework_requested' && this.reworkNote) {
    this.invalidate('reworkNote', 'A rework note is only valid when rework is requested.');
  }
});
const assignmentHistorySchema = new mongoose.Schema({
  previousAssignee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  newAssignee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  assignedAt: { type: Date, default: Date.now },
}, { _id: false });
const complaintSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, minlength: 5, maxlength: 150 },
  description: { type: String, required: true, trim: true, minlength: 10, maxlength: 5000 },
  category: { type: String, required: true, enum: ['Maintenance', 'Cleanliness', 'Electricity', 'Internet', 'Water', 'Other'] },
  location: { type: String, required: true, trim: true, maxlength: 200 },
  priority: { type: String, required: true, enum: ['Low', 'Medium', 'High'], default: 'Medium' },
  priorityOrder: { type: Number, select: false, default: 1 },
  status: { type: String, enum: ['Submitted', 'Acknowledged', 'In Progress', 'Resolved', 'Closed', 'Reopened', 'Rejected'], default: 'Submitted' },
  submittedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  assignmentHistory: { type: [assignmentHistorySchema], default: [] },
  resolutionHistory: { type: [resolutionCycleSchema], default: [] },
  interventionHistory: { type: [interventionSchema], default: [] },
  attachments: { type: [attachmentSchema], default: [] },
  statusHistory: { type: [historySchema], default: [] },
}, { timestamps: true });
complaintSchema.index({ title: 'text', description: 'text' });
complaintSchema.index({ status: 1, category: 1, priority: 1, createdAt: -1 });
complaintSchema.index({ priorityOrder: 1, createdAt: -1 });
complaintSchema.pre('validate', function setPriorityOrder() { this.priorityOrder = { High: 0, Medium: 1, Low: 2 }[this.priority] ?? 1; });
export default mongoose.model('Complaint', complaintSchema);
