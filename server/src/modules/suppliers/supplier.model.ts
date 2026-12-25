import { Schema, model, Types } from 'mongoose';

const supplierSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    name: { type: String, required: true, trim: true },
    code: { type: String, uppercase: true, trim: true },
    contactPerson: String,
    phone: { type: String, required: true },
    email: String,
    address: String,
    gstin: String,
    paymentTermsDays: { type: Number, default: 30 },
    bankDetails: String,
    // Supplier ⇄ ingredient mapping with negotiated price
    products: [{ ingredient: { type: Types.ObjectId, ref: 'Ingredient' }, price: Number, leadTimeDays: Number, _id: false }],
    // Payable balance, maintained transactionally by invoices, returns and payments.
    outstanding: { type: Number, default: 0 },
    rating: { type: Number, min: 0, max: 5, default: 4 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);
supplierSchema.index({ restaurant: 1, name: 1 }, { unique: true });
export const Supplier = model('Supplier', supplierSchema);

const supplierPaymentSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    branch: { type: Types.ObjectId, ref: 'Branch' },
    supplier: { type: Types.ObjectId, ref: 'Supplier', required: true, index: true },
    purchaseOrder: { type: Types.ObjectId, ref: 'PurchaseOrder' },
    number: String,
    amount: { type: Number, required: true, min: 0.01 },
    method: { type: String, enum: ['CASH', 'BANK_TRANSFER', 'UPI', 'CHEQUE', 'CARD'], required: true },
    reference: String,
    paidAt: { type: Date, default: Date.now },
    notes: String,
    user: { type: Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
export const SupplierPayment = model('SupplierPayment', supplierPaymentSchema);
