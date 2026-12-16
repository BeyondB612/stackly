import crypto from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { guardRoute } from '@/lib/api/guard';
import { handleRouteError, jsonError } from '@/lib/api/errors';
import { verifyAuthSecret } from '@/lib/auth/password';
import {
  generateSessionToken,
  getSessionExpiryIso,
  hashSessionToken,
  setSessionCookie,
} from '@/lib/auth/session';
import { loginSchema } from '@/lib/domain/schemas';
import { getStorage } from '@/lib/storage';
import { toPublicUser, toVaultParams } from '@/lib/storage/types';

export async function POST(request: NextRequest) {
  try {
    const guard = await guardRoute(request, {
      requireAuth: false,
      rateLimit: { scope: 'auth:login', maxRequests: 15, windowMs: 60_000 },
    });
    if (!guard.ok) return guard.response;

    const body = loginSchema.parse(await request.json());
    const storage = await getStorage();
    const user = await storage.findUserByEmail(body.email);

    if (!user) {
      return jsonError(401, 'INVALID_CREDENTIALS', 'Invalid email or master passphrase');
    }

    const valid = await verifyAuthSecret(body.authSecret, user.passwordHash);
    if (!valid) {
      return jsonError(401, 'INVALID_CREDENTIALS', 'Invalid email or master passphrase');
    }

    const token = generateSessionToken();
    await storage.createSession({
      id: crypto.randomUUID(),
      userId: user.id,
      tokenHash: hashSessionToken(token),
      expiresAt: getSessionExpiryIso(),
    });

    const response = NextResponse.json({
      user: toPublicUser(user),
      vault: toVaultParams(user),
    });
    response.headers.set('Cache-Control', 'no-store');
    setSessionCookie(response, token);
    return response;
  } catch (err) {
    return handleRouteError(err);
  }
}
