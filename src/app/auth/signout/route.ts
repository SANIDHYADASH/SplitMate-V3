import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export async function POST(request: NextRequest) {
  const requestOrigin = request.headers.get('origin');
  if (requestOrigin && requestOrigin !== request.nextUrl.origin) {
    return new NextResponse('Forbidden', { status: 403 });
  }
  const supabase = await createClient();
  await supabase.auth.signOut();
  return NextResponse.redirect(new URL('/login', request.nextUrl.origin), { status: 303 });
}
