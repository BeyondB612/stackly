import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session';

const PUBLIC_PATHS = new Set([
  '/login',
  '/signup',
  '/recover',
  '/api/health',
  '/api/auth/prelogin',
  '/api/auth/login',
  '/api/auth/signup',
  '/api/auth/recovery/prelogin',
  '/api/auth/recovery/verify',
  '/api/auth/recovery/complete',
]);

const KEYVAULT_RUNTIME_PATTERN = /^\/[^/]+\/secrets(?:\/[^/]+)?$/;

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/favicon') ||
    PUBLIC_PATHS.has(pathname) ||
    KEYVAULT_RUNTIME_PATTERN.test(pathname)
  ) {
    return NextResponse.next();
  }

  const hasSessionCookie = Boolean(request.cookies.get(SESSION_COOKIE_NAME)?.value);

  if (!hasSessionCookie) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        { error: { code: 'UNAUTHORIZED', message: 'Authentication required' } },
        { status: 401 },
      );
    }
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
