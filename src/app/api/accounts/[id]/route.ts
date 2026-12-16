import { NextResponse, type NextRequest } from 'next/server';
import { guardRoute } from '@/lib/api/guard';
import { handleRouteError, jsonError } from '@/lib/api/errors';
import { updateAccountSchema } from '@/lib/domain/schemas';
import { getStorage } from '@/lib/storage';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const guard = await guardRoute(request, { requireAuth: true, checkOrigin: false });
    if (!guard.ok) return guard.response;

    const { id } = await context.params;
    const storage = await getStorage();
    const account = await storage.getAccount(guard.user!.id, id);
    if (!account) return jsonError(404, 'NOT_FOUND', 'Resource account not found');

    return NextResponse.json({ account });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const guard = await guardRoute(request, { requireAuth: true });
    if (!guard.ok) return guard.response;

    const { id } = await context.params;
    const body = updateAccountSchema.parse(await request.json());
    const storage = await getStorage();
    const account = await storage.updateAccount(guard.user!.id, id, body);
    if (!account) return jsonError(404, 'NOT_FOUND', 'Resource account not found');

    return NextResponse.json({ account });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const guard = await guardRoute(request, { requireAuth: true });
    if (!guard.ok) return guard.response;

    const { id } = await context.params;
    const storage = await getStorage();
    const deleted = await storage.deleteAccount(guard.user!.id, id);
    if (!deleted) return jsonError(404, 'NOT_FOUND', 'Resource account not found');

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
