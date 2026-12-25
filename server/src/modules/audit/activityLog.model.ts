import { Schema, model, Types } from 'mongoose';

const activityLogSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant' },
    branch: { type: Types.ObjectId, ref: 'Branch' },
    user: { type: Types.ObjectId, ref: 'User' },
    userName: String,
    module: { type: String, required: true },
    action: { type: String, required: true },
    entityId: String,
    summary: String,
    before: Schema.Types.Mixed,
    after: Schema.Types.Mixed,
    ip: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
activityLogSchema.index({ restaurant: 1, createdAt: -1 });
activityLogSchema.index({ module: 1, entityId: 1 });
export const ActivityLog = model('ActivityLog', activityLogSchema);
