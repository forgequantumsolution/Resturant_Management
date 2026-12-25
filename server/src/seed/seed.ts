/* eslint-disable no-console */
/**
 * Development seed. Builds a realistic two-branch restaurant and then *simulates* three weeks of
 * trading through the real service layer (orders → KOT → payment → recipe stock deduction,
 * purchase orders → GRN → stock), so every dashboard and report figure is derived from data.
 *
 *   npm run seed          (wipes the rms database first)
 */
import mongoose, { Types } from 'mongoose';
import { connectDB, withTransaction } from '../config/db';
import { SYSTEM_ROLES } from '../core/permissions';
import { hashPassword } from '../modules/auth/auth.service';
import { User } from '../modules/auth/user.model';
import { Role } from '../modules/roles/role.model';
import { Branch, Department, Restaurant } from '../modules/org/org.model';
import { Ingredient, Stock } from '../modules/inventory/inventory.model';
import { manualMovement } from '../modules/inventory/inventory.service';
import { Category, MenuItem } from '../modules/menu/menu.model';
import { Supplier } from '../modules/suppliers/supplier.model';
import { PurchaseOrder } from '../modules/purchases/purchase.model';
import * as purchase from '../modules/purchases/purchase.service';
import { Table, Reservation } from '../modules/tables/table.model';
import { Customer, Feedback } from '../modules/customers/customer.model';
import { Coupon } from '../modules/billing/billing.model';
import * as billing from '../modules/billing/billing.service';
import * as orders from '../modules/orders/order.service';
import { KitchenTicket, Order } from '../modules/orders/order.model';
import { Attendance, Employee, Leave, Payroll, Shift } from '../modules/hr/hr.model';
import { computePayroll, evaluate, ymd } from '../modules/hr/hr.service';
import { Expense } from '../modules/expenses/expense.model';
import { nextNumber } from '../modules/common/counter.model';
import { Notification } from '../modules/notifications/notification.model';
import { ActivityLog } from '../modules/audit/activityLog.model';

const PASSWORD = 'Password@123';
const HISTORY_DAYS = 21;

// Deterministic PRNG so every seed run produces the same dataset.
let seed = 20261224;
const rand = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];
const between = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
const dayAt = (daysAgo: number, h: number, m: number) => { const d = new Date(); d.setDate(d.getDate() - daysAgo); d.setHours(h, m, between(0, 59), 0); return d; };
const key = () => new Types.ObjectId().toHexString();

/** Rewrites server-side timestamps so simulated activity lands on its historical date. */
async function backdate(orderId: Types.ObjectId, at: Date, servedAt: Date) {
  const oid = orderId;
  await Order.collection.updateOne({ _id: oid }, { $set: { createdAt: at, updatedAt: servedAt, completedAt: servedAt, 'statusHistory.$[].at': at } });
  await KitchenTicket.collection.updateMany({ order: oid }, { $set: { createdAt: at, updatedAt: servedAt, acceptedAt: at, startedAt: new Date(at.getTime() + 2 * 60_000), readyAt: new Date(servedAt.getTime() - 3 * 60_000), servedAt } });
  const db = mongoose.connection.db!;
  await db.collection('invoices').updateMany({ order: oid }, { $set: { createdAt: servedAt, updatedAt: servedAt } });
  await db.collection('payments').updateMany({ order: oid }, { $set: { createdAt: servedAt, updatedAt: servedAt } });
  await db.collection('stockMovements').updateMany({ refId: oid }, { $set: { createdAt: servedAt } });
}

