// Append-only record of every admin access to a helper's documents. Updates and deletes are refused.
import mongoose from 'mongoose';
import { DOCUMENT_KIND_VALUES } from '@antmigo/shared/constants';

const documentAccessLogSchema = new mongoose.Schema(
  {
    adminId: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', required: true },
    helperId: { type: mongoose.Schema.Types.ObjectId, ref: 'Helper', required: true },
    kind: { type: String, enum: DOCUMENT_KIND_VALUES, required: true },
    /** link_issued: the admin asked for a signed link. file_opened: the link was used. */
    action: { type: String, enum: ['link_issued', 'file_opened'], required: true },
    ip: { type: String },
    userAgent: { type: String, maxlength: 300 },
  },
  { collection: 'document_access_logs', timestamps: { createdAt: true, updatedAt: false } },
);

documentAccessLogSchema.index({ helperId: 1, createdAt: -1 });
documentAccessLogSchema.index({ adminId: 1, createdAt: -1 });

const refuse = function () {
  throw new Error('document_access_logs is append-only');
};
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndDelete', 'findOneAndReplace']) {
  documentAccessLogSchema.pre(op, refuse);
}

export const DocumentAccessLog =
  mongoose.models.DocumentAccessLog ?? mongoose.model('DocumentAccessLog', documentAccessLogSchema);
