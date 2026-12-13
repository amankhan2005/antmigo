// Admins sign in with Google; only emails listed here are allowed.
import mongoose from 'mongoose';

const adminSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, trim: true, lowercase: true },
    googleId: { type: String },
    role: { type: String, enum: ['owner', 'staff'], default: 'staff' },
    active: { type: Boolean, default: true },
    lastLoginAt: { type: Date },
  },
  { collection: 'admins', timestamps: true },
);

adminSchema.index({ googleId: 1 }, { unique: true, partialFilterExpression: { googleId: { $type: 'string' } } });

export const Admin = mongoose.models.Admin ?? mongoose.model('Admin', adminSchema);
