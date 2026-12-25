import { Schema, model, Types } from 'mongoose';
import { UNITS } from './units';

/** Ingredient master, shared by all branches of a restaurant. */
const ingredientSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    name: { type: String, required: true, trim: true },
    sku: { type: String, trim: true, uppercase: true },
    category: { type: String, required: true, trim: true },
    unit: { type: String, enum: UNITS, required: true },
    // Last purchase cost per stock unit; branch stock keeps its own weighted average.
    costPerUnit: { type: Number, default: 0, min: 0 },
    isPerishable: { type: Boolean, default: false },
    shelfLifeDays: Number,
    defaultMinLevel: { type: Number, default: 0 },
    defaultReorderLevel: { type: Number, default: 0 },
    defaultMaxLevel: { type: Number, default: 0 },
    preferredSupplier: { type: Types.ObjectId, ref: 'Supplier' },
    // Barcodes that identify this ingredient. Each code stands for one pack of `packQty` stock units
    // (a 5 kg rice bag, a 1 l oil can). Real product codes are linked by scanning; internal ones are generated.
    barcodes: [{
      code: { type: String, required: true, trim: true, uppercase: true },
      packQty: { type: Number, default: 1, min: 0.001 },
      label: { type: String, trim: true },
      isInternal: { type: Boolean, default: false },
      _id: false,
    }],
    isActive: { type: Boolean, default: true },
    costHistory: [{ cost: Number, at: Date, source: String, _id: false }],
  },
  { timestamps: true },
);
ingredientSchema.index({ restaurant: 1, name: 1 }, { unique: true });
ingredientSchema.index({ restaurant: 1, sku: 1 }, { unique: true, partialFilterExpression: { sku: { $type: 'string' } } });
// A barcode can belong to only one ingredient within a restaurant.
ingredientSchema.index({ restaurant: 1, 'barcodes.code': 1 }, { unique: true, partialFilterExpression: { 'barcodes.code': { $exists: true } } });
export const Ingredient = model('Ingredient', ingredientSchema);

/** Per-branch stock position (business rule 1: separate inventory per branch). */
const stockSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    branch: { type: Types.ObjectId, ref: 'Branch', required: true },
    ingredient: { type: Types.ObjectId, ref: 'Ingredient', required: true },
    quantity: { type: Number, default: 0 },
    avgCost: { type: Number, default: 0 },
    minLevel: { type: Number, default: 0 },
    reorderLevel: { type: Number, default: 0 },
    maxLevel: { type: Number, default: 0 },
    lastMovementAt: Date,
  },
  { timestamps: true, collection: 'inventory' },
);
stockSchema.index({ branch: 1, ingredient: 1 }, { unique: true });
stockSchema.index({ branch: 1, quantity: 1 });
export const Stock = model('Stock', stockSchema);

/** Batch/lot tracking with expiry; consumed first-expiry-first-out. */
const batchSchema = new Schema(
  {
    branch: { type: Types.ObjectId, ref: 'Branch', required: true },
    ingredient: { type: Types.ObjectId, ref: 'Ingredient', required: true },
    batchNo: { type: String, required: true },
    // Internal EAN-13 lot label (28…), printed at receipt so a scan identifies ingredient + batch + expiry.
    barcode: { type: String },
    receivedQty: Number,
    remainingQty: { type: Number, required: true },
    unitCost: Number,
    expiryDate: Date,
    receivedAt: { type: Date, default: Date.now },
    grn: { type: Types.ObjectId, ref: 'GoodsReceivedNote' },
  },
  { timestamps: true },
);
batchSchema.index({ branch: 1, ingredient: 1, remainingQty: 1, expiryDate: 1 });
batchSchema.index({ branch: 1, expiryDate: 1 });
batchSchema.index({ barcode: 1 }, { unique: true, partialFilterExpression: { barcode: { $type: 'string' } } });
export const StockBatch = model('StockBatch', batchSchema);

export const MOVEMENT_TYPES = [
  'OPENING', 'PURCHASE', 'SALE', 'REVERSAL', 'ADJUSTMENT', 'WASTAGE', 'DAMAGE', 'EXPIRED',
  'TRANSFER_IN', 'TRANSFER_OUT', 'PURCHASE_RETURN', 'AUDIT',
] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

/** Immutable stock ledger (business rule 2). Every quantity change has exactly one movement. */
const movementSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    branch: { type: Types.ObjectId, ref: 'Branch', required: true },
    ingredient: { type: Types.ObjectId, ref: 'Ingredient', required: true },
    type: { type: String, enum: MOVEMENT_TYPES, required: true },
    quantity: { type: Number, required: true }, // signed: + in, - out
    unitCost: { type: Number, default: 0 },
    value: { type: Number, default: 0 },
    balanceAfter: { type: Number, required: true },
    refType: String,
    refId: Types.ObjectId,
    refNumber: String,
    batchNo: String,
    reason: String,
    user: { type: Types.ObjectId, ref: 'User' },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'stockMovements' },
);
movementSchema.index({ branch: 1, ingredient: 1, createdAt: -1 });
movementSchema.index({ branch: 1, type: 1, createdAt: -1 });
movementSchema.index({ refType: 1, refId: 1 });
export const StockMovement = model('StockMovement', movementSchema);

/** Physical stock audit / reconciliation sheet. */
const auditSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    branch: { type: Types.ObjectId, ref: 'Branch', required: true },
    number: String,
    status: { type: String, enum: ['COMPLETED'], default: 'COMPLETED' },
    notes: String,
    lines: [{
      ingredient: { type: Types.ObjectId, ref: 'Ingredient' },
      name: String, unit: String,
      systemQty: Number, countedQty: Number, variance: Number, varianceValue: Number,
      _id: false,
    }],
    totalVarianceValue: Number,
    user: { type: Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
export const StockAudit = model('StockAudit', auditSchema);
