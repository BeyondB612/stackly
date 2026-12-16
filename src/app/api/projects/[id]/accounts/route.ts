import { NextResponse, type NextRequest } from 'next/server';
import { guardRoute } from '@/lib/api/guard';
import { handleRouteError, jsonError } from '@/lib/api/errors';
import { syncProjectAccountsSchema } from '@/lib/domain/schemas';
import { getStorage } from '@/lib/storage';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PUT(request: NextRequest, context: RouteContext) {
  try {
    const guard = await guardRoute(request, { requireAuth: true });
    if (!guard.ok) return guard.response;

    const { id } = await context.params;
    const body = syncProjectAccountsSchema.parse(await request.json());
    const storage = await getStorage();
    const ok = await storage.syncProjectAccounts(guard.user!.id, id, body.accountIds);
    if (!ok) return jsonError(404, 'NOT_FOUND', 'Project not found');

    const project = await storage.getProject(guard.user!.id, id);
    return NextResponse.json({ project });
  } catch (err) {
    return handleRouteError(err);
  }
}
