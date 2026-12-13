// Push notification tokens (FCM), one per app install.
import mongoose from 'mongoose';
import { ROLES } from '@antmigo/shared/constants';

const deviceTokenSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, required: true },
    role: { type: String, enum: [ROLES.CUSTOMER, ROLES.HELPER], required: true },
    token: { type: String, required: true, unique: true },
    platform: { type: String, enum: ['android'], required: true },
    lastSeenAt: { type: Date, required: true },
  },
  { collection: 'device_tokens', timestamps: true },
);

deviceTokenSchema.index({ userId: 1, role: 1 });

export const DeviceToken = mongoose.models.DeviceToken ?? mongoose.model('DeviceToken', deviceTokenSchema);
