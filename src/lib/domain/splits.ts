import { MAX_AMOUNT_MINOR } from '@/lib/domain/money';

/**
 * Split engine. All maths is integer (BigInt for products). The database runs the same algorithm in
 * `private.compute_splits` and is authoritative; this copy powers the live preview and early validation.
 *
 * Rounding: shares are floored, then the leftover minor units go one each to the largest remainders,
 * ties broken by position (list order). Equal splits therefore give the extra paise to the first people:
 * 1000.00 / 3 → 333.34, 333.33, 333.33.
 */

export const SPLIT_METHODS = ['equal', 'exact', 'percentage', 'shares', 'adjustment'] as const;
export type SplitMethod = (typeof SPLIT_METHODS)[number];

export const SPLIT_METHOD_LABELS: Record<SplitMethod, string> = {
  equal: 'Equally',
  exact: 'Exact amounts',
  percentage: 'Percentages',
  shares: 'Shares',
  adjustment: 'Adjustments',
};

export const MAX_SPLIT_PARTICIPANTS = 100;
export const FULL_PERCENT_BP = 10_000;
/** Shares are stored with 2 decimals (D6) as hundredths: 1.5 shares = 150. Max 1 000 000 shares. */
export const MAX_SHARES_HUNDREDTHS = 100_000_000;

export type SplitEntry = {
  participantId: string;
  exactMinor?: number | null;
  percentBp?: number | null;
  sharesHundredths?: number | null;
  adjustmentMinor?: number | null;
};

export type SplitShare = { participantId: string; position: number; shareMinor: number };

export type SplitError =
  | { code: 'invalid_amount' }
  | { code: 'no_participants' }
  | { code: 'too_many_participants' }
  | { code: 'duplicate_participant'; participantId: string }
  | { code: 'missing_input'; participantId: string }
  | { code: 'invalid_input'; participantId: string }
  | { code: 'exact_total_mismatch'; assignedMinor: number; remainingMinor: number }
  | { code: 'percent_total_mismatch'; totalBp: number }
  | { code: 'adjustments_exceed_amount'; adjustmentsMinor: number }
  | { code: 'negative_share'; participantId: string };

export type SplitOutcome = { ok: true; shares: SplitShare[] } | { ok: false; error: SplitError };

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);

/** Largest-remainder apportionment of `amount` by integer `weights` (Σweights > 0). */
function apportion(amount: bigint, weights: readonly bigint[]): bigint[] {
  const total = weights.reduce((a, b) => a + b, 0n);
  const floors = weights.map((w) => (amount * w) / total);
  const remainders = weights.map((w) => (amount * w) % total);
  let leftover = amount - floors.reduce((a, b) => a + b, 0n);
  const order = weights
    .map((_, i) => i)
    .sort((a, b) => {
      const ra = remainders[a] ?? 0n;
      const rb = remainders[b] ?? 0n;
      return ra === rb ? a - b : rb > ra ? 1 : -1;
    });
  for (const i of order) {
    if (leftover <= 0n) break;
    floors[i] = (floors[i] ?? 0n) + 1n;
    leftover -= 1n;
  }
  return floors;
}

