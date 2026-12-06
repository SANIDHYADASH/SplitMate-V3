'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bell, UserRound } from 'lucide-react';
import { cn } from '@/lib/utils';

const ITEMS = [
  { href: '/settings/profile', label: 'Profile', icon: UserRound },
  { href: '/settings/notifications', label: 'Notifications', icon: Bell },
];

export function SettingsNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Settings" className="scrollbar-none -mx-1 flex gap-1 overflow-x-auto border-b px-1">
      {ITEMS.map(({ href, label, icon: Icon }) => {
        const active = pathname === href;
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'relative flex h-10 shrink-0 items-center gap-2 px-3 text-sm font-medium transition-colors',
              active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Icon className="size-4" />
            {label}
            {active && (
              <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-linear-to-r from-primary to-chart-5" />
            )}
          </Link>
        );
      })}
    </nav>
  );
}
