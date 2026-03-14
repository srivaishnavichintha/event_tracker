/**
 * Sliding window rate limiter using in-memory Map.
 * Limits each unique IP to RATE_LIMIT_MAX_REQUESTS per RATE_LIMIT_WINDOW_MS.
 */

const requestStore = new Map(); // ip -> array of timestamps

function rateLimiter(req, res, next) {
  const windowMs = parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 60000;
  const maxRequests = parseInt(process.env.RATE_LIMIT_MAX_REQUESTS) || 50;

  const ip =
    req.headers['x-forwarded-for']?.split(',')[0]?.trim() ||
    req.socket?.remoteAddress ||
    'unknown';

  const now = Date.now();
  const windowStart = now - windowMs;

  // Get existing timestamps for this IP, filter out expired ones
  const timestamps = (requestStore.get(ip) || []).filter((t) => t > windowStart);

  if (timestamps.length >= maxRequests) {
    // Oldest request in the window; client must wait until it expires
    const oldestInWindow = timestamps[0];
    const retryAfterMs = oldestInWindow + windowMs - now;
    const retryAfterSec = Math.ceil(retryAfterMs / 1000);

    return res.status(429).set('Retry-After', String(retryAfterSec)).json({
      error: 'Too Many Requests',
      message: `Rate limit exceeded. Maximum ${maxRequests} requests per ${windowMs / 1000} seconds.`,
      retryAfter: retryAfterSec,
    });
  }

  timestamps.push(now);
  requestStore.set(ip, timestamps);

  // Clean up stale IPs periodically (every 500 entries stored)
  if (requestStore.size > 500) {
    for (const [key, val] of requestStore.entries()) {
      if (val.every((t) => t <= windowStart)) {
        requestStore.delete(key);
      }
    }
  }

  next();
}

// Exposed for testing
function clearStore() {
  requestStore.clear();
}

module.exports = { rateLimiter, clearStore };
