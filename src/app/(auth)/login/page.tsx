import type { Metadata, ResolvingMetadata } from 'next';
import Link from 'next/link';
import { LoginForm } from '@/components/features/auth/login-form';
import { env } from '@/lib/env';
import { safeRedirectPath } from '@/lib/auth/routes';

export async function generateMetadata(
  { searchParams }: PageProps<'/login'>,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  const { next } = await searchParams;
  // Shared join links land here when signed out; give the link preview a matching title.
  if (typeof next === 'string' && next.startsWith('/join/')) {
    const title = 'Join a workspace on SplitMate';
    const description = 'You’ve been invited to share expenses and budgets on SplitMate. Sign in to join.';
    // Overriding openGraph/twitter drops the inherited card image, so carry it over.
    const { openGraph, twitter } = await parent;
    return {
      title: { absolute: title },
      description,
      openGraph: { type: 'website', siteName: 'SplitMate', title, description, images: openGraph?.images },
      twitter: { card: 'summary_large_image', title, description, images: twitter?.images },
    };
  }
  return { title: 'Sign in' };
}

export default async function LoginPage({ searchParams }: PageProps<'/login'>) {
  const params = await searchParams;
  const next = typeof params.next === 'string' ? safeRedirectPath(params.next) : undefined;
  const error = typeof params.error === 'string' ? params.error.slice(0, 200) : undefined;

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
        <p className="text-sm text-muted-foreground">Sign in to your SplitMate account.</p>
      </div>
      <LoginForm next={next} initialError={error} googleEnabled={env.googleAuthEnabled} />
      <p className="text-center text-sm text-muted-foreground">
        New to SplitMate?{' '}
        <Link href="/register" className="font-medium text-primary hover:underline">
          Create an account
        </Link>
      </p>
    </div>
  );
}
