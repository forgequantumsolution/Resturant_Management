import { Schema, model, Types } from 'mongoose';

const addressSchema = new Schema({ label: { type: String, default: 'Home' }, line: String, city: String, pincode: String, landmark: String });

const customerSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    email: { type: String, lowercase: true, trim: true },
    birthday: Date,
    anniversary: Date,
    addresses: [addressSchema],
    preferences: String,
    allergies: String,
    tags: [String],
    tier: { type: String, enum: ['BRONZE', 'SILVER', 'GOLD', 'PLATINUM'], default: 'BRONZE' },
    loyaltyPoints: { type: Number, default: 0, min: 0 },
    totalSpent: { type: Number, default: 0 },
    visits: { type: Number, default: 0 },
    lastVisitAt: Date,
    outstanding: { type: Number, default: 0 },
    marketingOptIn: { type: Boolean, default: true },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);
customerSchema.index({ restaurant: 1, phone: 1 }, { unique: true });
customerSchema.index({ restaurant: 1, totalSpent: -1 });
export const Customer = model('Customer', customerSchema);

const loyaltySchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    branch: { type: Types.ObjectId, ref: 'Branch' },
    customer: { type: Types.ObjectId, ref: 'Customer', required: true, index: true },
    type: { type: String, enum: ['EARN', 'REDEEM', 'ADJUST', 'REVERSE'], required: true },
    points: { type: Number, required: true },
    balanceAfter: Number,
    invoice: { type: Types.ObjectId, ref: 'Invoice' },
    note: String,
    user: { type: Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, collection: 'loyaltyTransactions' },
);
export const LoyaltyTransaction = model('LoyaltyTransaction', loyaltySchema);

const feedbackSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    branch: { type: Types.ObjectId, ref: 'Branch' },
    customer: { type: Types.ObjectId, ref: 'Customer' },
    order: { type: Types.ObjectId, ref: 'Order' },
    rating: { type: Number, min: 1, max: 5, required: true },
    food: { type: Number, min: 1, max: 5 },
    service: { type: Number, min: 1, max: 5 },
    ambience: { type: Number, min: 1, max: 5 },
    comment: String,
  },
  { timestamps: true },
);
feedbackSchema.index({ restaurant: 1, createdAt: -1 });
export const Feedback = model('Feedback', feedbackSchema);

const campaignSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    name: { type: String, required: true },
    channel: { type: String, enum: ['SMS', 'EMAIL'], required: true },
    segment: { type: String, enum: ['ALL', 'NEW', 'REGULAR', 'VIP', 'LAPSED', 'BIRTHDAY_MONTH'], required: true },
    message: { type: String, required: true },
    couponCode: String,
    recipients: Number,
    status: { type: String, enum: ['SENT'], default: 'SENT' },
    user: { type: Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
export const Campaign = model('Campaign', campaignSchema);

/** Tier thresholds by lifetime spend. */
export function tierFor(totalSpent: number) {
  if (totalSpent >= 50000) return 'PLATINUM';
  if (totalSpent >= 20000) return 'GOLD';
  if (totalSpent >= 5000) return 'SILVER';
  return 'BRONZE';
}
