import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { authorize, requireBranch } from '../../core/auth';
import { crudRouter } from '../../core/crud';
import { ApiError, created, ok } from '../../core/http';
import { paginate, parseList } from '../../core/query';
import type { Filter } from '../../core/types';
import { objectId, validateBody } from '../../core/validate';
import { audit } from '../audit/audit.service';
import { nextNumber } from '../common/counter.model';
import { notify } from '../notifications/notification.service';
import { Attendance, Employee, Leave, Payroll, Roster, SalaryAdvance, Shift } from './hr.model';
import * as svc from './hr.service';

const date = () => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const month = () => z.string().regex(/^\d{4}-\d{2}$/, 'Use YYYY-MM');

/* ---------------- Employees ---------------- */
export const employeeRouter = Router();
employeeRouter.use(requireBranch);

const employeeSchema = z.object({
  department: objectId(), user: objectId().optional(), firstName: z.string().min(2), lastName: z.string().optional(),
  phone: z.string().min(10).max(15), email: z.string().optional(), gender: z.enum(['MALE', 'FEMALE', 'OTHER']).optional(),
  dob: z.coerce.date().optional(), address: z.string().optional(), emergencyContact: z.string().optional(),
  designation: z.string().min(2), employmentType: z.enum(['FULL_TIME', 'PART_TIME', 'CONTRACT']).optional(),
  joiningDate: z.coerce.date(), status: z.enum(['ACTIVE', 'ON_LEAVE', 'RESIGNED', 'TERMINATED']).optional(),
  defaultShift: objectId().optional(), weeklyOff: z.coerce.number().int().min(0).max(6).optional(), isDeliveryPartner: z.boolean().optional(),
  salary: z.object({
    basic: z.coerce.number().min(0), hra: z.coerce.number().min(0).default(0), allowances: z.coerce.number().min(0).default(0),
    overtimeRatePerHour: z.coerce.number().min(0).default(0), pfApplicable: z.boolean().default(false), professionalTax: z.coerce.number().min(0).default(200),
  }).optional(),
  bank: z.object({ accountName: z.string().optional(), accountNumber: z.string().optional(), ifsc: z.string().optional() }).optional(),
  documents: z.array(z.object({ name: z.string(), url: z.string(), uploadedAt: z.coerce.date().optional() })).optional(),
});

crudRouter({
  model: Employee, module: 'employees', name: 'Employee', scope: 'branch', defaultSort: 'firstName',
  searchFields: ['firstName', 'lastName', 'employeeId', 'phone', 'designation'], filterKeys: ['status', 'department', 'isDeliveryPartner'],
  populate: ['department', 'defaultShift'], schema: employeeSchema,
  beforeCreate: async (req, data) => ({ ...data, employeeId: await nextNumber(`EMP:${req.auth!.restaurantId}`, 'EMP', undefined, 4) }),
}, employeeRouter);

/* ---------------- Shifts & weekly schedule ---------------- */
export const shiftRouter = Router();
shiftRouter.use(requireBranch);

shiftRouter.get('/roster', authorize('attendance', 'view'), async (req, res) => {
  const from = String(req.query.from), to = String(req.query.to);
  ok(res, await Roster.find({ branch: req.branchId, date: { $gte: from, $lte: to } }).populate('shift', 'name startTime endTime color').lean());
});

shiftRouter.put('/roster', authorize('attendance', 'edit'),
  validateBody(z.object({ entries: z.array(z.object({ employee: objectId(), date: date(), shift: objectId().nullable().optional(), isOff: z.boolean().optional(), station: z.string().optional() })) })),
  async (req, res) => {
    const ops = req.body.entries.map((e: { employee: string; date: string; shift?: string | null; isOff?: boolean; station?: string }) => ({
      updateOne: { filter: { employee: e.employee, date: e.date }, update: { $set: { branch: req.branchId, shift: e.shift ?? null, isOff: !!e.isOff, station: e.station } }, upsert: true },
    }));
    if (ops.length) await Roster.bulkWrite(ops);
    ok(res, { saved: ops.length });
  });

crudRouter({
  model: Shift, module: 'attendance', name: 'Shift', scope: 'branch', defaultSort: 'startTime',
  schema: z.object({ name: z.string().min(2), startTime: z.string().regex(/^\d{2}:\d{2}$/), endTime: z.string().regex(/^\d{2}:\d{2}$/), breakMinutes: z.coerce.number().min(0).optional(), color: z.string().optional(), isActive: z.boolean().optional() }),
}, shiftRouter);

