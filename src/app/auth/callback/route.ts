import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { safeRedirectPath } from '@/lib/auth/routes';

/** PKCE callback for OAuth, email confirmation and password recovery links. */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get('code');
  const next = safeRedirectPath(searchParams.get('next'));

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, origin));
  }

  const reason = searchParams.get('error_description') ?? 'The link is invalid or has expired.';
  return NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(reason)}`, origin));
}
