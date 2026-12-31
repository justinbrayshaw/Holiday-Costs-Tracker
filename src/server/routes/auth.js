import crypto from 'node:crypto';
import express from 'express';
import bcrypt from 'bcryptjs';
import {
  clearSessionCookie,
  isRequestAuthenticated,
  setSessionCookie,
  signSessionToken,
} from '../middleware/auth.js';
import { createLoginRateLimiter } from '../middleware/rateLimit.js';
import { buildSessionFeatures } from '../utils/config.js';
import { asyncHandler, HttpError } from '../utils/validation.js';

/**
 * Compares two strings in constant time by hashing both with SHA-256 first so
 * buffer lengths match regardless of input length.
 */
function constantTimeStringMatch(provided, expected) {
  const a = crypto.createHash('sha256').update(String(provided)).digest();
  const b = crypto.createHash('sha256').update(String(expected)).digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * Creates the `/api/auth` router handling session inspection, login, and logout
 * for both `passphrase` and `cloudflare` authentication modes.
 */
export function createAuthRouter({
  db = null,
  sessionSecret,
  cookieSecure,
  loginRateLimitOptions = {},
  authMode = 'passphrase',
  cloudflareResolver = null,
  allowVideoUploads = true,
  uploadQuotaBytes = null,
} = {}) {
  const router = express.Router();
  const loginLimiter = createLoginRateLimiter(loginRateLimitOptions);

  router.get(
    '/session',
    asyncHandler(async (req, res) => {
      if (authMode === 'cloudflare') {
        const identity = await cloudflareResolver.resolveIdentity(req);
        if (identity.status === 'authenticated') {
          return res.json({
            authenticated: true,
            authMode: 'cloudflare',
            user: identity.user,
            features: buildSessionFeatures({
              authMode: 'cloudflare',
              isAdmin: identity.user.isAdmin,
              allowVideoUploads,
              uploadQuotaBytes,
            }),
          });
        }
        if (identity.status === 'denied') {
          return res.json({
            authenticated: false,
            authMode: 'cloudflare',
            accessDenied: true,
            reason: identity.reason,
            error: identity.error,
            email: identity.email,
            user: null,
            features: buildSessionFeatures({
              authMode: 'cloudflare',
              isAdmin: false,
              allowVideoUploads,
              uploadQuotaBytes,
            }),
          });
        }
        return res.json({
          authenticated: false,
          authMode: 'cloudflare',
          accessDenied: false,
          user: null,
          features: buildSessionFeatures({
            authMode: 'cloudflare',
            isAdmin: false,
            allowVideoUploads,
            uploadQuotaBytes,
          }),
        });
      }

      const authenticated = isRequestAuthenticated(req, db, sessionSecret);
      return res.json({
        authenticated,
        authMode: 'passphrase',
        user: null,
        features: buildSessionFeatures({
          authMode: 'passphrase',
          isAdmin: false,
          allowVideoUploads,
          uploadQuotaBytes,
        }),
      });
    })
  );

  router.post(
    '/login',
    loginLimiter,
    asyncHandler(async (req, res) => {
      if (authMode === 'cloudflare') {
        throw new HttpError(400, 'Sign-in is handled by Cloudflare Access');
      }

      const { username, password } = req.body || {};
      if (
        typeof username !== 'string' ||
        username.trim().length === 0 ||
        typeof password !== 'string' ||
        password.length === 0
      ) {
        throw new HttpError(400, 'Access ID and passphrase are required');
      }

      const settings = db
        .prepare('SELECT username, password_hash FROM app_settings WHERE id = 1')
        .get();

      const storedUsername = settings?.username || '';
      // Always run bcrypt even if settings are missing to keep response timing uniform.
      // Valid 60-character dummy bcrypt hash (10 rounds) so bcryptjs executes full work factor.
      const storedHash =
        settings?.password_hash ||
        '$2a$10$CwTycUXWue0Thq9StjUM0uJ8z3K4n9hM8f2Q1v7X6Y5Z4W3V2U1Ta';

      const [passwordMatches, usernameMatches] = await Promise.all([
        bcrypt.compare(password, storedHash),
        Promise.resolve(constantTimeStringMatch(username.trim(), storedUsername)),
      ]);

      if (!settings || !usernameMatches || !passwordMatches) {
        req.loginRateLimit?.recordFailure();
        throw new HttpError(401, 'Invalid credentials');
      }

      req.loginRateLimit?.reset();

      const token = signSessionToken({
        username: settings.username,
        passwordHash: settings.password_hash,
        secret: sessionSecret,
      });
      setSessionCookie(res, token, { secure: cookieSecure });
      res.json({ authenticated: true });
    })
  );

  router.post('/logout', (_req, res) => {
    if (authMode === 'cloudflare') {
      return res.json({ authenticated: false, logoutUrl: '/cdn-cgi/access/logout' });
    }
    clearSessionCookie(res, { secure: cookieSecure });
    return res.json({ authenticated: false });
  });

  return router;
}