export function computeSplit(
  amountMinor: number,
  method: SplitMethod,
  entries: readonly SplitEntry[],
): SplitOutcome {
  const fail = (error: SplitError): SplitOutcome => ({ ok: false, error });
  if (!isInt(amountMinor) || amountMinor < 1 || amountMinor > MAX_AMOUNT_MINOR)
    return fail({ code: 'invalid_amount' });
  if (entries.length === 0) return fail({ code: 'no_participants' });
  if (entries.length > MAX_SPLIT_PARTICIPANTS) return fail({ code: 'too_many_participants' });
  const seen = new Set<string>();
  for (const e of entries) {
    if (seen.has(e.participantId))
      return fail({ code: 'duplicate_participant', participantId: e.participantId });
    seen.add(e.participantId);
  }

  const amount = BigInt(amountMinor);
  let shares: bigint[];

  switch (method) {
    case 'equal':
      shares = apportion(
        amount,
        entries.map(() => 1n),
      );
      break;

    case 'exact': {
      for (const e of entries) {
        if (e.exactMinor === null || e.exactMinor === undefined)
          return fail({ code: 'missing_input', participantId: e.participantId });
        if (!isInt(e.exactMinor) || e.exactMinor < 0 || e.exactMinor > MAX_AMOUNT_MINOR) {
          return fail({ code: 'invalid_input', participantId: e.participantId });
        }
      }
      shares = entries.map((e) => BigInt(e.exactMinor as number));
      const assigned = shares.reduce((a, b) => a + b, 0n);
      if (assigned !== amount) {
        return fail({
          code: 'exact_total_mismatch',
          assignedMinor: Number(assigned),
          remainingMinor: Number(amount - assigned),
        });
      }
      break;
    }

    case 'percentage': {
      for (const e of entries) {
        if (e.percentBp === null || e.percentBp === undefined)
          return fail({ code: 'missing_input', participantId: e.participantId });
        if (!isInt(e.percentBp) || e.percentBp < 0 || e.percentBp > FULL_PERCENT_BP) {
          return fail({ code: 'invalid_input', participantId: e.participantId });
        }
      }
      const totalBp = entries.reduce((a, e) => a + (e.percentBp as number), 0);
      if (totalBp !== FULL_PERCENT_BP) return fail({ code: 'percent_total_mismatch', totalBp });
      shares = apportion(
        amount,
        entries.map((e) => BigInt(e.percentBp as number)),
      );
      break;
    }

    case 'shares': {
      for (const e of entries) {
        if (e.sharesHundredths === null || e.sharesHundredths === undefined) {
          return fail({ code: 'missing_input', participantId: e.participantId });
        }
        if (
          !isInt(e.sharesHundredths) ||
          e.sharesHundredths < 1 ||
          e.sharesHundredths > MAX_SHARES_HUNDREDTHS
        ) {
          return fail({ code: 'invalid_input', participantId: e.participantId });
        }
      }
      shares = apportion(
        amount,
        entries.map((e) => BigInt(e.sharesHundredths as number)),
      );
      break;
    }

    case 'adjustment': {
      for (const e of entries) {
        const adj = e.adjustmentMinor ?? 0;
        if (!isInt(adj) || Math.abs(adj) > MAX_AMOUNT_MINOR)
          return fail({ code: 'invalid_input', participantId: e.participantId });
      }
      const adjustments = entries.map((e) => BigInt(e.adjustmentMinor ?? 0));
      const totalAdj = adjustments.reduce((a, b) => a + b, 0n);
      const rest = amount - totalAdj;
      if (rest < 0n) return fail({ code: 'adjustments_exceed_amount', adjustmentsMinor: Number(totalAdj) });
      const base = apportion(
        rest,
        entries.map(() => 1n),
      );
      shares = base.map((b, i) => b + (adjustments[i] ?? 0n));
      const negative = shares.findIndex((s) => s < 0n);
      if (negative >= 0)
        return fail({ code: 'negative_share', participantId: entries[negative]?.participantId ?? '' });
      break;
    }
  }

  return {
    ok: true,
    shares: entries.map((e, i) => ({
      participantId: e.participantId,
      position: i,
      shareMinor: Number(shares[i] ?? 0n),
    })),
  };
}

export function splitErrorMessage(
  error: SplitError,
  formatMinor: (minor: number) => string,
  nameOf: (participantId: string) => string = () => 'someone',
): string {
  switch (error.code) {
    case 'invalid_amount':
      return 'Enter an amount greater than zero.';
    case 'no_participants':
      return 'Choose at least one person to split with.';
    case 'too_many_participants':
      return `An expense can be split between at most ${MAX_SPLIT_PARTICIPANTS} people.`;
    case 'duplicate_participant':
      return `${nameOf(error.participantId)} is included twice.`;
    case 'missing_input':
      return `Enter a value for ${nameOf(error.participantId)}.`;
    case 'invalid_input':
      return `The value for ${nameOf(error.participantId)} is not valid.`;
    case 'exact_total_mismatch':
      return error.remainingMinor > 0
        ? `${formatMinor(error.remainingMinor)} is still unassigned.`
        : `The amounts add up to ${formatMinor(-error.remainingMinor)} more than the total.`;
    case 'percent_total_mismatch': {
      const pct =
        `${Math.trunc(error.totalBp / 100)}.${String(error.totalBp % 100).padStart(2, '0')}`.replace(
          /\.00$/,
          '',
        );
      return `Percentages must add up to 100% (currently ${pct}%).`;
    }
    case 'adjustments_exceed_amount':
      return `Adjustments (${formatMinor(error.adjustmentsMinor)}) are larger than the amount.`;
    case 'negative_share':
      return `${nameOf(error.participantId)}'s share would be negative. Reduce the deductions.`;
  }
}
