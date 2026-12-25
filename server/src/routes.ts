import { Router } from 'express';
import { authenticate } from './core/auth';
import authRouter from './modules/auth/auth.routes';
import roleRouter from './modules/roles/role.routes';
import userRouter from './modules/users/user.routes';
import { branchRouter, departmentRouter, restaurantRouter } from './modules/org/org.routes';
import { categoryRouter, menuItemRouter } from './modules/menu/menu.routes';
import { ingredientRouter, inventoryRouter } from './modules/inventory/inventory.routes';
import { purchaseRouter, supplierRouter } from './modules/purchases/purchase.routes';
import { reservationRouter, tableRouter } from './modules/tables/table.routes';
import { kitchenRouter, orderRouter } from './modules/orders/order.routes';
import { billingRouter, couponRouter } from './modules/billing/billing.routes';
import { customerRouter } from './modules/customers/customer.routes';
import { attendanceRouter, employeeRouter, leaveRouter, payrollRouter, shiftRouter } from './modules/hr/hr.routes';
import { expenseRouter } from './modules/expenses/expense.routes';
import { reportRouter } from './modules/reports/reports.routes';
import { notificationRouter } from './modules/notifications/notification.routes';
import { activityRouter } from './modules/audit/activityLog.routes';
import { uploadRouter } from './modules/common/upload.routes';

/** Module mount table – also drives the generated OpenAPI document. */
export const MOUNTS: { path: string; router: Router; tag: string; public?: boolean }[] = [
  { path: '/auth', router: authRouter, tag: 'Auth', public: true },
  { path: '/roles', router: roleRouter, tag: 'Roles & permissions' },
  { path: '/users', router: userRouter, tag: 'Users' },
  { path: '/restaurant', router: restaurantRouter, tag: 'Restaurant' },
  { path: '/branches', router: branchRouter, tag: 'Branches' },
  { path: '/departments', router: departmentRouter, tag: 'Departments' },
  { path: '/menu/categories', router: categoryRouter, tag: 'Menu' },
  { path: '/menu/items', router: menuItemRouter, tag: 'Menu' },
  { path: '/ingredients', router: ingredientRouter, tag: 'Inventory' },
  { path: '/inventory', router: inventoryRouter, tag: 'Inventory' },
  { path: '/suppliers', router: supplierRouter, tag: 'Suppliers' },
  { path: '/purchases', router: purchaseRouter, tag: 'Purchases' },
  { path: '/tables', router: tableRouter, tag: 'Tables' },
  { path: '/reservations', router: reservationRouter, tag: 'Reservations' },
  { path: '/orders', router: orderRouter, tag: 'Orders' },
  { path: '/kitchen', router: kitchenRouter, tag: 'Kitchen (KDS)' },
  { path: '/billing', router: billingRouter, tag: 'Billing & payments' },
  { path: '/coupons', router: couponRouter, tag: 'Coupons' },
  { path: '/customers', router: customerRouter, tag: 'CRM' },
  { path: '/employees', router: employeeRouter, tag: 'HR' },
  { path: '/shifts', router: shiftRouter, tag: 'HR' },
  { path: '/attendance', router: attendanceRouter, tag: 'HR' },
  { path: '/leaves', router: leaveRouter, tag: 'HR' },
  { path: '/payroll', router: payrollRouter, tag: 'Payroll' },
  { path: '/expenses', router: expenseRouter, tag: 'Expenses & finance' },
  { path: '/reports', router: reportRouter, tag: 'Reports & dashboard' },
  { path: '/notifications', router: notificationRouter, tag: 'Notifications' },
  { path: '/activity-logs', router: activityRouter, tag: 'Activity logs' },
  { path: '/uploads', router: uploadRouter, tag: 'Uploads' },
];

export function apiRouter() {
  const api = Router();
  for (const m of MOUNTS) {
    if (m.public) api.use(m.path, m.router);
    else api.use(m.path, authenticate, m.router);
  }
  return api;
}
