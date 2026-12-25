import { Schema, model, Types } from 'mongoose';

export const ORDER_STATUS = ['NEW', 'ACCEPTED', 'PREPARING', 'READY', 'SERVED', 'COMPLETED', 'CANCELLED'] as const;
export const ITEM_STATUS = ['PENDING', 'NEW', 'ACCEPTED', 'PREPARING', 'READY', 'SERVED', 'CANCELLED'] as const;
export const ORDER_TYPES = ['DINE_IN', 'TAKEAWAY', 'DELIVERY'] as const;
export const DELIVERY_STATUS = ['PENDING', 'ASSIGNED', 'PICKED_UP', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED'] as const;

/**
 * Order lines are embedded: they are always read and written with their order, which keeps
 * price/tax snapshots atomic with the order total (business rule 12).
 */
const orderItemSchema = new Schema({
  menuItem: { type: Types.ObjectId, ref: 'MenuItem', required: true },
  name: { type: String, required: true },
  category: String,
  variant: { name: String, price: Number, recipeMultiplier: { type: Number, default: 1 } },
  addons: [{ name: String, price: Number, _id: false }],
  quantity: { type: Number, required: true, min: 1 },
  unitPrice: { type: Number, required: true },
  taxRate: { type: Number, required: true },
  lineTotal: { type: Number, required: true },
  notes: String,
  status: { type: String, enum: ITEM_STATUS, default: 'PENDING' },
  kot: { type: Types.ObjectId, ref: 'KitchenTicket' },
  stockDeducted: { type: Boolean, default: false },
  cancelledReason: String,
  addedBy: { type: Types.ObjectId, ref: 'User' },
});

const orderSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    branch: { type: Types.ObjectId, ref: 'Branch', required: true },
    number: { type: String, required: true },
    type: { type: String, enum: ORDER_TYPES, required: true },
    source: { type: String, enum: ['POS', 'WAITER', 'ONLINE', 'PHONE'], default: 'POS' },
    table: { type: Types.ObjectId, ref: 'Table' },
    tableName: String,
    guests: Number,
    customer: { type: Types.ObjectId, ref: 'Customer' },
    customerName: String,
    customerPhone: String,
    waiter: { type: Types.ObjectId, ref: 'User' },
    status: { type: String, enum: ORDER_STATUS, default: 'NEW' },
    priority: { type: String, enum: ['NORMAL', 'HIGH', 'RUSH'], default: 'NORMAL' },
    items: [orderItemSchema],
    // Pricing snapshot (recomputed whenever items or discount change)
    subtotal: { type: Number, default: 0 },
    discount: { type: { type: String, enum: ['PERCENT', 'FLAT'] }, value: Number, amount: { type: Number, default: 0 }, reason: String, coupon: String },
    taxes: [{ name: String, amount: Number, _id: false }],
    taxTotal: { type: Number, default: 0 },
    serviceCharge: { type: Number, default: 0 },
    deliveryCharge: { type: Number, default: 0 },
    packagingCharge: { type: Number, default: 0 },
    roundOff: { type: Number, default: 0 },
    grandTotal: { type: Number, default: 0 },
    paidAmount: { type: Number, default: 0 },
    paymentStatus: { type: String, enum: ['UNPAID', 'PARTIAL', 'PAID', 'REFUNDED'], default: 'UNPAID' },
    invoice: { type: Types.ObjectId, ref: 'Invoice' },
    delivery: {
      address: String, landmark: String, partner: { type: Types.ObjectId, ref: 'Employee' }, partnerName: String,
      status: { type: String, enum: DELIVERY_STATUS }, eta: Date, assignedAt: Date, pickedAt: Date, deliveredAt: Date, distanceKm: Number, notes: String,
    },
    notes: String,
    cancelledReason: String,
    mergedInto: { type: Types.ObjectId, ref: 'Order' },
    completedAt: Date,
    statusHistory: [{ status: String, at: Date, by: { type: Types.ObjectId, ref: 'User' }, _id: false }],
    createdBy: { type: Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
orderSchema.index({ branch: 1, number: 1 }, { unique: true });
orderSchema.index({ branch: 1, status: 1, createdAt: -1 });
orderSchema.index({ branch: 1, createdAt: -1 });
orderSchema.index({ customer: 1, createdAt: -1 });
orderSchema.index({ branch: 1, type: 1, 'delivery.status': 1 });
export const Order = model('Order', orderSchema);

const kotSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    branch: { type: Types.ObjectId, ref: 'Branch', required: true },
    order: { type: Types.ObjectId, ref: 'Order', required: true, index: true },
    orderNumber: String,
    number: { type: String, required: true },
    orderType: String,
    tableName: String,
    items: [{ orderItem: Types.ObjectId, name: String, variant: String, addons: [String], quantity: Number, notes: String, status: { type: String, default: 'NEW' }, _id: false }],
    status: { type: String, enum: ['NEW', 'ACCEPTED', 'PREPARING', 'READY', 'SERVED', 'CANCELLED'], default: 'NEW' },
    priority: { type: String, enum: ['NORMAL', 'HIGH', 'RUSH'], default: 'NORMAL' },
    chef: { type: Types.ObjectId, ref: 'User' },
    chefName: String,
    estimatedMinutes: Number,
    acceptedAt: Date,
    startedAt: Date,
    readyAt: Date,
    servedAt: Date,
  },
  { timestamps: true, collection: 'kitchenTickets' },
);
kotSchema.index({ branch: 1, status: 1, createdAt: 1 });
export const KitchenTicket = model('KitchenTicket', kotSchema);
