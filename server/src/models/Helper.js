// Phase 1 fields only. Onboarding fields (selfie, documents, declaration, payout UPI…) arrive in Phase 2.
import mongoose from 'mongoose';
import { HELPER_STATUS, HELPER_VERIFICATION_STATUS } from '@antmigo/shared/constants';

const helperSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, maxlength: 100 },
    phone: { type: String, required: true, unique: true },
    phoneVerified: { type: Boolean, default: false },
    email: { type: String, trim: true, lowercase: true, maxlength: 254 },
    googleId: { type: String },
    verificationStatus: {
      type: String,
      enum: Object.values(HELPER_VERIFICATION_STATUS),
      default: HELPER_VERIFICATION_STATUS.PENDING,
    },
    status: { type: String, enum: Object.values(HELPER_STATUS), default: HELPER_STATUS.ACTIVE },
  },
  { collection: 'helpers', timestamps: true },
);

helperSchema.index({ googleId: 1 }, { unique: true, partialFilterExpression: { googleId: { $type: 'string' } } });

export const Helper = mongoose.models.Helper ?? mongoose.model('Helper', helperSchema);
