import type { ClientSession } from 'mongoose';
import { withTransaction } from '../../config/db';
import { ApiError } from '../../core/http';
import { emitToBranch } from '../../core/socket';
import { round2 } from '../../core/validate';
import { nextNumber } from '../common/counter.model';
import { Customer, LoyaltyTransaction, tierFor } from '../customers/customer.model';
import { checkLowStock } from '../inventory/inventory.service';
import { notify } from '../notifications/notification.service';
import { Order } from '../orders/order.model';
import { branchSettings, completeInSession, type Actor } from '../orders/order.service';
import { Coupon, Invoice, Payment } from './billing.model';

type OrderDoc = InstanceType<typeof Order>;

function snapshot(order: OrderDoc) {
  return {
    orderNumber: order.number, orderType: order.type, tableName: order.tableName,
    customer: order.customer, customerName: order.customerName, customerPhone: order.customerPhone,
    items: order.items.filter((i) => i.status !== 'CANCELLED').map((i) => ({
      name: i.name, variant: i.variant?.name, addons: i.addons.map((x) => x.name), quantity: i.quantity, unitPrice: i.unitPrice, taxRate: i.taxRate, lineTotal: i.lineTotal,
    })),
    subtotal: order.subtotal, discount: order.discount?.amount ?? 0, discountReason: order.discount?.reason ?? order.discount?.coupon,
    taxes: order.taxes, taxTotal: order.taxTotal, serviceCharge: order.serviceCharge, deliveryCharge: order.deliveryCharge,
    packagingCharge: order.packagingCharge, roundOff: order.roundOff, grandTotal: order.grandTotal,
  };
}

/** Creates the invoice for an order, or refreshes its snapshot while it is still open. One live invoice per order. */
export async function generateInvoice(a: Actor, orderId: string, session: ClientSession) {
  const order = await Order.findOne({ _id: orderId, branch: a.branch }).session(session);
  if (!order) throw ApiError.notFound('Order');
  if (order.status === 'CANCELLED') throw ApiError.badRequest('Order is cancelled');
  if (!order.items.some((i) => i.status !== 'CANCELLED')) throw ApiError.badRequest('Order has no items');
  if (order.items.some((i) => i.status === 'PENDING')) throw ApiError.badRequest('Send all items to the kitchen before billing');

  let invoice = await Invoice.findOne({ order: order._id, active: true }).session(session);
  if (invoice) {
    if (['PAID', 'REFUNDED', 'PARTIALLY_REFUNDED'].includes(invoice.status)) return { invoice, order };
    invoice.set(snapshot(order));
    invoice.status = invoice.paidAmount > 0 ? 'PARTIAL' : 'UNPAID';
    await invoice.save({ session });
  } else {
    [invoice] = await Invoice.create([{
      ...snapshot(order), restaurant: a.restaurant, branch: a.branch, order: order._id,
      number: await nextNumber(`INV:${a.branch}`, 'INV', session, 6), issuedBy: a.user,
    }], { session });
    order.invoice = invoice._id;
    await order.save({ session });
  }
  return { invoice, order };
}

export interface PaymentInput {
  method: 'CASH' | 'UPI' | 'CARD' | 'ONLINE' | 'WALLET' | 'LOYALTY' | 'CREDIT';
  amount: number;
  tendered?: number;
  reference?: string;
  idempotencyKey: string;
}

/**
 * Records one or more payments against an order's invoice (split / partial payments).
 * Idempotency keys make retries and double-clicks safe; overpayment is rejected.
 */
