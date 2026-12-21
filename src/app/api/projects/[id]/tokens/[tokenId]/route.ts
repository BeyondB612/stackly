import { NextResponse, type NextRequest } from 'next/server';
import { guardRoute } from '@/lib/api/guard';
import { handleRouteError, jsonError } from '@/lib/api/errors';
import { getStorage } from '@/lib/storage';

interface RouteContext {
  params: Promise<{ id: string; tokenId: string }>;
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const guard = await guardRoute(request, { requireAuth: true });
    if (!guard.ok) return guard.response;

    const { id: projectId, tokenId } = await context.params;
    const storage = await getStorage();
    const deleted = await storage.deleteProjectToken(guard.user!.id, projectId, tokenId);
    if (!deleted) return jsonError(404, 'NOT_FOUND', 'Project token not found');

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
