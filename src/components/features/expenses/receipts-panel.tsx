'use client';

import { useRef, useState } from 'react';
import { FileText, Paperclip, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { recordReceipts, uploadReceiptFiles } from '@/components/features/expenses/receipt-upload';
import { useServerAction } from '@/hooks/use-server-action';
import { MAX_RECEIPTS_PER_EXPENSE, RECEIPT_MIME_TYPES } from '@/lib/images';
import { deleteReceiptAction } from '@/server/actions/expenses';

export type ReceiptView = {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  url: string | null;
  canDelete: boolean;
};

function fileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(Math.round((bytes / (1024 * 1024)) * 10) / 10).toFixed(1)} MB`;
}

export function ReceiptsPanel({
  workspaceId,
  expenseId,
  receipts,
  canUpload,
}: {
  workspaceId: string;
  expenseId: string;
  receipts: ReceiptView[];
  canUpload: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const { pending, run } = useServerAction();
  const room = MAX_RECEIPTS_PER_EXPENSE - receipts.length;

  const onFiles = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const files = Array.from(list);
    if (files.length > room) toast.error(`An expense can have at most ${MAX_RECEIPTS_PER_EXPENSE} receipts.`);
    const batch = files.slice(0, Math.max(0, room));
    if (batch.length === 0) return;
    setUploading(batch.length === 1 ? 'Uploading…' : `Uploading ${batch.length} files…`);
    const { uploaded, errors } = await uploadReceiptFiles(workspaceId, expenseId, batch);
    errors.forEach((e) => toast.error(e));
    // The action revalidates, so the updated receipt list arrives with its response.
    if (uploaded.length > 0) await run(() => recordReceipts(workspaceId, expenseId, uploaded));
    setUploading(null);
  };

  return (
    <div className="space-y-3">
      {receipts.length === 0 ? (
        <p className="text-sm text-muted-foreground">No receipts attached.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {receipts.map((r) => (
            <li key={r.id} className="flex items-center gap-3 rounded-lg border p-2">
              <a
                href={r.url ?? undefined}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-w-0 flex-1 items-center gap-3"
                aria-disabled={!r.url}
              >
                {r.url && r.mimeType.startsWith('image/') ? (
                  // Signed, short-lived URL: next/image optimisation would cache it beyond its lifetime.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={r.url} alt="" className="size-12 shrink-0 rounded object-cover" loading="lazy" />
                ) : (
                  <span className="flex size-12 shrink-0 items-center justify-center rounded bg-muted">
                    <FileText className="size-5 text-muted-foreground" />
                  </span>
                )}
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{r.fileName}</span>
                  <span className="text-xs text-muted-foreground">{fileSize(r.sizeBytes)}</span>
                </span>
              </a>
              {r.canDelete && (
                <ConfirmDialog
                  trigger={
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8"
                      aria-label={`Remove ${r.fileName}`}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  }
                  title="Remove receipt?"
                  description={`“${r.fileName}” will be deleted permanently.`}
                  confirmLabel="Remove"
                  destructive
                  pending={pending}
                  onConfirm={async () => (await run(() => deleteReceiptAction(r.id))).ok}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {canUpload && room > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={Boolean(uploading)}
            onClick={() => input.current?.click()}
          >
            <Paperclip className="size-4" /> {uploading ?? 'Attach receipt'}
          </Button>
          <span className="text-xs text-muted-foreground">
            JPG, PNG, WebP or PDF · {room} of {MAX_RECEIPTS_PER_EXPENSE} left
          </span>
          <input
            ref={input}
            type="file"
            multiple
            accept={RECEIPT_MIME_TYPES.join(',')}
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(e) => {
              void onFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </div>
      )}
    </div>
  );
}
