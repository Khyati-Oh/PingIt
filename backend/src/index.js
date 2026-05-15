import 'dotenv/config';
import express from 'express';
import http from 'http';
import morgan from 'morgan';
import mongoose from 'mongoose';
import { Server } from 'socket.io';
import authRoutes from './routes/auth.js';
import userRoutes from './routes/users.js';
import messageRoutes from './routes/messages.js';
import roomRoutes from './routes/rooms.js';
import uploadRoutes from './routes/upload.js';
import { setupSocketIO } from './socket/setup.js';
import { UPLOAD_DIR } from './lib/paths.js';
import { ensureUploadDir } from './lib/uploadConfig.js';

const PORT = Number(process.env.PORT) || 4000;

if (!process.env.JWT_SECRET) {
  console.error('JWT_SECRET is required');
  process.exit(1);
}

const app = express();

if (process.env.TRUST_PROXY === '1') {
  app.set('trust proxy', 1);
}

// Simple CORS middleware for dev + configurable origin via FRONTEND_URL
const FRONTEND_URL = process.env.FRONTEND_URL || '';
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (process.env.NODE_ENV === 'production') {
    if (FRONTEND_URL && origin === FRONTEND_URL) {
      res.setHeader('Access-Control-Allow-Origin', FRONTEND_URL);
    }
  } else {
    res.setHeader('Access-Control-Allow-Origin', origin || '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type,Authorization,X-Requested-With,Accept'
  );
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});

const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: process.env.FRONTEND_URL || '*',
    methods: ['GET', 'POST', 'OPTIONS'],
    credentials: true,
  },
});

setupSocketIO(io);
app.set('io', io);

ensureUploadDir();

app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
app.use(express.json({ limit: '1mb' }));

app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d' }));

app.get('/', (_req, res) => {
  res.json({
    service: 'PingIt API',
    version: '1.0.0',
    docs: {
      health: '/health',
      auth: '/api/auth',
      users: '/api/users?q=',
      upload: 'POST /api/upload (multipart field: file)',
      rooms: '/api/rooms',
      files: '/uploads/:filename',
    },
  });
});

app.get('/health', (_req, res) => {
  const dbOk = mongoose.connection.readyState === 1;
  res.status(dbOk ? 200 : 503).json({
    ok: dbOk,
    service: 'pingit-api',
    database: dbOk ? 'connected' : 'disconnected',
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/rooms', roomRoutes);
app.use('/api/messages', messageRoutes);

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

const mongoUri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/pingit';

mongoose
  .connect(mongoUri)
  .then(() => {
    server.listen(PORT, () => {
      console.log(`PingIt API listening on http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('MongoDB connection failed:', err.message);
    process.exit(1);
  });
