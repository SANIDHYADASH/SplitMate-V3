import { cn } from '@/lib/utils';
import { initials } from '@/lib/format/text';

const SIZES = {
  xs: 'size-5 text-xs rounded-[5px]',
  sm: 'size-8 text-base rounded-md',
  md: 'size-10 text-xl rounded-lg',
  lg: 'size-14 text-3xl rounded-xl',
} as const;

export function WorkspaceAvatar({
  name,
  emoji,
  imageUrl,
  size = 'md',
  className,
}: {
  name: string;
  emoji: string | null;
  imageUrl?: string | null;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex shrink-0 items-center justify-center overflow-hidden bg-primary/10 font-semibold text-primary',
        SIZES[size],
        className,
      )}
    >
      {imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- small public storage image; no optimisation needed
        <img src={imageUrl} alt="" className="size-full object-cover" />
      ) : emoji ? (
        <span className="leading-none">{emoji}</span>
      ) : (
        <span className="text-[0.6em]">{initials(name)}</span>
      )}
    </span>
  );
}
