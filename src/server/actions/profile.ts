'use server';

import { createClient } from '@/lib/supabase/server';
import { fail, ok, validationFailure, type ActionResult } from '@/lib/action-result';
import { requireUserId } from '@/lib/auth/session';
import { isAvatarPath, isThemeChoice, profileSchema } from '@/lib/validation/profile';
import { dbFailure } from '@/server/db-error';
import { INVALID_REQUEST, revalidateApp } from '@/server/action-utils';

export async function updateProfileAction(input: unknown): Promise<ActionResult> {
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  const userId = await requireUserId();
  const supabase = await createClient();
  const { error } = await supabase
    .from('profiles')
    .update({
      full_name: parsed.data.fullName,
      preferred_currency: parsed.data.preferredCurrency,
      time_zone: parsed.data.timeZone,
      date_format: parsed.data.dateFormat,
    })
    .eq('id', userId);
  if (error?.code === '22023') return fail('Choose a valid time zone.', { timeZone: ['Unknown time zone'] });
  if (error?.code === '23503') {
    return fail('Choose a supported currency.', { preferredCurrency: ['Choose a supported currency'] });
  }
  if (error) return dbFailure(error, 'update profile');
  revalidateApp();
  return ok(undefined, 'Profile saved.');
}

/** Persists the theme picked in the top bar; the page itself never needs re-rendering for it. */
export async function setThemeAction(theme: unknown): Promise<ActionResult> {
  if (!isThemeChoice(theme)) return fail(INVALID_REQUEST);
  const userId = await requireUserId();
  const supabase = await createClient();
  const { error } = await supabase.from('profiles').update({ theme }).eq('id', userId);
  if (error) return dbFailure(error, 'update theme');
  return ok(undefined);
}

/**
 * Sets (or with `null` removes) the profile photo. The browser uploads `avatars/{userId}/{uuid}.webp`
 * first (storage policy: own folder only); this records the path and removes the previous file.
 */
export async function setAvatarAction(path: unknown): Promise<ActionResult> {
  const userId = await requireUserId();
  if (path !== null && (typeof path !== 'string' || !isAvatarPath(userId, path)))
    return fail(INVALID_REQUEST);
  const avatarPath = path as string | null;

  const supabase = await createClient();
  const { data: current, error: readError } = await supabase
    .from('profiles')
    .select('avatar_path')
    .eq('id', userId)
    .single();
  if (readError) return dbFailure(readError, 'read avatar');

  if (avatarPath) {
    const fileName = avatarPath.slice(userId.length + 1);
    const { data: objects, error: listError } = await supabase.storage
      .from('avatars')
      .list(userId, { search: fileName, limit: 1 });
    if (listError || !objects.some((o) => o.name === fileName)) {
      return fail('The uploaded photo could not be found. Please upload it again.');
    }
  }

  const { error } = await supabase.from('profiles').update({ avatar_path: avatarPath }).eq('id', userId);
  if (error) return dbFailure(error, 'update avatar');

  if (current.avatar_path && current.avatar_path !== avatarPath) {
    const { error: removeError } = await supabase.storage.from('avatars').remove([current.avatar_path]);
    if (removeError) console.error('[storage] removing previous avatar failed', removeError.message);
  }
  revalidateApp();
  return ok(undefined, avatarPath ? 'Profile photo updated.' : 'Profile photo removed.');
}
