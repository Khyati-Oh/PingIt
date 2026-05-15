import { Router } from 'express';
import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { authRequired } from '../middleware/auth.js';

const router = Router();

router.use(authRequired);

router.get('/', async (req, res) => {
  try {
    const raw = req.query.q;
    const q =
      raw == null || raw === ''
        ? ''
        : String(Array.isArray(raw) ? raw[0] : raw)
            .trim()
            .slice(0, 100);

    const base = { _id: { $ne: req.user.id } };
    let filter = base;
    if (q) {
      const esc = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rx = new RegExp(esc, 'i');
      filter = { ...base, $or: [{ username: rx }, { email: rx }] };
    }

    const users = await User.find(filter).select('username email').sort({ username: 1 }).lean();
    res.json(
      users.map((u) => ({
        id: u._id.toString(),
        username: u.username,
        email: u.email,
      }))
    );
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to list users' });
  }
});

router.get('/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid user id' });
    }
    const user = await User.findById(req.params.id).select('username email').lean();
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json({
      id: user._id.toString(),
      username: user.username,
      email: user.email,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load user' });
  }
});

export default router;
