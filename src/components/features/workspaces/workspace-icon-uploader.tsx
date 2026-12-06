'use client';

import { useRef, useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { WorkspaceAvatar } from '@/components/shared/workspace-avatar';
import { useServerAction } from '@/hooks/use-server-action';
import { extensionFor, prepareWorkspaceIcon } from '@/lib/images';
import { createClient } from '@/lib/supabase/client';
import { setWorkspaceIconAction } from '@/server/actions/workspaces';

export function WorkspaceIconUploader({
  workspaceId,
  name,
  emoji,
  imageUrl,
}: {
  workspaceId: string;
  name: string;
  emoji: string | null;
  imageUrl: string | null;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const { pending, run } = useServerAction();
  const busy = uploading || pending;

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    const supabase = createClient();
    let path: string | null = null;
    try {
      const icon = await prepareWorkspaceIcon(file);
      path = `${workspaceId}/${crypto.randomUUID()}.${extensionFor(icon.mimeType)}`;
      const { error } = await supabase.storage
        .from('workspace-icons')
        .upload(path, icon.blob, { contentType: icon.mimeType, cacheControl: '31536000', upsert: false });
      if (error) {
        path = null;
        throw new Error('Upload failed. Check your connection and try again.');
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Upload failed.');
      setUploading(false);
      return;
    }
    setUploading(false);
    const result = await run(() => setWorkspaceIconAction(workspaceId, path));
    if (!result.ok && path) await supabase.storage.from('workspace-icons').remove([path]);
  };

  return (
    <div className="flex flex-wrap items-center gap-4">
      <WorkspaceAvatar name={name} emoji={emoji} imageUrl={imageUrl} size="lg" />
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
          >
            <ImagePlus className="size-4" />{' '}
            {uploading ? 'Uploading…' : imageUrl ? 'Change image' : 'Upload image'}
          </Button>
          {imageUrl && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => run(() => setWorkspaceIconAction(workspaceId, null))}
            >
              <Trash2 className="size-4" /> Remove image
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          JPG, PNG or WebP. Cropped to a square and compressed on your device. An image replaces the emoji.
        </p>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          void onFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </div>
  );
}
