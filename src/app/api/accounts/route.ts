import crypto from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { guardRoute } from '@/lib/api/guard';
import { handleRouteError } from '@/lib/api/errors';
import { createAccountSchema, environmentSchema } from '@/lib/domain/schemas';
import { getStorage } from '@/lib/storage';
import type { ListAccountsFilter } from '@/lib/storage/types';

export async function GET(request: NextRequest) {
  try {
    const guard = await guardRoute(request, { requireAuth: true, checkOrigin: false });
    if (!guard.ok) return guard.response;

    const { searchParams } = request.nextUrl;
    const filter: ListAccountsFilter = {};

    const projectId = searchParams.get('projectId')?.trim();
    if (projectId) filter.projectId = projectId;

    if (searchParams.get('unassigned') === 'true') {
      filter.unassigned = true;
    }

    const q = searchParams.get('q')?.trim();
    if (q) filter.q = q;

    const envRaw = searchParams.get('env')?.trim();
    if (envRaw) {
      const parsedEnv = environmentSchema.safeParse(envRaw);
      if (parsedEnv.success) filter.env = parsedEnv.data;
    }

    const tag = searchParams.get('tag')?.trim();
    if (tag) filter.tag = tag;

    const storage = await getStorage();
    const accounts = await storage.listAccounts(guard.user!.id, filter);
    return NextResponse.json({ accounts });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const guard = await guardRoute(request, { requireAuth: true });
    if (!guard.ok) return guard.response;

    const body = createAccountSchema.parse(await request.json());
    const storage = await getStorage();
    const account = await storage.createAccount({
      id: crypto.randomUUID(),
      userId: guard.user!.id,
      name: body.name,
      email: body.email,
      passwordCiphertext: body.passwordCiphertext,
      passwordIv: body.passwordIv,
      cryptoVersion: body.cryptoVersion,
      description: body.description,
      serviceUrl: body.serviceUrl,
      environment: body.environment,
      tags: body.tags,
      projectIds: body.projectIds,
    });

    return NextResponse.json({ account }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
