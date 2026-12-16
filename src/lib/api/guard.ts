import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME, hashSessionToken } from '@/lib/auth/session';
import { getStorage } from '@/lib/storage';
import type { UserRecord } from '@/lib/storage/types';
import { jsonError } from './errors';
import { checkRateLimit } from './rate-limit';

export interface GuardOptions {
  requireAuth?: boolean;
  checkOrigin?: boolean;
  rateLimit?: {
    scope: string;
    maxRequests: number;
    windowMs: number;
  };
}

export interface GuardSuccess {
  ok: true;
  user: UserRecord | null;
  tokenHash: string | null;
}

export interface GuardFailure {
  ok: false;
  response: NextResponse;
}

export function getClientIp(request: NextRequest): string {
  const trustedHops = Number.parseInt(process.env.TRUSTED_PROXY_HOPS || '0', 10);
  if (Number.isFinite(trustedHops) && trustedHops > 0) {
    const forwarded = request.headers.get('x-forwarded-for');
    if (forwarded) {
      const parts = forwarded
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean);
      if (parts.length > 0) {
        const index = Math.max(0, parts.length - trustedHops);
        return parts[index];
      }
    }
    const realIp = request.headers.get('x-real-ip')?.trim();
    if (realIp) return realIp;
  }
  return 'direct';
}

export function checkEmailRateLimit(
  scope: string,
  email: string,
  maxRequests: number,
  windowMs: number,
): NextResponse | null {
  const normalized = email.trim().toLowerCase();
  const rl = checkRateLimit(`${scope}:email:${normalized}`, maxRequests, windowMs);
  if (!rl.allowed) {
    const res = jsonError(
      429,
      'RATE_LIMITED',
      `Too many requests for this account. Try again in ${rl.retryAfterSeconds}s.`,
    );
    res.headers.set('Retry-After', String(rl.retryAfterSeconds));
    return res;
  }
  return null;
}

function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true; // Non-browser clients / same-origin fetch without Origin
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
  if (!host) return true;
  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.host === host;
  } catch {
    return false;
  }
}

export async function guardRoute(
  request: NextRequest,
  options: GuardOptions = {},
): Promise<GuardSuccess | GuardFailure> {
  const requireAuth = options.requireAuth ?? true;
  const checkOrigin = options.checkOrigin ?? (request.method !== 'GET' && request.method !== 'HEAD');

  if (checkOrigin && !isSameOrigin(request)) {
    return {
      ok: false,
      response: jsonError(403, 'FORBIDDEN_ORIGIN', 'Cross-origin request rejected'),
    };
  }

  let user: UserRecord | null = null;
  let tokenHash: string | null = null;

  const rawToken = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (rawToken) {
    tokenHash = hashSessionToken(rawToken);
    const storage = await getStorage();
    const session = await storage.findSessionByTokenHash(tokenHash);
    if (session) {
      if (new Date(session.expiresAt).getTime() <= Date.now()) {
        await storage.deleteSessionByTokenHash(tokenHash);
        tokenHash = null;
      } else {
        user = await storage.findUserById(session.userId);
      }
    }
  }

  if (requireAuth && !user) {
    return {
      ok: false,
      response: jsonError(401, 'UNAUTHORIZED', 'Authentication required'),
    };
  }

  if (options.rateLimit) {
    const identity = user ? `user:${user.id}` : `ip:${getClientIp(request)}`;
    const rl = checkRateLimit(
      `${options.rateLimit.scope}:${identity}`,
      options.rateLimit.maxRequests,
      options.rateLimit.windowMs,
    );
    if (!rl.allowed) {
      const res = jsonError(
        429,
        'RATE_LIMITED',
        `Too many requests. Try again in ${rl.retryAfterSeconds}s.`,
      );
      res.headers.set('Retry-After', String(rl.retryAfterSeconds));
      return { ok: false, response: res };
    }
  }

  return { ok: true, user, tokenHash };
}
