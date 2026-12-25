'use client';
import { io, type Socket } from 'socket.io-client';

let socket: Socket | null = null;
let currentToken: string | null = null;

export function getSocket(token: string | null) {
  if (!token) return null;
  if (socket && currentToken === token) return socket;
  socket?.disconnect();
  currentToken = token;
  socket = io(process.env.NEXT_PUBLIC_SOCKET_URL ?? 'http://localhost:5100', { auth: { token }, transports: ['websocket'], reconnectionDelayMax: 5000 });
  return socket;
}

export function disconnectSocket() {
  socket?.disconnect();
  socket = null;
  currentToken = null;
}
