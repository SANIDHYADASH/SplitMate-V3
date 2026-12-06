import { useId } from 'react';
import Link from 'next/link';
import { COIN_HALVES } from '@/lib/brand';
import { cn } from '@/lib/utils';

/** A coin split on the diagonal, halves drawn apart – sharing, settled. */
export function LogoMark({ className }: { className?: string }) {
  const id = useId();
  const g = COIN_HALVES.gap;
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn('size-8 shrink-0', className)}>
      <defs>
        <linearGradient id={`${id}-tile`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--primary)' }} />
          <stop offset="1" style={{ stopColor: 'var(--chart-5)' }} />
        </linearGradient>
        <linearGradient id={`${id}-shine`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.28" />
          <stop offset="0.55" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill={`url(#${id}-tile)`} />
      <rect width="32" height="32" rx="9" fill={`url(#${id}-shine)`} />
      <path d={COIN_HALVES.upper} transform={`translate(-${g} -${g})`} fill="#fff" />
      <path d={COIN_HALVES.lower} transform={`translate(${g} ${g})`} fill="#fff" fillOpacity="0.7" />
    </svg>
  );
}

export function Logo({ href = '/', className }: { href?: string; className?: string }) {
  return (
    <Link
      href={href}
      aria-label="SplitMate home"
      className={cn('flex items-center gap-2.5 font-semibold tracking-tight', className)}
    >
      <LogoMark />
      <span className="text-lg">
        Split<span className="text-brand">Mate</span>
      </span>
    </Link>
  );
}