/* ---------------- Attendance ---------------- */
export const attendanceRouter = Router();
attendanceRouter.use(requireBranch);

/** Daily register: every active employee with their record (or absent) for the date. */
attendanceRouter.get('/daily', authorize('attendance', 'view'), async (req, res) => {
  const day = String(req.query.date || svc.ymd());
  const [emps, recs, leaves] = await Promise.all([
    Employee.find({ branch: req.branchId, status: { $in: ['ACTIVE', 'ON_LEAVE'] } }).select('firstName lastName employeeId designation department').populate('department', 'name').sort('firstName').lean(),
    Attendance.find({ branch: req.branchId, date: day }).lean(),
    Leave.find({ branch: req.branchId, status: 'APPROVED', from: { $lte: day }, to: { $gte: day } }).lean(),
  ]);
  ok(res, emps.map((e) => {
    const rec = recs.find((r) => String(r.employee) === String(e._id));
    const onLeave = leaves.find((l) => String(l.employee) === String(e._id));
    return { employee: e, record: rec ?? null, status: rec?.status ?? (onLeave ? 'LEAVE' : 'ABSENT') };
  }));
});

attendanceRouter.get('/summary', authorize('attendance', 'view'), async (req, res) => {
  const day = String(req.query.date || svc.ymd());
  const [total, byStatus, leave] = await Promise.all([
    Employee.countDocuments({ branch: req.branchId, status: 'ACTIVE' }),
    Attendance.aggregate([{ $match: { branch: new Types.ObjectId(req.branchId), date: day } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    Leave.countDocuments({ branch: req.branchId, status: 'APPROVED', from: { $lte: day }, to: { $gte: day } }),
  ]);
  const m = Object.fromEntries(byStatus.map((b) => [b._id, b.n]));
  const present = (m.PRESENT ?? 0) + (m.LATE ?? 0) + (m.HALF_DAY ?? 0);
  ok(res, { total, present, late: m.LATE ?? 0, halfDay: m.HALF_DAY ?? 0, onLeave: leave, absent: Math.max(0, total - present - leave) });
});

attendanceRouter.post('/check-in', authorize('attendance', 'create'), validateBody(z.object({ employee: objectId() })), async (req, res) => {
  created(res, await svc.checkIn(req.auth!.restaurantId, req.branchId!, req.body.employee, req.auth!.userId));
});

attendanceRouter.post('/check-out', authorize('attendance', 'create'), validateBody(z.object({ employee: objectId() })), async (req, res) => {
  ok(res, await svc.checkOut(req.branchId!, req.body.employee));
});

/** Manual marking (e.g. ABSENT/HALF_DAY) by HR. Still one record per employee per day. */
attendanceRouter.post('/mark', authorize('attendance', 'edit'),
  validateBody(z.object({ employee: objectId(), date: date(), status: z.enum(['PRESENT', 'LATE', 'HALF_DAY', 'ABSENT', 'LEAVE']), checkIn: z.coerce.date().optional(), checkOut: z.coerce.date().optional(), notes: z.string().optional() })),
  async (req, res) => {
    const set: Filter = { ...req.body, restaurant: req.auth!.restaurantId, branch: req.branchId, markedBy: req.auth!.userId };
    if (req.body.checkIn && req.body.checkOut) Object.assign(set, svc.evaluate({ date: req.body.date, checkIn: req.body.checkIn, checkOut: req.body.checkOut }), { status: req.body.status });
    const rec = await Attendance.findOneAndUpdate({ employee: req.body.employee, date: req.body.date }, { $set: set }, { upsert: true, returnDocument: 'after' });
    await audit(req, { module: 'attendance', action: 'mark', entityId: rec._id, summary: `Marked ${req.body.status} for ${req.body.date}` });
    ok(res, rec);
  });

attendanceRouter.post('/:id/correction', authorize('attendance', 'create'),
  validateBody(z.object({ checkIn: z.coerce.date(), checkOut: z.coerce.date().optional(), reason: z.string().min(5) })),
  async (req, res) => {
    const rec = await Attendance.findOneAndUpdate({ _id: req.params.id, branch: req.branchId }, { $set: { correction: { ...req.body, status: 'PENDING', requestedBy: req.auth!.userId } } }, { returnDocument: 'after' });
    if (!rec) throw ApiError.notFound('Attendance');
    await notify({ restaurant: req.auth!.restaurantId, branch: req.branchId, module: 'attendance', title: 'Attendance correction requested', message: req.body.reason, link: '/attendance' });
    ok(res, rec);
  });

attendanceRouter.post('/:id/correction/review', authorize('attendance', 'approve'), validateBody(z.object({ approve: z.boolean() })), async (req, res) => {
  const rec = await Attendance.findOne({ _id: req.params.id, branch: req.branchId });
  if (!rec?.correction || rec.correction.status !== 'PENDING') throw ApiError.badRequest('No pending correction');
  const before = rec.toObject();
  rec.correction.status = req.body.approve ? 'APPROVED' : 'REJECTED';
  rec.correction.reviewedBy = req.auth!.userId as never;
  rec.correction.reviewedAt = new Date();
  if (req.body.approve) {
    rec.checkIn = rec.correction.checkIn ?? rec.checkIn;
    if (rec.correction.checkOut) rec.checkOut = rec.correction.checkOut;
    rec.lateMinutes = 0;
    Object.assign(rec, svc.evaluate(rec));
  }
  await rec.save();
  await audit(req, { module: 'attendance', action: 'correction_review', entityId: rec._id, summary: `Correction ${rec.correction.status}`, before, after: rec });
  ok(res, rec);
});

attendanceRouter.get('/corrections', authorize('attendance', 'approve'), async (req, res) => {
  ok(res, await Attendance.find({ branch: req.branchId, 'correction.status': 'PENDING' }).populate('employee', 'firstName lastName employeeId').lean());
});

/** Monthly attendance report: per-employee counts. */
attendanceRouter.get('/monthly', authorize('attendance', 'view'), async (req, res) => {
  const m = String(req.query.month || svc.ymd().slice(0, 7));
  const rows = await Attendance.aggregate([
    { $match: { branch: new Types.ObjectId(req.branchId), date: { $regex: `^${m}` } } },
    { $group: {
      _id: '$employee',
      present: { $sum: { $cond: [{ $eq: ['$status', 'PRESENT'] }, 1, 0] } }, late: { $sum: { $cond: [{ $eq: ['$status', 'LATE'] }, 1, 0] } },
      halfDay: { $sum: { $cond: [{ $eq: ['$status', 'HALF_DAY'] }, 1, 0] } }, absent: { $sum: { $cond: [{ $eq: ['$status', 'ABSENT'] }, 1, 0] } },
      workedHours: { $sum: { $divide: ['$workedMinutes', 60] } }, overtimeHours: { $sum: { $divide: ['$overtimeMinutes', 60] } }, lateMinutes: { $sum: '$lateMinutes' },
    } },
    { $lookup: { from: 'employees', localField: '_id', foreignField: '_id', as: 'employee' } },
    { $unwind: '$employee' },
    { $project: { 'employee.firstName': 1, 'employee.lastName': 1, 'employee.employeeId': 1, 'employee.designation': 1, present: 1, late: 1, halfDay: 1, absent: 1, workedHours: { $round: ['$workedHours', 1] }, overtimeHours: { $round: ['$overtimeHours', 1] }, lateMinutes: 1 } },
    { $sort: { 'employee.firstName': 1 } },
  ]);
  ok(res, rows);
});

/* ---------------- Leave ---------------- */
export const leaveRouter = Router();
leaveRouter.use(requireBranch);

leaveRouter.get('/', authorize('attendance', 'view'), async (req, res) => {
  const p = parseList(req);
  const f: Filter = { branch: req.branchId };
  if (req.query.status) f.status = req.query.status;
  if (req.query.employee) f.employee = req.query.employee;
  const { items, meta } = await paginate(Leave, f, p, { populate: [{ path: 'employee', select: 'firstName lastName employeeId' }, { path: 'reviewedBy', select: 'name' }] as never });
  ok(res, items, meta);
});

leaveRouter.post('/', authorize('attendance', 'create'),
  validateBody(z.object({ employee: objectId(), type: z.enum(['CASUAL', 'SICK', 'EARNED', 'UNPAID']), from: date(), to: date(), halfDay: z.boolean().optional(), reason: z.string().min(3) })),
  async (req, res) => {
    if (req.body.to < req.body.from) throw ApiError.badRequest('End date is before start date');
    const overlap = await Leave.exists({ employee: req.body.employee, status: { $in: ['PENDING', 'APPROVED'] }, from: { $lte: req.body.to }, to: { $gte: req.body.from } });
    if (overlap) throw ApiError.conflict('Overlapping leave already exists');
    const days = req.body.halfDay ? 0.5 : Math.round((new Date(req.body.to).getTime() - new Date(req.body.from).getTime()) / 86400_000) + 1;
    const leave = await Leave.create({ ...req.body, days, restaurant: req.auth!.restaurantId, branch: req.branchId });
    await notify({ restaurant: req.auth!.restaurantId, branch: req.branchId, module: 'attendance', title: 'Leave request pending approval', message: `${req.body.type} · ${days} day(s)`, link: '/attendance?tab=leave' });
    created(res, leave);
  });

leaveRouter.post('/:id/review', authorize('attendance', 'approve'), validateBody(z.object({ approve: z.boolean(), note: z.string().optional() })), async (req, res) => {
  const l = await Leave.findOne({ _id: req.params.id, branch: req.branchId });
  if (!l || l.status !== 'PENDING') throw ApiError.badRequest('Leave is not pending');
  l.status = req.body.approve ? 'APPROVED' : 'REJECTED';
  l.reviewedBy = req.auth!.userId as never; l.reviewNote = req.body.note;
  await l.save();
  await audit(req, { module: 'attendance', action: 'leave_review', entityId: l._id, summary: `Leave ${l.status}` });
  ok(res, l);
});

/* ---------------- Payroll ---------------- */
export const payrollRouter = Router();
payrollRouter.use(requireBranch);

payrollRouter.get('/', authorize('payroll', 'view'), async (req, res) => {
  const f: Filter = { branch: req.branchId };
  if (req.query.month) f.month = req.query.month;
  if (req.query.employee) f.employee = req.query.employee;
  ok(res, await Payroll.find(f).populate('employee', 'firstName lastName employeeId designation bank').sort('-month').limit(500).lean());
});

payrollRouter.post('/generate', authorize('payroll', 'create'), validateBody(z.object({ month: month(), bonuses: z.record(z.string(), z.coerce.number().min(0)).optional() })), async (req, res) => {
  const emps = await Employee.find({ branch: req.branchId, status: { $in: ['ACTIVE', 'ON_LEAVE'] } }).select('_id').lean();
  const out = [];
  for (const e of emps) out.push(await svc.computePayroll(req.auth!.restaurantId, req.branchId!, String(e._id), req.body.month, req.body.bonuses?.[String(e._id)] ?? 0));
  await audit(req, { module: 'payroll', action: 'generate', summary: `Payroll generated for ${req.body.month} (${out.length} employees)` });
  ok(res, out);
});

payrollRouter.post('/approve', authorize('payroll', 'approve'), validateBody(z.object({ ids: z.array(objectId()).min(1) })), async (req, res) => {
  const r = await Payroll.updateMany({ _id: { $in: req.body.ids }, branch: req.branchId, status: 'DRAFT' }, { $set: { status: 'APPROVED', approvedBy: req.auth!.userId } });
  await audit(req, { module: 'payroll', action: 'approve', summary: `Approved ${r.modifiedCount} payslip(s)` });
  ok(res, { approved: r.modifiedCount });
});

payrollRouter.post('/:id/pay', authorize('payroll', 'approve'), validateBody(z.object({ reference: z.string().optional() })), async (req, res) => {
  const p = await svc.markPayrollPaid(String(req.params.id), req.branchId!, req.body.reference);
  await audit(req, { module: 'payroll', action: 'pay', entityId: p._id, summary: `Salary paid ₹${p.net} (${p.month})` });
  ok(res, p);
});

payrollRouter.get('/:id/slip', authorize('payroll', 'view'), async (req, res) => {
  const p = await Payroll.findOne({ _id: req.params.id, branch: req.branchId }).populate({ path: 'employee', populate: { path: 'department', select: 'name' } }).populate('branch', 'name address').lean();
  if (!p) throw ApiError.notFound('Payslip');
  ok(res, p);
});

payrollRouter.get('/advances', authorize('payroll', 'view'), async (req, res) => {
  ok(res, await SalaryAdvance.find({ branch: req.branchId }).populate('employee', 'firstName lastName employeeId').sort('-date').lean());
});

payrollRouter.post('/advances', authorize('payroll', 'approve'),
  validateBody(z.object({ employee: objectId(), amount: z.coerce.number().positive(), monthlyRecovery: z.coerce.number().positive(), reason: z.string().optional() })),
  async (req, res) => {
    const a = await SalaryAdvance.create({ ...req.body, restaurant: req.auth!.restaurantId, branch: req.branchId, user: req.auth!.userId });
    await audit(req, { module: 'payroll', action: 'advance', entityId: a._id, summary: `Salary advance ₹${a.amount}` });
    created(res, a);
  });

