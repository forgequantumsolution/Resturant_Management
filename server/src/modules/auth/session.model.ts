import { Schema, model, Types } from 'mongoose';

/** One refresh-token session per device. Tokens are stored hashed and rotated on every refresh. */
const sessionSchema = new Schema(
  {
    user: { type: Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    userAgent: String,
    ip: String,
    expiresAt: { type: Date, required: true },
    revokedAt: Date,
    lastUsedAt: Date,
  },
  { timestamps: true },
);
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const Session = model('Session', sessionSchema);

const loginActivitySchema = new Schema(
  {
    user: { type: Types.ObjectId, ref: 'User', index: true },
    email: String,
    success: Boolean,
    reason: String,
    ip: String,
    userAgent: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
loginActivitySchema.index({ createdAt: -1 });
export const LoginActivity = model('LoginActivity', loginActivitySchema);
