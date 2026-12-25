import { ApiError } from '../../core/http';
import { round2 } from '../../core/validate';
import { Branch } from '../org/org.model';
import { Attendance, Employee, Leave, Payroll, Roster, SalaryAdvance } from './hr.model';

export const ymd = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const minutesOf = (hm: string) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
const atTime = (date: string, hm: string) => new Date(`${date}T${hm}:00`);

async function shiftFor(employeeId: string, date: string) {
  const roster = await Roster.findOne({ employee: employeeId, date }).populate('shift').lean();
  if (roster?.shift) return roster.shift as unknown as { name: string; startTime: string; endTime: string; breakMinutes: number };
  const emp = await Employee.findById(employeeId).populate('defaultShift').lean();
  return (emp?.defaultShift as unknown as { name: string; startTime: string; endTime: string; breakMinutes: number }) ?? null;
}

/** Check-in creates today's record; a second check-in the same day is rejected (unique index + explicit check). */
export async function checkIn(restaurant: string, branch: string, employeeId: string, user: string, at = new Date()) {
  const emp = await Employee.findOne({ _id: employeeId, branch, status: 'ACTIVE' });
  if (!emp) throw ApiError.badRequest('Active employee not found in this branch');
  const date = ymd(at);
  if (await Attendance.exists({ employee: employeeId, date })) throw ApiError.conflict(`${emp.firstName} has already checked in today`);
  const shift = await shiftFor(employeeId, date);
  const settings = (await Branch.findById(branch).lean())?.settings;
  let lateMinutes = 0;
  if (shift) {
    const diff = Math.round((at.getTime() - atTime(date, shift.startTime).getTime()) / 60_000);
    lateMinutes = diff > (settings?.lateGraceMinutes ?? 10) ? diff : 0;
  }
  try {
    return await Attendance.create({
      restaurant, branch, employee: employeeId, date, checkIn: at, markedBy: user,
      shift: shift ? { name: shift.name, startTime: shift.startTime, endTime: shift.endTime } : undefined,
      status: lateMinutes ? 'LATE' : 'PRESENT', lateMinutes,
    });
  } catch (e) {
    if ((e as { code?: number }).code === 11000) throw ApiError.conflict('Already checked in today');
    throw e;
  }
}

/** Computes worked/overtime/early-leave and half-day status from the check-in/out pair. */
export function evaluate(rec: { date: string; checkIn?: Date | null; checkOut?: Date | null; shift?: { startTime?: string | null; endTime?: string | null } | null; lateMinutes?: number | null }) {
  if (!rec.checkIn || !rec.checkOut) return {};
  const worked = Math.max(0, Math.round((rec.checkOut.getTime() - rec.checkIn.getTime()) / 60_000));
  let expected = 8 * 60, early = 0, overtime = 0;
  if (rec.shift?.startTime && rec.shift?.endTime) {
    expected = (minutesOf(rec.shift.endTime) - minutesOf(rec.shift.startTime) + 1440) % 1440 || 480;
    const end = atTime(rec.date, rec.shift.endTime);
    if (end < atTime(rec.date, rec.shift.startTime)) end.setDate(end.getDate() + 1);
    early = Math.max(0, Math.round((end.getTime() - rec.checkOut.getTime()) / 60_000));
  }
  overtime = Math.max(0, worked - expected);
  const status = worked < expected / 2 ? 'HALF_DAY' : (rec.lateMinutes ?? 0) > 0 ? 'LATE' : 'PRESENT';
  return { workedMinutes: worked, earlyLeaveMinutes: early > 5 ? early : 0, overtimeMinutes: overtime >= 30 ? overtime : 0, status };
}

export async function checkOut(branch: string, employeeId: string, at = new Date()) {
  const rec = await Attendance.findOne({ employee: employeeId, branch, checkOut: null }).sort('-date');
  if (!rec) throw ApiError.badRequest('No open check-in found');
  if (at < rec.checkIn!) throw ApiError.badRequest('Check-out cannot be before check-in');
  rec.checkOut = at;
  Object.assign(rec, evaluate(rec));
  await rec.save();
  return rec;
}

function monthDays(month: string) {
  const [y, m] = month.split('-').map(Number);
  const days = new Date(y, m, 0).getDate();
  return Array.from({ length: days }, (_, i) => new Date(y, m - 1, i + 1));
}

