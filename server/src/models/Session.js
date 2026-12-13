// A signed-in device. Holds the hash of the current refresh token; rotated on every refresh.
import mongoose from 'mongoose';
import { ROLES } from '@antmigo/shared/constants';

const sessionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, required: true },
    role: { type: String, enum: Object.values(ROLES), required: true },
    tokenHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    lastUsedAt: { type: Date },
    revokedAt: { type: Date, default: null },
    revokedReason: { type: String },
    userAgent: { type: String, maxlength: 300 },
  },
  { collection: 'sessions', timestamps: true },
);

sessionSchema.index({ userId: 1, role: 1 });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Session = mongoose.models.Session ?? mongoose.model('Session', sessionSchema);
