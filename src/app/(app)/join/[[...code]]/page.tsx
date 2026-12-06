import type { Metadata } from 'next';
import { PageHeader } from '@/components/shared/page-header';
import { JoinFlow } from '@/components/features/workspaces/join-flow';
import { JOIN_CODE_PATTERN, normalizeJoinCode } from '@/lib/validation/workspaces';
import { previewJoinCodeAction } from '@/server/actions/workspaces';

export const metadata: Metadata = { title: 'Join a workspace' };

export default async function JoinPage({ params }: PageProps<'/join/[[...code]]'>) {
  const { code } = await params;
  const initialCode = normalizeJoinCode(code?.[0] ?? '');
  const initialPreview = JOIN_CODE_PATTERN.test(initialCode)
    ? await previewJoinCodeAction(initialCode)
    : null;
  return (
    <div className="mx-auto max-w-md space-y-6">
      <PageHeader title="Join a workspace" description="You'll see the workspace before you join." />
      <JoinFlow initialCode={initialCode} initialPreview={initialPreview} />
    </div>
  );
}
