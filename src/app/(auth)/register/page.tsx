import type { Metadata } from 'next';
import Link from 'next/link';
import { RegisterForm } from '@/components/features/auth/register-form';
import { env } from '@/lib/env';

export const metadata: Metadata = { title: 'Create account' };

export default function RegisterPage() {
  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Create your account</h1>
        <p className="text-sm text-muted-foreground">Start splitting expenses in under a minute.</p>
      </div>
      <RegisterForm googleEnabled={env.googleAuthEnabled} />
      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{' '}
        <Link href="/login" className="font-medium text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
