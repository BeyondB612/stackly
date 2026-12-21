import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { StorageConflictError } from '@/lib/storage/types';

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export function jsonError(
  status: number,
  code: string,
  message: string,
  details?: unknown,
): NextResponse<ApiErrorBody> {
  return NextResponse.json(
    {
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
      },
    },
    { status },
  );
}

export function handleRouteError(err: unknown): NextResponse<ApiErrorBody> {
  if (err instanceof ZodError) {
    const first = err.errors[0];
    return jsonError(
      400,
      'VALIDATION_ERROR',
      first ? `${first.path.join('.') || 'input'}: ${first.message}` : 'Invalid request payload',
      err.flatten(),
    );
  }

  if (err instanceof StorageConflictError) {
    return jsonError(409, err.code, err.message);
  }

  if (err instanceof SyntaxError) {
    return jsonError(400, 'INVALID_JSON', 'Request body must be valid JSON');
  }

  console.error('[stackly/api] Unhandled error:', err);
  return jsonError(500, 'INTERNAL_ERROR', 'An unexpected server error occurred');
}
