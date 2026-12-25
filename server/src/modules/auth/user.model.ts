import { Schema, model, Types } from 'mongoose';

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true, unique: true },
    phone: { type: String, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: Types.ObjectId, ref: 'Role', required: true },
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    branches: [{ type: Types.ObjectId, ref: 'Branch' }],
    department: { type: Types.ObjectId, ref: 'Department' },
    avatarUrl: String,
    isActive: { type: Boolean, default: true },
    lastLoginAt: Date,
    passwordChangedAt: Date,
    resetTokenHash: { type: String, select: false },
    resetTokenExpires: { type: Date, select: false },
  },
  { timestamps: true },
);
userSchema.index({ restaurant: 1, role: 1 });
userSchema.set('toJSON', { transform: (_d, r: Record<string, unknown>) => { delete r.passwordHash; delete r.resetTokenHash; return r; } });

export const User = model('User', userSchema);
