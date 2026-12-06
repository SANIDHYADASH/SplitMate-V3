'use client';

import { useCallback, useEffect } from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { Button } from '@/components/ui/button';
import type { ThemeChoice, ThemePreference } from '@/lib/validation/profile';
import { setThemeAction } from '@/server/actions/profile';

/** Light/dark switcher that also saves the choice to the profile, so it follows the user across devices. */
export function usePersistedTheme() {
  const { resolvedTheme, setTheme } = useTheme();
  const change = useCallback(
    (next: ThemeChoice) => {
      setTheme(next);
      void setThemeAction(next).catch(() => undefined);
    },
    [setTheme],
  );
  return { resolvedTheme: resolvedTheme === 'dark' ? 'dark' : ('light' as ThemeChoice), change };
}

/** Applies the profile's saved theme on this device ('system' = never chosen, keep the device's). */
export function ThemeSync({ theme }: { theme: ThemePreference }) {
  const { setTheme } = useTheme();
  useEffect(() => {
    if (theme !== 'system') setTheme(theme);
  }, [theme, setTheme]);
  return null;
}

/** One click switches between light and dark. */
export function ThemeToggle({ className }: { className?: string }) {
  const { resolvedTheme, change } = usePersistedTheme();
  return (
    <Button
      variant="ghost"
      size="icon"
      className={className}
      aria-label="Toggle dark mode"
      title="Toggle dark mode"
      onClick={() => change(resolvedTheme === 'dark' ? 'light' : 'dark')}
    >
      <Sun className="size-4.5 scale-100 rotate-0 transition-all dark:scale-0 dark:-rotate-90" />
      <Moon className="absolute size-4.5 scale-0 rotate-90 transition-all dark:scale-100 dark:rotate-0" />
    </Button>
  );
}
