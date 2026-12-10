import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import db, { DATA_DIR } from './db.js';
import authRoutes from './routes/auth.js';
import coreRoutes from './routes/core.js';
import plannerRoutes from './routes/planner.js';
import miscRoutes from './routes/misc.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 8000);
const NODE_ENV = process.env.NODE_ENV || 'development';

app.disable('x-powered-by');
app.set('trust proxy', true);

// ---- Security headers (self-contained CSP — no external scripts) -----------
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), microphone=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; script-src 'self'; connect-src 'self' https://*.supabase.co wss://*.supabase.co; font-src 'self' data: https://fonts.gstatic.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
  );
  next();
});

// ---- Request logging (dev) --------------------------------------------------
if (NODE_ENV !== 'test') {
  app.use((req, res, next) => {
    if (!req.path.startsWith('/api')) return next();
    const start = Date.now();
    res.on('finish', () => {
      if (res.statusCode >= 400 || NODE_ENV === 'development') {
        console.log(`${req.method} ${req.path} → ${res.statusCode} (${Date.now() - start}ms)`);
      }
    });
    next();
  });
}

app.use(express.json({ limit: '1mb' }));

// ---- API routes ---------------------------------------------------------------
app.use('/api/auth', authRoutes);
app.use('/api/planner', plannerRoutes);
app.use('/api', coreRoutes);
app.use('/api', miscRoutes);
app.use('/api', (req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Unknown API route.' } }));

// ---- Central error handler -----------------------------------------------------
// AI upstream errors are safe to surface (they contain no secrets — the API key
// is never included in them) and are essential for debugging configuration.
const EXPOSED_CODES = new Set(['AI_UPSTREAM_ERROR', 'AI_EMPTY_RESPONSE', 'AI_NOT_CONFIGURED', 'VALIDATION', 'RATE_LIMITED']);
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.status || (err.type === 'entity.too.large' ? 413 : 500);
  const code = err.code || (status === 500 ? 'INTERNAL' : 'ERROR');
  if (status >= 500) console.error('[error]', err);
  const expose = status < 500 || EXPOSED_CODES.has(code);
  res.status(status).json({
    error: { code, message: expose ? err.message : 'Something went wrong on our side. Please try again.' },
  });
});

// ---- Static frontend (production build) + SPA fallback -------------------------
const distDir = path.join(__dirname, '..', '..', 'frontend', 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir, {
    index: false,
    setHeaders(res, filePath) {
      if (/\.(js|css|png|jpg|svg|woff2?)$/.test(filePath) && filePath.includes(`${path.sep}assets${path.sep}`)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else {
        res.setHeader('Cache-Control', 'no-cache');
      }
    },
  }));
  app.get('*', (req, res) => res.sendFile(path.join(distDir, 'index.html')));
} else {
  app.get('/', (req, res) => res.status(200).send('StudyBuddy API is running. Build the frontend (cd frontend && npm run build) to serve the app.'));
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`StudyBuddy listening on http://0.0.0.0:${PORT} (${NODE_ENV})`);
  console.log(`Data directory: ${DATA_DIR}`);
});
