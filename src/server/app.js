import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cookieParser from 'cookie-parser';
import { createRequireAuth } from './middleware/auth.js';
import { createAuthRouter } from './routes/auth.js';
import { createHolidaysRouter } from './routes/holidays.js';
import { createExpensesRouter } from './routes/expenses.js';
import { createContributionsRouter } from './routes/contributions.js';
import { createAdjustmentsRouter } from './routes/adjustments.js';
import { createSettingsRouter } from './routes/settings.js';
import { createProjectionsRouter } from './routes/projections.js';
import { createBackupsRouter } from './routes/backups.js';
import { createActivityRouter } from './routes/activity.js';
import { createFxRouter } from './routes/fx.js';
import { resolveUploadsDir } from './services/holidayFilesStorage.js';
import { HttpError } from './utils/validation.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_DIST_DIR = path.resolve(__dirname, '../../dist');

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const FORM_CONTENT_TYPES = [
  'application/x-www-form-urlencoded',
  'multipart/form-data',
  'text/plain',
];

/**
 * Enforces CSRF protection on mutating `/api/*` requests by:
 * 1. Rejecting simple HTML form / `no-cors` content types (`415`).
 * 2. Requiring the custom `X-Requested-With: XMLHttpRequest` header (`403`), which
 *    cross-origin simple requests cannot set without a CORS preflight (and CORS is disabled).
 * Together with `SameSite=Lax` cookies, this mitigates CSRF even across sibling subdomains.
 */
function csrfGuard(req, _res, next) {
  if (!MUTATING_METHODS.has(req.method)) {
    return next();
  }
  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  if (FORM_CONTENT_TYPES.some((t) => contentType.startsWith(t))) {
    return next(new HttpError(415, 'Unsupported Content-Type; expected application/json'));
  }
  if (req.get('x-requested-with') !== 'XMLHttpRequest') {
    return next(new HttpError(403, 'Missing or invalid X-Requested-With header'));
  }
  return next();
}

const INSECURE_SESSION_SECRETS = new Set([
  'dev-insecure-session-secret-change-me',
  'replace-with-a-long-random-secret-string',
]);

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

function resolveCookieSecureDefault() {
  if (process.env.COOKIE_SECURE !== undefined && process.env.COOKIE_SECURE.trim() !== '') {
    return process.env.COOKIE_SECURE.trim() === 'true';
  }
  return process.env.NODE_ENV === 'production';
}

/**
 * Builds and configures the Express application instance for production or testing.
 */
export function createApp({
  db,
  sessionSecret = process.env.SESSION_SECRET || 'dev-insecure-session-secret-change-me',
  cookieSecure = resolveCookieSecureDefault(),
  distDir = DEFAULT_DIST_DIR,
  uploadsDir = null,
  loginRateLimitOptions = {},
} = {}) {
  if (!db) {
    throw new Error('createApp requires a SQLite db instance');
  }
  if (
    process.env.NODE_ENV === 'production' &&
    (typeof sessionSecret !== 'string' ||
      sessionSecret.trim().length < 32 ||
      INSECURE_SESSION_SECRETS.has(sessionSecret.trim()))
  ) {
    throw new Error(
      'SESSION_SECRET must be set to a random string of at least 32 characters in production'
    );
  }

  const app = express();
  app.disable('x-powered-by');
  // Trust loopback and Docker bridge/private proxy hops (Cloudflare Tunnel -> Docker).
  app.set('trust proxy', ['loopback', 'uniquelocal']);

  app.use((_req, res, next) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY);
    next();
  });

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.get('/robots.txt', (_req, res) => {
    res.type('text/plain').send('User-agent: *\nDisallow: /\n');
  });

  // Never allow browsers or intermediaries to cache financial API responses or backups.
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.use('/api', csrfGuard);

  app.use(
    '/api/auth',
    createAuthRouter({ db, sessionSecret, cookieSecure, loginRateLimitOptions })
  );

  const requireAuth = createRequireAuth(db, sessionSecret);
  app.use('/api', requireAuth);

  const resolvedUploadsDir = resolveUploadsDir(db, uploadsDir);

  app.use('/api', createProjectionsRouter({ db }));
  app.use('/api/holidays', createHolidaysRouter({ db, uploadsDir: resolvedUploadsDir }));
  app.use('/api/expenses', createExpensesRouter({ db }));
  app.use('/api/contributions', createContributionsRouter({ db }));
  app.use('/api/adjustments', createAdjustmentsRouter({ db }));
  app.use(
    '/api/settings',
    createSettingsRouter({ db, sessionSecret, cookieSecure, loginRateLimitOptions })
  );
  app.use('/api/backups', createBackupsRouter({ db, loginRateLimitOptions }));
  app.use('/api/activity', createActivityRouter({ db }));
  app.use('/api/fx', createFxRouter());

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  const resolvedDistDir = path.resolve(distDir);
  const indexHtmlPath = path.join(resolvedDistDir, 'index.html');
  if (fs.existsSync(indexHtmlPath)) {
    const sendIndexHtml = (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(indexHtmlPath);
    };

    app.get('/index.html', sendIndexHtml);

    const assetsPrefix = `${path.join(resolvedDistDir, 'assets')}${path.sep}`;
    app.use(
      express.static(resolvedDistDir, {
        index: false,
        setHeaders(res, filePath) {
          if (filePath.startsWith(assetsPrefix)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('/', sendIndexHtml);
    app.use((_req, res) => {
      res.status(404).type('text/plain; charset=utf-8').send('Not found');
    });
  }

  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message, details: err.details });
    }
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      return res.status(400).json({ error: 'Invalid JSON request body' });
    }
    console.error('Unhandled API error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
