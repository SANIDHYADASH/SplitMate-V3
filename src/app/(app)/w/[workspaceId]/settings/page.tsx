import type { Metadata } from 'next';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DangerZone } from '@/components/features/workspaces/danger-zone';
import { PermissionsForm } from '@/components/features/workspaces/permissions-form';
import { WorkspaceForm } from '@/components/features/workspaces/workspace-form';
import { WorkspaceIconUploader } from '@/components/features/workspaces/workspace-icon-uploader';
import { getWorkspaceContext, listCurrencies, listMembers } from '@/server/queries/workspaces';

export const metadata: Metadata = { title: 'Settings' };

export default async function WorkspaceSettingsPage({ params }: PageProps<'/w/[workspaceId]/settings'>) {
  const { workspaceId } = await params;
  const [ctx, currencies, members] = await Promise.all([
    getWorkspaceContext(workspaceId),
    listCurrencies(),
    listMembers(workspaceId),
  ]);
  const { workspace, settings, can } = ctx;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>General</CardTitle>
          <CardDescription>
            {can.admin
              ? 'Name, icon, description and currency.'
              : 'Only the owner and admins can change these.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {can.admin && (
            <WorkspaceIconUploader
              workspaceId={workspace.id}
              name={workspace.name}
              emoji={workspace.icon_emoji}
              imageUrl={workspace.iconUrl}
            />
          )}
          <WorkspaceForm
            currencies={currencies}
            workspaceId={workspace.id}
            disabled={!can.admin}
            initial={{
              name: workspace.name,
              description: workspace.description ?? '',
              defaultCurrency: workspace.default_currency,
              iconEmoji: workspace.icon_emoji ?? '',
            }}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Permissions</CardTitle>
          <CardDescription>
            The owner and admins can always do everything below{' '}
            {settings.admins_can_manage_members ? '' : '(except managing members) '}– these switches control
            what members can do.{can.owner ? '' : ' Only the owner can change them.'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <PermissionsForm
            workspaceId={workspace.id}
            editable={can.owner}
            initial={{
              members_can_add_guests: settings.members_can_add_guests,
              members_can_edit_any_expense: settings.members_can_edit_any_expense,
              members_can_delete_own_expense: settings.members_can_delete_own_expense,
              members_can_record_settlements: settings.members_can_record_settlements,
              members_can_manage_budgets: settings.members_can_manage_budgets,
              members_can_view_reports: settings.members_can_view_reports,
              members_can_manage_categories: settings.members_can_manage_categories,
              admins_can_manage_members: settings.admins_can_manage_members,
            }}
          />
        </CardContent>
      </Card>

      <Card className="border-destructive/40">
        <CardHeader>
          <CardTitle>Danger zone</CardTitle>
        </CardHeader>
        <CardContent>
          <DangerZone
            workspaceId={workspace.id}
            workspaceName={workspace.name}
            isOwner={ctx.role === 'owner'}
            archived={ctx.archived}
            candidates={members
              .filter((m) => m.role !== 'owner')
              .map((m) => ({
                userId: m.userId,
                name: m.fullName,
                role: m.role === 'admin' ? 'admin' : 'member',
              }))}
          />
        </CardContent>
      </Card>
    </div>
  );
}
