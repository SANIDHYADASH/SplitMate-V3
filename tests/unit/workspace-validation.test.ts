import { describe, expect, it } from 'vitest';
import {
  categorySchema,
  guestSchema,
  inviteSchema,
  joinCodeSchema,
  normalizeJoinCode,
  paymentMethodSchema,
  workspaceSchema,
} from '@/lib/validation/workspaces';

describe('normalizeJoinCode / joinCodeSchema', () => {
  it('uppercases, strips separators and truncates to 4 characters', () => {
    expect(normalizeJoinCode(' ab-cd ')).toBe('ABCD');
    expect(normalizeJoinCode('k7m2xyz')).toBe('K7M2');
  });

  it('accepts codes from the unambiguous alphabet', () => {
    expect(joinCodeSchema.parse('k7m2')).toBe('K7M2');
    expect(joinCodeSchema.parse('Z9-AB')).toBe('Z9AB');
  });

  it.each(['ABC', 'ABCI', 'ABCO', 'ABC0', 'ABC1', '', '!!!!'])('rejects %j', (code) => {
    expect(joinCodeSchema.safeParse(code).success).toBe(false);
  });
});

describe('workspaceSchema', () => {
  it('trims and normalises optional fields to null', () => {
    expect(
      workspaceSchema.parse({
        name: '  Goa Trip ',
        description: '   ',
        defaultCurrency: 'INR',
        iconEmoji: '',
      }),
    ).toEqual({ name: 'Goa Trip', description: null, defaultCurrency: 'INR', iconEmoji: null });
  });

  it('re-validates its own output unchanged (client transform → server parse)', () => {
    const once = workspaceSchema.parse({
      name: 'Home',
      description: 'Rent',
      defaultCurrency: 'USD',
      iconEmoji: '🏠',
    });
    expect(workspaceSchema.parse(once)).toEqual(once);
    const nulls = workspaceSchema.parse({ name: 'Home', defaultCurrency: 'INR' });
    expect(workspaceSchema.parse(nulls)).toEqual(nulls);
  });

  it('rejects bad names, currencies and non-emoji icons', () => {
    expect(workspaceSchema.safeParse({ name: ' ', defaultCurrency: 'INR' }).success).toBe(false);
    expect(workspaceSchema.safeParse({ name: 'x'.repeat(81), defaultCurrency: 'INR' }).success).toBe(false);
    expect(workspaceSchema.safeParse({ name: 'A', defaultCurrency: 'inr' }).success).toBe(false);
    expect(workspaceSchema.safeParse({ name: 'A', defaultCurrency: 'INR', iconEmoji: 'ab' }).success).toBe(
      false,
    );
  });
});

describe('guestSchema', () => {
  it('accepts a name only and normalises blanks to null', () => {
    expect(guestSchema.parse({ displayName: ' Ravi ', email: '', phone: '' })).toEqual({
      displayName: 'Ravi',
      email: null,
      phone: null,
    });
  });

  it('re-validates its own output', () => {
    const once = guestSchema.parse({
      displayName: 'Ravi',
      email: 'Ravi@Example.com',
      phone: '+91 98765 43210',
    });
    expect(guestSchema.parse(once)).toEqual(once);
  });

  it('rejects invalid email and phone', () => {
    expect(guestSchema.safeParse({ displayName: 'R', email: 'nope' }).success).toBe(false);
    expect(guestSchema.safeParse({ displayName: 'R', phone: 'call me' }).success).toBe(false);
    expect(guestSchema.safeParse({ displayName: 'R', phone: '12' }).success).toBe(false);
  });
});

describe('inviteSchema', () => {
  it('only allows member or admin invitations', () => {
    expect(inviteSchema.safeParse({ email: 'a@example.com', role: 'admin' }).success).toBe(true);
    expect(inviteSchema.safeParse({ email: 'a@example.com', role: 'owner' }).success).toBe(false);
  });
});

describe('categorySchema / paymentMethodSchema', () => {
  it('accepts known icons and hex colours', () => {
    expect(categorySchema.parse({ name: ' Food ', icon: 'utensils', color: '#22c55e' })).toEqual({
      name: 'Food',
      icon: 'utensils',
      color: '#22c55e',
    });
    expect(paymentMethodSchema.parse({ name: 'Card', icon: 'credit-card' })).toEqual({
      name: 'Card',
      icon: 'credit-card',
    });
  });

  it('rejects unknown icons and invalid colours', () => {
    expect(categorySchema.safeParse({ name: 'Food', icon: 'skull', color: '#22c55e' }).success).toBe(false);
    expect(categorySchema.safeParse({ name: 'Food', icon: 'utensils', color: 'green' }).success).toBe(false);
    expect(paymentMethodSchema.safeParse({ name: 'Card', icon: 'utensils' }).success).toBe(false);
  });
});
