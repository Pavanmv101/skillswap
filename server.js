require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const connectDB = require('./config/db');

const { rateLimit } = require('express-rate-limit');

// Import routes
const authRoutes = require('./routes/authRoutes');
const profileRoutes = require('./routes/profileRoutes');
const matchRoutes = require('./routes/matchRoutes');
const swapRoutes = require('./routes/swapRoutes');
const ratingRoutes = require('./routes/ratingRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const verificationRoutes = require('./routes/verificationRoutes');
const adminRoutes = require('./routes/adminRoutes');
const endorsementRoutes = require('./routes/endorsementRoutes');
const learningRoutes = require('./routes/learningRoutes');
const cronRoutes = require('./routes/cronRoutes');
const recommendationRoutes = require('./routes/recommendationRoutes');
const circularRoutes = require('./routes/circularRoutes');

// Import notification and reminder services
const { setIO } = require('./services/notificationService');
const { initReminderScheduler, stopReminderScheduler } = require('./services/reminderService');
const { initOutboxDispatcher, stopOutboxDispatcher } = require('./services/outboxDispatcher');

const app = express();
const server = http.createServer(app);

// Trust the first front-facing reverse proxy (e.g. Render, Vercel) safely
app.set('trust proxy', 1);

// ── Production-Grade Trusted CORS Configuration ───────────────────────────
const localDevOrigins = new Set([
  'http://localhost:3000',
  'http://localhost:3001',
  'http://localhost:5173',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:3001',
  'http://127.0.0.1:5173',
]);

const configuredClientUrls = process.env.CLIENT_URL
  ? process.env.CLIENT_URL.split(',').map(u => u.trim().replace(/\/$/, '')).filter(Boolean)
  : [];

// Extract canonical SkillSwap project slugs from configured URLs or default to 'skillswap'
const allowedVercelSlugs = new Set(['skillswap']);
for (const rawUrl of configuredClientUrls) {
  try {
    const u = new URL(rawUrl);
    if (u.hostname.endsWith('.vercel.app')) {
      const parts = u.hostname.split('.');
      if (parts.length === 3) {
        allowedVercelSlugs.add(parts[0].toLowerCase());
      }
    }
  } catch (e) {
    // ignore malformed configured URL entry
  }
}

function isAllowedOrigin(origin) {
  // Allow requests with no origin (curl, server-to-server, native mobile)
  if (!origin) return true;

  // Local development / non-production environment: permit localhost and dev ports
  if (process.env.NODE_ENV !== 'production') {
    if (localDevOrigins.has(origin)) return true;
  }

  // Parse origin strictly using URL API
  let parsedUrl;
  try {
    parsedUrl = new URL(origin);
  } catch (err) {
    return false; // Malformed or invalid origin URL
  }

  // Require https in production
  if (process.env.NODE_ENV === 'production' && parsedUrl.protocol !== 'https:') {
    return false;
  }

  // Check exact match against configured client URLs (e.g. custom domain https://skillswap.com)
  const normalizedOrigin = parsedUrl.origin;
  if (configuredClientUrls.includes(normalizedOrigin)) {
    return true;
  }

  // Validate Vercel preview deployments strictly
  const hostname = parsedUrl.hostname.toLowerCase();
  
  // Must end with exactly .vercel.app and have exactly 3 parts: <subdomain>.vercel.app
  const hostParts = hostname.split('.');
  if (hostParts.length === 3 && hostParts[1] === 'vercel' && hostParts[2] === 'app') {
    const subdomain = hostParts[0];

    // Must be valid alphanumeric with hyphens (RFC 1123 DNS label)
    if (!/^[a-z0-9-]+$/.test(subdomain)) {
      return false;
    }

    // Do not permit non-standard ports on Vercel preview URLs
    if (parsedUrl.port && parsedUrl.port !== '443') {
      return false;
    }

    // Check if subdomain matches any approved SkillSwap project slug:
    // e.g. 'skillswap' or preview formats like 'skillswap-git-*' or 'skillswap-*'
    for (const slug of allowedVercelSlugs) {
      if (subdomain === slug || subdomain.startsWith(`${slug}-`)) {
        return true;
      }
    }
  }

  return false;
}

const corsOriginDelegate = (origin, callback) => {
  if (isAllowedOrigin(origin)) {
    callback(null, true);
  } else {
    callback(new Error(`Origin ${origin} not allowed by SkillSwap CORS policy`));
  }
};

// Initialize Socket.io for WebRTC signaling and real-time notifications
const io = new Server(server, {
  cors: {
    origin: corsOriginDelegate,
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    credentials: true,
  },
});

// Provide io instance to notification service
setIO(io);

// Socket.io JWT Authentication Middleware
io.use((socket, next) => {
  const token =
    socket.handshake.auth?.token ||
    (socket.handshake.headers?.authorization &&
      socket.handshake.headers.authorization.replace('Bearer ', ''));

  if (token) {
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      socket.userId = decoded.id;
    } catch (err) {
      console.warn('[Socket.io] Token handshake verification note:', err.message);
    }
  }
  next();
});

