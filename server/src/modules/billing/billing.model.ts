import { Schema, model, Types } from 'mongoose';

const invoiceSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    branch: { type: Types.ObjectId, ref: 'Branch', required: true },
    order: { type: Types.ObjectId, ref: 'Order', required: true },
    number: { type: String, required: true },
    // `active` is unset when voided; the partial unique index forbids two live invoices per order (rule 11).
    active: { type: Boolean, default: true },
    orderNumber: String,
    orderType: String,
    tableName: String,
    customer: { type: Types.ObjectId, ref: 'Customer' },
    customerName: String,
    customerPhone: String,
    items: [{ name: String, variant: String, addons: [String], quantity: Number, unitPrice: Number, taxRate: Number, lineTotal: Number, _id: false }],
    subtotal: Number,
    discount: Number,
    discountReason: String,
    taxes: [{ name: String, amount: Number, _id: false }],
    taxTotal: Number,
    serviceCharge: Number,
    deliveryCharge: Number,
    packagingCharge: Number,
    roundOff: Number,
    grandTotal: { type: Number, required: true },
    paidAmount: { type: Number, default: 0 },
    refundedAmount: { type: Number, default: 0 },
    status: { type: String, enum: ['UNPAID', 'PARTIAL', 'PAID', 'PARTIALLY_REFUNDED', 'REFUNDED', 'VOID'], default: 'UNPAID' },
    voidReason: String,
    issuedBy: { type: Types.ObjectId, ref: 'User' },
    printCount: { type: Number, default: 0 },
  },
  { timestamps: true },
);
invoiceSchema.index({ branch: 1, number: 1 }, { unique: true });
invoiceSchema.index({ order: 1 }, { unique: true, partialFilterExpression: { active: true } });
invoiceSchema.index({ branch: 1, createdAt: -1 });
export const Invoice = model('Invoice', invoiceSchema);

export const PAYMENT_METHODS = ['CASH', 'UPI', 'CARD', 'ONLINE', 'WALLET', 'LOYALTY', 'CREDIT'] as const;

const paymentSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    branch: { type: Types.ObjectId, ref: 'Branch', required: true },
    invoice: { type: Types.ObjectId, ref: 'Invoice', required: true, index: true },
    order: { type: Types.ObjectId, ref: 'Order' },
    number: String,
    kind: { type: String, enum: ['PAYMENT', 'REFUND'], default: 'PAYMENT' },
    method: { type: String, enum: PAYMENT_METHODS, required: true },
    amount: { type: Number, required: true }, // negative for refunds
    tendered: Number,
    change: Number,
    reference: String,
    // Client-generated key; the unique index makes double-submits harmless (rule 11).
    idempotencyKey: { type: String, required: true },
    reason: String,
    approvedBy: { type: Types.ObjectId, ref: 'User' },
    user: { type: Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
paymentSchema.index({ idempotencyKey: 1 }, { unique: true });
paymentSchema.index({ branch: 1, createdAt: -1 });
export const Payment = model('Payment', paymentSchema);

const couponSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    code: { type: String, required: true, uppercase: true, trim: true },
    description: String,
    type: { type: String, enum: ['PERCENT', 'FLAT'], required: true },
    value: { type: Number, required: true, min: 0 },
    minOrderValue: { type: Number, default: 0 },
    maxDiscount: Number,
    validFrom: Date,
    validTo: Date,
    usageLimit: Number,
    usedCount: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);
couponSchema.index({ restaurant: 1, code: 1 }, { unique: true });
export const Coupon = model('Coupon', couponSchema);
