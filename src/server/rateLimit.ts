import type { Request, Response, NextFunction } from 'express';
import { AppError } from './errors.ts';

interface WindowEntry {
  timestamps: number[];
}

export class SlidingWindowLimiter {
  private readonly store = new Map<string, WindowEntry>();
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly name: string;

  constructor(name: string, maxRequests: number, windowMs: number) {
    this.name = name;
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  public consume(key: string, now = Date.now()): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
    const cutoff = now - this.windowMs;
    const entry = this.store.get(key) ?? { timestamps: [] };
    entry.timestamps = entry.timestamps.filter((ts) => ts > cutoff);

    if (entry.timestamps.length >= this.maxRequests) {
      const oldest = entry.timestamps[0];
      const retryMs = Math.max(1000, oldest + this.windowMs - now);
      this.store.set(key, entry);
      return {
        allowed: false,
        retryAfterSeconds: Math.ceil(retryMs / 1000),
      };
    }

    entry.timestamps.push(now);
    this.store.set(key, entry);
    return { allowed: true };
  }

  public reset(): void {
    this.store.clear();
  }

  public middleware(keyFn: (req: Request) => string) {
    return (req: Request, _res: Response, next: NextFunction) => {
      const key = `${this.name}:${keyFn(req)}`;
      const result = this.consume(key);
      if (!result.allowed) {
        next(
          new AppError(
            429,
            'RATE_LIMITED',
            'Too many requests. Please wait before retrying.',
            result.retryAfterSeconds
          )
        );
        return;
      }
      next();
    };
  }
}

export function getClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export function createRateLimiters(overrides?: {
  loginMax?: number;
  loginWindowMs?: number;
  qrMax?: number;
  qrWindowMs?: number;
  orderMax?: number;
  orderWindowMs?: number;
}) {
  return {
    login: new SlidingWindowLimiter(
      'login',
      overrides?.loginMax ?? 10,
      overrides?.loginWindowMs ?? 15 * 60 * 1000
    ),
    forgotPassword: new SlidingWindowLimiter('forgot', 5, 15 * 60 * 1000),
    twoFactor: new SlidingWindowLimiter('2fa', 8, 10 * 60 * 1000),
    qrScan: new SlidingWindowLimiter(
      'qr_scan',
      overrides?.qrMax ?? 60,
      overrides?.qrWindowMs ?? 60 * 1000
    ),
    orderCreate: new SlidingWindowLimiter(
      'order_create',
      overrides?.orderMax ?? 30,
      overrides?.orderWindowMs ?? 60 * 1000
    ),
    qrRotate: new SlidingWindowLimiter('qr_rotate', 20, 60 * 1000),
  };
}
