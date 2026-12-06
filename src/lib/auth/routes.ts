export const AUTH_ROUTES = ['/login', '/register', '/forgot-password'] as const;

const PUBLIC_PREFIXES = ['/auth/', '/verify-email', '/reset-password', '/offline'];

export const DEFAULT_AUTHENTICATED_PATH = '/dashboard';

export function isPublicPath(pathname: string): boolean {
  if (pathname === '/') return true;
  if ((AUTH_ROUTES as readonly string[]).includes(pathname)) return true;
  return PUBLIC_PREFIXES.some((prefix) => pathname === prefix.replace(/\/$/, '') || pathname.startsWith(prefix));
}

/** Only allow same-origin relative paths to prevent open redirects. */
export function safeRedirectPath(next: string | null | undefined, fallback = DEFAULT_AUTHENTICATED_PATH): string {
  if (!next) return fallback;
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return fallback;
  if (/[\r\n\t]/.test(next)) return fallback;
  return next;
}
