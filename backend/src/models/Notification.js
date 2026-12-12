import mongoose from 'mongoose';

const notificationSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  complaint: { type: mongoose.Schema.Types.ObjectId, ref: 'Complaint', default: null },
  eventKey: { type: String, maxlength: 180, default: null },
  type: { type: String, enum: ['complaint', 'assignment', 'resolution', 'message', 'operations'], default: 'complaint' },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  message: { type: String, required: true, trim: true, maxlength: 300 },
  readAt: { type: Date, default: null },
  dismissedAt: { type: Date, default: null },
}, { timestamps: true, autoIndex: false });

notificationSchema.index({ user: 1, eventKey: 1 }, { unique: true, partialFilterExpression: { eventKey: { $type: 'string' } } });
notificationSchema.index({ user: 1, dismissedAt: 1, createdAt: -1 });
notificationSchema.index({ user: 1, readAt: 1, dismissedAt: 1 });

export default mongoose.model('Notification', notificationSchema);
