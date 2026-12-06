'use client';

import { useEffect } from 'react';

/** Registers /sw.js in production builds (dev keeps HMR free of cached assets). */
export function ServiceWorkerRegistration() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((error: unknown) => {
      console.warn('[pwa] service worker registration failed', error);
    });
  }, []);
  return null;
}
