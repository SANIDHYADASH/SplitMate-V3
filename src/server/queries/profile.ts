import 'server-only';
import { requireUserId } from '@/lib/auth/session';
import { DEFAULT_DATE_FORMAT, type DateFormat } from '@/lib/format/date';
import { publicObjectUrl } from '@/lib/storage';
import { createClient } from '@/lib/supabase/server';
import { DATE_FORMATS, isThemePreference, type ThemePreference } from '@/lib/validation/profile';
import { throwQueryError } from '@/server/queries/workspaces';

export type MyProfile = {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  preferredCurrency: string;
  timeZone: string;
  dateFormat: DateFormat;
  theme: ThemePreference;
};

export async function getMyProfile(): Promise<MyProfile> {
  const userId = await requireUserId();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('profiles')
    .select('id, email, full_name, avatar_path, preferred_currency, time_zone, date_format, theme')
    .eq('id', userId)
    .single();
  if (error) throwQueryError('your profile', error);
  return {
    id: data.id,
    email: data.email,
    fullName: data.full_name,
    avatarUrl: publicObjectUrl('avatars', data.avatar_path),
    preferredCurrency: data.preferred_currency,
    timeZone: data.time_zone,
    dateFormat: (DATE_FORMATS as string[]).includes(data.date_format)
      ? (data.date_format as DateFormat)
      : DEFAULT_DATE_FORMAT,
    theme: isThemePreference(data.theme) ? data.theme : 'system',
  };
}
