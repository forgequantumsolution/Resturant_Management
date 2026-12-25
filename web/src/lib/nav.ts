import {
  BarChart3, Bike, BookOpen, Boxes, CalendarClock, ChefHat, ClipboardList, Contact, LayoutDashboard, LayoutGrid, type LucideIcon,
  Receipt, ScrollText, Settings, ShieldCheck, ShoppingCart, Truck, UserCog, Users, Wallet, CalendarCheck, Banknote,
} from 'lucide-react';

export interface NavItem { href: string; label: string; icon: LucideIcon; module: string }
export interface NavGroup { label: string; items: NavItem[] }

export const NAV: NavGroup[] = [
  { label: 'Overview', items: [{ href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, module: 'dashboard' }] },
  {
    label: 'Operations',
    items: [
      { href: '/pos', label: 'Point of Sale', icon: ShoppingCart, module: 'pos' },
      { href: '/orders', label: 'Orders', icon: ClipboardList, module: 'orders' },
      { href: '/kitchen', label: 'Kitchen Display', icon: ChefHat, module: 'kitchen' },
      { href: '/tables', label: 'Tables', icon: LayoutGrid, module: 'tables' },
      { href: '/reservations', label: 'Reservations', icon: CalendarClock, module: 'reservations' },
      { href: '/delivery', label: 'Delivery', icon: Bike, module: 'delivery' },
    ],
  },
  {
    label: 'Menu & Stock',
    items: [
      { href: '/menu', label: 'Menu & Recipes', icon: BookOpen, module: 'menu' },
      { href: '/inventory', label: 'Inventory', icon: Boxes, module: 'inventory' },
      { href: '/suppliers', label: 'Suppliers', icon: Truck, module: 'suppliers' },
      { href: '/purchases', label: 'Purchases', icon: Receipt, module: 'purchases' },
    ],
  },
  {
    label: 'People',
    items: [
      { href: '/customers', label: 'Customers', icon: Contact, module: 'customers' },
      { href: '/staff', label: 'Staff', icon: Users, module: 'employees' },
      { href: '/attendance', label: 'Attendance', icon: CalendarCheck, module: 'attendance' },
      { href: '/payroll', label: 'Payroll', icon: Banknote, module: 'payroll' },
    ],
  },
  {
    label: 'Finance',
    items: [
      { href: '/expenses', label: 'Expenses', icon: Wallet, module: 'expenses' },
      { href: '/reports', label: 'Reports', icon: BarChart3, module: 'reports' },
    ],
  },
  {
    label: 'Administration',
    items: [
      { href: '/users', label: 'Users', icon: UserCog, module: 'users' },
      { href: '/roles', label: 'Roles & Access', icon: ShieldCheck, module: 'roles' },
      { href: '/activity', label: 'Activity Log', icon: ScrollText, module: 'activityLogs' },
      { href: '/settings', label: 'Settings', icon: Settings, module: 'settings' },
    ],
  },
];

export const ALL_NAV = NAV.flatMap((g) => g.items);
export const findNav = (path: string) => ALL_NAV.find((n) => path === n.href || path.startsWith(`${n.href}/`));
