import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { publicObjectUrl } from '@/lib/storage';
import { isThemePreference, type ThemePreference } from '@/lib/validation/profile';

export type SessionUser = {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  theme: ThemePreference;
};

/**
 * Session JWT claims, memoised per request. The project signs tokens with an asymmetric key, so
 * `getClaims()` verifies the signature locally (cached JWKS) instead of a round trip to Supabase Auth.
 */
const getSessionClaims = cache(async () => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) return null;
  return data.claims;
});

/** Verified current user id without any database query. */
export async function getCurrentUserId(): Promise<string | null> {
  return (await getSessionClaims())?.sub ?? null;
}

export async function requireUserId(): Promise<string> {
  const userId = await getCurrentUserId();
  if (!userId) redirect('/login');
  return userId;
}

/** Verified current user with profile fields from `profiles`, memoised per request. */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const claims = await getSessionClaims();
  if (!claims) return null;
  const supabase = await createClient();
  const { data: profile } = await supabase
    .from('profiles')
    .select('full_name, email, avatar_path, theme')
    .eq('id', claims.sub)
    .maybeSingle();
  const meta = (claims.user_metadata ?? {}) as Record<string, unknown>;
  const email = profile?.email || claims.email || '';
  const metaName = typeof meta.full_name === 'string' ? meta.full_name : '';
  return {
    id: claims.sub,
    email,
    fullName: profile?.full_name || metaName || email.split('@')[0] || '',
    avatarUrl:
      publicObjectUrl('avatars', profile?.avatar_path) ??
      (typeof meta.avatar_url === 'string' ? meta.avatar_url : null),
    theme: isThemePreference(profile?.theme) ? profile.theme : 'system',
  };
});

export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  return user;
}
