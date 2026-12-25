import { Types } from 'mongoose';
import { round2 } from '../../core/validate';
import { Payment } from '../billing/billing.model';
import { Expense } from '../expenses/expense.model';
import { Attendance, Employee } from '../hr/hr.model';
import { ymd } from '../hr/hr.service';
import { Stock, StockMovement } from '../inventory/inventory.model';
import { Order } from '../orders/order.model';
import { Reservation, Table } from '../tables/table.model';

const oid = (s: string) => new Types.ObjectId(s);

/** Net sales excluding taxes and charges, from completed orders. */
export async function salesSummary(branches: Types.ObjectId[], from: Date, to: Date) {
  const [s] = await Order.aggregate([
    { $match: { branch: { $in: branches }, status: 'COMPLETED', completedAt: { $gte: from, $lte: to } } },
    { $group: {
      _id: null, gross: { $sum: '$grandTotal' }, net: { $sum: { $subtract: ['$subtotal', { $ifNull: ['$discount.amount', 0] }] } },
      tax: { $sum: '$taxTotal' }, discount: { $sum: { $ifNull: ['$discount.amount', 0] } }, service: { $sum: '$serviceCharge' }, orders: { $sum: 1 }, guests: { $sum: { $ifNull: ['$guests', 0] } },
    } },
  ]);
  return { gross: s?.gross ?? 0, net: round2(s?.net ?? 0), tax: round2(s?.tax ?? 0), discount: round2(s?.discount ?? 0), service: s?.service ?? 0, orders: s?.orders ?? 0, guests: s?.guests ?? 0 };
}

/** Cost of goods sold = value of SALE movements net of reversals. */
export async function cogs(branches: Types.ObjectId[], from: Date, to: Date) {
  const [r] = await StockMovement.aggregate([
    { $match: { branch: { $in: branches }, type: { $in: ['SALE', 'REVERSAL'] }, createdAt: { $gte: from, $lte: to } } },
    { $group: { _id: null, v: { $sum: '$value' } } },
  ]);
  return round2(-(r?.v ?? 0));
}

export async function wastageValue(branches: Types.ObjectId[], from: Date, to: Date) {
  const [r] = await StockMovement.aggregate([
    { $match: { branch: { $in: branches }, type: { $in: ['WASTAGE', 'DAMAGE', 'EXPIRED'] }, createdAt: { $gte: from, $lte: to } } },
    { $group: { _id: null, v: { $sum: '$value' } } },
  ]);
  return round2(-(r?.v ?? 0));
}

export async function expenseTotal(branches: Types.ObjectId[], from: Date, to: Date) {
  const [r] = await Expense.aggregate([
    { $match: { branch: { $in: branches }, status: { $in: ['APPROVED', 'PAID'] }, date: { $gte: from, $lte: to } } },
    { $group: { _id: null, t: { $sum: '$amount' } } },
  ]);
  return round2(r?.t ?? 0);
}

