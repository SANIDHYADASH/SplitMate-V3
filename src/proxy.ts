import type { NextRequest } from 'next/server';
import { updateSession } from '@/lib/supabase/proxy';

export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    // Static assets and metadata images skip the session refresh (crawlers fetch them signed out).
    '/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|sw.js|icons/|opengraph-image|twitter-image|apple-icon|icon\\.svg|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
};
