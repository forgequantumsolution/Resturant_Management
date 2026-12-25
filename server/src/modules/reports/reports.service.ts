import { Types } from 'mongoose';
import { round2 } from '../../core/validate';
import { Invoice, Payment } from '../billing/billing.model';
import { Customer } from '../customers/customer.model';
import { Expense } from '../expenses/expense.model';
import { Attendance, Payroll } from '../hr/hr.model';
import { ymd } from '../hr/hr.service';
import { Stock, StockMovement } from '../inventory/inventory.model';
import { MenuItem } from '../menu/menu.model';
import { costing } from '../menu/menu.service';
import { Order } from '../orders/order.model';
import { Branch } from '../org/org.model';
import { PurchaseOrder } from '../purchases/purchase.model';
import { Supplier } from '../suppliers/supplier.model';
import { cogs, expenseTotal, salesSummary, wastageValue } from './dashboard.service';

export interface Column { key: string; label: string; type?: 'text' | 'number' | 'money' | 'date' | 'percent' }
export interface Report { title: string; columns: Column[]; rows: Record<string, unknown>[]; totals?: Record<string, unknown>; summary?: { label: string; value: string | number; type?: string }[] }
export interface Ctx { restaurant: Types.ObjectId; branches: Types.ObjectId[]; from: Date; to: Date; groupBy?: string; branchNames: Map<string, string> }

const TZ = 'Asia/Kolkata';
const sum = (rows: Record<string, unknown>[], keys: string[]) => Object.fromEntries(keys.map((k) => [k, round2(rows.reduce((a, r) => a + (Number(r[k]) || 0), 0))]));
const completed = (c: Ctx) => ({ branch: { $in: c.branches }, status: 'COMPLETED', completedAt: { $gte: c.from, $lte: c.to } });

const FORMATS: Record<string, string> = { day: '%Y-%m-%d', week: '%G-W%V', month: '%Y-%m', year: '%Y' };