// Connect to MongoDB and auto-seed demo accounts if missing (e.g. on fresh Atlas deployment)
connectDB().then(async () => {
  try {
    const User = require('./models/User');
    const demoUser = await User.findOne({ email: 'priya@skillswap.com' });
    if (!demoUser) {
      console.log('[Auto-Seed] Demo accounts not detected in database. Initializing demo accounts...');
      const { seedDemoData } = require('./seed');
      await seedDemoData(false);
      console.log('[Auto-Seed] Demo accounts initialized successfully!');
    }
  } catch (err) {
    console.warn('[Auto-Seed] Note checking/initializing demo accounts:', err.message);
  }
});

app.use(cors({ origin: corsOriginDelegate, credentials: true }));
app.use(express.json({ limit: '10mb' }));

// Root endpoint informing visitors that this is the API service
app.get('/', (req, res) => {
  const frontendUrl = process.env.CLIENT_URL ? process.env.CLIENT_URL.split(',')[0].trim() : 'https://skillswap-eight-pink.vercel.app';
  if (req.accepts('html')) {
    return res.status(200).send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>SkillSwap API Server</title>
  <style>
    body {
      margin: 0;
      padding: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background-color: #0b0f17;
      color: #f1f5f9;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    }
    .card {
      background: rgba(30, 41, 59, 0.7);
      backdrop-filter: blur(16px);
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 16px;
      padding: 40px;
      max-width: 480px;
      width: 90%;
      text-align: center;
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.4);
    }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: rgba(99, 102, 241, 0.15);
      color: #818cf8;
      border: 1px solid rgba(99, 102, 241, 0.3);
      padding: 4px 12px;
      border-radius: 9999px;
      font-size: 0.85rem;
      font-weight: 600;
      margin-bottom: 20px;
    }
    .pulse {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #10b981;
      box-shadow: 0 0 8px #10b981;
    }
    h1 {
      font-size: 1.75rem;
      margin: 0 0 12px 0;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    p {
      color: #94a3b8;
      line-height: 1.6;
      margin: 0 0 28px 0;
      font-size: 0.95rem;
    }
    .btn {
      display: inline-block;
      background: linear-gradient(135deg, #6366f1 0%, #4f46e5 100%);
      color: #ffffff;
      text-decoration: none;
      padding: 12px 28px;
      border-radius: 10px;
      font-weight: 600;
      font-size: 1rem;
      transition: all 0.2s ease;
      box-shadow: 0 4px 15px rgba(99, 102, 241, 0.35);
    }
    .btn:hover {
      transform: translateY(-2px);
      box-shadow: 0 6px 20px rgba(99, 102, 241, 0.5);
    }
    .links {
      margin-top: 24px;
      font-size: 0.85rem;
      color: #64748b;
    }
    .links a {
      color: #818cf8;
      text-decoration: none;
    }
    .links a:hover {
      text-decoration: underline;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">
      <div class="pulse"></div>
      API Server Online
    </div>
    <h1>⚡ SkillSwap Backend</h1>
    <p>You have reached the SkillSwap API service. The interactive web application is hosted separately on Vercel.</p>
    <a href="${frontendUrl}" class="btn">Launch SkillSwap App &rarr;</a>
    <div class="links">
      <p style="margin-top: 16px; margin-bottom: 0;">Endpoints: <a href="/api/health">/api/health</a></p>
    </div>
  </div>
</body>
</html>`);
  }
  res.status(200).json({
    service: 'SkillSwap API Server',
    status: 'online',
    frontend: frontendUrl,
    healthCheck: '/api/health',
    timestamp: new Date().toISOString(),
  });
});

// Safe Health Check Endpoint for Render keep-alive and UptimeRobot monitoring
app.get('/api/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'skillswap-backend',
    environment: process.env.NODE_ENV || 'development',
    timestamp: new Date().toISOString(),
    uptime: Math.floor(process.uptime()),
  });
});

// Global API rate limiter: 1000 requests per 15 minutes per IP across all /api routes
const globalApiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 1000,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  statusCode: 429,
  message: {
    message: 'Too many requests to the SkillSwap API, please try again after 15 minutes',
  },
  skip: (req) => req.path === '/health',
});
app.use('/api', globalApiLimiter);

// Mount API routes
app.use('/api/auth', authRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/match', matchRoutes);
app.use('/api/swap', swapRoutes);
app.use('/api/rating', ratingRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/verification', verificationRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/endorsements', endorsementRoutes);
app.use('/api/learning', learningRoutes);
app.use('/api/cron', cronRoutes);
app.use('/api/recommendations', recommendationRoutes);
app.use('/api/circular', circularRoutes);

// Catch-all 404 handler for unknown routes
app.use((req, res) => {
  res.status(404).json({ message: `Route ${req.method} ${req.originalUrl} not found` });
});

// Centralized error handling middleware (handles CORS rejection with 403, body-parser syntax errors with 400)
app.use((err, req, res, next) => {
  if (err && err.message && err.message.includes('CORS policy')) {
    return res.status(403).json({ message: err.message });
  }
  if (err && (err.status === 400 || err.statusCode === 400)) {
    return res.status(400).json({ message: 'Invalid JSON request payload' });
  }
  console.error('[Server Error]', err);
  res.status(500).json({
    message: 'Internal server error',
    error: process.env.NODE_ENV === 'production' ? undefined : err.message,
  });
});

// ── In-Memory Socket Event Rate Limiting ──────────────────────────────────
/**
 * In-memory sliding-window event rate limiter scoped per socket connection.
 * Automatically deallocated when the socket disconnects.
 *
 * @param {import('socket.io').Socket} socket
 * @param {string} eventName
 * @param {number} maxEvents
 * @param {number} windowMs
 * @returns {boolean} true if allowed, false if limit exceeded
 */
function checkSocketRateLimit(socket, eventName, maxEvents, windowMs) {
  if (!socket) return false;
  if (!socket._rateLimiters) {
    socket._rateLimiters = new Map();
  }

  const now = Date.now();
  let tracker = socket._rateLimiters.get(eventName);

  if (!tracker || now - tracker.windowStart > windowMs) {
    tracker = { count: 1, windowStart: now };
    socket._rateLimiters.set(eventName, tracker);
    return true;
  }

  tracker.count++;
  if (tracker.count > maxEvents) {
    return false;
  }

  return true;
}

// Real-time Event Handlers
const SwapRequest = require('./models/SwapRequest');

io.on('connection', (socket) => {
  console.log(`[Socket.io] Socket connected: ${socket.id}`);

  // Automatically join private user notification room if authenticated during handshake
  if (socket.userId) {
    const userRoom = `user:${socket.userId}`;
    socket.join(userRoom);
    console.log(`[Socket.io] User ${socket.userId} joined notification room: ${userRoom}`);
  }

  // Allow client to authenticate post-connection if token was retrieved later
  socket.on('authenticate', (token) => {
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      socket.userId = decoded.id;
      const userRoom = `user:${socket.userId}`;
      socket.join(userRoom);
      console.log(`[Socket.io] Socket ${socket.id} authenticated for room: ${userRoom}`);
    } catch (err) {
      console.warn('[Socket.io] Post-connection auth rejected:', err.message);
    }
  });

  // ─── WebRTC P2P Signaling with Centralized Authorization & Throttling ───
  // User joins a video room (Rate-limited to 15 per 60s per socket)
  socket.on('join-room', async ({ roomId, userName }) => {
    try {
      // 0. Enforce rate limiting per socket
      if (!checkSocketRateLimit(socket, 'join-room', 15, 60000)) {
        return socket.emit('room-error', { message: 'Too many join-room requests, please slow down' });
      }

      // 1. Validate roomId format and non-empty value
      if (!roomId || typeof roomId !== 'string' || !roomId.trim()) {
        return socket.emit('room-error', { message: 'Invalid or missing room ID' });
      }

      const cleanRoomId = roomId.trim();

      // 2. Require authenticated socket.userId
      if (!socket.userId) {
        return socket.emit('room-error', { message: 'Authentication required to join video room' });
      }

      // 3. Find the corresponding SwapRequest using roomId (authoritative for bilateral and circular child swaps)
      const swap = await SwapRequest.findOne({ roomId: cleanRoomId })
        .select('fromUser toUser status')
        .lean();

      if (!swap) {
        return socket.emit('room-error', { message: 'Video room not found' });
      }

      // 4. Verify the room belongs to a valid accepted or completed swap
      if (swap.status !== 'accepted' && swap.status !== 'completed') {
        return socket.emit('room-error', { message: `Cannot join video session: swap is ${swap.status}` });
      }

      // 5. Verify authenticated user equals fromUser or toUser
      const currentUserIdStr = socket.userId.toString();
      const isAuthorized =
        swap.fromUser.toString() === currentUserIdStr ||
        swap.toUser.toString() === currentUserIdStr;

      // 6. Reject observers, third circular participants, and unrelated users
      if (!isAuthorized) {
        return socket.emit('room-error', { message: 'Forbidden: You are not an authorized participant in this session' });
      }

      // 7. Only then execute socket.join(cleanRoomId)
      socket.join(cleanRoomId);
      console.log(`[Socket.io] User ${userName || 'Peer'} (${socket.userId}) authorized and joined video room: ${cleanRoomId}`);

      socket.to(cleanRoomId).emit('user-joined', {
        socketId: socket.id,
        userName: userName || 'Peer',
      });
    } catch (err) {
      console.error('[Socket.io] join-room error:', err.message);
      socket.emit('room-error', { message: 'Internal server error while joining video room' });
    }
  });

  // Relay WebRTC SDP Offer (Restricted to authenticated room members, max 15 per 60s)
  socket.on('webrtc-offer', ({ roomId, sdp }) => {
    if (!checkSocketRateLimit(socket, 'webrtc-offer', 15, 60000)) {
      return socket.emit('room-error', { message: 'Signaling offer rate limit exceeded' });
    }
    if (!socket.userId || !roomId || typeof roomId !== 'string' || !sdp) return;
    const cleanRoomId = roomId.trim();
    if (!socket.rooms.has(cleanRoomId)) {
      return socket.emit('room-error', { message: 'Forbidden: Cannot send offer to unjoined room' });
    }
    socket.to(cleanRoomId).emit('webrtc-offer', {
      sdp,
      senderId: socket.id,
    });
  });

  // Relay WebRTC SDP Answer (Restricted to authenticated room members, max 15 per 60s)
  socket.on('webrtc-answer', ({ roomId, sdp }) => {
    if (!checkSocketRateLimit(socket, 'webrtc-answer', 15, 60000)) {
      return socket.emit('room-error', { message: 'Signaling answer rate limit exceeded' });
    }
    if (!socket.userId || !roomId || typeof roomId !== 'string' || !sdp) return;
    const cleanRoomId = roomId.trim();
    if (!socket.rooms.has(cleanRoomId)) {
      return socket.emit('room-error', { message: 'Forbidden: Cannot send answer to unjoined room' });
    }
    socket.to(cleanRoomId).emit('webrtc-answer', {
      sdp,
      senderId: socket.id,
    });
  });

  // Relay ICE Candidate (Restricted to authenticated room members, max 120 per 60s)
  socket.on('webrtc-ice-candidate', ({ roomId, candidate }) => {
    if (!checkSocketRateLimit(socket, 'webrtc-ice-candidate', 120, 60000)) {
      return socket.emit('room-error', { message: 'ICE candidate rate limit exceeded' });
    }
    if (!socket.userId || !roomId || typeof roomId !== 'string' || !candidate) return;
    const cleanRoomId = roomId.trim();
    if (!socket.rooms.has(cleanRoomId)) {
      return socket.emit('room-error', { message: 'Forbidden: Cannot send ICE candidate to unjoined room' });
    }
    socket.to(cleanRoomId).emit('webrtc-ice-candidate', {
      candidate,
      senderId: socket.id,
    });
  });

  // Peer leaves room explicitly
  socket.on('leave-room', ({ roomId }) => {
    if (!roomId || typeof roomId !== 'string') return;
    const cleanRoomId = roomId.trim();
    if (socket.rooms.has(cleanRoomId)) {
      socket.leave(cleanRoomId);
      socket.to(cleanRoomId).emit('user-left');
    }
  });

  socket.on('disconnecting', () => {
    for (const room of socket.rooms) {
      if (room !== socket.id && !room.startsWith('user:')) {
        socket.to(room).emit('user-left');
      }
    }
  });

  socket.on('disconnect', () => {
    if (socket._rateLimiters) {
      socket._rateLimiters.clear();
      socket._rateLimiters = null;
    }
    console.log(`[Socket.io] Socket disconnected: ${socket.id}`);
  });
});

const PORT = process.env.PORT || 5001;

if (require.main === module) {
  // Initialize background session reminder scheduler and transactional outbox dispatcher
  initReminderScheduler();
  initOutboxDispatcher(io);

  server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
}

// ── Graceful Shutdown Handler (SIGTERM & SIGINT) ──────────────────────────
let isShuttingDown = false;

const gracefulShutdown = async (signal = 'SIGTERM') => {
  if (isShuttingDown) {
    console.log(`[Server] Shutdown already in progress. Ignoring duplicate ${signal} signal.`);
    return;
  }
  isShuttingDown = true;
  console.log(`[Server] ${signal} signal received. Starting graceful shutdown sequence...`);

  // Force exit fallback timer (10 seconds) to prevent hanging indefinitely
  const forceExitTimer = setTimeout(() => {
    console.error('[Server] Graceful shutdown timed out after 10s. Forcing exit.');
    process.exit(1);
  }, 10000);
  forceExitTimer.unref();

  let hasError = false;

  // 1. Stop background reminder scheduler and outbox dispatcher
  try {
    stopReminderScheduler();
  } catch (schedErr) {
    console.error('[Server] Error stopping reminder scheduler:', schedErr.message);
    hasError = true;
  }

  try {
    await stopOutboxDispatcher();
  } catch (outboxErr) {
    console.error('[Server] Error stopping outbox dispatcher:', outboxErr.message);
    hasError = true;
  }

  // 2. Close Socket.io server (in Socket.io v4, io.close() disconnects sockets and closes attached httpServer)
  if (io) {
    try {
      console.log('[Server] Closing Socket.io engine and attached HTTP server...');
      await new Promise((resolve) => {
        io.close((err) => {
          if (err) {
            console.error('[Server] Note during Socket.io close:', err.message);
          } else {
            console.log('[Server] Socket.io engine and attached HTTP server closed.');
          }
          resolve();
        });
      });
    } catch (ioErr) {
      console.error('[Server] Error closing Socket.io:', ioErr.message);
      hasError = true;
    }
  }

  // 3. Fallback: Close HTTP server only if still listening (e.g. if io was not attached or omitted)
  if (server.listening) {
    try {
      console.log('[Server] Closing HTTP server...');
      await new Promise((resolve) => {
        server.close((err) => {
          if (err && err.code !== 'ERR_SERVER_NOT_RUNNING') {
            console.error('[Server] Note during HTTP server close:', err.message);
          } else {
            console.log('[Server] HTTP server stopped accepting connections.');
          }
          resolve();
        });
      });
    } catch (srvErr) {
      console.error('[Server] Error closing HTTP server:', srvErr.message);
      hasError = true;
    }
  }

  // 4. Close MongoDB connection cleanly (always attempted, never skipped by earlier step errors)
  try {
    if (mongoose.connection && mongoose.connection.readyState !== 0) {
      console.log('[Server] Closing MongoDB connection...');
      await mongoose.connection.close(false);
      console.log('[Server] MongoDB connection closed cleanly.');
    }
  } catch (dbErr) {
    console.error('[Server] Error closing MongoDB connection:', dbErr.message);
    hasError = true;
  }

  clearTimeout(forceExitTimer);

  if (hasError) {
    console.warn('[Server] Graceful shutdown finished with warnings/errors. Exiting with code 1.');
    process.exit(1);
  } else {
    console.log('[Server] Graceful shutdown complete. Exiting process with code 0.');
    process.exit(0);
  }
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

module.exports = {
  app,
  server,
  io,
  isAllowedOrigin,
  gracefulShutdown,
  checkSocketRateLimit,
};
