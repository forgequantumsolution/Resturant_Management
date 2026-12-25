import { Notification } from './notification.model';
import { emitToBranch, emitToUser } from '../../core/socket';

interface NotifyInput {
  restaurant?: string;
  branch?: string;
  user?: string;
  module: string;
  type?: 'info' | 'success' | 'warning' | 'danger';
  title: string;
  message?: string;
  link?: string;
  /** Suppresses repeats of the same alert within `dedupeHours` (e.g. low stock per ingredient). */
  dedupeKey?: string;
  dedupeHours?: number;
}

export async function notify(input: NotifyInput) {
  if (input.dedupeKey) {
    const since = new Date(Date.now() - (input.dedupeHours ?? 12) * 3600_000);
    const exists = await Notification.exists({ dedupeKey: input.dedupeKey, createdAt: { $gte: since } });
    if (exists) return null;
  }
  const n = await Notification.create(input);
  if (input.user) emitToUser(input.user, 'notification:new', n);
  else emitToBranch(input.branch, 'notification:new', n);
  return n;
}
