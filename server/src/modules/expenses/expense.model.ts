import { Schema, model, Types } from 'mongoose';

export const EXPENSE_CATEGORIES = ['RAW_MATERIAL', 'SALARY', 'ELECTRICITY', 'WATER', 'GAS', 'RENT', 'MAINTENANCE', 'TRANSPORT', 'MARKETING', 'PACKAGING', 'MISCELLANEOUS'] as const;

const expenseSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    branch: { type: Types.ObjectId, ref: 'Branch', required: true },
    number: String,
    category: { type: String, enum: EXPENSE_CATEGORIES, required: true },
    title: { type: String, required: true },
    amount: { type: Number, required: true, min: 0.01 },
    taxAmount: { type: Number, default: 0 },
    date: { type: Date, required: true },
    paidTo: String,
    paymentMethod: { type: String, enum: ['CASH', 'BANK_TRANSFER', 'UPI', 'CARD', 'CHEQUE'], default: 'CASH' },
    reference: String,
    status: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED', 'PAID'], default: 'PENDING' },
    attachments: [{ name: String, url: String, _id: false }],
    isRecurring: { type: Boolean, default: false },
    recurrence: { frequency: { type: String, enum: ['WEEKLY', 'MONTHLY'] }, nextDate: Date },
    recurringParent: { type: Types.ObjectId, ref: 'Expense' },
    notes: String,
    createdBy: { type: Types.ObjectId, ref: 'User' },
    approvedBy: { type: Types.ObjectId, ref: 'User' },
    approvedAt: Date,
    paidAt: Date,
    rejectionReason: String,
  },
  { timestamps: true },
);
expenseSchema.index({ branch: 1, date: -1 });
expenseSchema.index({ branch: 1, status: 1 });
expenseSchema.index({ isRecurring: 1, 'recurrence.nextDate': 1 });
export const Expense = model('Expense', expenseSchema);
