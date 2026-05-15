import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { randomUUID } from 'crypto';
import { UPLOAD_DIR } from './paths.js';

export const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
]);

export const ALLOWED_FILE_MIMES = new Set([
  'application/pdf',
  'text/plain',
  'application/zip',
  'application/x-zip-compressed',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/msword',
]);

const MAX_BYTES = Number(process.env.UPLOAD_MAX_BYTES) || 12 * 1024 * 1024;

export function ensureUploadDir() {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

function allowedMime(mime) {
  return ALLOWED_IMAGE_MIMES.has(mime) || ALLOWED_FILE_MIMES.has(mime);
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureUploadDir();
    cb(null, UPLOAD_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safe = /^\.[a-z0-9]{1,10}$/.test(ext) ? ext : '';
    cb(null, `${randomUUID()}${safe}`);
  },
});

export const upload = multer({
  storage,
  limits: { fileSize: MAX_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (allowedMime(file.mimetype)) cb(null, true);
    else cb(new Error('Unsupported file type'));
  },
});

export function attachmentKindFromMime(mime) {
  return mime.startsWith('image/') ? 'image' : 'file';
}

/** Validate attachment sent over Socket after prior upload. */
export function validateClientAttachment(att, uploadDir) {
  if (att == null || typeof att !== 'object') return null;
  const { url, mime, name, kind } = att;
  if (kind !== 'image' && kind !== 'file') return null;
  if (typeof url !== 'string' || typeof mime !== 'string' || typeof name !== 'string') return null;
  if (mime.length > 120 || name.length > 200) return null;
  if (!allowedMime(mime)) return null;
  if (kind === 'image' && !mime.startsWith('image/')) return null;
  if (kind === 'file' && mime.startsWith('image/')) return null;

  if (!/^\/uploads\/[0-9a-f-]{8}-[0-9a-f-]{4}-[1-5][0-9a-f-]{3}-[89ab][0-9a-f-]{3}-[0-9a-f-]{12}(\.[a-z0-9]{1,10})?$/i.test(url)) {
    return null;
  }

  const basename = path.basename(url);
  const resolved = path.resolve(uploadDir, basename);
  const root = path.resolve(uploadDir);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolved)) return null;

  return {
    url,
    mime,
    name: name.slice(0, 200),
    kind,
  };
}
