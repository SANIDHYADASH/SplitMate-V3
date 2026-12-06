import type { Metadata } from 'next';
import Link from 'next/link';
import { ResetPasswordForm } from '@/components/features/auth/reset-password-form';
import { getCurrentUser } from '@/lib/auth/session';
import { Button } from '@/components/ui/button';

export const metadata: Metadata = { title: 'Set a new password' };

export default async function ResetPasswordPage() {
  // The recovery link establishes a session before redirecting here.
  const user = await getCurrentUser();

  if (!user) {
    return (
      <div className="space-y-6 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">Link expired</h1>
        <p className="text-sm text-muted-foreground">
          This password reset link is invalid or has expired. Request a new one to continue.
        </p>
        <Button asChild className="w-full">
          <Link href="/forgot-password">Request a new link</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Set a new password</h1>
        <p className="text-sm text-muted-foreground">for {user.email}</p>
      </div>
      <ResetPasswordForm />
    </div>
  );
}
