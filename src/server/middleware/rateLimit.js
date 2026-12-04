/**
 * Creates an in-memory per-IP failure rate limiter for authentication endpoints.
 * Attaches `req.loginRateLimit.{recordFailure, reset}` so only failed attempts
 * count toward lockouts.
 */
export function createLoginRateLimiter({
  maxFailures = 5,
  windowMs = 15 * 60 * 1000,
  maxTrackedIps = 1000,
} = {}) {
  const attemptsByIp = new Map();

  function getClientKey(req) {
    const cfConnectingIp = req.headers['cf-connecting-ip'];
    if (typeof cfConnectingIp === 'string' && cfConnectingIp.trim() && req.ips?.length > 0) {
      return cfConnectingIp.trim();
    }
    return req.ip || req.socket?.remoteAddress || 'unknown';
  }

  function pruneExpired(record, now) {
    if (!record) return null;
    if (now >= record.resetAt) {
      return null;
    }
    return record;
  }

  // Sweep stale entries when the map grows large so one-off scanners cannot leak memory.
  function sweepAllExpired(now) {
    for (const [k, record] of attemptsByIp.entries()) {
      if (now >= record.resetAt) {
        attemptsByIp.delete(k);
      }
    }
  }

  function middleware(req, res, next) {
    const now = Date.now();
    const key = getClientKey(req);
    const current = pruneExpired(attemptsByIp.get(key), now);

    if (!current) {
      attemptsByIp.delete(key);
    } else if (current.failures >= maxFailures) {
      const retryAfterSec = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
      const retryMinutes = Math.ceil(retryAfterSec / 60);
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: `Too many failed sign-in attempts. Please try again in ${retryMinutes} minute${retryMinutes === 1 ? '' : 's'}.`,
      });
    }

    req.loginRateLimit = {
      recordFailure: () => {
        const ts = Date.now();
        if (attemptsByIp.size >= maxTrackedIps) {
          sweepAllExpired(ts);
          while (attemptsByIp.size >= maxTrackedIps) {
            const oldestKey = attemptsByIp.keys().next().value;
            if (oldestKey === undefined) break;
            attemptsByIp.delete(oldestKey);
          }
        }
        const prev = pruneExpired(attemptsByIp.get(key), ts);
        if (!prev) {
          attemptsByIp.set(key, { failures: 1, resetAt: ts + windowMs });
        } else {
          prev.failures += 1;
          attemptsByIp.set(key, prev);
        }
      },
      reset: () => {
        attemptsByIp.delete(key);
      },
    };

    return next();
  }

  return middleware;
}
