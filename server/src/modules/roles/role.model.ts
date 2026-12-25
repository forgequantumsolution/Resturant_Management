import { Schema, model, Types } from 'mongoose';
import { ACTIONS, MODULES } from '../../core/permissions';

const roleSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant' },
    key: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
    description: String,
    // { inventory: ['view','create'], ... } – validated against the module/action catalog
    permissions: {
      type: Schema.Types.Mixed,
      default: {},
      validate: {
        validator: (p: Record<string, string[]>) =>
          Object.entries(p ?? {}).every(([m, a]) => (MODULES as readonly string[]).includes(m) && a.every((x) => (ACTIONS as readonly string[]).includes(x))),
        message: 'Unknown module or action in permissions',
      },
    },
    allBranches: { type: Boolean, default: false },
    isSystem: { type: Boolean, default: false },
  },
  { timestamps: true, minimize: false },
);
roleSchema.index({ restaurant: 1, key: 1 }, { unique: true });
export const Role = model('Role', roleSchema);
