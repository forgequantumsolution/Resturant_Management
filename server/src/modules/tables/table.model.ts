import { Schema, model, Types } from 'mongoose';

export const TABLE_STATUS = ['AVAILABLE', 'RESERVED', 'OCCUPIED', 'CLEANING', 'OUT_OF_SERVICE'] as const;

const tableSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    branch: { type: Types.ObjectId, ref: 'Branch', required: true },
    name: { type: String, required: true, trim: true },
    area: { type: String, default: 'Main Hall' },
    capacity: { type: Number, required: true, min: 1 },
    shape: { type: String, enum: ['square', 'round', 'rect'], default: 'square' },
    position: { x: { type: Number, default: 0 }, y: { type: Number, default: 0 } },
    status: { type: String, enum: TABLE_STATUS, default: 'AVAILABLE' },
    currentOrder: { type: Types.ObjectId, ref: 'Order' },
    mergedInto: { type: Types.ObjectId, ref: 'Table' },
    occupiedAt: Date,
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);
tableSchema.index({ branch: 1, name: 1 }, { unique: true });
export const Table = model('Table', tableSchema);

export const RESERVATION_STATUS = ['WAITLIST', 'PENDING', 'CONFIRMED', 'SEATED', 'COMPLETED', 'CANCELLED', 'NO_SHOW'] as const;

const reservationSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    branch: { type: Types.ObjectId, ref: 'Branch', required: true },
    number: String,
    customer: { type: Types.ObjectId, ref: 'Customer' },
    name: { type: String, required: true },
    phone: { type: String, required: true },
    email: String,
    guests: { type: Number, required: true, min: 1 },
    reservedAt: { type: Date, required: true },
    durationMinutes: { type: Number, default: 90 },
    table: { type: Types.ObjectId, ref: 'Table' },
    status: { type: String, enum: RESERVATION_STATUS, default: 'CONFIRMED' },
    source: { type: String, enum: ['PHONE', 'WALK_IN', 'ONLINE', 'APP'], default: 'PHONE' },
    occasion: String,
    notes: String,
    quotedWaitMinutes: Number,
    seatedAt: Date,
    cancelledReason: String,
    createdBy: { type: Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
reservationSchema.index({ branch: 1, reservedAt: 1 });
reservationSchema.index({ branch: 1, status: 1 });
export const Reservation = model('Reservation', reservationSchema);
