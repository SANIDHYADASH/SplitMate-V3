import { describe, expect, it } from 'vitest';
import { isPublicPath, safeRedirectPath } from '@/lib/auth/routes';
import { loginSchema, registerSchema, emailSchema, passwordSchema } from '@/lib/validation/auth';
import { initials } from '@/lib/format/text';

describe('safeRedirectPath', () => {
  it('accepts same-origin relative paths', () => {
    expect(safeRedirectPath('/w/abc/expenses?page=2')).toBe('/w/abc/expenses?page=2');
  });

  it.each([
    ['https://evil.example', 'absolute URL'],
    ['//evil.example', 'protocol-relative URL'],
    ['/\\evil.example', 'backslash trick'],
    ['javascript:alert(1)', 'javascript scheme'],
    ['/ok\r\nSet-Cookie: x', 'header injection'],
    ['', 'empty'],
  ])('rejects %s (%s)', (input) => {
    expect(safeRedirectPath(input)).toBe('/dashboard');
  });

  it('uses the provided fallback', () => {
    expect(safeRedirectPath(null, '/reset-password')).toBe('/reset-password');
  });
});

describe('isPublicPath', () => {
  it.each([
    '/',
    '/login',
    '/register',
    '/forgot-password',
    '/auth/callback',
    '/auth/confirm',
    '/verify-email',
  ])('%s is public', (p) => expect(isPublicPath(p)).toBe(true));

  it.each(['/dashboard', '/workspaces', '/w/123/expenses', '/settings/profile', '/loginx', '/authx'])(
    '%s is protected',
    (p) => expect(isPublicPath(p)).toBe(false),
  );
});

describe('auth validation', () => {
  it('normalises email case and whitespace', () => {
    expect(emailSchema.parse('  Priya@Example.COM ')).toBe('priya@example.com');
  });

  it('rejects invalid emails', () => {
    expect(emailSchema.safeParse('not-an-email').success).toBe(false);
  });

  it.each(['short1A', 'alllowercase1', 'ALLUPPERCASE1', 'NoDigitsHere'])('rejects weak password %s', (pw) => {
    expect(passwordSchema.safeParse(pw).success).toBe(false);
  });

  it('accepts a strong password', () => {
    expect(passwordSchema.safeParse('Sup3rSecret').success).toBe(true);
  });

  it('requires matching confirmation on registration', () => {
    const result = registerSchema.safeParse({
      fullName: 'Rahul Verma',
      email: 'rahul@example.com',
      password: 'Sup3rSecret',
      confirmPassword: 'Different1',
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['confirmPassword']);
  });

  it('requires a password on login', () => {
    expect(loginSchema.safeParse({ email: 'a@b.co', password: '' }).success).toBe(false);
  });
});

describe('initials', () => {
  it.each([
    ['Priya Sharma', 'PS'],
    ['amit', 'A'],
    ['  Neha  Kapoor  Rao ', 'NR'],
    ['', '?'],
  ])('%s → %s', (name, expected) => expect(initials(name)).toBe(expected));
});
