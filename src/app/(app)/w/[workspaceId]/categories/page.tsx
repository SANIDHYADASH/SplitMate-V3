import type { Metadata } from 'next';
import { CategoriesManager } from '@/components/features/workspaces/categories-manager';
import { getWorkspaceContext, listCategories, listPaymentMethods } from '@/server/queries/workspaces';

export const metadata: Metadata = { title: 'Categories' };

export default async function CategoriesPage({ params }: PageProps<'/w/[workspaceId]/categories'>) {
  const { workspaceId } = await params;
  const [ctx, categories, paymentMethods] = await Promise.all([
    getWorkspaceContext(workspaceId),
    listCategories(workspaceId),
    listPaymentMethods(workspaceId),
  ]);
  return (
    <div className="space-y-4">
      {!ctx.can.manage_categories && !ctx.archived && (
        <p className="text-sm text-muted-foreground">
          Only the owner and admins can change categories and payment methods in this workspace.
        </p>
      )}
      <CategoriesManager
        workspaceId={ctx.workspace.id}
        categories={categories}
        paymentMethods={paymentMethods}
        canManage={ctx.can.manage_categories}
      />
    </div>
  );
}
