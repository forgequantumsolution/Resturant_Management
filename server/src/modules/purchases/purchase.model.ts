import { Schema, model, Types } from 'mongoose';

export const PO_STATUS = ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CLOSED', 'CANCELLED'] as const;

const poItemSchema = new Schema({
  ingredient: { type: Types.ObjectId, ref: 'Ingredient', required: true },
  name: String,
  unit: String,
  quantity: { type: Number, required: true, min: 0.001 },
  unitPrice: { type: Number, required: true, min: 0 },
  taxRate: { type: Number, default: 0 },
  receivedQty: { type: Number, default: 0 },
  returnedQty: { type: Number, default: 0 },
  total: Number,
});

const purchaseOrderSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    branch: { type: Types.ObjectId, ref: 'Branch', required: true },
    supplier: { type: Types.ObjectId, ref: 'Supplier', required: true },
    number: { type: String, required: true },
    status: { type: String, enum: PO_STATUS, default: 'DRAFT' },
    expectedDate: Date,
    items: [poItemSchema],
    subtotal: Number,
    taxTotal: Number,
    grandTotal: Number,
    notes: String,
    requestedBy: { type: Types.ObjectId, ref: 'User' },
    approvedBy: { type: Types.ObjectId, ref: 'User' },
    approvedAt: Date,
    rejectionReason: String,
    // Supplier invoice details & payment tracking
    invoice: { number: String, date: Date, amount: Number, dueDate: Date },
    paidAmount: { type: Number, default: 0 },
    paymentStatus: { type: String, enum: ['UNBILLED', 'UNPAID', 'PARTIAL', 'PAID'], default: 'UNBILLED' },
    timeline: [{ status: String, at: Date, by: { type: Types.ObjectId, ref: 'User' }, note: String, _id: false }],
  },
  { timestamps: true, collection: 'purchaseOrders' },
);
purchaseOrderSchema.index({ branch: 1, number: 1 }, { unique: true });
purchaseOrderSchema.index({ branch: 1, status: 1, createdAt: -1 });
purchaseOrderSchema.index({ supplier: 1, createdAt: -1 });
export const PurchaseOrder = model('PurchaseOrder', purchaseOrderSchema);

const grnSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    branch: { type: Types.ObjectId, ref: 'Branch', required: true },
    purchaseOrder: { type: Types.ObjectId, ref: 'PurchaseOrder', required: true, index: true },
    supplier: { type: Types.ObjectId, ref: 'Supplier', required: true },
    number: { type: String, required: true },
    items: [{
      ingredient: { type: Types.ObjectId, ref: 'Ingredient' }, name: String, unit: String,
      receivedQty: Number, acceptedQty: Number, rejectedQty: Number, unitPrice: Number,
      batchNo: String, expiryDate: Date, qcNotes: String, _id: false,
    }],
    qcStatus: { type: String, enum: ['PASSED', 'PARTIAL', 'FAILED'], default: 'PASSED' },
    totalValue: Number,
    notes: String,
    receivedBy: { type: Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, collection: 'goodsReceivedNotes' },
);
export const GoodsReceivedNote = model('GoodsReceivedNote', grnSchema);

const returnSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    branch: { type: Types.ObjectId, ref: 'Branch', required: true },
    purchaseOrder: { type: Types.ObjectId, ref: 'PurchaseOrder', required: true },
    supplier: { type: Types.ObjectId, ref: 'Supplier', required: true },
    number: String,
    items: [{ ingredient: { type: Types.ObjectId, ref: 'Ingredient' }, name: String, quantity: Number, unitPrice: Number, _id: false }],
    totalValue: Number,
    reason: String,
    user: { type: Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, collection: 'purchaseReturns' },
);
export const PurchaseReturn = model('PurchaseReturn', returnSchema);
