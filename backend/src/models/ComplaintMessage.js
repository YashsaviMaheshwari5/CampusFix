import mongoose from 'mongoose';

const complaintMessageSchema = new mongoose.Schema({
  complaint: { type: mongoose.Schema.Types.ObjectId, ref: 'Complaint', required: true },
  sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  body: { type: String, required: true, trim: true, minlength: 1, maxlength: 4000 },
}, { timestamps: true });

complaintMessageSchema.index({ complaint: 1, createdAt: 1, _id: 1 });
export default mongoose.model('ComplaintMessage', complaintMessageSchema);
