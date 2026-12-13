// One document per phone number: the current login OTP (hashed) plus send counters for the SMS cost guard.
import mongoose from 'mongoose';

const otpRequestSchema = new mongoose.Schema(
  {
    phone: { type: String, required: true, unique: true },
    otpHash: { type: String, default: null },
    expiresAt: { type: Date, default: null },
    attempts: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
    lastSentAt: { type: Date, default: null },
    hourWindowStart: { type: Date, default: null },
    sendsThisHour: { type: Number, default: 0 },
    /** Day number in India time (see istDayNumber); the daily count resets when it changes. */
    istDay: { type: Number, default: null },
    sendsToday: { type: Number, default: 0 },
    /**
     * TTL cleanup. Not expiresAt: deleting the document when the OTP expires would also reset
     * the hourly and daily SMS counters, which would defeat the cost guard.
     */
    purgeAt: { type: Date, required: true },
  },
  { collection: 'otp_requests', timestamps: true },
);

otpRequestSchema.index({ purgeAt: 1 }, { expireAfterSeconds: 0 });

export const OtpRequest = mongoose.models.OtpRequest ?? mongoose.model('OtpRequest', otpRequestSchema);