export async function settle(a: Actor, orderId: string, payments: PaymentInput[]) {
  let touched: string[] = [];
  const r = await withTransaction(async (session) => {
    const { invoice, order } = await generateInvoice(a, orderId, session);
    const settings = await branchSettings(a.branch, session);
    const recorded = [];
    for (const p of payments) {
      const dup = await Payment.findOne({ idempotencyKey: p.idempotencyKey }).session(session);
      if (dup) { recorded.push(dup); continue; }
      const due = round2(invoice.grandTotal - invoice.paidAmount);
      if (due <= 0) throw ApiError.conflict('Invoice is already fully paid');
      const amount = round2(p.amount);
      if (amount <= 0) throw ApiError.badRequest('Payment amount must be positive');
      if (amount > due + 0.009) throw ApiError.badRequest(`Amount exceeds balance due (${due})`);
      let change: number | undefined;
      if (p.method === 'CASH' && p.tendered !== undefined) {
        if (p.tendered < amount) throw ApiError.badRequest('Cash tendered is less than amount');
        change = round2(p.tendered - amount);
      }
      if (p.method === 'LOYALTY' || p.method === 'CREDIT') {
        if (!order.customer) throw ApiError.badRequest(`${p.method === 'LOYALTY' ? 'Loyalty' : 'Credit'} payment needs a customer on the order`);
        const customer = await Customer.findById(order.customer).session(session);
        if (p.method === 'LOYALTY') {
          const points = Math.ceil(amount / (settings.loyaltyPointValue || 1));
          if (!customer || customer.loyaltyPoints < points) throw ApiError.badRequest(`Not enough loyalty points (needs ${points})`);
          customer.loyaltyPoints -= points;
          await LoyaltyTransaction.create([{ restaurant: a.restaurant, branch: a.branch, customer: customer._id, type: 'REDEEM', points: -points, balanceAfter: customer.loyaltyPoints, invoice: invoice._id, user: a.user }], { session });
        } else if (customer) {
          customer.outstanding = round2(customer.outstanding + amount);
        }
        await customer?.save({ session });
      }
      const [pay] = await Payment.create([{
        restaurant: a.restaurant, branch: a.branch, invoice: invoice._id, order: order._id, number: await nextNumber(`PAY:${a.branch}`, 'PAY', session, 6),
        method: p.method, amount, tendered: p.tendered, change, reference: p.reference, idempotencyKey: p.idempotencyKey, user: a.user,
      }], { session });
      invoice.paidAmount = round2(invoice.paidAmount + amount);
      recorded.push(pay);
    }
    invoice.status = invoice.paidAmount >= invoice.grandTotal - 0.009 ? 'PAID' : invoice.paidAmount > 0 ? 'PARTIAL' : 'UNPAID';
    await invoice.save({ session });
    order.paidAmount = invoice.paidAmount;
    order.paymentStatus = invoice.status === 'PAID' ? 'PAID' : invoice.status === 'PARTIAL' ? 'PARTIAL' : 'UNPAID';

    if (invoice.status === 'PAID') {
      await onFullyPaid(a, order, invoice, settings, session);
      // Takeaway / served dine-in orders close immediately; others close when served/delivered.
      const servable = order.type === 'TAKEAWAY' ? ['READY', 'SERVED'] : ['SERVED'];
      if (servable.includes(order.status)) touched = await completeInSession(a, order, session);
    }
    await order.save({ session });
    return { invoice, order, payments: recorded };
  });
  emitToBranch(a.branch, 'order:updated', { _id: r.order._id, status: r.order.status });
  emitToBranch(a.branch, 'dashboard:refresh', {});
  if (r.order.table && r.order.status === 'COMPLETED') emitToBranch(a.branch, 'table:updated', {});
  if (r.invoice.status === 'PAID') {
    await notify({ restaurant: a.restaurant, branch: a.branch, module: 'pos', type: 'success', title: `Payment received ${r.invoice.number}`, message: `₹${r.invoice.grandTotal} · ${r.order.tableName}`, link: '/orders' });
  }
  await checkLowStock(a.restaurant, a.branch, touched);
  return r;
}

async function onFullyPaid(a: Actor, order: OrderDoc, invoice: InstanceType<typeof Invoice>, settings: Awaited<ReturnType<typeof branchSettings>>, session: ClientSession) {
  if (order.discount?.coupon) await Coupon.updateOne({ restaurant: a.restaurant, code: order.discount.coupon }, { $inc: { usedCount: 1 } }, { session });
  if (!order.customer) return;
  const customer = await Customer.findById(order.customer).session(session);
  if (!customer) return;
  const nonLoyaltyPaid = (await Payment.find({ invoice: invoice._id, kind: 'PAYMENT', method: { $ne: 'LOYALTY' } }).session(session).lean()).reduce((s, p) => s + p.amount, 0);
  const points = Math.floor(nonLoyaltyPaid / 100) * (settings.loyaltyEarnPer100 ?? 0);
  customer.totalSpent = round2(customer.totalSpent + invoice.grandTotal);
  customer.tier = tierFor(customer.totalSpent) as never;
  if (points > 0) {
    customer.loyaltyPoints += points;
    await LoyaltyTransaction.create([{ restaurant: a.restaurant, branch: a.branch, customer: customer._id, type: 'EARN', points, balanceAfter: customer.loyaltyPoints, invoice: invoice._id, user: a.user }], { session });
  }
  await customer.save({ session });
}

/** Refunds require `orders.approve` (business rule 9); enforced at the route. */
export async function refund(a: Actor, invoiceId: string, input: { amount: number; method: PaymentInput['method']; reason: string; idempotencyKey: string }) {
  return withTransaction(async (session) => {
    const dup = await Payment.findOne({ idempotencyKey: input.idempotencyKey }).session(session);
    if (dup) return dup;
    const invoice = await Invoice.findOne({ _id: invoiceId, branch: a.branch }).session(session);
    if (!invoice) throw ApiError.notFound('Invoice');
    const refundable = round2(invoice.paidAmount - invoice.refundedAmount);
    if (input.amount > refundable + 0.009) throw ApiError.badRequest(`Maximum refundable is ${refundable}`);
    const [pay] = await Payment.create([{
      restaurant: a.restaurant, branch: a.branch, invoice: invoice._id, order: invoice.order, kind: 'REFUND',
      number: await nextNumber(`REF:${a.branch}`, 'REF', session, 6), method: input.method, amount: -round2(input.amount),
      reason: input.reason, idempotencyKey: input.idempotencyKey, approvedBy: a.user, user: a.user,
    }], { session });
    invoice.refundedAmount = round2(invoice.refundedAmount + input.amount);
    invoice.status = invoice.refundedAmount >= invoice.paidAmount - 0.009 ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
    await invoice.save({ session });
    // A fully refunded order can then be cancelled (its stock reversed per branch rules).
    await Order.updateOne({ _id: invoice.order }, { $set: invoice.status === 'REFUNDED' ? { paymentStatus: 'REFUNDED', paidAmount: 0 } : { paymentStatus: 'PAID' } }, { session });
    if (invoice.customer && invoice.status === 'REFUNDED') {
      await Customer.updateOne({ _id: invoice.customer }, { $inc: { totalSpent: -invoice.grandTotal } }, { session });
    }
    return pay;
  });
}
