import { io, type Socket } from 'socket.io-client';
import { getSocketUrl, getToken } from './api';

export type ChatMessage = {
  id: string;
  from: string;
  to: string;
  body: string;
  createdAt: string;
};

export function createAuthenticatedSocket(): Socket {
  const token = getToken();
  if (!token) throw new Error('Not authenticated');
  return io(getSocketUrl(), {
    auth: { token },
    transports: ['websocket', 'polling'],
    autoConnect: true,
  });
}