/** Every report is a pure (ctx) => Report function; exporters render any of them. */
export const REPORTS: Record<string, { title: string; module: 'reports'; run: (c: Ctx) => Promise<Report> }> = {
  sales: {
    title: 'Sales report', module: 'reports',
    run: async (c) => {
      const fmt = FORMATS[c.groupBy ?? 'day'] ?? FORMATS.day;
      const rows = await Order.aggregate([
        { $match: completed(c) },
        { $group: {
          _id: { $dateToString: { format: fmt, date: '$completedAt', timezone: TZ } }, orders: { $sum: 1 },
          subtotal: { $sum: '$subtotal' }, discount: { $sum: { $ifNull: ['$discount.amount', 0] } }, tax: { $sum: '$taxTotal' },
          service: { $sum: '$serviceCharge' }, total: { $sum: '$grandTotal' },
        } },
        { $sort: { _id: 1 } },
        { $project: { _id: 0, period: '$_id', orders: 1, subtotal: { $round: ['$subtotal', 2] }, discount: { $round: ['$discount', 2] }, tax: { $round: ['$tax', 2] }, service: 1, total: 1, avg: { $round: [{ $divide: ['$total', '$orders'] }, 2] } } },
      ]);
      return {
        title: `Sales report (${c.groupBy ?? 'day'})`,
        columns: [{ key: 'period', label: 'Period' }, { key: 'orders', label: 'Orders', type: 'number' }, { key: 'subtotal', label: 'Subtotal', type: 'money' }, { key: 'discount', label: 'Discount', type: 'money' }, { key: 'tax', label: 'Tax', type: 'money' }, { key: 'service', label: 'Service charge', type: 'money' }, { key: 'total', label: 'Total', type: 'money' }, { key: 'avg', label: 'Avg order', type: 'money' }],
        rows, totals: { period: 'Total', ...sum(rows, ['orders', 'subtotal', 'discount', 'tax', 'service', 'total']) },
      };
    },
  },
  items: {
    title: 'Item-wise sales', module: 'reports',
    run: async (c) => {
      const rows = await Order.aggregate([
        { $match: completed(c) }, { $unwind: '$items' }, { $match: { 'items.status': { $ne: 'CANCELLED' } } },
        { $group: { _id: '$items.name', category: { $first: '$items.category' }, qty: { $sum: '$items.quantity' }, revenue: { $sum: '$items.lineTotal' }, avgPrice: { $avg: '$items.unitPrice' } } },
        { $sort: { revenue: -1 } },
        { $project: { _id: 0, item: '$_id', category: 1, qty: 1, revenue: { $round: ['$revenue', 2] }, avgPrice: { $round: ['$avgPrice', 2] } } },
      ]);
      const total = rows.reduce((a, r) => a + r.revenue, 0);
      rows.forEach((r) => { r.share = total ? round2((r.revenue / total) * 100) : 0; });
      return { title: 'Item-wise sales', columns: [{ key: 'item', label: 'Item' }, { key: 'category', label: 'Category' }, { key: 'qty', label: 'Qty', type: 'number' }, { key: 'avgPrice', label: 'Avg price', type: 'money' }, { key: 'revenue', label: 'Revenue', type: 'money' }, { key: 'share', label: 'Share', type: 'percent' }], rows, totals: { item: 'Total', ...sum(rows, ['qty', 'revenue']) } };
    },
  },
  categories: {
    title: 'Category-wise sales', module: 'reports',
    run: async (c) => {
      const rows = await Order.aggregate([
        { $match: completed(c) }, { $unwind: '$items' }, { $match: { 'items.status': { $ne: 'CANCELLED' } } },
        { $group: { _id: { $ifNull: ['$items.category', 'Other'] }, qty: { $sum: '$items.quantity' }, revenue: { $sum: '$items.lineTotal' }, items: { $addToSet: '$items.name' } } },
        { $sort: { revenue: -1 } },
        { $project: { _id: 0, category: '$_id', qty: 1, revenue: { $round: ['$revenue', 2] }, distinctItems: { $size: '$items' } } },
      ]);
      return { title: 'Category-wise sales', columns: [{ key: 'category', label: 'Category' }, { key: 'distinctItems', label: 'Items', type: 'number' }, { key: 'qty', label: 'Qty sold', type: 'number' }, { key: 'revenue', label: 'Revenue', type: 'money' }], rows, totals: { category: 'Total', ...sum(rows, ['qty', 'revenue']) } };
    },
  },
  branches: {
    title: 'Branch-wise sales', module: 'reports',
    run: async (c) => {
      const rows = await Order.aggregate([
        { $match: completed(c) },
        { $group: { _id: '$branch', orders: { $sum: 1 }, total: { $sum: '$grandTotal' }, tax: { $sum: '$taxTotal' }, guests: { $sum: { $ifNull: ['$guests', 0] } } } },
        { $sort: { total: -1 } },
      ]);
      const out = rows.map((r) => ({ branch: c.branchNames.get(String(r._id)) ?? String(r._id), orders: r.orders, guests: r.guests, tax: round2(r.tax), total: round2(r.total), avg: round2(r.total / r.orders) }));
      return { title: 'Branch-wise sales', columns: [{ key: 'branch', label: 'Branch' }, { key: 'orders', label: 'Orders', type: 'number' }, { key: 'guests', label: 'Guests', type: 'number' }, { key: 'tax', label: 'Tax', type: 'money' }, { key: 'total', label: 'Sales', type: 'money' }, { key: 'avg', label: 'Avg order', type: 'money' }], rows: out, totals: { branch: 'Total', ...sum(out, ['orders', 'guests', 'tax', 'total']) } };
    },
  },
  pnl: {
    title: 'Profit & loss', module: 'reports',
    run: async (c) => {
      const [s, cost, waste, exp, payroll, expByCat] = await Promise.all([
        salesSummary(c.branches, c.from, c.to), cogs(c.branches, c.from, c.to), wastageValue(c.branches, c.from, c.to), expenseTotal(c.branches, c.from, c.to),
        Payroll.aggregate([{ $match: { branch: { $in: c.branches }, status: { $in: ['APPROVED', 'PAID'] }, month: { $gte: ymd(c.from).slice(0, 7), $lte: ymd(c.to).slice(0, 7) } } }, { $group: { _id: null, t: { $sum: '$net' } } }]),
        Expense.aggregate([{ $match: { branch: { $in: c.branches }, status: { $in: ['APPROVED', 'PAID'] }, date: { $gte: c.from, $lte: c.to } } }, { $group: { _id: '$category', t: { $sum: '$amount' } } }, { $sort: { t: -1 } }]),
      ]);
      const pay = round2(payroll[0]?.t ?? 0);
      const salaryExpenses = expByCat.find((e) => e._id === 'SALARY')?.t ?? 0;
      // Salaries booked as expenses are not counted twice against payroll.
      const staffCost = Math.max(pay, salaryExpenses);
      const opex = round2(exp - salaryExpenses);
      const gross = round2(s.net + s.service - cost);
      const net = round2(gross - waste - staffCost - opex);
      const rows = [
        { line: 'Net sales (excl. tax)', amount: s.net, group: 'Revenue' },
        { line: 'Service charges', amount: s.service, group: 'Revenue' },
        { line: 'Cost of goods sold (recipes)', amount: -cost, group: 'Cost of sales' },
        { line: 'Gross profit', amount: gross, group: 'Subtotal' },
        { line: 'Wastage & damage', amount: -waste, group: 'Operating' },
        { line: 'Staff cost (payroll)', amount: -round2(staffCost), group: 'Operating' },
        ...expByCat.filter((e) => e._id !== 'SALARY').map((e) => ({ line: `Expense · ${String(e._id).replace('_', ' ').toLowerCase()}`, amount: -round2(e.t), group: 'Operating' })),
        { line: 'Net profit', amount: net, group: 'Result' },
      ];
      return {
        title: 'Profit & loss', columns: [{ key: 'group', label: 'Section' }, { key: 'line', label: 'Line item' }, { key: 'amount', label: 'Amount', type: 'money' }], rows,
        summary: [{ label: 'Net sales', value: s.net, type: 'money' }, { label: 'Gross margin', value: s.net ? round2((gross / (s.net + s.service)) * 100) : 0, type: 'percent' }, { label: 'Net profit', value: net, type: 'money' }, { label: 'Tax collected', value: s.tax, type: 'money' }],
      };
    },
  },
  'inventory-valuation': {
    title: 'Inventory valuation', module: 'reports',
    run: async (c) => {
      const rows = await Stock.aggregate([
        { $match: { branch: { $in: c.branches } } },
        { $lookup: { from: 'ingredients', localField: 'ingredient', foreignField: '_id', as: 'i' } }, { $unwind: '$i' },
        { $group: { _id: '$ingredient', name: { $first: '$i.name' }, category: { $first: '$i.category' }, unit: { $first: '$i.unit' }, qty: { $sum: '$quantity' }, value: { $sum: { $multiply: [{ $max: ['$quantity', 0] }, '$avgCost'] } } } },
        { $sort: { value: -1 } },
        { $project: { _id: 0, name: 1, category: 1, unit: 1, qty: { $round: ['$qty', 3] }, avgCost: { $cond: [{ $gt: ['$qty', 0] }, { $round: [{ $divide: ['$value', '$qty'] }, 2] }, 0] }, value: { $round: ['$value', 2] } } },
      ]);
      return { title: 'Inventory valuation (weighted average cost)', columns: [{ key: 'name', label: 'Ingredient' }, { key: 'category', label: 'Category' }, { key: 'qty', label: 'Quantity', type: 'number' }, { key: 'unit', label: 'Unit' }, { key: 'avgCost', label: 'Avg cost', type: 'money' }, { key: 'value', label: 'Value', type: 'money' }], rows, totals: { name: 'Total', ...sum(rows, ['value']) } };
    },
  },
  'stock-movement': {
    title: 'Stock movement', module: 'reports',
    run: async (c) => {
      const rows = await StockMovement.aggregate([
        { $match: { branch: { $in: c.branches }, createdAt: { $gte: c.from, $lte: c.to } } },
        { $group: { _id: { ingredient: '$ingredient', type: '$type' }, qty: { $sum: '$quantity' }, value: { $sum: '$value' } } },
        { $group: { _id: '$_id.ingredient', moves: { $push: { k: '$_id.type', v: '$qty' } }, net: { $sum: '$qty' }, value: { $sum: '$value' } } },
        { $lookup: { from: 'ingredients', localField: '_id', foreignField: '_id', as: 'i' } }, { $unwind: '$i' },
        { $project: { _id: 0, name: '$i.name', unit: '$i.unit', moves: { $arrayToObject: '$moves' }, net: { $round: ['$net', 3] }, value: { $round: ['$value', 2] } } },
        { $sort: { name: 1 } },
      ]);
      const out = rows.map((r) => ({
        name: r.name, unit: r.unit, purchased: round2(r.moves.PURCHASE ?? 0), sold: round2(-(r.moves.SALE ?? 0) - (r.moves.REVERSAL ?? 0)),
        wasted: round2(-((r.moves.WASTAGE ?? 0) + (r.moves.DAMAGE ?? 0) + (r.moves.EXPIRED ?? 0))), transfers: round2((r.moves.TRANSFER_IN ?? 0) + (r.moves.TRANSFER_OUT ?? 0)),
        adjustments: round2((r.moves.ADJUSTMENT ?? 0) + (r.moves.AUDIT ?? 0) + (r.moves.OPENING ?? 0)), net: r.net, value: r.value,
      }));
      return { title: 'Stock movement summary', columns: [{ key: 'name', label: 'Ingredient' }, { key: 'unit', label: 'Unit' }, { key: 'purchased', label: 'Purchased', type: 'number' }, { key: 'sold', label: 'Consumed', type: 'number' }, { key: 'wasted', label: 'Wasted', type: 'number' }, { key: 'transfers', label: 'Transfers', type: 'number' }, { key: 'adjustments', label: 'Adjust/Opening', type: 'number' }, { key: 'net', label: 'Net change', type: 'number' }, { key: 'value', label: 'Value change', type: 'money' }], rows: out };
    },
  },
  wastage: {
    title: 'Wastage report', module: 'reports',
    run: async (c) => {
      const rows = await StockMovement.find({ branch: { $in: c.branches }, type: { $in: ['WASTAGE', 'DAMAGE', 'EXPIRED'] }, createdAt: { $gte: c.from, $lte: c.to } }).populate('ingredient', 'name unit').populate('user', 'name').sort('-createdAt').lean();
      const out = rows.map((r) => ({ date: r.createdAt, ingredient: (r.ingredient as unknown as { name: string })?.name, type: r.type, qty: -r.quantity, unit: (r.ingredient as unknown as { unit: string })?.unit, value: round2(-r.value), reason: r.reason, by: (r.user as unknown as { name: string })?.name }));
      return { title: 'Wastage report', columns: [{ key: 'date', label: 'Date', type: 'date' }, { key: 'ingredient', label: 'Ingredient' }, { key: 'type', label: 'Type' }, { key: 'qty', label: 'Qty', type: 'number' }, { key: 'unit', label: 'Unit' }, { key: 'value', label: 'Value', type: 'money' }, { key: 'reason', label: 'Reason' }, { key: 'by', label: 'Recorded by' }], rows: out, totals: { date: 'Total', ...sum(out, ['value']) } };
    },
  },
  purchases: {
    title: 'Purchase report', module: 'reports',
    run: async (c) => {
      const rows = await PurchaseOrder.find({ branch: { $in: c.branches }, createdAt: { $gte: c.from, $lte: c.to } }).populate('supplier', 'name').sort('-createdAt').lean();
      const out = rows.map((p) => ({ date: p.createdAt, number: p.number, supplier: (p.supplier as unknown as { name: string })?.name, status: p.status, items: p.items.length, total: p.grandTotal, invoiced: p.invoice?.amount ?? 0, paid: p.paidAmount, payment: p.paymentStatus }));
      return { title: 'Purchase report', columns: [{ key: 'date', label: 'Date', type: 'date' }, { key: 'number', label: 'PO' }, { key: 'supplier', label: 'Supplier' }, { key: 'status', label: 'Status' }, { key: 'items', label: 'Lines', type: 'number' }, { key: 'total', label: 'PO value', type: 'money' }, { key: 'invoiced', label: 'Invoiced', type: 'money' }, { key: 'paid', label: 'Paid', type: 'money' }, { key: 'payment', label: 'Payment' }], rows: out, totals: { date: 'Total', ...sum(out, ['total', 'invoiced', 'paid']) } };
    },
  },
  suppliers: {
    title: 'Supplier report', module: 'reports',
    run: async (c) => {
      const sup = await Supplier.find({ restaurant: c.restaurant }).lean();
      const agg = await PurchaseOrder.aggregate([
        { $match: { branch: { $in: c.branches }, createdAt: { $gte: c.from, $lte: c.to }, status: { $nin: ['DRAFT', 'CANCELLED', 'REJECTED'] } } },
        { $group: { _id: '$supplier', orders: { $sum: 1 }, value: { $sum: '$grandTotal' }, paid: { $sum: '$paidAmount' } } },
      ]);
      const out = sup.map((s) => { const a = agg.find((x) => String(x._id) === String(s._id)); return { supplier: s.name, phone: s.phone, terms: s.paymentTermsDays, orders: a?.orders ?? 0, value: round2(a?.value ?? 0), paid: round2(a?.paid ?? 0), outstanding: round2(s.outstanding), rating: s.rating }; }).sort((a, b) => b.value - a.value);
      return { title: 'Supplier report', columns: [{ key: 'supplier', label: 'Supplier' }, { key: 'phone', label: 'Phone' }, { key: 'terms', label: 'Terms (days)', type: 'number' }, { key: 'orders', label: 'Orders', type: 'number' }, { key: 'value', label: 'Purchased', type: 'money' }, { key: 'paid', label: 'Paid', type: 'money' }, { key: 'outstanding', label: 'Outstanding', type: 'money' }, { key: 'rating', label: 'Rating', type: 'number' }], rows: out, totals: { supplier: 'Total', ...sum(out, ['orders', 'value', 'paid', 'outstanding']) } };
    },
  },
  expenses: {
    title: 'Expense report', module: 'reports',
    run: async (c) => {
      const rows = await Expense.find({ branch: { $in: c.branches }, date: { $gte: c.from, $lte: c.to } }).sort('-date').lean();
      const out = rows.map((e) => ({ date: e.date, number: e.number, category: e.category, title: e.title, paidTo: e.paidTo, method: e.paymentMethod, status: e.status, amount: e.amount }));
      return { title: 'Expense report', columns: [{ key: 'date', label: 'Date', type: 'date' }, { key: 'number', label: 'No.' }, { key: 'category', label: 'Category' }, { key: 'title', label: 'Description' }, { key: 'paidTo', label: 'Paid to' }, { key: 'method', label: 'Method' }, { key: 'status', label: 'Status' }, { key: 'amount', label: 'Amount', type: 'money' }], rows: out, totals: { date: 'Total', ...sum(out, ['amount']) } };
    },
  },
  attendance: {
    title: 'Staff attendance', module: 'reports',
    run: async (c) => {
      const rows = await Attendance.aggregate([
        { $match: { branch: { $in: c.branches }, date: { $gte: ymd(c.from), $lte: ymd(c.to) } } },
        { $group: { _id: '$employee', present: { $sum: { $cond: [{ $in: ['$status', ['PRESENT', 'LATE']] }, 1, 0] } }, late: { $sum: { $cond: [{ $eq: ['$status', 'LATE'] }, 1, 0] } }, half: { $sum: { $cond: [{ $eq: ['$status', 'HALF_DAY'] }, 1, 0] } }, absent: { $sum: { $cond: [{ $eq: ['$status', 'ABSENT'] }, 1, 0] } }, hours: { $sum: '$workedMinutes' }, ot: { $sum: '$overtimeMinutes' } } },
        { $lookup: { from: 'employees', localField: '_id', foreignField: '_id', as: 'e' } }, { $unwind: '$e' },
        { $project: { _id: 0, id: '$e.employeeId', name: { $concat: ['$e.firstName', ' ', { $ifNull: ['$e.lastName', ''] }] }, designation: '$e.designation', present: 1, late: 1, half: 1, absent: 1, hours: { $round: [{ $divide: ['$hours', 60] }, 1] }, ot: { $round: [{ $divide: ['$ot', 60] }, 1] } } },
        { $sort: { name: 1 } },
      ]);
      return { title: 'Staff attendance', columns: [{ key: 'id', label: 'Emp ID' }, { key: 'name', label: 'Name' }, { key: 'designation', label: 'Designation' }, { key: 'present', label: 'Present', type: 'number' }, { key: 'late', label: 'Late', type: 'number' }, { key: 'half', label: 'Half day', type: 'number' }, { key: 'absent', label: 'Absent', type: 'number' }, { key: 'hours', label: 'Hours', type: 'number' }, { key: 'ot', label: 'OT hours', type: 'number' }], rows };
    },
  },
  payroll: {
    title: 'Payroll report', module: 'reports',
    run: async (c) => {
      const rows = await Payroll.find({ branch: { $in: c.branches }, month: { $gte: ymd(c.from).slice(0, 7), $lte: ymd(c.to).slice(0, 7) } }).populate('employee', 'employeeId firstName lastName designation').sort('month').lean();
      const out = rows.map((p) => { const e = p.employee as unknown as { employeeId: string; firstName: string; lastName?: string; designation: string }; return { month: p.month, id: e?.employeeId, name: `${e?.firstName ?? ''} ${e?.lastName ?? ''}`.trim(), paidDays: p.paidDays, gross: p.gross, deductions: p.totalDeductions, net: p.net, status: p.status }; });
      return { title: 'Payroll report', columns: [{ key: 'month', label: 'Month' }, { key: 'id', label: 'Emp ID' }, { key: 'name', label: 'Name' }, { key: 'paidDays', label: 'Paid days', type: 'number' }, { key: 'gross', label: 'Gross', type: 'money' }, { key: 'deductions', label: 'Deductions', type: 'money' }, { key: 'net', label: 'Net pay', type: 'money' }, { key: 'status', label: 'Status' }], rows: out, totals: { month: 'Total', ...sum(out, ['gross', 'deductions', 'net']) } };
    },
  },
  tax: {
    title: 'Tax report (GST)', module: 'reports',
    run: async (c) => {
      const rows = await Invoice.aggregate([
        { $match: { branch: { $in: c.branches }, status: { $in: ['PAID', 'PARTIAL', 'PARTIALLY_REFUNDED'] }, createdAt: { $gte: c.from, $lte: c.to } } },
        { $unwind: '$taxes' },
        { $group: { _id: { day: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: TZ } }, tax: '$taxes.name' }, amount: { $sum: '$taxes.amount' } } },
        { $group: { _id: '$_id.day', taxes: { $push: { k: '$_id.tax', v: { $round: ['$amount', 2] } } }, total: { $sum: '$amount' } } },
        { $sort: { _id: 1 } },
      ]);
      const taxable = await Invoice.aggregate([
        { $match: { branch: { $in: c.branches }, status: { $in: ['PAID', 'PARTIAL', 'PARTIALLY_REFUNDED'] }, createdAt: { $gte: c.from, $lte: c.to } } },
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: TZ } }, taxable: { $sum: { $subtract: ['$subtotal', { $ifNull: ['$discount', 0] }] } }, invoices: { $sum: 1 } } },
      ]);
      const names = [...new Set(rows.flatMap((r) => r.taxes.map((t: { k: string }) => t.k)))] as string[];
      const out = rows.map((r) => { const t = taxable.find((x) => x._id === r._id); return { date: r._id, invoices: t?.invoices ?? 0, taxable: round2(t?.taxable ?? 0), ...Object.fromEntries(r.taxes.map((x: { k: string; v: number }) => [x.k, x.v])), total: round2(r.total) }; });
      return { title: 'Tax report (GST)', columns: [{ key: 'date', label: 'Date' }, { key: 'invoices', label: 'Invoices', type: 'number' }, { key: 'taxable', label: 'Taxable value', type: 'money' }, ...names.map((n) => ({ key: n, label: n, type: 'money' as const })), { key: 'total', label: 'Total tax', type: 'money' }], rows: out, totals: { date: 'Total', ...sum(out, ['invoices', 'taxable', ...names, 'total']) } };
    },
  },
  payments: {
    title: 'Payment report', module: 'reports',
    run: async (c) => {
      const rows = await Payment.aggregate([
        { $match: { branch: { $in: c.branches }, createdAt: { $gte: c.from, $lte: c.to } } },
        { $group: { _id: { method: '$method', kind: '$kind' }, count: { $sum: 1 }, amount: { $sum: '$amount' } } },
        { $project: { _id: 0, method: '$_id.method', kind: '$_id.kind', count: 1, amount: { $round: ['$amount', 2] } } }, { $sort: { amount: -1 } },
      ]);
      return { title: 'Payment report', columns: [{ key: 'method', label: 'Method' }, { key: 'kind', label: 'Type' }, { key: 'count', label: 'Transactions', type: 'number' }, { key: 'amount', label: 'Amount', type: 'money' }], rows, totals: { method: 'Net', ...sum(rows, ['count', 'amount']) } };
    },
  },
  customers: {
    title: 'Customer report', module: 'reports',
    run: async (c) => {
      const rows = await Customer.find({ restaurant: c.restaurant }).sort('-totalSpent').limit(500).lean();
      const out = rows.map((x) => ({ name: x.name, phone: x.phone, tier: x.tier, visits: x.visits, spent: x.totalSpent, avg: x.visits ? round2(x.totalSpent / x.visits) : 0, points: x.loyaltyPoints, lastVisit: x.lastVisitAt }));
      return { title: 'Customer report', columns: [{ key: 'name', label: 'Customer' }, { key: 'phone', label: 'Phone' }, { key: 'tier', label: 'Tier' }, { key: 'visits', label: 'Visits', type: 'number' }, { key: 'spent', label: 'Total spent', type: 'money' }, { key: 'avg', label: 'Avg bill', type: 'money' }, { key: 'points', label: 'Points', type: 'number' }, { key: 'lastVisit', label: 'Last visit', type: 'date' }], rows: out };
    },
  },
  'food-cost': {
    title: 'Food cost report', module: 'reports',
    run: async (c) => {
      const items = await MenuItem.find({ restaurant: c.restaurant, isDeleted: { $ne: true } }).populate('category', 'name').lean();
      const out = [];
      for (const i of items) {
        const k = await costing(i as never, c.branches.length === 1 ? String(c.branches[0]) : undefined);
        out.push({ item: i.name, category: (i.category as unknown as { name: string })?.name, price: i.price, foodCost: k.foodCost, margin: k.margin, foodCostPercent: k.foodCostPercent, marginPercent: k.marginPercent });
      }
      out.sort((a, b) => b.foodCostPercent - a.foodCostPercent);
      return { title: 'Food cost report', columns: [{ key: 'item', label: 'Item' }, { key: 'category', label: 'Category' }, { key: 'price', label: 'Price', type: 'money' }, { key: 'foodCost', label: 'Food cost', type: 'money' }, { key: 'foodCostPercent', label: 'Food cost %', type: 'percent' }, { key: 'margin', label: 'Margin', type: 'money' }, { key: 'marginPercent', label: 'Margin %', type: 'percent' }], rows: out };
    },
  },
};

export async function branchNames(restaurant: Types.ObjectId) {
  const bs = await Branch.find({ restaurant }).select('name').lean();
  return new Map(bs.map((b) => [String(b._id), b.name]));
}

