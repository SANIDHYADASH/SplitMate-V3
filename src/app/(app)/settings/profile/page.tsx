import type { Metadata } from 'next';
import Link from 'next/link';
import { KeyRound, LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AvatarUploader } from '@/components/features/settings/avatar-uploader';
import { AppearancePicker, ProfileForm } from '@/components/features/settings/profile-form';
import { timeZoneOptions } from '@/lib/format/time-zones';
import { getMyProfile } from '@/server/queries/profile';
import { listCurrencies } from '@/server/queries/workspaces';

export const metadata: Metadata = { title: 'Profile settings' };

export default async function ProfileSettingsPage() {
  const [profile, currencies] = await Promise.all([getMyProfile(), listCurrencies()]);
  const timeZones = timeZoneOptions(profile.timeZone);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
          <CardDescription>Your photo and details, as other members see them.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-8">
          <AvatarUploader userId={profile.id} name={profile.fullName} avatarUrl={profile.avatarUrl} />
          <ProfileForm
            email={profile.email}
            currencies={currencies}
            timeZones={timeZones}
            initial={{
              fullName: profile.fullName,
              preferredCurrency: profile.preferredCurrency,
              timeZone: profile.timeZone,
              dateFormat: profile.dateFormat,
            }}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Appearance</CardTitle>
          <CardDescription>Saved to your account, so all your devices match.</CardDescription>
        </CardHeader>
        <CardContent>
          <AppearancePicker />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Security</CardTitle>
          <CardDescription>Change your password or sign out of this device.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href="/reset-password">
              <KeyRound className="size-4" /> Change password
            </Link>
          </Button>
          <form action="/auth/signout" method="post">
            <Button type="submit" variant="ghost" className="text-destructive hover:text-destructive">
              <LogOut className="size-4" /> Sign out
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
