import { Router } from 'express';
import path from 'path';
import { authRequired } from '../middleware/auth.js';
import { upload, attachmentKindFromMime } from '../lib/uploadConfig.js';

const router = Router();

router.use(authRequired);

router.post('/', (req, res) => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ error: 'File too large (max 12 MB)' });
      }
      return res.status(400).json({ error: err.message || 'Upload failed' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }
    const mime = req.file.mimetype;
    const kind = attachmentKindFromMime(mime);
    const safeName = path.basename(req.file.originalname || 'file').slice(0, 200);
    return res.status(201).json({
      url: `/uploads/${req.file.filename}`,
      mime,
      name: safeName || req.file.filename,
      kind,
    });
  });
});

export default router;
