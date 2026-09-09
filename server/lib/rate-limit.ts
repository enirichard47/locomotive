const buckets = new Map<string, number[]>();

/**
 * Simple in-memory sliding-window rate limiter, keyed by an arbitrary string
 * (e.g. `support-message:${wallet}`). Good enough for this app's single
 * Express process; does not need to survive restarts or scale across
 * instances.
 */
export const isRateLimited = (key: string, limit: number, windowMs: number): boolean => {
  const now = Date.now();
  const timestamps = (buckets.get(key) || []).filter((ts) => now - ts < windowMs);

  if (timestamps.length >= limit) {
    buckets.set(key, timestamps);
    return true;
  }

  timestamps.push(now);
  buckets.set(key, timestamps);
  return false;
};