export async function dashboard(branchIds: string[], from: Date, to: Date) {
  const branches = branchIds.map(oid);
  const single = from.toDateString() === to.toDateString();
  const today = ymd();

  const [sales, orderStatus, expenses, cost, waste, inventory, tables, reservations, staff, present, topItems, topCategories, trend, monthly, methods, kitchenOpen] = await Promise.all([
    salesSummary(branches, from, to),
    Order.aggregate([{ $match: { branch: { $in: branches }, createdAt: { $gte: from, $lte: to } } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    expenseTotal(branches, from, to),
    cogs(branches, from, to),
    wastageValue(branches, from, to),
    Stock.aggregate([
      { $match: { branch: { $in: branches } } },
      { $group: { _id: null, value: { $sum: { $multiply: [{ $max: ['$quantity', 0] }, '$avgCost'] } }, low: { $sum: { $cond: [{ $and: [{ $gt: ['$quantity', 0] }, { $lte: ['$quantity', '$reorderLevel'] }] }, 1, 0] } }, out: { $sum: { $cond: [{ $lte: ['$quantity', 0] }, 1, 0] } } } },
    ]),
    Table.aggregate([{ $match: { branch: { $in: branches }, isActive: true } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    Reservation.aggregate([
      { $match: { branch: { $in: branches }, reservedAt: { $gte: new Date(new Date().setHours(0, 0, 0, 0)), $lte: new Date(new Date().setHours(23, 59, 59, 999)) } } },
      { $group: { _id: '$status', n: { $sum: 1 }, guests: { $sum: '$guests' } } },
    ]),
    Employee.countDocuments({ branch: { $in: branches }, status: 'ACTIVE' }),
    Attendance.aggregate([{ $match: { branch: { $in: branches }, date: today } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    Order.aggregate([
      { $match: { branch: { $in: branches }, status: 'COMPLETED', completedAt: { $gte: from, $lte: to } } }, { $unwind: '$items' }, { $match: { 'items.status': { $ne: 'CANCELLED' } } },
      { $group: { _id: '$items.name', qty: { $sum: '$items.quantity' }, revenue: { $sum: '$items.lineTotal' } } }, { $sort: { qty: -1 } }, { $limit: 8 },
    ]),
    Order.aggregate([
      { $match: { branch: { $in: branches }, status: 'COMPLETED', completedAt: { $gte: from, $lte: to } } }, { $unwind: '$items' }, { $match: { 'items.status': { $ne: 'CANCELLED' } } },
      { $group: { _id: { $ifNull: ['$items.category', 'Other'] }, revenue: { $sum: '$items.lineTotal' }, qty: { $sum: '$items.quantity' } } }, { $sort: { revenue: -1 } }, { $limit: 6 },
    ]),
    Order.aggregate([
      { $match: { branch: { $in: branches }, status: 'COMPLETED', completedAt: { $gte: from, $lte: to } } },
      { $group: { _id: single ? { $hour: { date: '$completedAt', timezone: 'Asia/Kolkata' } } : { $dateToString: { format: '%Y-%m-%d', date: '$completedAt', timezone: 'Asia/Kolkata' } }, sales: { $sum: '$grandTotal' }, orders: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    Order.aggregate([
      { $match: { branch: { $in: branches }, status: 'COMPLETED', completedAt: { $gte: new Date(new Date().getFullYear(), new Date().getMonth() - 11, 1) } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$completedAt', timezone: 'Asia/Kolkata' } }, revenue: { $sum: '$grandTotal' }, orders: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    Payment.aggregate([{ $match: { branch: { $in: branches }, createdAt: { $gte: from, $lte: to } } }, { $group: { _id: '$method', amount: { $sum: '$amount' }, count: { $sum: 1 } } }, { $sort: { amount: -1 } }]),
    Order.countDocuments({ branch: { $in: branches }, status: { $in: ['NEW', 'ACCEPTED', 'PREPARING', 'READY'] } }),
  ]);

  const st = Object.fromEntries(orderStatus.map((o) => [o._id, o.n])) as Record<string, number>;
  const tb = Object.fromEntries(tables.map((o) => [o._id, o.n])) as Record<string, number>;
  const totalTables = Object.values(tb).reduce((a, n) => a + n, 0);
  const att = Object.fromEntries(present.map((o) => [o._id, o.n])) as Record<string, number>;
  const presentCount = (att.PRESENT ?? 0) + (att.LATE ?? 0) + (att.HALF_DAY ?? 0);
  const profit = round2(sales.net + sales.service - cost - waste - expenses);

  // Fill hourly/daily gaps so the trend chart has a continuous axis.
  let trendRows = trend.map((t) => ({ label: String(t._id), sales: round2(t.sales), orders: t.orders }));
  if (single) {
    const byHour = new Map(trend.map((t) => [Number(t._id), t]));
    trendRows = Array.from({ length: 24 }, (_, h) => h).filter((h) => h >= 8).map((h) => ({ label: `${String(h).padStart(2, '0')}:00`, sales: round2(byHour.get(h)?.sales ?? 0), orders: byHour.get(h)?.orders ?? 0 }));
  } else {
    const map = new Map(trendRows.map((t) => [t.label, t]));
    const rows = [];
    for (let d = new Date(from); d <= to && rows.length < 400; d.setDate(d.getDate() + 1)) {
      const k = ymd(d); rows.push(map.get(k) ?? { label: k, sales: 0, orders: 0 });
    }
    trendRows = rows;
  }

  return {
    range: { from, to },
    sales: { ...sales, avgOrderValue: sales.orders ? round2(sales.gross / sales.orders) : 0 },
    orders: { total: Object.values(st).reduce((a, n) => a + n, 0), pending: (st.NEW ?? 0) + (st.ACCEPTED ?? 0) + (st.PREPARING ?? 0) + (st.READY ?? 0) + (st.SERVED ?? 0), completed: st.COMPLETED ?? 0, cancelled: st.CANCELLED ?? 0, inKitchen: kitchenOpen },
    expenses,
    cogs: cost,
    wastage: waste,
    profit,
    foodCostPercent: sales.net ? round2((cost / sales.net) * 100) : 0,
    inventory: { value: round2(inventory[0]?.value ?? 0), low: inventory[0]?.low ?? 0, out: inventory[0]?.out ?? 0 },
    tables: { total: totalTables, occupied: tb.OCCUPIED ?? 0, reserved: tb.RESERVED ?? 0, available: tb.AVAILABLE ?? 0, cleaning: tb.CLEANING ?? 0, occupancy: totalTables ? Math.round(((tb.OCCUPIED ?? 0) / totalTables) * 100) : 0 },
    reservations: { total: reservations.reduce((a, r) => a + r.n, 0), guests: reservations.reduce((a, r) => a + r.guests, 0), byStatus: reservations },
    staff: { total: staff, present: presentCount, late: att.LATE ?? 0, absent: Math.max(0, staff - presentCount) },
    topItems: topItems.map((t) => ({ name: t._id, qty: t.qty, revenue: round2(t.revenue) })),
    topCategories: topCategories.map((t) => ({ name: t._id, revenue: round2(t.revenue), qty: t.qty })),
    trend: trendRows,
    monthly: monthly.map((m) => ({ month: m._id, revenue: round2(m.revenue), orders: m.orders })),
    paymentMethods: methods.map((m) => ({ method: m._id, amount: round2(m.amount), count: m.count })),
  };
}
