import { NextResponse, type NextRequest } from 'next/server';
import { checkEmailRateLimit, guardRoute } from '@/lib/api/guard';
import { handleRouteError, jsonError } from '@/lib/api/errors';
import { verifyAuthSecretConstantTime } from '@/lib/auth/password';
import { recoveryVerifySchema } from '@/lib/domain/schemas';
import { getStorage } from '@/lib/storage';

export async function POST(request: NextRequest) {
  try {
    const guard = await guardRoute(request, {
      requireAuth: false,
      rateLimit: { scope: 'auth:recovery:verify', maxRequests: 10, windowMs: 60_000 },
    });
    if (!guard.ok) return guard.response;

    const body = recoveryVerifySchema.parse(await request.json());
    const emailLimited = checkEmailRateLimit('auth:recovery:verify', body.email, 8, 60_000);
    if (emailLimited) return emailLimited;

    const storage = await getStorage();
    const user = await storage.findUserByEmail(body.email);

    const hasRecovery = Boolean(
      user?.recoveryAuthHash && user.recoveryEncryptedVaultKey && user.recoveryVaultKeyIv,
    );
    const valid = await verifyAuthSecretConstantTime(
      body.recoveryAuthSecret,
      hasRecovery ? user!.recoveryAuthHash : null,
    );
    if (!hasRecovery || !valid || !user) {
      return jsonError(
        401,
        'INVALID_RECOVERY_CODE',
        'Invalid email or recovery code, or recovery is not configured for this account',
      );
    }

    const response = NextResponse.json({
      recoveryEncryptedVaultKey: user.recoveryEncryptedVaultKey,
      recoveryVaultKeyIv: user.recoveryVaultKeyIv,
    });
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (err) {
    return handleRouteError(err);
  }
}
