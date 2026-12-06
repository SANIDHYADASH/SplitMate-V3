'use client';

import { useRef, useState } from 'react';
import { Camera, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { useServerAction } from '@/hooks/use-server-action';
import { initials } from '@/lib/format/text';
import { extensionFor, prepareWorkspaceIcon } from '@/lib/images';
import { createClient } from '@/lib/supabase/client';
import { setAvatarAction } from '@/server/actions/profile';

export function AvatarUploader({
  userId,
  name,
  avatarUrl,
}: {
  userId: string;
  name: string;
  avatarUrl: string | null;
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
      const image = await prepareWorkspaceIcon(file);
      path = `${userId}/${crypto.randomUUID()}.${extensionFor(image.mimeType)}`;
      const { error } = await supabase.storage
        .from('avatars')
        .upload(path, image.blob, { contentType: image.mimeType, cacheControl: '31536000', upsert: false });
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
    const result = await run(() => setAvatarAction(path));
    if (!result.ok && path) await supabase.storage.from('avatars').remove([path]);
  };

  return (
    <div className="flex flex-wrap items-center gap-5">
      <button
        type="button"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
        className="group relative rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-offset-2"
        aria-label={avatarUrl ? 'Change profile photo' : 'Upload profile photo'}
      >
        <Avatar className="size-20 shadow-elev-2 ring-4 ring-background">
          {avatarUrl && <AvatarImage src={avatarUrl} alt="" />}
          <AvatarFallback className="bg-linear-to-br from-primary to-chart-5 text-xl font-semibold text-white">
            {initials(name)}
          </AvatarFallback>
        </Avatar>
        <span className="absolute -right-0.5 -bottom-0.5 flex size-7 items-center justify-center rounded-full border-2 border-background bg-primary text-primary-foreground shadow-elev-1 transition-transform group-hover:scale-110">
          <Camera className="size-3.5" />
        </span>
      </button>
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
          >
            <Camera className="size-4" />
            {uploading ? 'Uploading…' : avatarUrl ? 'Change photo' : 'Upload photo'}
          </Button>
          {avatarUrl && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => run(() => setAvatarAction(null))}
            >
              <Trash2 className="size-4" /> Remove
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          JPG, PNG or WebP. Cropped to a square and compressed on your device.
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
