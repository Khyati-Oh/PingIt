import { Router } from 'express';
import mongoose from 'mongoose';
import { Room } from '../models/Room.js';
import { Message } from '../models/Message.js';
import { authRequired } from '../middleware/auth.js';
import { messageToClient } from '../lib/messageDto.js';

const router = Router();

router.use(authRequired);

function roomToClient(doc) {
  const members = (doc.members || []).map((u) => ({
    id: u._id.toString(),
    username: u.username,
    email: u.email,
  }));
  return {
    id: doc._id.toString(),
    name: doc.name,
    members,
    createdBy: doc.createdBy.toString(),
  };
}

function parseMessagesQuery(query) {
  let limit = 50;
  if (query.limit != null && query.limit !== '') {
    const n = Number(Array.isArray(query.limit) ? query.limit[0] : query.limit);
    if (!Number.isFinite(n) || n < 1 || n > 100) {
      return { error: 'limit must be a number between 1 and 100' };
    }
    limit = Math.floor(n);
  }
  const beforeRaw = query.before;
  const before =
    beforeRaw == null || beforeRaw === ''
      ? undefined
      : String(Array.isArray(beforeRaw) ? beforeRaw[0] : beforeRaw).trim();
  if (before && !mongoose.isValidObjectId(before)) {
    return { error: 'Invalid before cursor' };
  }
  return { limit, before };
}

router.post('/', async (req, res) => {
  try {
    const { name, memberIds } = req.body;
    if (!Array.isArray(memberIds) || memberIds.length === 0) {
      return res.status(400).json({ error: 'memberIds must be a non-empty array of user ids' });
    }
    const me = req.user.id;
    const others = memberIds
      .map((id) => String(id))
      .filter((id) => mongoose.isValidObjectId(id) && id !== me);
    const memberSet = new Set([me, ...others]);
    if (memberSet.size < 2) {
      return res.status(400).json({ error: 'Add at least one other person to the group' });
    }

    const room = await Room.create({
      name: (typeof name === 'string' && name.trim()) || 'Group chat',
      members: [...memberSet].map((id) => new mongoose.Types.ObjectId(id)),
      createdBy: new mongoose.Types.ObjectId(me),
    });

    const populated = await Room.findById(room._id).populate('members', 'username email').lean();

    const io = req.app.get('io');
    if (io) {
      for (const mid of memberSet) {
        io.to(`user:${mid}`).emit('room:invite', {
          roomId: room._id.toString(),
          name: populated.name,
        });
      }
    }

    res.status(201).json(roomToClient(populated));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to create room' });
  }
});

router.get('/', async (req, res) => {
  try {
    const rooms = await Room.find({ members: req.user.id })
      .sort({ updatedAt: -1 })
      .populate('members', 'username email')
      .lean();
    res.json(rooms.map((r) => roomToClient(r)));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to list rooms' });
  }
});

router.get('/:roomId/messages', async (req, res) => {
  try {
    const { roomId } = req.params;
    if (!mongoose.isValidObjectId(roomId)) {
      return res.status(400).json({ error: 'Invalid room id' });
    }
    const member = await Room.exists({ _id: roomId, members: req.user.id });
    if (!member) {
      return res.status(404).json({ error: 'Room not found' });
    }

    const parsed = parseMessagesQuery(req.query);
    if ('error' in parsed) {
      return res.status(400).json({ error: parsed.error });
    }
    const { limit, before } = parsed;

    const roomOid = new mongoose.Types.ObjectId(roomId);
    const q = before
      ? { room: roomOid, _id: { $lt: new mongoose.Types.ObjectId(before) } }
      : { room: roomOid };

    const batch = await Message.find(q)
      .sort({ _id: -1 })
      .limit(limit + 1)
      .lean();

    const hasMore = batch.length > limit;
    const slice = hasMore ? batch.slice(0, limit) : batch;
    const chronological = slice.reverse();

    res.json({
      messages: chronological.map((m) => messageToClient(m)),
      hasMore,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load messages' });
  }
});

router.get('/:roomId', async (req, res) => {
  try {
    const { roomId } = req.params;
    if (!mongoose.isValidObjectId(roomId)) {
      return res.status(400).json({ error: 'Invalid room id' });
    }
    const room = await Room.findOne({ _id: roomId, members: req.user.id })
      .populate('members', 'username email')
      .lean();
    if (!room) {
      return res.status(404).json({ error: 'Room not found' });
    }
    res.json(roomToClient(room));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load room' });
  }
});

export default router;
