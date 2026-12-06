import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/proxy', () => ({ updateSession: vi.fn() }));

async function loadConfig(nodeEnv: string) {
  vi.resetModules();
  vi.stubEnv('NODE_ENV', nodeEnv);
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://project.supabase.co');
  const { default: config } = await import('../../next.config');
  const rules = await config.headers!();
  const headersFor = (source: string) =>
    Object.fromEntries((rules.find((r) => r.source === source)?.headers ?? []).map((h) => [h.key, h.value]));
  return { config, headersFor };
}

afterEach(() => vi.unstubAllEnvs());

describe('security headers', () => {
  it('sets the hardening headers on every route', async () => {
    const { config, headersFor } = await loadConfig('production');
    const h = headersFor('/:path*');
    expect(config.poweredByHeader).toBe(false);
    expect(h['X-Frame-Options']).toBe('DENY');
    expect(h['X-Content-Type-Options']).toBe('nosniff');
    expect(h['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(h['Strict-Transport-Security']).toMatch(/max-age=\d{8}; includeSubDomains/);
    expect(h['Permissions-Policy']).toContain('geolocation=()');
  });

  it('builds a CSP that only allows this origin and the Supabase project', async () => {
    const { headersFor } = await loadConfig('production');
    const csp = headersFor('/:path*')['Content-Security-Policy']!;
    const directives = Object.fromEntries(
      csp.split('; ').map((d) => {
        const [name, ...values] = d.split(' ');
        return [name, values];
      }),
    );
    expect(directives['default-src']).toEqual(["'self'"]);
    expect(directives['script-src']).not.toContain("'unsafe-eval'");
    expect(directives['connect-src']).toEqual([
      "'self'",
      'https://project.supabase.co',
      'wss://project.supabase.co',
    ]);
    expect(directives['frame-ancestors']).toEqual(["'none'"]);
    expect(directives['object-src']).toEqual(["'none'"]);
    expect(directives['form-action']).toEqual(["'self'"]);
    expect(directives['worker-src']).toEqual(["'self'"]);
  });

  it('only allows eval in development (needed by React dev tooling)', async () => {
    const { headersFor } = await loadConfig('development');
    expect(headersFor('/:path*')['Content-Security-Policy']).toContain("'unsafe-eval'");
  });

  it('never caches the service worker', async () => {
    const { headersFor } = await loadConfig('production');
    expect(headersFor('/sw.js')['Cache-Control']).toBe('no-cache, no-store, must-revalidate');
  });
});

describe('proxy matcher', () => {
  async function matcher() {
    const { config } = await import('@/proxy');
    return new RegExp(`^${config.matcher[0]}$`);
  }

  it.each(['/', '/dashboard', '/login', '/join/ABCD', '/w/123/expenses', '/api/reports/export'])(
    'refreshes the session on %s',
    async (path) => {
      expect((await matcher()).test(path)).toBe(true);
    },
  );

  it.each([
    '/_next/static/chunks/app.js',
    '/manifest.webmanifest',
    '/sw.js',
    '/icons/icon-192.png',
    '/opengraph-image',
    '/apple-icon',
    '/icon.svg',
    '/logo.png',
  ])('skips static and preview asset %s', async (path) => {
    expect((await matcher()).test(path)).toBe(false);
  });
});
