/**
 * Redis-compatible sliding-window rate limiter & short-lived lock store.
 * Uses process memory in modular-monolith / dev mode and exposes an interface
 * ready for Redis in multi-instance production deployments.
 */
export class InMemoryRateLimiter {
  private hits = new Map<string, number[]>();
  private locks = new Map<string, number>();

  check(key: string, maxRequests: number, windowMs: number): {
    allowed: boolean;
    remaining: number;
    retryAfterMs: number;
  } {
    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (this.hits.get(key) ?? []).filter((ts) => ts > cutoff);

    if (recent.length >= maxRequests) {
      const oldest = recent[0] ?? now;
      this.hits.set(key, recent);
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs: Math.max(100, oldest + windowMs - now),
      };
    }

    recent.push(now);
    this.hits.set(key, recent);
    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - recent.length),
      retryAfterMs: 0,
    };
  }

  acquireLock(lockKey: string, ttlMs = 5000): boolean {
    const now = Date.now();
    const exp = this.locks.get(lockKey);
    if (exp && exp > now) {
      return false;
    }
    this.locks.set(lockKey, now + ttlMs);
    return true;
  }

  releaseLock(lockKey: string): void {
    this.locks.delete(lockKey);
  }
}

export const rateLimiter = new InMemoryRateLimiter();
