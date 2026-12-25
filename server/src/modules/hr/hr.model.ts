import { Schema, model, Types } from 'mongoose';

const employeeSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    // Business rule 7: every employee belongs to a branch and a department.
    branch: { type: Types.ObjectId, ref: 'Branch', required: true },
    department: { type: Types.ObjectId, ref: 'Department', required: true },
    user: { type: Types.ObjectId, ref: 'User' },
    employeeId: { type: String, required: true },
    firstName: { type: String, required: true, trim: true },
    lastName: { type: String, trim: true },
    phone: { type: String, required: true },
    email: String,
    gender: { type: String, enum: ['MALE', 'FEMALE', 'OTHER'] },
    dob: Date,
    address: String,
    emergencyContact: String,
    designation: { type: String, required: true },
    employmentType: { type: String, enum: ['FULL_TIME', 'PART_TIME', 'CONTRACT'], default: 'FULL_TIME' },
    joiningDate: { type: Date, required: true },
    status: { type: String, enum: ['ACTIVE', 'ON_LEAVE', 'RESIGNED', 'TERMINATED'], default: 'ACTIVE' },
    defaultShift: { type: Types.ObjectId, ref: 'Shift' },
    weeklyOff: { type: Number, default: 1, min: 0, max: 6 }, // 0=Sun … 6=Sat
    isDeliveryPartner: { type: Boolean, default: false },
    salary: {
      basic: { type: Number, default: 0 },
      hra: { type: Number, default: 0 },
      allowances: { type: Number, default: 0 },
      overtimeRatePerHour: { type: Number, default: 0 },
      pfApplicable: { type: Boolean, default: false },
      professionalTax: { type: Number, default: 200 },
    },
    bank: { accountName: String, accountNumber: String, ifsc: String },
    documents: [{ name: String, url: String, uploadedAt: Date }],
  },
  { timestamps: true },
);
employeeSchema.index({ restaurant: 1, employeeId: 1 }, { unique: true });
employeeSchema.index({ branch: 1, status: 1 });
export const Employee = model('Employee', employeeSchema);

const shiftSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    branch: { type: Types.ObjectId, ref: 'Branch', required: true },
    name: { type: String, required: true },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    breakMinutes: { type: Number, default: 30 },
    color: { type: String, default: '#3b82f6' },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);
export const Shift = model('Shift', shiftSchema);

/** Weekly schedule: one shift assignment per employee per day. */
const rosterSchema = new Schema(
  {
    branch: { type: Types.ObjectId, ref: 'Branch', required: true },
    employee: { type: Types.ObjectId, ref: 'Employee', required: true },
    date: { type: String, required: true }, // YYYY-MM-DD
    shift: { type: Types.ObjectId, ref: 'Shift' },
    isOff: { type: Boolean, default: false },
    station: String,
  },
  { timestamps: true },
);
rosterSchema.index({ employee: 1, date: 1 }, { unique: true });
rosterSchema.index({ branch: 1, date: 1 });
export const Roster = model('Roster', rosterSchema);

const attendanceSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    branch: { type: Types.ObjectId, ref: 'Branch', required: true },
    employee: { type: Types.ObjectId, ref: 'Employee', required: true },
    date: { type: String, required: true }, // YYYY-MM-DD in branch local time
    shift: { name: String, startTime: String, endTime: String },
    checkIn: Date,
    checkOut: Date,
    status: { type: String, enum: ['PRESENT', 'LATE', 'HALF_DAY', 'ABSENT', 'LEAVE'], default: 'PRESENT' },
    workedMinutes: { type: Number, default: 0 },
    lateMinutes: { type: Number, default: 0 },
    earlyLeaveMinutes: { type: Number, default: 0 },
    overtimeMinutes: { type: Number, default: 0 },
    notes: String,
    correction: {
      status: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED'] },
      checkIn: Date, checkOut: Date, reason: String,
      requestedBy: { type: Types.ObjectId, ref: 'User' }, reviewedBy: { type: Types.ObjectId, ref: 'User' }, reviewedAt: Date,
    },
    markedBy: { type: Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, collection: 'attendance' },
);
// Business rule 8: no duplicate check-ins – one attendance record per employee per day.
attendanceSchema.index({ employee: 1, date: 1 }, { unique: true });
attendanceSchema.index({ branch: 1, date: 1 });
export const Attendance = model('Attendance', attendanceSchema);

const leaveSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    branch: { type: Types.ObjectId, ref: 'Branch', required: true },
    employee: { type: Types.ObjectId, ref: 'Employee', required: true },
    type: { type: String, enum: ['CASUAL', 'SICK', 'EARNED', 'UNPAID'], required: true },
    from: { type: String, required: true },
    to: { type: String, required: true },
    days: { type: Number, required: true },
    halfDay: { type: Boolean, default: false },
    reason: String,
    status: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'], default: 'PENDING' },
    reviewedBy: { type: Types.ObjectId, ref: 'User' },
    reviewNote: String,
  },
  { timestamps: true },
);
leaveSchema.index({ employee: 1, from: 1 });
export const Leave = model('Leave', leaveSchema);

const advanceSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    branch: { type: Types.ObjectId, ref: 'Branch', required: true },
    employee: { type: Types.ObjectId, ref: 'Employee', required: true },
    amount: { type: Number, required: true, min: 1 },
    recovered: { type: Number, default: 0 },
    monthlyRecovery: { type: Number, required: true },
    date: { type: Date, default: Date.now },
    reason: String,
    user: { type: Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
export const SalaryAdvance = model('SalaryAdvance', advanceSchema);

const payrollSchema = new Schema(
  {
    restaurant: { type: Types.ObjectId, ref: 'Restaurant', required: true },
    branch: { type: Types.ObjectId, ref: 'Branch', required: true },
    employee: { type: Types.ObjectId, ref: 'Employee', required: true },
    month: { type: String, required: true }, // YYYY-MM
    workingDays: Number,
    paidDays: Number,
    lopDays: Number,
    overtimeHours: Number,
    earnings: { basic: Number, hra: Number, allowances: Number, overtime: Number, bonus: Number },
    deductions: { lop: Number, pf: Number, professionalTax: Number, advance: Number, other: Number },
    gross: Number,
    totalDeductions: Number,
    net: Number,
    status: { type: String, enum: ['DRAFT', 'APPROVED', 'PAID'], default: 'DRAFT' },
    paidAt: Date,
    paymentRef: String,
    approvedBy: { type: Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, collection: 'payrolls' },
);
payrollSchema.index({ employee: 1, month: 1 }, { unique: true });
payrollSchema.index({ branch: 1, month: 1 });
export const Payroll = model('Payroll', payrollSchema);
