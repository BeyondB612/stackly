import { NextResponse, type NextRequest } from 'next/server';
import { guardRoute } from '@/lib/api/guard';
import { handleRouteError, jsonError } from '@/lib/api/errors';
import { setProjectKeySchema } from '@/lib/domain/schemas';
import { getStorage } from '@/lib/storage';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PUT(request: NextRequest, context: RouteContext) {
  try {
    const guard = await guardRoute(request, { requireAuth: true });
    if (!guard.ok) return guard.response;

    const { id } = await context.params;
    const body = setProjectKeySchema.parse(await request.json());
    const storage = await getStorage();
    const project = await storage.setProjectKey(
      guard.user!.id,
      id,
      body.encryptedProjectKey,
      body.projectKeyIv,
    );
    if (!project) return jsonError(404, 'NOT_FOUND', 'Project not found');

    return NextResponse.json({ project });
  } catch (err) {
    return handleRouteError(err);
  }
}