async function main() {
  await connectDB();
  const db = mongoose.connection.db!;
  console.log('› Dropping database');
  await db.dropDatabase();
  await Promise.all(mongoose.modelNames().map((n) => mongoose.model(n).syncIndexes()));

  /* ---------- Organisation ---------- */
  const restaurant = await Restaurant.create({
    name: 'Saffron Table', legalName: 'Saffron Table Hospitality Pvt Ltd', gstin: '29ABCDE1234F1Z5', pan: 'ABCDE1234F',
    email: 'hello@saffrontable.example', phone: '+91 80 4000 1234', address: 'Bengaluru, Karnataka', currency: 'INR',
  });
  const R = String(restaurant._id);
  const [kor, ind] = await Branch.create([
    { restaurant: R, name: 'Koramangala', code: 'KOR', city: 'Bengaluru', phone: '+91 80 4000 1001', address: '80 Feet Rd, 4th Block, Koramangala, Bengaluru 560034', gstin: '29ABCDE1234F1Z5', openingTime: '11:00', closingTime: '23:30', settings: { serviceChargePercent: 5, packagingCharge: 20 } },
    { restaurant: R, name: 'Indiranagar', code: 'IND', city: 'Bengaluru', phone: '+91 80 4000 1002', address: '100 Feet Rd, HAL 2nd Stage, Indiranagar, Bengaluru 560038', gstin: '29ABCDE1234F1Z5', openingTime: '12:00', closingTime: '23:00', settings: { serviceChargePercent: 0, packagingCharge: 15 } },
  ]);
  const branches = [kor, ind];

  console.log('› Roles, departments, users');
  const roles = await Role.insertMany(SYSTEM_ROLES.map((r) => ({ ...r, restaurant: R, isSystem: true })));
  const role = (k: string) => roles.find((r) => r.key === k)!._id;
  const deptNames = ['Management', 'Kitchen', 'Service', 'Front Office', 'Delivery', 'Accounts', 'Housekeeping', 'Stores'];
  const depts = await Department.insertMany(deptNames.map((name) => ({ restaurant: R, name })));
  const dept = (n: string) => depts.find((d) => d.name === n)!._id;

  const hash = await hashPassword(PASSWORD);
  const userDefs: [string, string, string, Types.ObjectId[], string][] = [
    ['Aarav Mehta', 'admin@rms.local', 'super_admin', [], 'Management'],
    ['Priya Sharma', 'owner@rms.local', 'owner', [], 'Management'],
    ['Rahul Verma', 'manager@rms.local', 'restaurant_manager', [], 'Management'],
    ['Sneha Iyer', 'branch@rms.local', 'branch_manager', [kor._id], 'Management'],
    ['Karan Singh', 'cashier@rms.local', 'cashier', [kor._id], 'Front Office'],
    ['Meera Nair', 'accountant@rms.local', 'accountant', [kor._id, ind._id], 'Accounts'],
    ['Vikram Rao', 'inventory@rms.local', 'inventory_manager', [kor._id, ind._id], 'Stores'],
    ['Chef Arjun Das', 'kitchen@rms.local', 'kitchen_manager', [kor._id], 'Kitchen'],
    ['Ravi Kumar', 'chef@rms.local', 'chef', [kor._id], 'Kitchen'],
    ['Anil Yadav', 'waiter@rms.local', 'waiter', [kor._id], 'Service'],
    ['Divya Menon', 'hr@rms.local', 'hr_manager', [kor._id, ind._id], 'Management'],
    ['Pooja Reddy', 'reception@rms.local', 'receptionist', [kor._id], 'Front Office'],
    ['Farhan Ali', 'cashier.ind@rms.local', 'cashier', [ind._id], 'Front Office'],
  ];
  const users = await User.insertMany(userDefs.map(([name, email, r, b, d]) => ({ name, email, passwordHash: hash, role: role(r), restaurant: R, branches: b, department: dept(d), phone: `98${between(10000000, 99999999)}` })));
  const cashier = users.find((u) => u.email === 'cashier@rms.local')!;
  const cashierInd = users.find((u) => u.email === 'cashier.ind@rms.local')!;
  const invUser = users.find((u) => u.email === 'inventory@rms.local')!;
  const manager = users.find((u) => u.email === 'manager@rms.local')!;

  /* ---------- Ingredients ---------- */
  console.log('› Ingredients & suppliers');
  const ING: [string, string, string, number, number, boolean?][] = [
    // name, category, unit, cost/unit, reorder level
    ['Basmati Rice', 'Grains', 'kg', 120, 15], ['Chicken (curry cut)', 'Meat', 'kg', 240, 10, true], ['Chicken Boneless', 'Meat', 'kg', 320, 6, true],
    ['Mutton', 'Meat', 'kg', 750, 5, true], ['Paneer', 'Dairy', 'kg', 380, 5, true], ['Fresh Cream', 'Dairy', 'l', 260, 3, true],
    ['Butter', 'Dairy', 'kg', 520, 3, true], ['Curd', 'Dairy', 'kg', 70, 6, true], ['Milk', 'Dairy', 'l', 56, 10, true], ['Ghee', 'Dairy', 'kg', 650, 2],
    ['Refined Oil', 'Oils', 'l', 145, 10], ['Onion', 'Vegetables', 'kg', 40, 15, true], ['Tomato', 'Vegetables', 'kg', 35, 12, true],
    ['Ginger Garlic Paste', 'Condiments', 'kg', 160, 3], ['Green Chilli', 'Vegetables', 'kg', 60, 1, true], ['Coriander Leaves', 'Vegetables', 'kg', 80, 1, true],
    ['Potato', 'Vegetables', 'kg', 30, 10, true], ['Mixed Vegetables', 'Vegetables', 'kg', 70, 6, true], ['Garam Masala', 'Spices', 'kg', 900, 0.5],
    ['Biryani Masala', 'Spices', 'kg', 1100, 0.5], ['Red Chilli Powder', 'Spices', 'kg', 420, 0.5], ['Turmeric Powder', 'Spices', 'kg', 300, 0.5],
    ['Saffron', 'Spices', 'g', 350, 2], ['Wheat Flour (Atta)', 'Grains', 'kg', 45, 15], ['Maida', 'Grains', 'kg', 42, 10],
    ['Black Urad Dal', 'Pulses', 'kg', 140, 4], ['Toor Dal', 'Pulses', 'kg', 150, 4], ['Sugar', 'Grains', 'kg', 44, 6], ['Tea Leaves', 'Beverages', 'kg', 480, 0.5],
    ['Coffee Powder', 'Beverages', 'kg', 900, 0.5], ['Mango Pulp', 'Beverages', 'kg', 180, 3], ['Lemon', 'Vegetables', 'pcs', 5, 40, true],
    ['Soda', 'Beverages', 'pcs', 18, 24], ['Gulab Jamun Mix', 'Desserts', 'kg', 260, 2], ['Vanilla Ice Cream', 'Desserts', 'l', 220, 4, true],
    ['Eggs', 'Dairy', 'pcs', 7, 60, true], ['Fish (Basa)', 'Meat', 'kg', 420, 4, true], ['Takeaway Container', 'Packaging', 'pcs', 9, 100],
  ];
  const ingredients = await Ingredient.insertMany(ING.map(([name, category, unit, cost, reorder, perish]) => ({
    restaurant: R, name, category, unit, costPerUnit: cost, isPerishable: !!perish, shelfLifeDays: perish ? 5 : 180,
    sku: name.replace(/[^A-Za-z]/g, '').slice(0, 6).toUpperCase() + between(10, 99),
    defaultReorderLevel: reorder, defaultMinLevel: Math.round(reorder * 0.5 * 100) / 100, defaultMaxLevel: reorder * 6,
  })));
  const I = (n: string) => String(ingredients.find((i) => i.name === n)!._id);

  const supplierDefs = [
    { name: 'FreshFarm Produce', contactPerson: 'Ramesh Gowda', phone: '9845012345', categories: ['Vegetables'], terms: 7, rating: 4.5 },
    { name: 'Nandi Dairy Co-op', contactPerson: 'Lakshmi Prasad', phone: '9845023456', categories: ['Dairy'], terms: 15, rating: 4.7 },
    { name: 'Royal Meat Traders', contactPerson: 'Imran Khan', phone: '9845034567', categories: ['Meat'], terms: 7, rating: 4.2 },
    { name: 'Spice Route Wholesale', contactPerson: 'Suresh Jain', phone: '9845045678', categories: ['Spices', 'Pulses', 'Condiments'], terms: 30, rating: 4.4 },
    { name: 'Metro Grains & Oils', contactPerson: 'Deepak Agarwal', phone: '9845056789', categories: ['Grains', 'Oils', 'Beverages', 'Desserts', 'Packaging'], terms: 30, rating: 4.0 },
  ];
  const suppliers = await Supplier.insertMany(supplierDefs.map((s, i) => ({
    restaurant: R, name: s.name, code: `SUP${i + 1}`, contactPerson: s.contactPerson, phone: s.phone, email: `orders@${s.name.split(' ')[0].toLowerCase()}.example`,
    address: 'APMC Yard, Yeshwanthpur, Bengaluru', gstin: `29AAACS${1000 + i}K1Z${i}`, paymentTermsDays: s.terms, rating: s.rating,
    products: ingredients.filter((g) => s.categories.includes(g.category)).map((g) => ({ ingredient: g._id, price: g.costPerUnit, leadTimeDays: s.terms <= 7 ? 1 : 3 })),
  })));
  await Ingredient.bulkWrite(ingredients.map((g) => ({ updateOne: { filter: { _id: g._id }, update: { $set: { preferredSupplier: suppliers.find((s) => s.products.some((p) => String(p.ingredient) === String(g._id)))?._id } } } })));
  const supplierFor = (ingId: string) => suppliers.find((s) => s.products.some((p) => String(p.ingredient) === ingId))!;

  /* ---------- Menu & recipes ---------- */
  console.log('› Menu & recipes');
  const catDefs = [['Starters', '#f97316'], ['Biryani', '#eab308'], ['Main Course · Veg', '#22c55e'], ['Main Course · Non-Veg', '#ef4444'], ['Breads', '#a16207'], ['Rice & Dal', '#84cc16'], ['Desserts', '#ec4899'], ['Beverages', '#0ea5e9'], ['Combos', '#8b5cf6']];
  const cats = await Category.insertMany(catDefs.map(([name, color], i) => ({ restaurant: R, name, color, sortOrder: i })));
  const C = (n: string) => cats.find((c) => c.name === n)!._id;
  type RL = [string, number, string];
  const item = (name: string, cat: string, price: number, foodType: string, recipe: RL[], extra: Record<string, unknown> = {}) => ({
    restaurant: R, category: C(cat), name, price, foodType, code: name.split(' ').map((w) => w[0]).join('').toUpperCase() + between(1, 9),
    recipe: recipe.map(([n, q, u]) => ({ ingredient: I(n), quantity: q, unit: u })), prepTimeMinutes: between(10, 25), ...extra,
  });
  const menuDefs = [
    item('Paneer Tikka', 'Starters', 299, 'VEG', [['Paneer', 180, 'g'], ['Curd', 50, 'g'], ['Onion', 50, 'g'], ['Garam Masala', 5, 'g'], ['Refined Oil', 15, 'ml']], { description: 'Char-grilled cottage cheese marinated in hung curd and spices' }),
    item('Chicken 65', 'Starters', 329, 'NON_VEG', [['Chicken Boneless', 200, 'g'], ['Curd', 30, 'g'], ['Red Chilli Powder', 8, 'g'], ['Ginger Garlic Paste', 15, 'g'], ['Refined Oil', 60, 'ml']], { description: 'Spicy deep-fried chicken, Chennai style' }),
    item('Hara Bhara Kabab', 'Starters', 249, 'VEG', [['Mixed Vegetables', 150, 'g'], ['Potato', 80, 'g'], ['Coriander Leaves', 15, 'g'], ['Refined Oil', 30, 'ml']]),
    item('Tandoori Chicken (Half)', 'Starters', 389, 'NON_VEG', [['Chicken (curry cut)', 400, 'g'], ['Curd', 60, 'g'], ['Ginger Garlic Paste', 20, 'g'], ['Garam Masala', 6, 'g'], ['Lemon', 1, 'pcs'], ['Butter', 15, 'g']]),
    item('Fish Amritsari', 'Starters', 379, 'NON_VEG', [['Fish (Basa)', 200, 'g'], ['Maida', 30, 'g'], ['Red Chilli Powder', 6, 'g'], ['Refined Oil', 60, 'ml'], ['Lemon', 1, 'pcs']]),
    item('Chicken Dum Biryani', 'Biryani', 349, 'NON_VEG', [['Basmati Rice', 250, 'g'], ['Chicken (curry cut)', 200, 'g'], ['Refined Oil', 30, 'ml'], ['Biryani Masala', 20, 'g'], ['Onion', 80, 'g'], ['Curd', 40, 'g'], ['Saffron', 0.2, 'g'], ['Ghee', 10, 'g']], {
      description: 'Hyderabadi-style dum biryani with saffron', variants: [{ name: 'Regular', price: 349, recipeMultiplier: 1 }, { name: 'Family Pack', price: 899, recipeMultiplier: 3 }],
      addons: [{ name: 'Extra Raita', price: 40, ingredient: I('Curd'), quantity: 100, unit: 'g' }, { name: 'Boiled Egg', price: 25, ingredient: I('Eggs'), quantity: 1, unit: 'pcs' }], tags: ['bestseller'],
    }),
    item('Mutton Biryani', 'Biryani', 449, 'NON_VEG', [['Basmati Rice', 250, 'g'], ['Mutton', 200, 'g'], ['Refined Oil', 30, 'ml'], ['Biryani Masala', 22, 'g'], ['Onion', 80, 'g'], ['Saffron', 0.2, 'g'], ['Ghee', 15, 'g']], { addons: [{ name: 'Extra Raita', price: 40, ingredient: I('Curd'), quantity: 100, unit: 'g' }] }),
    item('Veg Dum Biryani', 'Biryani', 279, 'VEG', [['Basmati Rice', 250, 'g'], ['Mixed Vegetables', 150, 'g'], ['Refined Oil', 25, 'ml'], ['Biryani Masala', 18, 'g'], ['Onion', 60, 'g'], ['Ghee', 10, 'g']]),
    item('Egg Biryani', 'Biryani', 289, 'EGG', [['Basmati Rice', 250, 'g'], ['Eggs', 2, 'pcs'], ['Refined Oil', 25, 'ml'], ['Biryani Masala', 18, 'g'], ['Onion', 60, 'g']]),
    item('Paneer Butter Masala', 'Main Course · Veg', 319, 'VEG', [['Paneer', 200, 'g'], ['Tomato', 150, 'g'], ['Butter', 30, 'g'], ['Fresh Cream', 40, 'ml'], ['Garam Masala', 5, 'g']], { tags: ['bestseller'] }),
    item('Dal Makhani', 'Main Course · Veg', 269, 'VEG', [['Black Urad Dal', 120, 'g'], ['Butter', 25, 'g'], ['Fresh Cream', 30, 'ml'], ['Tomato', 80, 'g'], ['Ginger Garlic Paste', 10, 'g']]),
    item('Veg Kolhapuri', 'Main Course · Veg', 279, 'VEG', [['Mixed Vegetables', 220, 'g'], ['Onion', 80, 'g'], ['Tomato', 80, 'g'], ['Red Chilli Powder', 6, 'g'], ['Refined Oil', 25, 'ml']]),
    item('Butter Chicken', 'Main Course · Non-Veg', 389, 'NON_VEG', [['Chicken Boneless', 220, 'g'], ['Tomato', 150, 'g'], ['Butter', 35, 'g'], ['Fresh Cream', 50, 'ml'], ['Garam Masala', 5, 'g']], { tags: ['bestseller'] }),
    item('Chicken Chettinad', 'Main Course · Non-Veg', 369, 'NON_VEG', [['Chicken (curry cut)', 250, 'g'], ['Onion', 100, 'g'], ['Tomato', 80, 'g'], ['Garam Masala', 8, 'g'], ['Refined Oil', 30, 'ml']]),
    item('Mutton Rogan Josh', 'Main Course · Non-Veg', 489, 'NON_VEG', [['Mutton', 250, 'g'], ['Curd', 60, 'g'], ['Onion', 100, 'g'], ['Red Chilli Powder', 8, 'g'], ['Ghee', 20, 'g']]),
    item('Butter Naan', 'Breads', 69, 'VEG', [['Maida', 90, 'g'], ['Butter', 10, 'g'], ['Curd', 15, 'g']]),
    item('Garlic Naan', 'Breads', 79, 'VEG', [['Maida', 90, 'g'], ['Butter', 10, 'g'], ['Ginger Garlic Paste', 8, 'g']]),
    item('Tandoori Roti', 'Breads', 39, 'VEG', [['Wheat Flour (Atta)', 80, 'g']]),
    item('Laccha Paratha', 'Breads', 69, 'VEG', [['Wheat Flour (Atta)', 100, 'g'], ['Ghee', 12, 'g']]),
    item('Jeera Rice', 'Rice & Dal', 179, 'VEG', [['Basmati Rice', 180, 'g'], ['Ghee', 10, 'g']]),
    item('Dal Tadka', 'Rice & Dal', 219, 'VEG', [['Toor Dal', 110, 'g'], ['Ghee', 12, 'g'], ['Tomato', 50, 'g'], ['Onion', 40, 'g']]),
    item('Gulab Jamun (2 pcs)', 'Desserts', 119, 'VEG', [['Gulab Jamun Mix', 60, 'g'], ['Sugar', 60, 'g'], ['Refined Oil', 20, 'ml']]),
    item('Kesar Phirni', 'Desserts', 149, 'VEG', [['Milk', 180, 'ml'], ['Basmati Rice', 25, 'g'], ['Sugar', 30, 'g'], ['Saffron', 0.1, 'g']]),
    item('Sizzling Brownie', 'Desserts', 219, 'EGG', [['Vanilla Ice Cream', 100, 'ml'], ['Maida', 40, 'g'], ['Butter', 25, 'g'], ['Sugar', 30, 'g'], ['Eggs', 1, 'pcs']]),
    item('Masala Chai', 'Beverages', 59, 'VEG', [['Milk', 120, 'ml'], ['Tea Leaves', 5, 'g'], ['Sugar', 12, 'g']], { taxRate: 5 }),
    item('Filter Coffee', 'Beverages', 79, 'VEG', [['Milk', 130, 'ml'], ['Coffee Powder', 10, 'g'], ['Sugar', 12, 'g']]),
    item('Mango Lassi', 'Beverages', 129, 'VEG', [['Curd', 150, 'g'], ['Mango Pulp', 80, 'g'], ['Sugar', 20, 'g']]),
    item('Fresh Lime Soda', 'Beverages', 99, 'VEG', [['Lemon', 1, 'pcs'], ['Soda', 1, 'pcs'], ['Sugar', 15, 'g']], { variants: [{ name: 'Sweet', price: 99, recipeMultiplier: 1 }, { name: 'Salted', price: 99, recipeMultiplier: 1 }] }),
  ];
  const menu = await MenuItem.insertMany(menuDefs.map((m) => ({ ...m, priceHistory: [{ price: m.price, changedAt: dayAt(60, 10, 0), by: manager._id }] })));
  const M = (n: string) => menu.find((m) => m.name === n)!;
  const combo = await MenuItem.create({
    restaurant: R, category: C('Combos'), name: 'Biryani Feast Combo', price: 499, foodType: 'NON_VEG', isCombo: true, code: 'BFC1',
    description: 'Chicken biryani + Gulab jamun + Masala chai', comboItems: [{ item: M('Chicken Dum Biryani')._id, quantity: 1 }, { item: M('Gulab Jamun (2 pcs)')._id, quantity: 1 }, { item: M('Masala Chai')._id, quantity: 1 }],
  });
  // Branch-specific menu: Indiranagar does not serve Mutton Rogan Josh and prices Mutton Biryani higher.
  await MenuItem.updateOne({ _id: M('Mutton Rogan Josh')._id }, { $set: { branchOverrides: [{ branch: ind._id, isAvailable: false }] } });
  await MenuItem.updateOne({ _id: M('Mutton Biryani')._id }, { $set: { branchOverrides: [{ branch: ind._id, price: 469, isAvailable: true }] } });

  await Coupon.insertMany([
    { restaurant: R, code: 'WELCOME10', description: '10% off for first-time guests', type: 'PERCENT', value: 10, maxDiscount: 200, minOrderValue: 300, isActive: true },
    { restaurant: R, code: 'FLAT100', description: '₹100 off on orders above ₹999', type: 'FLAT', value: 100, minOrderValue: 999, isActive: true },
    { restaurant: R, code: 'WEEKEND15', description: '15% off on weekends', type: 'PERCENT', value: 15, maxDiscount: 300, minOrderValue: 600, isActive: true, usageLimit: 500 },
  ]);

  /* ---------- Tables ---------- */
  console.log('› Tables, customers, staff');
  for (const b of branches) {
    const layout: [string, string, number, string, number, number][] = [];
    for (let i = 1; i <= 8; i++) layout.push([`T${i}`, 'Main Hall', i <= 4 ? 2 : 4, i % 3 === 0 ? 'round' : 'square', 40 + ((i - 1) % 4) * 150, 40 + Math.floor((i - 1) / 4) * 140]);
    for (let i = 1; i <= 4; i++) layout.push([`R${i}`, 'Terrace', i <= 2 ? 4 : 6, 'round', 40 + (i - 1) * 150, 40]);
    layout.push(['P1', 'Private Dining', 10, 'rect', 40, 40], ['P2', 'Private Dining', 8, 'rect', 300, 40]);
    await Table.insertMany(layout.map(([name, area, capacity, shape, x, y]) => ({ restaurant: R, branch: b._id, name, area, capacity, shape, position: { x, y } })));
  }

  /* ---------- Customers ---------- */
  const first = ['Aditya', 'Ananya', 'Rohan', 'Ishita', 'Siddharth', 'Kavya', 'Nikhil', 'Riya', 'Varun', 'Tanvi', 'Harsh', 'Neha', 'Manish', 'Shreya', 'Abhishek', 'Pallavi', 'Gaurav', 'Swati', 'Kunal', 'Aditi', 'Yash', 'Nisha', 'Rajat', 'Sakshi', 'Arjun', 'Bhavna', 'Deepak', 'Lavanya', 'Mohit', 'Sanjana', 'Pranav', 'Kriti', 'Amit', 'Rashmi', 'Vivek', 'Shalini', 'Tarun', 'Ankita', 'Rakesh', 'Megha'];
  const last = ['Kapoor', 'Gupta', 'Reddy', 'Nair', 'Joshi', 'Patel', 'Bhat', 'Rao', 'Malhotra', 'Shetty', 'Kulkarni', 'Hegde', 'Pillai', 'Menon', 'Chopra'];
  const customers = await Customer.insertMany(first.map((f, i) => ({
    restaurant: R, name: `${f} ${pick(last)}`, phone: `9${String(800000000 + i * 7919).padStart(9, '0')}`, email: `${f.toLowerCase()}${i}@mail.example`,
    birthday: new Date(1985 + (i % 15), (i * 5) % 12, ((i * 7) % 27) + 1), marketingOptIn: i % 7 !== 0,
    addresses: [{ label: 'Home', line: `${between(1, 300)}, ${pick(['5th Cross', '12th Main', '3rd Block', 'Sector 6'])}`, city: 'Bengaluru', pincode: `5600${between(10, 99)}` }],
    preferences: pick(['Less spicy', 'Jain food', 'Window seat', '', 'Extra spicy', '']), createdAt: dayAt(between(25, 200), 12, 0),
  })));

  /* ---------- Staff, shifts, attendance ---------- */
  const staffDefs: [string, string, string, string, number, boolean?][] = [
    ['Arjun', 'Das', 'Kitchen', 'Head Chef', 45000], ['Ravi', 'Kumar', 'Kitchen', 'Sous Chef', 32000], ['Mohan', 'Lal', 'Kitchen', 'Tandoor Chef', 26000],
    ['Sunil', 'Gowda', 'Kitchen', 'Commis Chef', 18000], ['Anil', 'Yadav', 'Service', 'Captain', 22000], ['Kiran', 'Shetty', 'Service', 'Steward', 16000],
    ['Asha', 'Pillai', 'Service', 'Steward', 16000], ['Pooja', 'Reddy', 'Front Office', 'Receptionist', 18000], ['Karan', 'Singh', 'Front Office', 'Cashier', 20000],
    ['Salim', 'Shaikh', 'Delivery', 'Delivery Executive', 15000, true], ['Manoj', 'Naik', 'Delivery', 'Delivery Executive', 15000, true], ['Geeta', 'Bai', 'Housekeeping', 'Housekeeping', 13000],
  ];
  const employees: InstanceType<typeof Employee>[] = [];
  for (const b of branches) {
    const [morning, evening] = await Shift.insertMany([
      { restaurant: R, branch: b._id, name: 'Morning', startTime: '10:00', endTime: '18:00', breakMinutes: 45, color: '#f59e0b' },
      { restaurant: R, branch: b._id, name: 'Evening', startTime: '15:00', endTime: '23:30', breakMinutes: 45, color: '#6366f1' },
    ]);
    for (const [i, [fn, ln, d, desig, basic, delivery]] of staffDefs.entries()) {
      const firstName = b._id.equals(kor._id) ? fn : pick(first);
      const emp = await Employee.create({
        restaurant: R, branch: b._id, department: dept(d), employeeId: await nextNumber(`EMP:${R}`, 'EMP', undefined, 4),
        firstName, lastName: b._id.equals(kor._id) ? ln : pick(last), phone: `97${between(10000000, 99999999)}`, designation: desig,
        joiningDate: dayAt(between(120, 900), 10, 0), defaultShift: i % 2 ? evening._id : morning._id, weeklyOff: i % 7, isDeliveryPartner: !!delivery,
        gender: ['Asha', 'Pooja', 'Geeta'].includes(fn) ? 'FEMALE' : 'MALE',
        salary: { basic: Math.round(basic * 0.6), hra: Math.round(basic * 0.25), allowances: Math.round(basic * 0.15), overtimeRatePerHour: Math.round(basic / 208), pfApplicable: basic >= 20000, professionalTax: 200 },
        bank: { accountName: `${firstName}`, accountNumber: `50100${between(1000000, 9999999)}`, ifsc: 'HDFC0001234' },
      });
      employees.push(emp);
    }
  }
  if (cashier) await Employee.updateOne({ branch: kor._id, designation: 'Cashier' }, { $set: { user: cashier._id } });

  // Attendance from the 1st of last month until yesterday, plus today's check-ins.
  const startOfLastMonth = new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1);
  const daysBack = Math.round((Date.now() - startOfLastMonth.getTime()) / 86400_000);
  const attendanceDocs = [];
  for (const e of employees) {
    const shift = await Shift.findById(e.defaultShift).lean();
    for (let d = daysBack; d >= 0; d--) {
      const date = dayAt(d, 0, 0);
      if (date < e.joiningDate || date.getDay() === e.weeklyOff) continue;
      const r = rand();
      if (r < 0.05) { attendanceDocs.push({ restaurant: R, branch: e.branch, employee: e._id, date: ymd(date), status: 'ABSENT', shift }); continue; }
      const [sh, sm] = shift!.startTime.split(':').map(Number);
      const late = r < 0.15 ? between(12, 40) : between(-10, 8);
      const checkIn = new Date(date); checkIn.setHours(sh, sm + late, 0, 0);
      if (d === 0) { if (checkIn < new Date()) attendanceDocs.push({ restaurant: R, branch: e.branch, employee: e._id, date: ymd(date), checkIn, status: late > 10 ? 'LATE' : 'PRESENT', lateMinutes: late > 10 ? late : 0, shift }); continue; }
      const half = r > 0.97;
      const checkOut = new Date(checkIn.getTime() + (half ? 3.5 : 8 + rand() * 1.5) * 3600_000);
      const rec = { date: ymd(date), checkIn, checkOut, shift, lateMinutes: late > 10 ? late : 0 };
      attendanceDocs.push({ restaurant: R, branch: e.branch, employee: e._id, ...rec, ...evaluate(rec) });
    }
  }
  await Attendance.insertMany(attendanceDocs);
  await Leave.insertMany([
    { restaurant: R, branch: kor._id, employee: employees[5]._id, type: 'SICK', from: ymd(dayAt(-2, 0, 0)), to: ymd(dayAt(-3, 0, 0)), days: 2, reason: 'Fever, doctor advised rest', status: 'PENDING' },
    { restaurant: R, branch: kor._id, employee: employees[2]._id, type: 'CASUAL', from: ymd(dayAt(-6, 0, 0)), to: ymd(dayAt(-6, 0, 0)), days: 1, reason: 'Family function', status: 'PENDING' },
    { restaurant: R, branch: kor._id, employee: employees[7]._id, type: 'EARNED', from: ymd(dayAt(12, 0, 0)), to: ymd(dayAt(10, 0, 0)), days: 3, reason: 'Hometown visit', status: 'APPROVED', reviewedBy: manager._id },
  ]);

  /* ---------- Opening stock ---------- */
  console.log('› Opening stock');
  for (const b of branches) {
    await withTransaction(async (s) => {
      for (const g of ingredients) {
        const qty = Math.round(g.defaultReorderLevel * (2.5 + rand() * 1.5) * 100) / 100;
        await manualMovement({ restaurant: R, branch: String(b._id), user: String(invUser._id) }, { ingredient: String(g._id), type: 'OPENING', quantity: qty, unitCost: g.costPerUnit, reason: 'Opening stock', batchNo: `OPEN-${b.code}` }, s);
      }
    });
    await db.collection('stockMovements').updateMany({ branch: b._id }, { $set: { createdAt: dayAt(HISTORY_DAYS + 1, 9, 0) } });
  }

  /* ---------- Simulated trading ---------- */
  console.log(`› Simulating ${HISTORY_DAYS} days of trading (orders, kitchen, payments, purchasing)…`);
  const popular = [M('Chicken Dum Biryani'), M('Chicken Dum Biryani'), M('Butter Chicken'), M('Paneer Butter Masala'), M('Butter Naan'), M('Butter Naan'), M('Garlic Naan'), M('Dal Makhani'), M('Masala Chai'), M('Mango Lassi')];
  const methods = ['CASH', 'UPI', 'UPI', 'UPI', 'CARD', 'CARD', 'ONLINE'] as const;

  async function restock(branch: typeof kor, daysAgo: number) {
    const stocks = await Stock.find({ branch: branch._id, $expr: { $lte: ['$quantity', { $multiply: ['$reorderLevel', 1.6] }] } }).lean();
    if (!stocks.length) return;
    const bySupplier = new Map<string, typeof stocks>();
    for (const s of stocks) { const sup = String(supplierFor(String(s.ingredient))._id); bySupplier.set(sup, [...(bySupplier.get(sup) ?? []), s]); }
    const actor = { restaurant: R, branch: String(branch._id), user: String(invUser._id) };
    const at = dayAt(daysAgo, 9, 30);
    for (const [sup, list] of bySupplier) {
      const items = list.map((s) => { const g = ingredients.find((x) => x._id.equals(s.ingredient))!; return { ingredient: String(g._id), quantity: Math.ceil(Math.max(s.maxLevel - s.quantity, s.reorderLevel * 3)), unitPrice: Math.round(g.costPerUnit * (0.95 + rand() * 0.12) * 100) / 100, taxRate: g.category === 'Packaging' ? 18 : 5 }; });
      const built = await purchase.buildItems(items);
      const po = await PurchaseOrder.create({ restaurant: R, branch: branch._id, supplier: sup, number: await nextNumber(`PO:${branch._id}`, 'PO'), status: 'PENDING_APPROVAL', ...built, requestedBy: invUser._id, expectedDate: dayAt(daysAgo - 1, 10, 0), timeline: [{ status: 'PENDING_APPROVAL', at, by: invUser._id }] });
      await purchase.transition(String(po._id), { ...actor, user: String(manager._id) }, 'APPROVED');
      await purchase.transition(String(po._id), actor, 'ORDERED');
      const reject = rand() < 0.15;
      const { grn } = await withTransaction((s) => purchase.receiveGoods(String(po._id), actor, { items: items.map((i) => ({ ingredient: i.ingredient, receivedQty: i.quantity, acceptedQty: reject && i === items[0] ? Math.round(i.quantity * 0.9) : i.quantity, qcNotes: reject && i === items[0] ? '10% damaged in transit' : undefined, expiryDate: dayAt(-30, 0, 0), batchNo: `B${between(1000, 9999)}` })) }, s));
      const fresh = await PurchaseOrder.findById(po._id);
      const invoiceAmount = Math.round(fresh!.items.reduce((a, i) => a + i.receivedQty * i.unitPrice * (1 + (i.taxRate ?? 0) / 100), 0) * 100) / 100;
      await withTransaction((s) => purchase.recordInvoice(String(po._id), actor, { number: `SI-${between(10000, 99999)}`, date: at, amount: invoiceAmount }, s));
      const supplierDoc = suppliers.find((x) => String(x._id) === sup)!;
      if (daysAgo > supplierDoc.paymentTermsDays * 0.6 || rand() < 0.4) {
        await withTransaction((s) => purchase.paySupplier(actor, { supplier: sup, purchaseOrder: String(po._id), amount: invoiceAmount, method: pick(['BANK_TRANSFER', 'UPI', 'CHEQUE']) }, s));
      }
      await db.collection('purchaseOrders').updateOne({ _id: po._id }, { $set: { createdAt: at, updatedAt: at } });
      await db.collection('goodsReceivedNotes').updateMany({ purchaseOrder: po._id }, { $set: { createdAt: at } });
      await db.collection('stockMovements').updateMany({ refType: 'GRN', refNumber: grn.number, branch: branch._id }, { $set: { createdAt: at } });
      await db.collection('supplierpayments').updateMany({ purchaseOrder: po._id }, { $set: { paidAt: dayAt(Math.max(0, daysAgo - 2), 16, 0), createdAt: at } });
    }
  }

  async function simulateOrder(branch: typeof kor, daysAgo: number, live = false) {
    const actor = { restaurant: R, branch: String(branch._id), user: String(branch._id.equals(kor._id) ? cashier._id : cashierInd._id) };
    const r = rand();
    const type = r < 0.62 ? 'DINE_IN' : r < 0.84 ? 'TAKEAWAY' : 'DELIVERY';
    const lunch = rand() < 0.45;
    let at = dayAt(daysAgo, lunch ? between(12, 14) : between(19, 22), between(0, 59));
    if (at.getTime() > Date.now() - 100 * 60_000) at = new Date(Date.now() - between(100, 420) * 60_000);
    const lines: orders.LineInput[] = [];
    const n = between(1, type === 'DINE_IN' ? 5 : 3);
    for (let i = 0; i < n; i++) {
      const m = rand() < 0.55 ? pick(popular) : pick(menu);
      if (m.name === 'Mutton Rogan Josh' && branch._id.equals(ind._id)) continue;
      const line: orders.LineInput = { menuItem: String(m._id), quantity: m.category.equals(C('Breads')) ? between(2, 4) : between(1, 2) };
      if (m.variants?.length) line.variant = rand() < 0.85 ? m.variants[0].name : m.variants[m.variants.length - 1].name;
      if (m.addons?.length && rand() < 0.3) line.addons = [m.addons[0].name];
      lines.push(line);
    }
    if (rand() < 0.08) lines.push({ menuItem: String(combo._id), quantity: 1 });
    if (!lines.length) return;
    const customer = rand() < 0.55 || type === 'DELIVERY' ? pick(customers) : null;
    let table: string | undefined;
    if (type === 'DINE_IN') {
      const free = await Table.findOne({ branch: branch._id, currentOrder: null, isActive: true, capacity: { $gte: 2 } }).skip(between(0, 6));
      const t = free ?? (await Table.findOne({ branch: branch._id, currentOrder: null }));
      if (!t) return;
      table = String(t._id);
    }
    const { order } = await orders.createOrder(actor, {
      type, table, guests: type === 'DINE_IN' ? between(1, 6) : undefined, customer: customer ? { id: String(customer._id) } : undefined, items: lines,
      delivery: type === 'DELIVERY' ? { address: `${customer!.addresses[0].line}, ${customer!.addresses[0].city}`, distanceKm: between(1, 8) } : undefined,
      source: type === 'DELIVERY' ? pick(['ONLINE', 'PHONE'] as const) : 'POS',
    });
    if (live) return order;
    if (rand() < 0.12 && order.subtotal > 650) await orders.applyDiscount(actor, String(order._id), rand() < 0.5 ? { coupon: order.subtotal >= 999 ? 'FLAT100' : 'WELCOME10' } : { type: 'PERCENT', value: 10, reason: 'Regular guest' });
    if (rand() < 0.03) {
      await orders.cancelOrder({ ...actor, user: String(manager._id) }, String(order._id), pick(['Guest left before food arrived', 'Duplicate order', 'Payment declined']));
      await Order.collection.updateOne({ _id: order._id }, { $set: { createdAt: at, updatedAt: at } });
      await KitchenTicket.collection.updateMany({ order: order._id }, { $set: { createdAt: at, updatedAt: at } });
      return;
    }
    if (type === 'DELIVERY') {
      const rider = employees.find((e) => e.isDeliveryPartner && e.branch.equals(branch._id))!;
      await orders.assignDelivery(actor, String(order._id), { id: String(rider._id), name: rider.firstName }, between(25, 45));
    }
    await orders.markServed(actor, String(order._id));
    const fresh = await Order.findById(order._id).lean();
    const total = fresh!.grandTotal;
    const split = rand() < 0.1 && total > 800;
    const method = pick([...methods]);
    const payments: billing.PaymentInput[] = split
      ? [{ method: 'CASH', amount: Math.round(total / 2), tendered: Math.ceil(total / 2 / 100) * 100, idempotencyKey: key() }, { method: 'UPI', amount: total - Math.round(total / 2), idempotencyKey: key() }]
      : [{ method, amount: total, tendered: method === 'CASH' ? Math.ceil(total / 100) * 100 : undefined, reference: method === 'UPI' ? `UPI${between(100000, 999999)}` : undefined, idempotencyKey: key() }];
    await billing.settle(actor, String(order._id), payments);
    if (type === 'DELIVERY') await orders.updateDeliveryStatus(actor, String(order._id), 'DELIVERED');
    else if (type === 'DINE_IN') await Table.updateOne({ _id: table }, { $set: { status: 'AVAILABLE' } });
    const served = new Date(at.getTime() + between(25, 70) * 60_000);
    await backdate(order._id, at, served);
    if (fresh!.delivery) await Order.collection.updateOne({ _id: order._id }, { $set: { 'delivery.assignedAt': new Date(at.getTime() + 8 * 60_000), 'delivery.pickedAt': new Date(at.getTime() + 20 * 60_000), 'delivery.deliveredAt': served, 'delivery.eta': new Date(at.getTime() + 40 * 60_000) } });
    if (customer && rand() < 0.25) await Feedback.create({ restaurant: R, branch: branch._id, customer: customer._id, order: order._id, rating: pick([5, 5, 4, 4, 4, 3, 5, 2]), food: between(3, 5), service: between(3, 5), ambience: between(3, 5), comment: pick(['Loved the biryani!', 'Service was a bit slow', 'Great ambience', 'Butter chicken was outstanding', '', 'Will visit again', 'Portion size could be better']), createdAt: served });
  }

  for (let d = HISTORY_DAYS; d >= 1; d--) {
    const weekend = [0, 6].includes(dayAt(d, 12, 0).getDay());
    for (const b of branches) {
      await restock(b, d);
      const count = between(weekend ? 28 : 18, weekend ? 36 : 26) - (b._id.equals(ind._id) ? 5 : 0);
      for (let i = 0; i < count; i++) await simulateOrder(b, d);
    }
    process.stdout.write(`  day -${d} done\r`);
  }
  console.log('');

  // Today: some completed orders, and live ones in the kitchen / on tables.
  console.log('› Today: live orders and kitchen queue');
  for (const b of branches) {
    await restock(b, 0);
    const hour = new Date().getHours();
    for (let i = 0; i < 14; i++) await simulateOrder(b, 0);
    void hour;
  }
  const ka = { restaurant: R, branch: String(kor._id), user: String(cashier._id) };
  const live: Awaited<ReturnType<typeof simulateOrder>>[] = [];
  for (let i = 0; i < 6; i++) live.push(await simulateOrder(kor, 0, true));
  const tickets = await KitchenTicket.find({ branch: kor._id, status: 'NEW' }).sort('createdAt');
  if (tickets[0]) await orders.updateKot(ka, String(tickets[0]._id), 'PREPARING', { chef: { id: String(users[8]._id), name: users[8].name } });
  if (tickets[1]) await orders.updateKot(ka, String(tickets[1]._id), 'READY');
  if (tickets[2]) await orders.updateKot(ka, String(tickets[2]._id), 'ACCEPTED');
  await KitchenTicket.collection.updateMany({ branch: kor._id, status: { $in: ['NEW', 'ACCEPTED', 'PREPARING', 'READY'] } }, [{ $set: { createdAt: { $subtract: ['$$NOW', { $multiply: [{ $rand: {} }, 1_500_000] }] } } }]);
  for (let i = 0; i < 3; i++) await simulateOrder(ind, 0, true);
  await Table.updateMany({ status: 'CLEANING' }, { $set: { status: 'AVAILABLE' } });
  await Table.updateOne({ branch: kor._id, name: 'T8' }, { $set: { status: 'CLEANING' } });
  await Table.updateOne({ branch: kor._id, name: 'P2' }, { $set: { status: 'OUT_OF_SERVICE' } });

  // A purchase order awaiting approval and one in transit, so the workflow screens have work in them.
  for (const [status, by] of [['PENDING_APPROVAL', invUser], ['ORDERED', manager]] as const) {
    const sup = suppliers[status === 'ORDERED' ? 0 : 3];
    const items = sup.products.slice(0, 4).map((p) => ({ ingredient: String(p.ingredient), quantity: between(5, 20), unitPrice: p.price ?? 10, taxRate: 5 }));
    const built = await purchase.buildItems(items);
    await PurchaseOrder.create({ restaurant: R, branch: kor._id, supplier: sup._id, number: await nextNumber(`PO:${kor._id}`, 'PO'), status, ...built, requestedBy: by._id, expectedDate: dayAt(-2, 10, 0), notes: 'Weekly top-up', timeline: [{ status, at: new Date(), by: by._id }] });
  }

  /* ---------- Reservations ---------- */
  const korTables = await Table.find({ branch: kor._id, currentOrder: null, status: 'AVAILABLE' }).lean();
  const resv = [
    [0, 20, 0, 4, 'CONFIRMED', 'Anniversary'], [0, 21, 0, 2, 'CONFIRMED', ''], [0, 20, 30, 6, 'PENDING', 'Birthday'], [0, 19, 30, 3, 'WAITLIST', ''],
    [-1, 13, 0, 8, 'CONFIRMED', 'Corporate lunch'], [-1, 20, 0, 2, 'CONFIRMED', ''], [-2, 21, 0, 5, 'PENDING', ''], [1, 20, 0, 4, 'COMPLETED', ''], [1, 21, 0, 2, 'NO_SHOW', ''], [2, 19, 0, 4, 'CANCELLED', ''],
  ] as const;
  for (const [i, [d, h, m, guests, status, occasion]] of resv.entries()) {
    const c = customers[i + 3];
    const at = dayAt(d, h, m);
    const table = status === 'WAITLIST' ? undefined : korTables.filter((t) => t.capacity >= guests)[i % 3]?._id;
    await Reservation.create({ restaurant: R, branch: kor._id, number: await nextNumber(`RSV:${kor._id}`, 'RSV'), customer: c._id, name: c.name, phone: c.phone, guests, reservedAt: at, table, status, occasion, source: pick(['PHONE', 'ONLINE', 'APP']), quotedWaitMinutes: status === 'WAITLIST' ? 25 : undefined, createdBy: users[11]._id });
  }

  /* ---------- Expenses ---------- */
  console.log('› Expenses & payroll');
  const accountant = users.find((u) => u.email === 'accountant@rms.local')!;
  for (const b of branches) {
    const exp: [string, string, number, number, string, string][] = [
      ['RENT', 'Monthly premises rent', 65000, 40, 'BANK_TRANSFER', 'Prestige Estates'], ['RENT', 'Monthly premises rent', 65000, 10, 'BANK_TRANSFER', 'Prestige Estates'],
      ['ELECTRICITY', 'BESCOM electricity bill', 18500, 35, 'UPI', 'BESCOM'], ['ELECTRICITY', 'BESCOM electricity bill', 19200, 5, 'UPI', 'BESCOM'],
      ['WATER', 'BWSSB water bill', 6200, 33, 'UPI', 'BWSSB'], ['GAS', 'Commercial LPG cylinders (8)', 15600, 18, 'CASH', 'Indane Gas'], ['GAS', 'Commercial LPG cylinders (8)', 15600, 4, 'CASH', 'Indane Gas'],
      ['MAINTENANCE', 'Tandoor repair', 4800, 12, 'CASH', 'Shree Ram Fabricators'], ['MAINTENANCE', 'AC servicing', 7500, 20, 'UPI', 'CoolCare Services'],
      ['MARKETING', 'Instagram ads – December', 12000, 8, 'CARD', 'Meta'], ['PACKAGING', 'Branded carry bags', 6400, 15, 'UPI', 'PackWell'],
      ['TRANSPORT', 'Vegetable pickup', 1800, 3, 'CASH', 'Local tempo'], ['MISCELLANEOUS', 'Cleaning supplies', 2900, 6, 'CASH', 'DMart'],
    ];
    for (const [category, title, amount, daysAgo, method, paidTo] of exp) {
      const date = dayAt(daysAgo, 11, 0);
      await Expense.create({ restaurant: R, branch: b._id, number: await nextNumber(`EXP:${b._id}`, 'EXP'), category, title, amount: b._id.equals(ind._id) ? Math.round(amount * 0.8) : amount, date, paymentMethod: method, paidTo, status: 'PAID', paidAt: date, approvedBy: manager._id, approvedAt: date, createdBy: accountant._id, isRecurring: category === 'RENT' && daysAgo === 10, recurrence: category === 'RENT' && daysAgo === 10 ? { frequency: 'MONTHLY', nextDate: dayAt(-20, 11, 0) } : undefined } as never);
    }
    await Expense.create({ restaurant: R, branch: b._id, number: await nextNumber(`EXP:${b._id}`, 'EXP'), category: 'MAINTENANCE', title: 'Deep cleaning of exhaust hood', amount: 8500, date: dayAt(1, 11, 0), paymentMethod: 'UPI', paidTo: 'CleanPro', status: 'PENDING', createdBy: accountant._id });

    const lastMonth = ymd(startOfLastMonth).slice(0, 7);
    const emps = await Employee.find({ branch: b._id }).lean();
    for (const e of emps) await computePayroll(R, String(b._id), String(e._id), lastMonth, e.designation === 'Head Chef' ? 3000 : 0);
    await Payroll.updateMany({ branch: b._id, month: lastMonth }, { $set: { status: 'PAID', paidAt: dayAt(23, 10, 0), paymentRef: 'NEFT-BATCH', approvedBy: manager._id } });
  }

  // Fresh, relevant notifications only (the simulation created thousands of transient ones).
  await Notification.deleteMany({ createdAt: { $lt: new Date(Date.now() - 30 * 60_000) } });
  await Notification.deleteMany({ module: { $in: ['kitchen', 'pos', 'orders'] } });
  await ActivityLog.create({ restaurant: R, module: 'settings', action: 'seed', summary: 'Development data seeded', userName: 'System' });

  const [o, m, p] = await Promise.all([Order.countDocuments(), db.collection('stockMovements').countDocuments(), PurchaseOrder.countDocuments()]);
  console.log(`\n✔ Seed complete: ${o} orders, ${p} purchase orders, ${m} stock movements.`);
  console.log(`\nSign in with any of these (password: ${PASSWORD}):`);
  for (const [name, email, r] of userDefs) console.log(`  ${email.padEnd(26)} ${r.padEnd(20)} ${name}`);
  await mongoose.disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await mongoose.disconnect();
  process.exit(1);
});