/** Monthly payroll: prorated by attendance and approved paid leave, with overtime, PF, PT and advance recovery. */
export async function computePayroll(restaurant: string, branch: string, employeeId: string, month: string, bonus = 0) {
  const emp = await Employee.findById(employeeId).lean();
  if (!emp) throw ApiError.notFound('Employee');
  const existing = await Payroll.findOne({ employee: employeeId, month }).lean();
  if (existing && existing.status !== 'DRAFT') return existing;

  const joined = new Date(emp.joiningDate); joined.setHours(0, 0, 0, 0);
  const today = new Date();
  const days = monthDays(month).filter((d) => d >= joined && d <= today);
  const working = days.filter((d) => d.getDay() !== emp.weeklyOff);
  const workingDays = monthDays(month).filter((d) => d.getDay() !== emp.weeklyOff).length;

  const [att, leaves] = await Promise.all([
    Attendance.find({ employee: employeeId, date: { $regex: `^${month}` } }).lean(),
    Leave.find({ employee: employeeId, status: 'APPROVED', type: { $ne: 'UNPAID' }, from: { $lte: `${month}-31` }, to: { $gte: `${month}-01` } }).lean(),
  ]);
  const attByDate = new Map(att.map((a) => [a.date, a]));
  const leaveDates = new Set<string>();
  for (const l of leaves) for (const d of working) { const k = ymd(d); if (k >= l.from && k <= l.to) leaveDates.add(k); }

  let paid = 0, otMinutes = 0;
  for (const d of working) {
    const k = ymd(d); const a = attByDate.get(k);
    if (a && ['PRESENT', 'LATE'].includes(a.status)) paid += 1;
    else if (a?.status === 'HALF_DAY') paid += 0.5;
    else if (leaveDates.has(k)) paid += 1;
    otMinutes += a?.overtimeMinutes ?? 0;
  }
  // Days before joining are loss of pay; days not yet elapsed this month are not.
  const preJoin = monthDays(month).filter((d) => d < joined && d.getDay() !== emp.weeklyOff).length;
  const lopDays = Math.max(0, working.length - paid) + preJoin;

  const s = emp.salary ?? ({} as NonNullable<typeof emp.salary>);
  const fixed = (s.basic ?? 0) + (s.hra ?? 0) + (s.allowances ?? 0);
  const perDay = workingDays ? fixed / workingDays : 0;
  const lop = round2(perDay * lopDays);
  const overtime = round2((otMinutes / 60) * (s.overtimeRatePerHour ?? 0));
  const gross = round2(fixed + overtime + bonus);
  const pf = s.pfApplicable ? round2((s.basic ?? 0) * 0.12) : 0;
  const pt = gross - lop > 15000 ? s.professionalTax ?? 200 : 0;

  const advances = await SalaryAdvance.find({ employee: employeeId, $expr: { $lt: ['$recovered', '$amount'] } }).lean();
  const advance = round2(advances.reduce((sum, a) => sum + Math.min(a.monthlyRecovery, a.amount - a.recovered), 0));
  const totalDeductions = round2(lop + pf + pt + advance);
  const doc = {
    restaurant, branch, employee: employeeId, month, workingDays, paidDays: paid, lopDays, overtimeHours: round2(otMinutes / 60),
    earnings: { basic: s.basic ?? 0, hra: s.hra ?? 0, allowances: s.allowances ?? 0, overtime, bonus },
    deductions: { lop, pf, professionalTax: pt, advance, other: 0 },
    gross, totalDeductions, net: round2(Math.max(0, gross - totalDeductions)), status: 'DRAFT',
  };
  return Payroll.findOneAndUpdate({ employee: employeeId, month }, { $set: doc }, { upsert: true, returnDocument: 'after' });
}

export async function markPayrollPaid(id: string, branch: string, ref?: string) {
  const p = await Payroll.findOne({ _id: id, branch });
  if (!p) throw ApiError.notFound('Payroll');
  if (p.status !== 'APPROVED') throw ApiError.badRequest('Approve payroll before paying');
  p.status = 'PAID'; p.paidAt = new Date(); p.paymentRef = ref;
  await p.save();
  // Advance recovery is booked once salary is actually paid.
  let left = p.deductions?.advance ?? 0;
  const advances = await SalaryAdvance.find({ employee: p.employee, $expr: { $lt: ['$recovered', '$amount'] } }).sort('date');
  for (const a of advances) {
    if (left <= 0) break;
    const take = Math.min(a.monthlyRecovery, a.amount - a.recovered, left);
    a.recovered = round2(a.recovered + take); left = round2(left - take);
    await a.save();
  }
  return p;
}

