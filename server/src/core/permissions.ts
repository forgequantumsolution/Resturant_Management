/** Single source of truth for RBAC modules and actions (mirrored by the web client). */
export const MODULES = [
  'dashboard', 'users', 'roles', 'departments', 'branches', 'settings',
  'menu', 'inventory', 'suppliers', 'purchases',
  'pos', 'orders', 'kitchen', 'tables', 'reservations', 'coupons',
  'customers', 'delivery',
  'employees', 'attendance', 'payroll',
  'expenses', 'reports', 'notifications', 'activityLogs',
] as const;

export const ACTIONS = ['view', 'create', 'edit', 'delete', 'approve', 'export', 'print'] as const;

export type Module = (typeof MODULES)[number];
export type Action = (typeof ACTIONS)[number];
export type PermissionMap = Partial<Record<Module, Action[]>>;

const all = (): PermissionMap => Object.fromEntries(MODULES.map((m) => [m, [...ACTIONS]])) as PermissionMap;
const grant = (mods: Module[], actions: Action[]): PermissionMap =>
  Object.fromEntries(mods.map((m) => [m, actions])) as PermissionMap;
const merge = (...maps: PermissionMap[]): PermissionMap => {
  const out: PermissionMap = {};
  for (const m of maps) for (const [k, v] of Object.entries(m) as [Module, Action[]][]) {
    out[k] = Array.from(new Set([...(out[k] ?? []), ...v]));
  }
  return out;
};
const RW: Action[] = ['view', 'create', 'edit'];
const FULL: Action[] = ['view', 'create', 'edit', 'delete', 'approve', 'export', 'print'];

/** Default role templates. Roles stay editable from the Roles screen after seeding. */
export const SYSTEM_ROLES: { key: string; name: string; description: string; permissions: PermissionMap; allBranches?: boolean }[] = [
  { key: 'super_admin', name: 'Super Admin', description: 'Unrestricted platform access', permissions: all(), allBranches: true },
  { key: 'owner', name: 'Restaurant Owner', description: 'Full access to own restaurants', permissions: all(), allBranches: true },
  {
    key: 'restaurant_manager', name: 'Restaurant Manager', description: 'Manages all branch operations', allBranches: true,
    permissions: merge(all(), grant(['roles', 'branches'], ['view'])),
  },
  {
    key: 'branch_manager', name: 'Branch Manager', description: 'Manages a single branch',
    permissions: merge(
      grant(['dashboard', 'reports', 'activityLogs'], ['view', 'export', 'print']),
      grant(['menu', 'inventory', 'suppliers', 'purchases', 'pos', 'orders', 'kitchen', 'tables', 'reservations', 'coupons', 'customers', 'delivery', 'employees', 'attendance', 'expenses'], FULL),
      grant(['payroll', 'users', 'departments', 'settings', 'notifications'], ['view', 'edit']),
    ),
  },
  {
    key: 'cashier', name: 'Cashier', description: 'POS billing and payments',
    permissions: merge(grant(['pos', 'orders'], [...RW, 'print']), grant(['tables', 'customers', 'reservations', 'delivery'], RW), grant(['dashboard', 'menu', 'coupons', 'notifications'], ['view'])),
  },
  {
    key: 'accountant', name: 'Accountant', description: 'Finance, expenses and reports',
    permissions: merge(grant(['expenses', 'payroll'], FULL), grant(['reports', 'purchases', 'suppliers', 'orders'], ['view', 'export', 'print']), grant(['dashboard', 'notifications', 'activityLogs'], ['view'])),
  },
  {
    key: 'inventory_manager', name: 'Inventory Manager', description: 'Stock, suppliers and purchasing',
    permissions: merge(grant(['inventory', 'suppliers', 'purchases'], [...RW, 'export', 'print']), grant(['menu'], RW), grant(['dashboard', 'reports', 'notifications'], ['view', 'export'])),
  },
  {
    key: 'kitchen_manager', name: 'Kitchen Manager', description: 'Runs the kitchen and recipes',
    permissions: merge(grant(['kitchen'], FULL), grant(['menu', 'inventory'], RW), grant(['orders', 'dashboard', 'notifications', 'purchases'], ['view', 'create'])),
  },
  { key: 'chef', name: 'Chef', description: 'Prepares orders on the KDS', permissions: merge(grant(['kitchen'], ['view', 'edit']), grant(['menu', 'orders', 'notifications'], ['view'])) },
  {
    key: 'waiter', name: 'Waiter', description: 'Takes orders and serves tables',
    permissions: merge(grant(['orders', 'pos'], RW), grant(['tables'], ['view', 'edit']), grant(['menu', 'kitchen', 'reservations', 'customers', 'notifications'], ['view'])),
  },
  {
    key: 'hr_manager', name: 'HR Manager', description: 'Staff, attendance and payroll',
    permissions: merge(grant(['employees', 'attendance', 'payroll', 'departments'], FULL), grant(['dashboard', 'reports', 'notifications'], ['view', 'export'])),
  },
  {
    key: 'receptionist', name: 'Receptionist', description: 'Reservations and guest seating',
    permissions: merge(grant(['reservations', 'customers'], [...RW, 'delete']), grant(['tables'], ['view', 'edit']), grant(['dashboard', 'notifications', 'menu'], ['view'])),
  },
];
