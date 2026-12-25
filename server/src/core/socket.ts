import type { Server as HttpServer } from 'http';
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { loadAuthContext } from './auth';

let io: Server | null = null;

export type RealtimeEvent =
  | 'order:new' | 'order:updated' | 'kot:new' | 'kot:updated'
  | 'table:updated' | 'reservation:updated' | 'notification:new' | 'stock:low' | 'dashboard:refresh';

export function initSocket(server: HttpServer) {
  io = new Server(server, { cors: { origin: env.CLIENT_URL, credentials: true }, path: '/socket.io' });

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token as string;
      const payload = jwt.verify(token, env.JWT_ACCESS_SECRET) as { sub: string };
      const ctx = await loadAuthContext(payload.sub);
      if (!ctx) return next(new Error('unauthorized'));
      socket.data.auth = ctx;
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const ctx = socket.data.auth;
    socket.join(`user:${ctx.userId}`);
    socket.on('branch:join', (branchId: string) => {
      if (!ctx.allBranches && !ctx.branchIds.includes(branchId)) return;
      for (const room of socket.rooms) if (room.startsWith('branch:')) socket.leave(room);
      socket.join(`branch:${branchId}`);
    });
  });
  logger.info('Socket.IO ready');
  return io;
}

export function emitToBranch(branchId: string | undefined | null, event: RealtimeEvent, payload: unknown) {
  if (io && branchId) io.to(`branch:${branchId}`).emit(event, payload);
}
export function emitToUser(userId: string, event: RealtimeEvent, payload: unknown) {
  io?.to(`user:${userId}`).emit(event, payload);
}
