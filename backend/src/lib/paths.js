import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Absolute path to `backend/uploads` (this file lives in `src/lib`). */
export const UPLOAD_DIR = path.join(__dirname, '..', '..', 'uploads');
