// Helper accounts and their sign-up application.
// ID numbers are never stored in full: only idType and the last 4 characters.
import mongoose from 'mongoose';
import { HELPER_STATUS, HELPER_VERIFICATION_STATUS, ID_TYPE_VALUES } from '@antmigo/shared/constants';

const storedFileSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    contentType: { type: String, required: true },
    size: { type: Number, required: true },
    uploadedAt: { type: Date, required: true },
    /** For ID documents: the ID type the file was uploaded as. */
    idType: { type: String, enum: ID_TYPE_VALUES },
  },
  { _id: false },
);

const helperSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, maxlength: 100 },
    phone: { type: String, required: true, unique: true },
    phoneVerified: { type: Boolean, default: false },
    email: { type: String, trim: true, lowercase: true, maxlength: 254 },
    googleId: { type: String },

    address: {
      line: { type: String, maxlength: 300 },
      city: { type: String, maxlength: 100 },
      pincode: { type: String, maxlength: 6 },
    },
    emergencyContact: {
      name: { type: String, maxlength: 100 },
      relation: { type: String, maxlength: 50 },
      phone: { type: String },
    },
    payoutUpi: { type: String, maxlength: 320 },
    idType: { type: String, enum: ID_TYPE_VALUES },
    idLast4: { type: String, match: /^[A-Z0-9]{4}$/ },
    documents: {
      selfie: { type: storedFileSchema, default: undefined },
      idFront: { type: storedFileSchema, default: undefined },
      idBack: { type: storedFileSchema, default: undefined },
    },
    declarationAcceptedAt: { type: Date },
    declarationVersion: { type: Number },
    consentAcceptedAt: { type: Date },
    consentVersion: { type: Number },
    appliedAt: { type: Date },

    verificationStatus: {
      type: String,
      enum: Object.values(HELPER_VERIFICATION_STATUS),
      default: HELPER_VERIFICATION_STATUS.PENDING,
    },
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' },
    verifiedAt: { type: Date },
    rejectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' },
    rejectedAt: { type: Date },
    rejectionReason: { type: String, maxlength: 500 },
    documentsPurgedAt: { type: Date },

    status: { type: String, enum: Object.values(HELPER_STATUS), default: HELPER_STATUS.ACTIVE },
  },
  { collection: 'helpers', timestamps: true },
);

helperSchema.index({ googleId: 1 }, { unique: true, partialFilterExpression: { googleId: { $type: 'string' } } });
helperSchema.index({ verificationStatus: 1, appliedAt: 1 });
helperSchema.index({ verificationStatus: 1, rejectedAt: 1 });

export const Helper = mongoose.models.Helper ?? mongoose.model('Helper', helperSchema);
