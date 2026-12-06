'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { Download, Share, X } from 'lucide-react';
import { LogoMark } from '@/components/brand/logo';
import { Button } from '@/components/ui/button';

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

const DISMISSED_KEY = 'splitmate:install-dismissed';
const SNOOZE_MS = 30 * 24 * 60 * 60 * 1000;
const noopSubscribe = () => () => {};

function recentlyDismissed(): boolean {
  try {
    const at = Number(window.localStorage.getItem(DISMISSED_KEY));
    return Number.isFinite(at) && Date.now() - at < SNOOZE_MS;
  } catch {
    return false;
  }
}

function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** iOS Safari has no install event; it needs "Share → Add to Home Screen". */
function needsIosHint(): boolean {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
  return ios && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua) && !isStandalone();
}

/** Small "Install SplitMate" card; snoozed for 30 days when dismissed. */
export function InstallPrompt() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [closed, setClosed] = useState(false);
  const snoozed = useSyncExternalStore(noopSubscribe, recentlyDismissed, () => true);
  const iosHint = useSyncExternalStore(noopSubscribe, needsIosHint, () => false);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setDeferred(null);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (closed || snoozed || (!deferred && !iosHint)) return null;

  const dismiss = () => {
    try {
      window.localStorage.setItem(DISMISSED_KEY, String(Date.now()));
    } catch {
      // Storage can be blocked; closing for this visit is enough.
    }
    setClosed(true);
  };

  const install = async () => {
    if (!deferred) return;
    await deferred.prompt();
    const { outcome } = await deferred.userChoice;
    setDeferred(null);
    if (outcome === 'dismissed') dismiss();
    else setClosed(true);
  };

  return (
    <div
      role="dialog"
      aria-labelledby="install-title"
      className="fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-sm rounded-2xl border bg-popover p-4 shadow-elev-3 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4 sm:right-6 sm:left-auto lg:bottom-6"
    >
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss"
        className="absolute top-2.5 right-2.5 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <X className="size-4" />
      </button>
      <div className="flex gap-3 pr-6">
        <LogoMark className="size-11" />
        <div className="space-y-1">
          <p id="install-title" className="text-sm font-semibold">
            Install SplitMate
          </p>
          {deferred ? (
            <p className="text-xs text-muted-foreground">Add it to your home screen for one-tap access.</p>
          ) : (
            <p className="text-xs text-muted-foreground">
              Tap <Share className="inline size-3.5 align-text-bottom" aria-label="Share" /> then{' '}
              <span className="font-medium text-foreground">Add to Home Screen</span>.
            </p>
          )}
        </div>
      </div>
      {deferred && (
        <div className="mt-3 flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={dismiss}>
            Not now
          </Button>
          <Button size="sm" onClick={() => void install()}>
            <Download className="size-4" /> Install
          </Button>
        </div>
      )}
    </div>
  );
}
