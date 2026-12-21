import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';

/** Throttle key for login attempts: per client IP and per (lowercased) email (design §9). */
export const loginThrottleKey = (ip: string | undefined, email: unknown): string =>
  `${ip ?? 'unknown'}|${typeof email === 'string' ? email.trim().toLowerCase() : ''}`;

/** Throttle key for one account regardless of source IP. */
export const loginAccountKey = (email: unknown): string =>
  typeof email === 'string' ? email.trim().toLowerCase() : '';

@Injectable()
export class LoginThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, unknown>): Promise<string> {
    const r = req as unknown as Request;
    return loginThrottleKey(r.ip, (r.body as { email?: unknown } | undefined)?.email);
  }
}
