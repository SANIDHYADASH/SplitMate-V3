import { describe, expect, it } from 'vitest';
import { timeZoneOptions } from '@/lib/format/time-zones';
import {
  NOTIFICATION_TYPE_KEYS,
  NOTIFICATION_TYPES,
  isNotificationType,
  safeNotificationLink,
} from '@/lib/notifications';
import { normalizeSearchQuery, searchResultHref } from '@/lib/search';
import {
  isAvatarPath,
  isThemeChoice,
  isThemePreference,
  isValidTimeZone,
  profileSchema,
} from '@/lib/validation/profile';

const USER = '11111111-1111-4111-8111-111111111111';
const FILE = '22222222-2222-4222-8222-222222222222';
const valid = {
  fullName: ' Asha Rao ',
  preferredCurrency: 'INR',
  timeZone: 'Asia/Kolkata',
  dateFormat: 'dd/MM/yyyy',
};

describe('profileSchema', () => {
  it('trims and accepts a complete profile', () => {
    expect(profileSchema.parse(valid)).toEqual({ ...valid, fullName: 'Asha Rao' });
  });

  it('rejects blank or over-long names', () => {
    expect(profileSchema.safeParse({ ...valid, fullName: '   ' }).success).toBe(false);
    expect(profileSchema.safeParse({ ...valid, fullName: 'x'.repeat(101) }).success).toBe(false);
  });

  it('only accepts ISO currency codes and the four date formats', () => {
    expect(profileSchema.safeParse({ ...valid, preferredCurrency: 'inr' }).success).toBe(false);
    expect(profileSchema.safeParse({ ...valid, dateFormat: 'd/M/yy' }).success).toBe(false);
  });

  it('validates time zones against the runtime', () => {
    expect(isValidTimeZone('America/New_York')).toBe(true);
    expect(isValidTimeZone('UTC')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
    expect(isValidTimeZone('')).toBe(false);
    expect(profileSchema.safeParse({ ...valid, timeZone: 'Nowhere/City' }).success).toBe(false);
  });
});

describe('themes', () => {
  it('stores light/dark/system but only lets users pick light or dark', () => {
    expect(isThemePreference('system')).toBe(true);
    expect(isThemeChoice('system')).toBe(false);
    expect(isThemeChoice('dark')).toBe(true);
    expect(isThemePreference('blue')).toBe(false);
  });
});

describe('isAvatarPath', () => {
  it('accepts only {userId}/{uuid}.webp|png', () => {
    expect(isAvatarPath(USER, `${USER}/${FILE}.webp`)).toBe(true);
    expect(isAvatarPath(USER, `${USER}/${FILE}.png`)).toBe(true);
    expect(isAvatarPath(USER, `${FILE}/${FILE}.webp`)).toBe(false);
    expect(isAvatarPath(USER, `${USER}/../${FILE}.webp`)).toBe(false);
    expect(isAvatarPath(USER, `${USER}/${FILE}.svg`)).toBe(false);
    expect(isAvatarPath(USER, `${USER}/nested/${FILE}.webp`)).toBe(false);
  });
});

describe('timeZoneOptions', () => {
  it('lists zones sorted by offset with readable labels and keeps the current value', () => {
    const options = timeZoneOptions('Legacy/Zone');
    const kolkata = options.find((o) => o.value === 'Asia/Kolkata');
    expect(kolkata?.offset).toBe('UTC+05:30');
    expect(options.some((o) => o.value === 'Asia/Calcutta')).toBe(false);
    expect(options.find((o) => o.value === 'America/New_York')?.label).toBe('America/New York');
    expect(options.some((o) => o.value === 'UTC')).toBe(true);
    expect(options.some((o) => o.value === 'Legacy/Zone')).toBe(true);
    const tokyo = options.findIndex((o) => o.value === 'Asia/Tokyo');
    expect(options.findIndex((o) => o.value === 'Asia/Kolkata')).toBeLessThan(tokyo);
  });
});

describe('search helpers', () => {
  const ws = '33333333-3333-4333-8333-333333333333';
  const id = '44444444-4444-4444-8444-444444444444';

  it('maps each result kind to the page that shows it', () => {
    expect(searchResultHref({ kind: 'workspace', id: ws, workspace_id: ws })).toBe(`/w/${ws}`);
    expect(searchResultHref({ kind: 'expense', id, workspace_id: ws })).toBe(`/w/${ws}/expenses/${id}`);
    expect(searchResultHref({ kind: 'settlement', id, workspace_id: ws })).toBe(`/w/${ws}/settlements`);
    expect(searchResultHref({ kind: 'participant', id, workspace_id: ws })).toBe(
      `/w/${ws}/expenses?person=${id}`,
    );
    expect(searchResultHref({ kind: 'category', id, workspace_id: ws })).toBe(
      `/w/${ws}/expenses?category=${id}`,
    );
    expect(searchResultHref({ kind: 'budget', id, workspace_id: ws })).toBe(`/w/${ws}/budgets/${id}`);
    expect(searchResultHref({ kind: 'budget', id, workspace_id: null })).toBe(`/budgets/${id}`);
    expect(searchResultHref({ kind: 'expense', id, workspace_id: null })).toBeNull();
    expect(searchResultHref({ kind: 'other', id, workspace_id: ws })).toBeNull();
  });

  it('normalises whitespace and caps the length', () => {
    expect(normalizeSearchQuery('  goa   trip \n')).toBe('goa trip');
    expect(normalizeSearchQuery('x'.repeat(150))).toHaveLength(100);
  });
});

describe('notifications', () => {
  it('describes every notification type', () => {
    expect(NOTIFICATION_TYPE_KEYS).toHaveLength(13);
    for (const type of NOTIFICATION_TYPE_KEYS) {
      expect(NOTIFICATION_TYPES[type].label.length).toBeGreaterThan(0);
      expect(isNotificationType(type)).toBe(true);
    }
    expect(isNotificationType('nope')).toBe(false);
  });

  it('only follows same-origin relative links', () => {
    expect(safeNotificationLink('/w/abc/expenses')).toBe('/w/abc/expenses');
    expect(safeNotificationLink('//evil.example')).toBeNull();
    expect(safeNotificationLink('/\\evil.example')).toBeNull();
    expect(safeNotificationLink('https://evil.example')).toBeNull();
    expect(safeNotificationLink(null)).toBeNull();
  });
});
