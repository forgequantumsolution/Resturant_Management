import { Schema, model, Types } from 'mongoose';

const notificationSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant' },
    branch: { type: Types.ObjectId, ref: 'Branch', index: true },
    // When set, only this user sees it; otherwise users holding `module.view` in the branch do.
    user: { type: Types.ObjectId, ref: 'User' },
    module: { type: String, required: true },
    type: { type: String, enum: ['info', 'success', 'warning', 'danger'], default: 'info' },
    title: { type: String, required: true },
    message: String,
    link: String,
    dedupeKey: String,
    readBy: [{ type: Types.ObjectId, ref: 'User' }],
  },
  { timestamps: true },
);
notificationSchema.index({ branch: 1, createdAt: -1 });
notificationSchema.index({ dedupeKey: 1, createdAt: -1 });
export const Notification = model('Notification', notificationSchema);
