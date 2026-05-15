import { Router } from 'express';
import mongoose from 'mongoose';
import { Message } from '../models/Message.js';
import { authRequired } from '../middleware/auth.js';
import { messageToClient } from '../lib/messageDto.js';

const router = Router();

router.use(authRequired);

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

router.get('/:otherUserId', async (req, res) => {
  try {
    const { otherUserId } = req.params;
    if (!mongoose.isValidObjectId(otherUserId)) {
      return res.status(400).json({ error: 'Invalid user id' });
    }

    const parsed = parseMessagesQuery(req.query);
    if ('error' in parsed) {
      return res.status(400).json({ error: parsed.error });
    }
    const { limit, before } = parsed;

    const me = new mongoose.Types.ObjectId(req.user.id);
    const other = new mongoose.Types.ObjectId(otherUserId);

    const convo = {
      $or: [
        { from: me, to: other },
        { from: other, to: me },
      ],
    };

    const q = before
      ? { ...convo, _id: { $lt: new mongoose.Types.ObjectId(before) } }
      : convo;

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

export default router;
