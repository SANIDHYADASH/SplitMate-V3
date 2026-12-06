import { env } from '@/lib/env';

export type PublicBucket = 'avatars' | 'workspace-icons';

/** URL for an object in a public-read bucket (avatars, workspace icons). */
export function publicObjectUrl(bucket: PublicBucket, path: string | null | undefined): string | null {
  if (!path) return null;
  const encoded = path.split('/').map(encodeURIComponent).join('/');
  return `${env.supabaseUrl}/storage/v1/object/public/${bucket}/${encoded}`;
}
