import { NextResponse, type NextRequest } from 'next/server';
import { guardRoute } from '@/lib/api/guard';
import { handleRouteError } from '@/lib/api/errors';
import { toPublicUser, toVaultParams } from '@/lib/storage/types';

export async function GET(request: NextRequest) {
  try {
    const guard = await guardRoute(request, { requireAuth: true, checkOrigin: false });
    if (!guard.ok) return guard.response;

    const response = NextResponse.json({
      user: toPublicUser(guard.user!),
      vault: toVaultParams(guard.user!),
    });
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (err) {
    return handleRouteError(err);
  }
}
