import { createRemoteJWKSet, jwtVerify } from 'jose';
import {
  findUserWithHouseholdByEmail,
  normalizeEmail,
  touchUserLastSeen,
} from '../db/registry.js';
import { normalizeTeamDomain } from '../utils/config.js';

const LAST_SEEN_THROTTLE_MS = 5 * 60 * 1000; // Avoid SQLite writes on every API request

/**
 * Extracts the Cloudflare Access JWT from `Cf-Access-Jwt-Assertion` (preferred)
 * or falls back to the `CF_Authorization` cookie.
 */
export function extractCloudflareAccessToken(req) {
  const headerToken = req.get('Cf-Access-Jwt-Assertion');
  if (headerToken && headerToken.trim()) {
    return headerToken.trim();
  }

  const cookieToken = req.cookies?.CF_Authorization;
  if (typeof cookieToken === 'string' && cookieToken.trim()) {
    return cookieToken.trim();
  }

  const cookieHeader = req.get('cookie') || '';
  const match = cookieHeader.match(/(?:^|;\s*)CF_Authorization=([^;]+)/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]).trim() || null;
  } catch {
    return match[1].trim() || null;
  }
}

/**
 * Creates a production JWT verifier backed by Cloudflare Access's public JWKS endpoint.
 * Verifies cryptographic signature, issuer (`iss`), audience (`aud`), and expiry (`exp`).
 */
export function createCloudflareJwtVerifier({ teamDomain, audience }) {
  const normalizedDomain = normalizeTeamDomain(teamDomain);
  const trimmedAud = String(audience || '').trim();
  if (!normalizedDomain || !trimmedAud) {
    return null;
  }

  const jwks = createRemoteJWKSet(new URL(`${normalizedDomain}/cdn-cgi/access/certs`));

  return async function verifyCloudflareJwt(token) {
    const { payload } = await jwtVerify(token, jwks, {
      issuer: normalizedDomain,
      audience: trimmedAud,
    });
    if (!payload?.email || typeof payload.email !== 'string') {
      throw new Error('Token missing email claim');
    }
    return {
      email: normalizeEmail(payload.email),
      payload,
    };
  };
}

/**
 * Creates a Cloudflare Access identity resolver that maps a verified request email
 * to its active user and isolated household database context.
 */
export function createCloudflareIdentityResolver({
  registryDb,
  householdManager,
  teamDomain = '',
  audience = '',
  verifyJwt = null,
  devUserEmail = '',
  isProd = process.env.NODE_ENV === 'production',
} = {}) {
  const effectiveVerifier =
    verifyJwt || createCloudflareJwtVerifier({ teamDomain, audience });
  const lastSeenCache = new Map(); // userId -> timestamp ms

  function maybeTouchLastSeen(userId) {
    const now = Date.now();
    const prev = lastSeenCache.get(userId) || 0;
    if (now - prev < LAST_SEEN_THROTTLE_MS) return;
    lastSeenCache.set(userId, now);
    try {
      touchUserLastSeen(registryDb, userId);
    } catch {
      // Non-fatal; never block user requests on timestamp update
    }
  }

  return {
    async resolveIdentity(req) {
      let email = '';

      // Local dev convenience ONLY — strictly ignored when NODE_ENV === 'production'.
      if (!isProd && typeof devUserEmail === 'string' && devUserEmail.trim()) {
        email = normalizeEmail(devUserEmail);
      } else {
        const token = extractCloudflareAccessToken(req);
        if (!token) {
          return {
            status: 'unauthenticated',
            error: 'Authentication required',
          };
        }
        if (!effectiveVerifier) {
          return {
            status: 'unauthenticated',
            error: 'Cloudflare Access verification is not configured',
          };
        }

        try {
          const verified = await effectiveVerifier(token);
          email = normalizeEmail(verified?.email);
          if (!email) {
            return {
              status: 'unauthenticated',
              error: 'Token missing email claim',
            };
          }
        } catch {
          return {
            status: 'unauthenticated',
            error: 'Invalid or expired access token',
          };
        }
      }

      const row = findUserWithHouseholdByEmail(registryDb, email);
      if (!row) {
        return {
          status: 'denied',
          reason: 'not_assigned',
          email,
          error:
            'Your account has not been set up in this app yet. Please contact the administrator.',
        };
      }

      if (!row.is_active) {
        return {
          status: 'denied',
          reason: 'inactive',
          email: row.email,
          error: 'Your account is currently inactive. Please contact the administrator.',
        };
      }

      if (!row.household_id || row.household_is_archived || !row.household_slug) {
        return {
          status: 'denied',
          reason: 'not_assigned',
          email: row.email,
          error:
            'Your account has not been assigned to an active household yet. Please contact the administrator.',
        };
      }

      const householdContext = householdManager.getHouseholdContext(row.household_slug);
      maybeTouchLastSeen(row.id);

      return {
        status: 'authenticated',
        user: {
          id: row.id,
          email: row.email,
          displayName: row.display_name,
          isAdmin: Boolean(row.is_admin),
          householdId: row.household_id,
          householdName: row.household_name,
          householdSlug: row.household_slug,
        },
        householdContext,
      };
    },
  };
}

/**
 * Express middleware enforcing Cloudflare Access JWT verification and attaching
 * `req.user`, `req.db`, and `req.uploadsDir` for the authenticated user's household.
 */
export function createCloudflareAuthMiddleware(resolver) {
  return async function cfAccessAuth(req, res, next) {
    try {
      const result = await resolver.resolveIdentity(req);
      if (result.status === 'unauthenticated') {
        return res.status(401).json({ error: result.error || 'Authentication required' });
      }
      if (result.status === 'denied') {
        return res.status(403).json({
          error: result.error || 'Access denied',
          reason: result.reason,
        });
      }

      req.user = result.user;
      req.db = result.householdContext.db;
      req.uploadsDir = result.householdContext.uploadsDir;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

/**
 * Express middleware enforcing administrator privileges (`req.user.isAdmin === true`).
 */
export function requireAdmin(req, res, next) {
  if (!req.user?.isAdmin) {
    return res.status(403).json({ error: 'Administrator privileges required' });
  }
  return next();
}
