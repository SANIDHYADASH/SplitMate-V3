import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { dbErrorMessage, GENERIC_ERROR } = await import('@/server/db-error');

describe('dbErrorMessage', () => {
  afterEach(() => vi.restoreAllMocks());

  it('passes through user-facing RPC messages (P0001)', () => {
    expect(dbErrorMessage({ code: 'P0001', message: 'Join code not found.' }, 'test')).toBe(
      'Join code not found.',
    );
  });

  it('passes through custom 42501 messages but hides raw Postgres permission errors', () => {
    expect(dbErrorMessage({ code: '42501', message: 'Only the owner can do this.' }, 'test')).toBe(
      'Only the owner can do this.',
    );
    expect(dbErrorMessage({ code: '42501', message: 'permission denied for table workspaces' }, 'test')).toBe(
      'You do not have permission to do this.',
    );
    expect(
      dbErrorMessage(
        { code: '42501', message: 'new row violates row-level security policy for table "x"' },
        'test',
      ),
    ).toBe('You do not have permission to do this.');
  });

  it('maps unique violations and applies overrides first', () => {
    expect(dbErrorMessage({ code: '23505', message: 'duplicate key value' }, 'test')).toBe(
      'That already exists.',
    );
    expect(
      dbErrorMessage({ code: '23505', message: 'duplicate key value' }, 'test', {
        '23505': 'Name is taken.',
      }),
    ).toBe('Name is taken.');
  });

  it('logs and hides anything unexpected', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(dbErrorMessage({ code: 'XX000', message: 'internal detail: table foo' }, 'ctx')).toBe(
      GENERIC_ERROR,
    );
    expect(dbErrorMessage({ message: 'fetch failed' }, 'ctx')).toBe(GENERIC_ERROR);
    expect(log).toHaveBeenCalledTimes(2);
  });
});
