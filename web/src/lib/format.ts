import { format, formatDistanceToNowStrict } from 'date-fns';

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 0 });
const inr0 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const num = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 });
const compact = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 });

export const money = (n?: number | null, round = false) => (round ? inr0 : inr).format(n ?? 0);
export const moneyCompact = (n?: number | null) => `₹${compact.format(n ?? 0)}`;
export const number = (n?: number | null) => num.format(n ?? 0);
export const date = (d?: string | Date | null) => (d ? format(new Date(d), 'dd MMM yyyy') : '—');
export const dateTime = (d?: string | Date | null) => (d ? format(new Date(d), 'dd MMM yyyy, hh:mm a') : '—');
export const time = (d?: string | Date | null) => (d ? format(new Date(d), 'hh:mm a') : '—');
export const ago = (d?: string | Date | null) => (d ? formatDistanceToNowStrict(new Date(d), { addSuffix: true }) : '—');
export const ymd = (d = new Date()) => format(d, 'yyyy-MM-dd');
export const minutesSince = (d: string | Date) => Math.floor((Date.now() - new Date(d).getTime()) / 60000);
