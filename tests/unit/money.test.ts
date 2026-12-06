import { describe, expect, it } from 'vitest';
import {
  formatMoney,
  MAX_AMOUNT_MINOR,
  minorToDecimal,
  minorToInput,
  parseMinor,
  parseSignedMinor,
  sumMinor,
} from '@/lib/domain/money';

describe('parseMinor', () => {
  it.each([
    ['0', 0],
    ['1', 100],
    ['1.5', 150],
    ['1.05', 105],
    ['0.01', 1],
    ['.5', 50],
    ['5.', 500],
    ['1,23,456.78', 12345678],
    ['1 000', 100000],
    ['  42.10 ', 4210],
    ['007.70', 770],
    ['9999999999.99', MAX_AMOUNT_MINOR],
  ])('%s → %d', (input, expected) => {
    expect(parseMinor(input)).toBe(expected);
  });

  it.each(['', ' ', '.', '-1', '+1', '1.234', '1e3', 'abc', '1.2.3', '10000000000.00', 'NaN', '0x10'])(
    'rejects %j',
    (input) => {
      expect(parseMinor(input)).toBeNull();
    },
  );

  it('avoids float artefacts (0.1 + 0.2 style inputs stay exact)', () => {
    expect(parseMinor('0.29')).toBe(29);
    expect(parseMinor('1.15')).toBe(115);
    expect(parseMinor('4.35')).toBe(435);
    expect(parseMinor('1234567.89')).toBe(123456789);
  });

  it('honours a custom max', () => {
    expect(parseMinor('100', 10_000)).toBe(10_000);
    expect(parseMinor('100.01', 10_000)).toBeNull();
  });
});

describe('parseSignedMinor', () => {
  it('parses signs', () => {
    expect(parseSignedMinor('-12.5')).toBe(-1250);
    expect(parseSignedMinor('+3')).toBe(300);
    expect(parseSignedMinor('\u22122')).toBe(-200);
    expect(parseSignedMinor('-0')).toBe(0);
    expect(parseSignedMinor('--1')).toBeNull();
  });
});

describe('formatting', () => {
  it('converts minor units to decimal strings', () => {
    expect(minorToDecimal(0)).toBe('0.00');
    expect(minorToDecimal(5)).toBe('0.05');
    expect(minorToDecimal(-1250)).toBe('-12.50');
    expect(minorToDecimal(MAX_AMOUNT_MINOR)).toBe('9999999999.99');
    expect(() => minorToDecimal(0.5)).toThrow(RangeError);
  });

  it('produces input values', () => {
    expect(minorToInput(150000)).toBe('1500');
    expect(minorToInput(1250)).toBe('12.50');
    expect(minorToInput(null)).toBe('');
  });

  it('formats currencies per locale', () => {
    expect(formatMoney(12345678, { code: 'INR', locale: 'en-IN' })).toBe('₹1,23,456.78');
    expect(formatMoney(12345678, { code: 'USD', locale: 'en-US' })).toBe('$123,456.78');
    expect(formatMoney(MAX_AMOUNT_MINOR, { code: 'USD', locale: 'en-US' })).toBe('$9,999,999,999.99');
    expect(formatMoney(-500, { code: 'USD', locale: 'en-US' })).toBe('-$5.00');
    expect(formatMoney(500, { code: 'USD', locale: 'en-US' }, { signed: true })).toBe('+$5.00');
  });

  it('sums exactly', () => {
    expect(sumMinor([1, 2, 3])).toBe(6);
    expect(sumMinor([])).toBe(0);
    expect(() => sumMinor([Number.MAX_SAFE_INTEGER, 1])).toThrow(RangeError);
  });
});
