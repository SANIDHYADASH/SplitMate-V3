import 'server-only';
import { headers } from 'next/headers';
import { env } from '@/lib/env';

/** Absolute origin for auth redirect URLs. Supabase also validates these against its allow-list. */
export async function getSiteOrigin(): Promise<string> {
  if (env.siteUrl) return env.siteUrl.replace(/\/$/, '');
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000';
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}
