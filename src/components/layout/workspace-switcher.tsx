'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Check, ChevronsUpDown, FolderPlus, KeyRound, LayoutGrid } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { WorkspaceAvatar } from '@/components/shared/workspace-avatar';

export type SwitcherWorkspace = {
  id: string;
  name: string;
  iconEmoji: string | null;
  iconUrl: string | null;
};

export function WorkspaceSwitcher({ workspaces }: { workspaces: SwitcherWorkspace[] }) {
  const pathname = usePathname();
  const currentId = /^\/w\/([^/]+)/.exec(pathname)?.[1];
  const current = workspaces.find((w) => w.id === currentId);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="max-w-56 gap-2 px-2" aria-label="Switch workspace">
          {current ? (
            <>
              <WorkspaceAvatar
                name={current.name}
                emoji={current.iconEmoji}
                imageUrl={current.iconUrl}
                size="sm"
              />
              <span className="truncate">{current.name}</span>
            </>
          ) : (
            <span className="text-muted-foreground">Workspaces</span>
          )}
          <ChevronsUpDown className="size-4 shrink-0 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        {workspaces.length > 0 && (
          <>
            <DropdownMenuLabel>Your workspaces</DropdownMenuLabel>
            {workspaces.map((w) => (
              <DropdownMenuItem key={w.id} asChild>
                <Link href={`/w/${w.id}`}>
                  <WorkspaceAvatar name={w.name} emoji={w.iconEmoji} imageUrl={w.iconUrl} size="sm" />
                  <span className="truncate">{w.name}</span>
                  {w.id === currentId && <Check className="ml-auto size-4" />}
                </Link>
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem asChild>
          <Link href="/workspaces">
            <LayoutGrid className="size-4" /> All workspaces
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/workspaces/new">
            <FolderPlus className="size-4" /> New workspace
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/join">
            <KeyRound className="size-4" /> Join with a code
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
