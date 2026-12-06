import Link from 'next/link';
import { Archive, Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { WorkspaceAvatar } from '@/components/shared/workspace-avatar';
import { ROLE_LABELS } from '@/lib/permissions';
import type { WorkspaceSummary } from '@/server/queries/workspaces';

export function WorkspaceCard({ workspace: w }: { workspace: WorkspaceSummary }) {
  return (
    <Link
      href={`/w/${w.id}`}
      className="group flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-elev-1 transition-[border-color,box-shadow,transform] hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-elev-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:p-5"
    >
      <div className="flex items-start gap-3">
        <WorkspaceAvatar name={w.name} emoji={w.iconEmoji} imageUrl={w.iconUrl} />
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="truncate font-semibold tracking-tight group-hover:text-primary">{w.name}</p>
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <Users className="size-3.5" /> {w.memberCount} {w.memberCount === 1 ? 'member' : 'members'} ·{' '}
            <span className="tabular">{w.defaultCurrency}</span>
          </p>
        </div>
        <Badge variant={w.role === 'member' ? 'outline' : 'soft'}>{ROLE_LABELS[w.role]}</Badge>
      </div>
      {w.description && <p className="line-clamp-2 text-sm text-muted-foreground">{w.description}</p>}
      {w.archivedAt && (
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <Archive className="size-3.5" /> Archived · read-only
        </p>
      )}
    </Link>
  );
}
