import { NextResponse, type NextRequest } from 'next/server';
import { guardRoute } from '@/lib/api/guard';
import { handleRouteError } from '@/lib/api/errors';
import { clearSessionCookie } from '@/lib/auth/session';
import { getStorage } from '@/lib/storage';

export async function POST(request: NextRequest) {
  try {
    const guard = await guardRoute(request, { requireAuth: false });
    if (!guard.ok) return guard.response;

    if (guard.tokenHash) {
      const storage = await getStorage();
      await storage.deleteSessionByTokenHash(guard.tokenHash);
    }

    const response = NextResponse.json({ ok: true });
    clearSessionCookie(response);
    return response;
  } catch (err) {
    return handleRouteError(err);
  }
}
