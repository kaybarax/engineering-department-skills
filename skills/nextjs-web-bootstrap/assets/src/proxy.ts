import { NextResponse, type NextRequest } from 'next/server';
import { authCookieName } from './lib/auth/auth-contract';

// Convenience only: this sends signed-out visitors to /login early. It checks that a cookie
// exists, not that it is valid. Authorization is requireSession() next to the data.
const PROTECTED = ['/account'];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isProtected = PROTECTED.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (isProtected && !request.cookies.has(authCookieName(process.env))) {
    const login = new URL('/login', request.url);
    login.searchParams.set('next', pathname + request.nextUrl.search);
    return NextResponse.redirect(login);
  }
  return NextResponse.next();
}

export const config = { matcher: ['/((?!api|health|runtime-config|_next/static|_next/image|favicon.ico).*)'] };
