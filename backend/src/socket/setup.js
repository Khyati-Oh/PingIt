import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { Message } from '../models/Message.js';
import { Room } from '../models/Room.js';
import { UPLOAD_DIR } from '../lib/paths.js';
import { validateClientAttachment } from '../lib/uploadConfig.js';
import { messageToClient } from '../lib/messageDto.js';

const connectionCounts = new Map();

const socketsByUser = new Map();

function addSocket(userId, socketId) {
  const n = (connectionCounts.get(userId) || 0) + 1;
  connectionCounts.set(userId, n);
  let set = socketsByUser.get(userId);
  if (!set) {
    set = new Set();
    socketsByUser.set(userId, set);
  }
  set.add(socketId);
  return n === 1;
}

function removeSocket(userId, socketId) {
  const set = socketsByUser.get(userId);
  if (set) {
    set.delete(socketId);
    if (set.size === 0) socketsByUser.delete(userId);
  }
  const prev = connectionCounts.get(userId) || 0;
  const n = Math.max(0, prev - 1);
  if (n === 0) connectionCounts.delete(userId);
  else connectionCounts.set(userId, n);
  return prev > 0 && n === 0;
}

export function getOnlineUserIds() {
  return [...connectionCounts.keys()];
}

async function joinAllUserRooms(socket, userId) {
  const rooms = await Room.find({ members: userId }).select('_id').lean();
  for (const r of rooms) {
    socket.join(`room:${r._id.toString()}`);
  }
}

export function setupSocketIO(io) {
  io.use((socket, next) => {
    const token =
      socket.handshake.auth?.token ||
      socket.handshake.headers?.authorization?.replace(/^Bearer\s+/i, '');
    if (!token) {
      return next(new Error('auth_required'));
    }
    try {
      const payload = jwt.verify(token, process.env.JWT_SECRET);
      socket.data.userId = payload.sub;
      socket.data.username = payload.username;
      next();
    } catch {
      next(new Error('auth_invalid'));
    }
  });

  io.on('connection', (socket) => {
    const userId = socket.data.userId;
    const becameOnline = addSocket(userId, socket.id);

    socket.join(`user:${userId}`);

    joinAllUserRooms(socket, userId).catch((err) => console.error('join rooms', err));

    if (becameOnline) {
      socket.broadcast.emit('user:online', { userId });
    }

    socket.emit('presence:sync', { onlineUserIds: getOnlineUserIds() });

    socket.on('room:subscribe', async (payload) => {
      try {
        const roomId = payload?.roomId;
        if (!roomId || !mongoose.isValidObjectId(roomId)) return;
        const ok = await Room.exists({ _id: roomId, members: userId });
        if (!ok) return;
        socket.join(`room:${roomId}`);
      } catch (err) {
        console.error(err);
      }
    });

    socket.on('dm:typing', (payload) => {
      const { toUserId, typing } = payload || {};
      if (!toUserId || typeof typing !== 'boolean') return;
      if (toUserId === userId) return;
      io.to(`user:${toUserId}`).emit('dm:typing', {
        fromUserId: userId,
        typing,
      });
    });

    socket.on('room:typing', async (payload) => {
      try {
        const { roomId, typing } = payload || {};
        if (!roomId || typeof typing !== 'boolean') return;
        const ok = await Room.exists({ _id: roomId, members: userId });
        if (!ok) return;
        socket.to(`room:${roomId}`).emit('room:typing', {
          roomId,
          fromUserId: userId,
          typing,
        });
      } catch (err) {
        console.error(err);
      }
    });

    socket.on('dm:read', async (payload) => {
      try {
        const { withUserId } = payload || {};
        if (!withUserId || withUserId === userId || !mongoose.isValidObjectId(withUserId)) return;

        const unread = await Message.find({
          from: withUserId,
          to: userId,
          readAt: null,
        })
          .select('_id')
          .lean();

        if (unread.length === 0) return;

        const ids = unread.map((m) => m._id);
        const readAt = new Date();
        await Message.updateMany({ _id: { $in: ids } }, { $set: { readAt } });

        const readAtIso = readAt.toISOString();
        io.to(`user:${withUserId}`).emit('dm:receipt', {
          messageIds: ids.map((id) => id.toString()),
          readAt: readAtIso,
          readBy: userId,
        });
      } catch (err) {
        console.error(err);
      }
    });

    socket.on('dm:send', async (payload, ack) => {
      try {
        const { toUserId, body, attachment } = payload || {};
        if (!toUserId || typeof body !== 'string') {
          ack?.({ ok: false, error: 'Invalid message' });
          return;
        }
        const text = body.trim();
        const att = validateClientAttachment(attachment, UPLOAD_DIR);
        if (!text && !att) {
          ack?.({ ok: false, error: 'Message must have text or an attachment' });
          return;
        }
        if (text.length > 8000) {
          ack?.({ ok: false, error: 'Message too long' });
          return;
        }
        if (toUserId === userId) {
          ack?.({ ok: false, error: 'Cannot message yourself' });
          return;
        }

        const doc = await Message.create({
          from: userId,
          to: toUserId,
          body: text,
          ...(att ? { attachment: att } : {}),
        });

        const message = messageToClient(doc.toObject());

        io.to(`user:${toUserId}`).emit('dm:message', message);
        io.to(`user:${userId}`).emit('dm:message', message);
        ack?.({ ok: true, message });
      } catch (err) {
        console.error(err);
        ack?.({ ok: false, error: 'Failed to send' });
      }
    });

    socket.on('room:send', async (payload, ack) => {
      try {
        const { roomId, body, attachment } = payload || {};
        if (!roomId || !mongoose.isValidObjectId(roomId)) {
          ack?.({ ok: false, error: 'Invalid room' });
          return;
        }
        const member = await Room.exists({ _id: roomId, members: userId });
        if (!member) {
          ack?.({ ok: false, error: 'Not a member of this room' });
          return;
        }
        if (typeof body !== 'string') {
          ack?.({ ok: false, error: 'Invalid message' });
          return;
        }
        const text = body.trim();
        const att = validateClientAttachment(attachment, UPLOAD_DIR);
        if (!text && !att) {
          ack?.({ ok: false, error: 'Message must have text or an attachment' });
          return;
        }
        if (text.length > 8000) {
          ack?.({ ok: false, error: 'Message too long' });
          return;
        }

        const doc = await Message.create({
          room: roomId,
          from: userId,
          body: text,
          ...(att ? { attachment: att } : {}),
        });

        const message = messageToClient(doc.toObject());
        io.to(`room:${roomId}`).emit('room:message', message);
        ack?.({ ok: true, message });
      } catch (err) {
        console.error(err);
        ack?.({ ok: false, error: 'Failed to send' });
      }
    });

    socket.on('disconnect', () => {
      const wentOffline = removeSocket(userId, socket.id);
      if (wentOffline) {
        socket.broadcast.emit('user:offline', { userId });
      }
    });
  });
}
