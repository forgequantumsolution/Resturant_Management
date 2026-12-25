import { Schema, model, Types } from 'mongoose';
import { UNITS } from '../inventory/units';

const categorySchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    name: { type: String, required: true, trim: true },
    description: String,
    color: { type: String, default: '#64748b' },
    sortOrder: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);
categorySchema.index({ restaurant: 1, name: 1 }, { unique: true });
export const Category = model('Category', categorySchema);

const recipeLine = new Schema(
  { ingredient: { type: Types.ObjectId, ref: 'Ingredient', required: true }, quantity: { type: Number, required: true, min: 0 }, unit: { type: String, enum: UNITS, required: true } },
  { _id: false },
);

const menuItemSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    category: { type: Types.ObjectId, ref: 'Category', required: true },
    name: { type: String, required: true, trim: true },
    code: { type: String, trim: true, uppercase: true },
    description: String,
    imageUrl: String,
    foodType: { type: String, enum: ['VEG', 'NON_VEG', 'EGG'], default: 'VEG' },
    price: { type: Number, required: true, min: 0 },
    // Overrides the branch default tax rate when set (e.g. 18% for beverages), 0 = exempt.
    taxRate: Number,
    prepTimeMinutes: { type: Number, default: 15 },
    variants: [{ name: { type: String, required: true }, price: { type: Number, required: true }, recipeMultiplier: { type: Number, default: 1 } }],
    addons: [{ name: { type: String, required: true }, price: { type: Number, default: 0 }, ingredient: { type: Types.ObjectId, ref: 'Ingredient' }, quantity: Number, unit: { type: String, enum: UNITS } }],
    recipe: [recipeLine],
    isCombo: { type: Boolean, default: false },
    comboItems: [{ item: { type: Types.ObjectId, ref: 'MenuItem' }, quantity: { type: Number, default: 1 }, _id: false }],
    // Per-branch availability & price override (restaurant-specific menus).
    branchOverrides: [{ branch: { type: Types.ObjectId, ref: 'Branch' }, price: Number, isAvailable: { type: Boolean, default: true }, _id: false }],
    // Availability schedule, e.g. breakfast items 07:00-11:00 on all days.
    schedule: { days: { type: [Number], default: [0, 1, 2, 3, 4, 5, 6] }, from: String, to: String },
    tags: [String],
    isActive: { type: Boolean, default: true },
    isDeleted: { type: Boolean, default: false },
    priceHistory: [{ price: Number, changedAt: Date, by: { type: Types.ObjectId, ref: 'User' }, _id: false }],
  },
  { timestamps: true },
);
menuItemSchema.index({ restaurant: 1, category: 1, isActive: 1 });
menuItemSchema.index({ restaurant: 1, name: 'text', tags: 'text' });
export const MenuItem = model('MenuItem', menuItemSchema);
