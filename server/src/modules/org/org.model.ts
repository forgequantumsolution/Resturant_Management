import { Schema, model, Types } from 'mongoose';

const restaurantSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    legalName: String,
    gstin: String,
    pan: String,
    email: String,
    phone: String,
    address: String,
    logoUrl: String,
    currency: { type: String, default: 'INR' },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);
export const Restaurant = model('Restaurant', restaurantSchema);

const taxSchema = new Schema({ name: String, rate: Number }, { _id: false });

/** Branch-level configuration; every operational document is scoped to a branch. */
const branchSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true, index: true },
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, uppercase: true, trim: true },
    phone: String,
    email: String,
    address: String,
    city: String,
    gstin: String,
    openingTime: { type: String, default: '10:00' },
    closingTime: { type: String, default: '23:00' },
    isActive: { type: Boolean, default: true },
    settings: {
      currency: { type: String, default: 'INR' },
      currencySymbol: { type: String, default: '₹' },
      taxInclusive: { type: Boolean, default: false },
      // GST is split into CGST/SGST for intra-state supply
      taxes: { type: [taxSchema], default: [{ name: 'CGST', rate: 2.5 }, { name: 'SGST', rate: 2.5 }] },
      serviceChargePercent: { type: Number, default: 0 },
      serviceChargeOnTypes: { type: [String], default: ['DINE_IN'] },
      deliveryCharge: { type: Number, default: 40 },
      packagingCharge: { type: Number, default: 0 },
      // Inventory rules (business rules 3, 4, 14)
      deductStockAt: { type: String, enum: ['PREPARING', 'COMPLETED'], default: 'COMPLETED' },
      reverseStockOnCancel: { type: Boolean, default: true },
      blockOrderOnShortage: { type: Boolean, default: false },
      // Dine-in without a table (counter / quick service) is allowed unless the branch requires one
      requireTableForDineIn: { type: Boolean, default: false },
      allowNegativeStock: { type: Boolean, default: true },
      loyaltyEarnPer100: { type: Number, default: 5 },
      loyaltyPointValue: { type: Number, default: 0.25 },
      kdsDelayMinutes: { type: Number, default: 20 },
      invoiceFooter: { type: String, default: 'Thank you for dining with us!' },
      lateGraceMinutes: { type: Number, default: 10 },
    },
  },
  { timestamps: true },
);
branchSchema.index({ restaurant: 1, code: 1 }, { unique: true });
export const Branch = model('Branch', branchSchema);

const departmentSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    name: { type: String, required: true, trim: true },
    description: String,
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);
departmentSchema.index({ restaurant: 1, name: 1 }, { unique: true });
export const Department = model('Department', departmentSchema);
