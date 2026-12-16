import crypto from 'node:crypto';
import type { NextResponse } from 'next/server';

export const SESSION_COOKIE_NAME = 'stackly_session';

export function getSessionTtlDays(): number {
  const raw = Number(process.env.SESSION_TTL_DAYS);
  if (Number.isFinite(raw) && raw > 0 && raw <= 90) {
    return raw;
  }
  return 7;
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function getSessionExpiryIso(): string {
  const ttlMs = getSessionTtlDays() * 24 * 60 * 60 * 1000;
  return new Date(Date.now() + ttlMs).toISOString();
}

export function setSessionCookie(response: NextResponse, token: string): void {
  const maxAgeSeconds = getSessionTtlDays() * 24 * 60 * 60;
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: maxAgeSeconds,
  });
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: '',
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
}
