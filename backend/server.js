require('dotenv').config();

const cookieParser = require('cookie-parser');
const cors = require('cors');
const express = require('express');
const { checkConnection } = require('./config/db');
const { validateRuntimeConfig } = require('./config/env');
const { errorHandler, notFoundHandler } = require('./middleware/errorHandler');
const { securityHeaders } = require('./middleware/securityHeaders');
const adminRoutes = require('./routes/admin.routes');
const authRoutes = require('./routes/auth.routes');
const facultyRoutes = require('./routes/faculty.routes');
const hodRoutes = require('./routes/hod.routes');
const studentRoutes = require('./routes/student.routes');

const app = express();
const PORT = Number(process.env.PORT);
const CLIENT_URL = process.env.CLIENT_URL;

app.disable('x-powered-by');

// Set TRUST_PROXY to the number of reverse proxies in front of the API so
// req.ip (and login rate limiting) sees the real client address.
const trustProxy = String(process.env.TRUST_PROXY || '').trim();
if (trustProxy === 'true') {
  app.set('trust proxy', 1);
} else if (/^\d+$/.test(trustProxy) && Number(trustProxy) > 0) {
  app.set('trust proxy', Number(trustProxy));
}

app.use(securityHeaders);

const LOCAL_DEV_ORIGIN_RE =
  /^https?:\/\/(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/;

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || origin === CLIENT_URL) {
        return callback(null, true);
      }
      if (process.env.NODE_ENV !== 'production' && LOCAL_DEV_ORIGIN_RE.test(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

app.get('/api/health', async (_req, res) => {
  try {
    await checkConnection();
    res.json({ status: 'ok', database: 'connected' });
  } catch (err) {
    res.status(503).json({
      status: 'degraded',
      database: 'disconnected',
      message:
        process.env.NODE_ENV === 'production'
          ? 'Database unavailable.'
          : err.message,
    });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/faculty', facultyRoutes);
app.use('/api/hod', hodRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/student', studentRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

async function start() {
  try {
    validateRuntimeConfig();
  } catch (err) {
    console.error('[config]', err.message);
    process.exit(1);
  }

  try {
    await checkConnection();
    console.log('[server] PostgreSQL connection verified.');
  } catch (err) {
    console.error('[server] PostgreSQL unavailable at startup:', err.message);
  }

  app.listen(PORT, () => {
    console.log(`[server] EDU.ERP API listening on http://localhost:${PORT}`);
    console.log(`[server] Allowing CORS with credentials from ${CLIENT_URL}`);
  });
}

if (require.main === module) {
  start();
}

module.exports = { app, start };
