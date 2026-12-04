import crypto from 'node:crypto';

export const SESSION_COOKIE_NAME = 'hct_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Derives a short fingerprint from the current Access ID and bcrypt password hash.
 * Embedding this in session tokens ensures changing credentials immediately
 * invalidates all existing cookies across other browsers/devices.
 */
export function getAuthFingerprint(username, passwordHash) {
  return crypto
    .createHash('sha256')
    .update(`${username || ''}:${passwordHash}`)
    .digest('hex')
    .slice(0, 16);
}

/**
 * Issues a signed HMAC-SHA256 session cookie token valid for 30 days.
 */
export function signSessionToken({ username, passwordHash, secret, nowMs = Date.now() }) {
  const payload = {
    v: 1,
    iat: nowMs,
    exp: nowMs + SESSION_TTL_MS,
    pf: getAuthFingerprint(username, passwordHash),
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

/**
 * Verifies a session token's HMAC signature (constant-time), expiration, and credential fingerprint.
 */
export function verifySessionToken(
  token,
  { username, passwordHash, secret, nowMs = Date.now() }
) {
  if (typeof token !== 'string' || !token.includes('.')) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;

  const [encoded, providedSig] = parts;
  const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');

  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return false;
  }

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload || payload.v !== 1) return false;
    if (typeof payload.exp !== 'number' || payload.exp <= nowMs) return false;
    if (payload.pf !== getAuthFingerprint(username, passwordHash)) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Sets the `HttpOnly`, `SameSite=Lax` session cookie on the response.
 */
export function setSessionCookie(res, token, { secure = false } = {}) {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    maxAge: SESSION_TTL_MS,
    path: '/',
  });
}

/**
 * Clears the session cookie using matching cookie attributes.
 */
export function clearSessionCookie(res, { secure = false } = {}) {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
  });
}

/**
 * Checks whether the incoming request carries a valid, non-stale session cookie.
 */
export function isRequestAuthenticated(req, db, secret) {
  const token = req.cookies?.[SESSION_COOKIE_NAME];
  if (!token) return false;
  const settings = db
    .prepare('SELECT username, password_hash FROM app_settings WHERE id = 1')
    .get();
  if (!settings?.password_hash) return false;
  return verifySessionToken(token, {
    username: settings.username,
    passwordHash: settings.password_hash,
    secret,
  });
}

/**
 * Express middleware enforcing authentication on all protected `/api/*` routes.
 */
export function createRequireAuth(db, secret) {
  return (req, res, next) => {
    if (!isRequestAuthenticated(req, db, secret)) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    return next();
  };
}
