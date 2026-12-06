'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Workspace-wide primary action. Hidden on the expense form itself, where it would point back to the same page. */
export function AddExpenseAction({ workspaceId }: { workspaceId: string }) {
  const pathname = usePathname();
  const base = `/w/${workspaceId}/expenses`;
  if (pathname === `${base}/new` || /\/expenses\/[^/]+\/edit$/.test(pathname)) return null;
  return (
    <Button asChild className="shrink-0">
      <Link href={`${base}/new`}>
        <Plus className="size-4" />
        <span className="sr-only sm:not-sr-only">Add expense</span>
      </Link>
    </Button>
  );
}
