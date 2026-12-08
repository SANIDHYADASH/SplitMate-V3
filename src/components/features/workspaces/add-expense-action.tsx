'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Banknote, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Workspace-wide primary actions. Hidden on the expense form itself, where they would point back to the same page. */
export function AddExpenseAction({ workspaceId }: { workspaceId: string }) {
  const pathname = usePathname();
  const base = `/w/${workspaceId}/expenses`;
  if (pathname === `${base}/new` || /\/expenses\/[^/]+\/edit$/.test(pathname)) return null;
  return (
    <div className="flex shrink-0 gap-2">
      <Button asChild variant="outline">
        <Link href={`${base}/new?kind=income`}>
          <Banknote className="size-4" />
          <span className="sr-only sm:not-sr-only">Add income</span>
        </Link>
      </Button>
      <Button asChild>
        <Link href={`${base}/new`}>
          <Plus className="size-4" />
          <span className="sr-only sm:not-sr-only">Add expense</span>
        </Link>
      </Button>
    </div>
  );
}
