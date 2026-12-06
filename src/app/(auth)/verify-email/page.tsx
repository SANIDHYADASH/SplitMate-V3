import type { Metadata } from 'next';
import Link from 'next/link';
import { MailCheck } from 'lucide-react';
import { ResendVerificationButton } from '@/components/features/auth/resend-verification-button';
import { emailSchema } from '@/lib/validation/auth';

export const metadata: Metadata = { title: 'Verify your email' };

export default async function VerifyEmailPage({ searchParams }: PageProps<'/verify-email'>) {
  const params = await searchParams;
  const parsed = emailSchema.safeParse(params.email);
  const email = parsed.success ? parsed.data : '';

  return (
    <div className="space-y-6 text-center">
      <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-primary/10 text-primary">
        <MailCheck className="size-7" />
      </div>
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Check your inbox</h1>
        <p className="text-sm text-muted-foreground">
          We sent a verification link{email ? (
            <>
              {' '}to <span className="font-medium text-foreground">{email}</span>
            </>
          ) : null}
          . Open it to activate your account.
        </p>
      </div>
      {email && <ResendVerificationButton email={email} />}
      <p className="text-sm text-muted-foreground">
        Already verified?{' '}
        <Link href="/login" className="font-medium text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
