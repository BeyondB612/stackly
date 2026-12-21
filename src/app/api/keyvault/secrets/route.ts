import { NextResponse, type NextRequest } from 'next/server';
import { guardRoute } from '@/lib/api/guard';
import { handleRouteError } from '@/lib/api/errors';
import { createKeyVaultSecretSchema, environmentSchema } from '@/lib/domain/schemas';
import { getStorage } from '@/lib/storage';
import type { EnvironmentId } from '@/lib/utils';

export async function GET(request: NextRequest) {
  try {
    const guard = await guardRoute(request, { requireAuth: true, checkOrigin: false });
    if (!guard.ok) return guard.response;

    const { searchParams } = request.nextUrl;
    const projectId = searchParams.get('projectId') || undefined;
    const accountId = searchParams.get('accountId') || undefined;
    const unassigned = searchParams.get('unassigned') === 'true';
    const q = searchParams.get('q') || undefined;
    const tag = searchParams.get('tag') || undefined;
    const rawEnv = searchParams.get('env');
    let env: EnvironmentId | undefined;
    if (rawEnv) {
      const parsedEnv = environmentSchema.safeParse(rawEnv);
      if (parsedEnv.success) env = parsedEnv.data;
    }

    const storage = await getStorage();
    const secrets = await storage.listKeyVaultSecrets(guard.user!.id, {
      projectId,
      accountId,
      unassigned,
      q,
      env,
      tag,
    });

    return NextResponse.json({ secrets });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const guard = await guardRoute(request, { requireAuth: true });
    if (!guard.ok) return guard.response;

    const body = createKeyVaultSecretSchema.parse(await request.json());
    const storage = await getStorage();
    const secret = await storage.createKeyVaultSecret({
      id: body.id,
      userId: guard.user!.id,
      name: body.name,
      description: body.description,
      environment: body.environment,
      tags: body.tags,
      accountId: body.accountId,
      expiresAt: body.expiresAt,
      encryptedSecretKey: body.encryptedSecretKey,
      secretKeyIv: body.secretKeyIv,
      valueCiphertext: body.valueCiphertext,
      valueIv: body.valueIv,
      projectLinks: body.projectLinks,
    });

    return NextResponse.json({ secret }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
