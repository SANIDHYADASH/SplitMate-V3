'use client';

import { useTransition } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { resendVerificationAction } from '@/server/actions/auth';

export function ResendVerificationButton({ email }: { email: string }) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      className="w-full"
      disabled={pending || !email}
      onClick={() =>
        startTransition(async () => {
          const result = await resendVerificationAction(email);
          if (result.ok) toast.success(result.message ?? 'Email sent.');
          else toast.error(result.error);
        })
      }
    >
      {pending ? 'Sending…' : 'Resend verification email'}
    </Button>
  );
}
