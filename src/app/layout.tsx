import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import { Providers } from '@/components/providers';
import { ServiceWorkerRegistration } from '@/components/pwa/service-worker';
import { env } from '@/lib/env';
import './globals.css';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });

const description =
  'Track shared expenses, split bills fairly, settle up and stay on budget with friends, family and teams.';

// Absolute URLs for link previews; Vercel's production domain when NEXT_PUBLIC_SITE_URL is unset.
const siteUrl =
  env.siteUrl ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : 'http://localhost:3000');

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: 'SplitMate – Shared expenses & budgets', template: '%s · SplitMate' },
  description,
  applicationName: 'SplitMate',
  appleWebApp: { capable: true, title: 'SplitMate', statusBarStyle: 'default' },
  formatDetection: { telephone: false },
  openGraph: {
    type: 'website',
    siteName: 'SplitMate',
    title: 'SplitMate – Shared expenses & budgets, finally in sync',
    description,
    url: '/',
    locale: 'en_IN',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'SplitMate – Shared expenses & budgets, finally in sync',
    description,
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f7f8fa' },
    { media: '(prefers-color-scheme: dark)', color: '#0d1017' },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <body className="min-h-dvh">
        <Providers>{children}</Providers>
        <ServiceWorkerRegistration />
      </body>
    </html>
  );
}
