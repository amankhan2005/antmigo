import mongoose from 'mongoose';

const customerSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, maxlength: 100 },
    phone: { type: String, required: true, unique: true },
    phoneVerified: { type: Boolean, default: false },
    email: { type: String, trim: true, lowercase: true, maxlength: 254 },
    googleId: { type: String },
  },
  { collection: 'customers', timestamps: true },
);

customerSchema.index({ googleId: 1 }, { unique: true, partialFilterExpression: { googleId: { $type: 'string' } } });

export const Customer = mongoose.models.Customer ?? mongoose.model('Customer', customerSchema);
