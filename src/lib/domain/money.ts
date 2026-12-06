/**
 * Money is stored and computed as integer minor units (paise/cents; D1: always 2 decimals).
 * Amounts are JS numbers that are always safe integers (max 999 999 999 999 < 2^53);
 * products that could exceed 2^53 are computed with BigInt. Strings are parsed digit by digit –
 * never through parseFloat.
 */

export const MAX_AMOUNT_MINOR = 999_999_999_999;
export const MINOR_PER_MAJOR = 100;

const UNSIGNED_DECIMAL = /^(\d*)(?:\.(\d{0,2}))?$/;

/** Removes grouping separators and spaces users commonly type ("1,23,456.50", "1 000"). */
function clean(input: string): string {
  return input.trim().replace(/[\s,_]/g, '');
}

/**
 * Parses an unsigned decimal string with at most 2 fraction digits into minor units.
 * Returns null for anything else (signs, exponents, 3+ decimals, empty, overflow).
 */
export function parseMinor(input: string, max = MAX_AMOUNT_MINOR): number | null {
  const match = UNSIGNED_DECIMAL.exec(clean(input));
  if (!match || !/\d/.test(match[0])) return null;
  const whole = (match[1] ?? '').replace(/^0+(?=\d)/, '') || '0';
  const fraction = (match[2] ?? '').padEnd(2, '0');
  if (whole.length > 13) return null;
  const minor = Number(whole) * MINOR_PER_MAJOR + Number(fraction);
  return Number.isSafeInteger(minor) && minor <= max ? minor : null;
}

/** Like parseMinor but accepts a leading + or − (used for split adjustments). */
export function parseSignedMinor(input: string, maxAbs = MAX_AMOUNT_MINOR): number | null {
  const value = clean(input).replace(/^\u2212/, '-');
  const negative = value.startsWith('-');
  const unsigned = parseMinor(value.replace(/^[+-]/, ''), maxAbs);
  if (unsigned === null) return null;
  return negative && unsigned !== 0 ? -unsigned : unsigned;
}

/** Minor units → plain decimal string with exactly 2 decimals ("-12.50"). No grouping or symbol. */
export function minorToDecimal(minor: number): string {
  if (!Number.isSafeInteger(minor)) throw new RangeError('Amounts must be safe integers');
  const negative = minor < 0;
  const abs = Math.abs(minor);
  const whole = Math.trunc(abs / MINOR_PER_MAJOR);
  const fraction = abs % MINOR_PER_MAJOR;
  return `${negative ? '-' : ''}${whole}.${String(fraction).padStart(2, '0')}`;
}

/** Value for an amount input: "1500" for 150000, "12.5" → "12.50". Empty for null. */
export function minorToInput(minor: number | null | undefined): string {
  if (minor === null || minor === undefined) return '';
  const decimal = minorToDecimal(minor);
  return decimal.endsWith('.00') ? decimal.slice(0, -3) : decimal;
}

export type CurrencyFormat = { code: string; locale: string };

const formatters = new Map<string, Intl.NumberFormat>();

function formatter(currency: CurrencyFormat, signDisplay: 'auto' | 'exceptZero'): Intl.NumberFormat {
  const key = `${currency.locale}|${currency.code}|${signDisplay}`;
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.NumberFormat(currency.locale, {
      style: 'currency',
      currency: currency.code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
      signDisplay,
    });
    formatters.set(key, f);
  }
  return f;
}

/**
 * Locale-aware currency string ("₹1,23,456.50"). The decimal string is passed to Intl directly,
 * so no float conversion happens.
 */
export function formatMoney(
  minor: number,
  currency: CurrencyFormat,
  options: { signed?: boolean } = {},
): string {
  const decimal = minorToDecimal(minor) as `${number}`;
  return formatter(currency, options.signed ? 'exceptZero' : 'auto').format(decimal);
}

const compactFormatters = new Map<string, Intl.NumberFormat>();

/** Short currency string for chart axes and tight spaces ("₹12K", "$1.2M"). Display only. */
export function formatMoneyCompact(minor: number, currency: CurrencyFormat): string {
  const key = `${currency.locale}|${currency.code}`;
  let f = compactFormatters.get(key);
  if (!f) {
    f = new Intl.NumberFormat(currency.locale, {
      style: 'currency',
      currency: currency.code,
      notation: 'compact',
      maximumFractionDigits: 1,
    });
    compactFormatters.set(key, f);
  }
  return f.format(minorToDecimal(minor) as `${number}`);
}

/** Σ of minor amounts with an overflow guard. */
export function sumMinor(values: readonly number[]): number {
  let total = 0n;
  for (const v of values) total += BigInt(v);
  const result = Number(total);
  if (!Number.isSafeInteger(result)) throw new RangeError('Amount total is out of range');
  return result;
}
