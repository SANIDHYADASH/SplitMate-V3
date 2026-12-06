import type { Metadata } from 'next';
import { Card, CardContent } from '@/components/ui/card';
import { PageHeader } from '@/components/shared/page-header';
import { WorkspaceForm } from '@/components/features/workspaces/workspace-form';
import { listCurrencies } from '@/server/queries/workspaces';

export const metadata: Metadata = { title: 'New workspace' };

export default async function NewWorkspacePage() {
  const currencies = await listCurrencies();
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        title="Create a workspace"
        description="You'll be the owner. Invite people with a join code or by email afterwards."
      />
      <Card>
        <CardContent>
          <WorkspaceForm currencies={currencies} />
        </CardContent>
      </Card>
    </div>
  );
}
