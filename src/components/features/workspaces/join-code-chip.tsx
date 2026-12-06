'use client';

import { useState } from 'react';
import { Check, KeyRound } from 'lucide-react';
import { toast } from 'sonner';

/** Workspace header chip: the join code, copied on click. */
export function JoinCodeChip({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      title="Copy join code"
      aria-label={`Join code ${code.split('').join(' ')}. Copy`}
      className="inline-flex h-6 items-center gap-1.5 rounded-md border bg-card px-2 font-mono text-xs font-semibold tracking-[0.2em] text-foreground transition-colors outline-none hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(code);
          setCopied(true);
          toast.success('Join code copied');
          setTimeout(() => setCopied(false), 1500);
        } catch {
          toast.error('Could not copy. Select the code and copy it manually.');
        }
      }}
    >
      {copied ? (
        <Check className="size-3.5 text-success" aria-hidden />
      ) : (
        <KeyRound className="size-3.5 text-muted-foreground" aria-hidden />
      )}
      {code}
    </button>
  );
}
