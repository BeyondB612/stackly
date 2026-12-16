import crypto from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { guardRoute } from '@/lib/api/guard';
import { handleRouteError, jsonError } from '@/lib/api/errors';
import { hashAuthSecret } from '@/lib/auth/password';
import {
  generateSessionToken,
  getSessionExpiryIso,
  hashSessionToken,
  setSessionCookie,
} from '@/lib/auth/session';
import { signupSchema } from '@/lib/domain/schemas';
import { getStorage } from '@/lib/storage';
import { toPublicUser, toVaultParams } from '@/lib/storage/types';

export async function POST(request: NextRequest) {
  try {
    const guard = await guardRoute(request, {
      requireAuth: false,
      rateLimit: { scope: 'auth:signup', maxRequests: 10, windowMs: 60_000 },
    });
    if (!guard.ok) return guard.response;

    if (process.env.ALLOW_SIGNUP?.trim().toLowerCase() === 'false') {
      return jsonError(403, 'SIGNUP_DISABLED', 'Public registration is disabled on this instance');
    }

    const body = signupSchema.parse(await request.json());

    const requiredInvite = process.env.INVITE_CODE?.trim();
    if (requiredInvite) {
      const provided = body.inviteCode ?? '';
      const a = Buffer.from(provided);
      const b = Buffer.from(requiredInvite);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return jsonError(403, 'INVALID_INVITE', 'A valid invite code is required to register');
      }
    }

    const storage = await getStorage();
    const existing = await storage.findUserByEmail(body.email);
    if (existing) {
      return jsonError(409, 'EMAIL_EXISTS', 'An account with this email already exists');
    }

    const passwordHash = await hashAuthSecret(body.authSecret);
    const recoveryAuthHash = body.recoveryAuthSecret
      ? await hashAuthSecret(body.recoveryAuthSecret)
      : null;

    const user = await storage.createUser({
      id: crypto.randomUUID(),
      email: body.email,
      passwordHash,
      kdfSalt: body.kdfSalt,
      kdfIterations: body.kdfIterations,
      encryptedVaultKey: body.encryptedVaultKey,
      vaultKeyIv: body.vaultKeyIv,
      recoveryAuthHash,
      recoverySalt: body.recoverySalt ?? null,
      recoveryEncryptedVaultKey: body.recoveryEncryptedVaultKey ?? null,
      recoveryVaultKeyIv: body.recoveryVaultKeyIv ?? null,
    });

    const token = generateSessionToken();
    await storage.createSession({
      id: crypto.randomUUID(),
      userId: user.id,
      tokenHash: hashSessionToken(token),
      expiresAt: getSessionExpiryIso(),
    });

    const response = NextResponse.json(
      { user: toPublicUser(user), vault: toVaultParams(user) },
      { status: 201 },
    );
    response.headers.set('Cache-Control', 'no-store');
    setSessionCookie(response, token);
    return response;
  } catch (err) {
    return handleRouteError(err);
  }
}
