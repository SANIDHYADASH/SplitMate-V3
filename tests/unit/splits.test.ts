import { describe, expect, it } from 'vitest';
import { MAX_AMOUNT_MINOR } from '@/lib/domain/money';
import { computeSplit, splitErrorMessage, type SplitEntry, type SplitOutcome } from '@/lib/domain/splits';

const ids = ['a', 'b', 'c', 'd', 'e'];
const people = (n: number, extra: (i: number) => Partial<SplitEntry> = () => ({})): SplitEntry[] =>
  ids.slice(0, n).map((participantId, i) => ({ participantId, ...extra(i) }));

function shares(outcome: SplitOutcome): number[] {
  if (!outcome.ok) throw new Error(`expected ok, got ${outcome.error.code}`);
  return outcome.shares.map((s) => s.shareMinor);
}

function errorCode(outcome: SplitOutcome): string {
  if (outcome.ok) throw new Error('expected an error');
  return outcome.error.code;
}

describe('equal', () => {
  it('gives leftover paise to the first people', () => {
    expect(shares(computeSplit(100000, 'equal', people(3)))).toEqual([33334, 33333, 33333]);
    expect(shares(computeSplit(100, 'equal', people(3)))).toEqual([34, 33, 33]);
    expect(shares(computeSplit(2, 'equal', people(3)))).toEqual([1, 1, 0]);
    expect(shares(computeSplit(1, 'equal', people(1)))).toEqual([1]);
  });

  it('handles the maximum amount', () => {
    const result = shares(computeSplit(MAX_AMOUNT_MINOR, 'equal', people(3)));
    expect(result).toEqual([333333333333, 333333333333, 333333333333]);
  });

  it('records positions in list order', () => {
    const outcome = computeSplit(10, 'equal', people(2));
    expect(outcome.ok && outcome.shares.map((s) => [s.participantId, s.position])).toEqual([
      ['a', 0],
      ['b', 1],
    ]);
  });
});

describe('exact', () => {
  it('accepts amounts that add up', () => {
    expect(
      shares(
        computeSplit(
          1000,
          'exact',
          people(3, (i) => ({ exactMinor: [500, 500, 0][i] })),
        ),
      ),
    ).toEqual([500, 500, 0]);
  });

  it('reports the unassigned remainder', () => {
    const outcome = computeSplit(
      1000,
      'exact',
      people(2, () => ({ exactMinor: 400 })),
    );
    expect(outcome).toEqual({
      ok: false,
      error: { code: 'exact_total_mismatch', assignedMinor: 800, remainingMinor: 200 },
    });
    const over = computeSplit(
      1000,
      'exact',
      people(2, () => ({ exactMinor: 600 })),
    );
    expect(!over.ok && over.error).toEqual({
      code: 'exact_total_mismatch',
      assignedMinor: 1200,
      remainingMinor: -200,
    });
  });

  it('rejects missing, negative and fractional amounts', () => {
    expect(errorCode(computeSplit(1000, 'exact', [{ participantId: 'a' }]))).toBe('missing_input');
    expect(errorCode(computeSplit(1000, 'exact', [{ participantId: 'a', exactMinor: -1 }]))).toBe(
      'invalid_input',
    );
    expect(errorCode(computeSplit(1000, 'exact', [{ participantId: 'a', exactMinor: 1.5 }]))).toBe(
      'invalid_input',
    );
  });
});

describe('percentage', () => {
  it('splits by basis points with largest remainders', () => {
    // 33.33% / 33.33% / 33.34% of 100.00
    expect(
      shares(
        computeSplit(
          10000,
          'percentage',
          people(3, (i) => ({ percentBp: [3333, 3333, 3334][i] })),
        ),
      ),
    ).toEqual([3333, 3333, 3334]);
    // 1.00 split 50/50 → exact
    expect(
      shares(
        computeSplit(
          100,
          'percentage',
          people(2, () => ({ percentBp: 5000 })),
        ),
      ),
    ).toEqual([50, 50]);
    // 0.01 split 50/50 → tie broken by position
    expect(
      shares(
        computeSplit(
          1,
          'percentage',
          people(2, () => ({ percentBp: 5000 })),
        ),
      ),
    ).toEqual([1, 0]);
    // 10.00 at 12.5/87.5
    expect(
      shares(
        computeSplit(
          1000,
          'percentage',
          people(2, (i) => ({ percentBp: [1250, 8750][i] })),
        ),
      ),
    ).toEqual([125, 875]);
  });

  it('allocates leftovers to the largest remainder, not the first person', () => {
    // 0.10 at 14% / 86%: 1.4 → 1, 8.6 → 8, leftover 1 goes to b (remainder .6)
    expect(
      shares(
        computeSplit(
          10,
          'percentage',
          people(2, (i) => ({ percentBp: [1400, 8600][i] })),
        ),
      ),
    ).toEqual([1, 9]);
  });

  it('never gives a 0% participant anything', () => {
    expect(
      shares(
        computeSplit(
          7,
          'percentage',
          people(3, (i) => ({ percentBp: [0, 5000, 5000][i] })),
        ),
      ),
    ).toEqual([0, 4, 3]);
  });

  it('requires 100%', () => {
    const outcome = computeSplit(
      1000,
      'percentage',
      people(2, () => ({ percentBp: 4000 })),
    );
    expect(!outcome.ok && outcome.error).toEqual({ code: 'percent_total_mismatch', totalBp: 8000 });
    expect(errorCode(computeSplit(1000, 'percentage', [{ participantId: 'a', percentBp: 10001 }]))).toBe(
      'invalid_input',
    );
  });
});

describe('shares', () => {
  it('splits by weight', () => {
    expect(
      shares(
        computeSplit(
          900,
          'shares',
          people(3, (i) => ({ sharesHundredths: [100, 200, 300][i] })),
        ),
      ),
    ).toEqual([150, 300, 450]);
    expect(
      shares(
        computeSplit(
          1000,
          'shares',
          people(3, () => ({ sharesHundredths: 100 })),
        ),
      ),
    ).toEqual([334, 333, 333]);
    // 1.5 : 1 of 5.00
    expect(
      shares(
        computeSplit(
          500,
          'shares',
          people(2, (i) => ({ sharesHundredths: [150, 100][i] })),
        ),
      ),
    ).toEqual([300, 200]);
  });

  it('handles huge weights and amounts without overflow', () => {
    const result = shares(
      computeSplit(
        MAX_AMOUNT_MINOR,
        'shares',
        people(2, (i) => ({ sharesHundredths: [100_000_000, 1][i] })),
      ),
    );
    expect(result[0]! + result[1]!).toBe(MAX_AMOUNT_MINOR);
    // b's exact share is 9999.9999…; its remainder beats a's, so it receives the leftover unit.
    expect(result[1]).toBe(10000);
  });

  it('rejects zero or missing shares', () => {
    expect(errorCode(computeSplit(100, 'shares', [{ participantId: 'a', sharesHundredths: 0 }]))).toBe(
      'invalid_input',
    );
    expect(errorCode(computeSplit(100, 'shares', [{ participantId: 'a' }]))).toBe('missing_input');
  });
});

describe('adjustment', () => {
  it('splits the rest equally, then applies adjustments', () => {
    // 100.00, a pays 20 extra: rest 80 → 40/40 → a 60, b 40
    expect(
      shares(
        computeSplit(
          10000,
          'adjustment',
          people(2, (i) => ({ adjustmentMinor: [2000, 0][i] })),
        ),
      ),
    ).toEqual([6000, 4000]);
    // negative adjustment: a gets 10 off: rest 110 → 55/55 → a 45, b 55
    expect(
      shares(
        computeSplit(
          10000,
          'adjustment',
          people(2, (i) => ({ adjustmentMinor: [-1000, null][i] })),
        ),
      ),
    ).toEqual([4500, 5500]);
    // all-zero adjustments behave like equal
    expect(shares(computeSplit(100, 'adjustment', people(3)))).toEqual([34, 33, 33]);
  });

  it('rejects adjustments larger than the amount and negative results', () => {
    expect(
      errorCode(
        computeSplit(
          100,
          'adjustment',
          people(2, () => ({ adjustmentMinor: 60 })),
        ),
      ),
    ).toBe('adjustments_exceed_amount');
    expect(
      errorCode(
        computeSplit(
          100,
          'adjustment',
          people(2, (i) => ({ adjustmentMinor: [-200, 0][i] })),
        ),
      ),
    ).toBe('negative_share');
  });
});

describe('common validation', () => {
  it('validates amount and participants', () => {
    expect(errorCode(computeSplit(0, 'equal', people(2)))).toBe('invalid_amount');
    expect(errorCode(computeSplit(-5, 'equal', people(2)))).toBe('invalid_amount');
    expect(errorCode(computeSplit(1.5, 'equal', people(2)))).toBe('invalid_amount');
    expect(errorCode(computeSplit(MAX_AMOUNT_MINOR + 1, 'equal', people(2)))).toBe('invalid_amount');
    expect(errorCode(computeSplit(100, 'equal', []))).toBe('no_participants');
    expect(errorCode(computeSplit(100, 'equal', [{ participantId: 'a' }, { participantId: 'a' }]))).toBe(
      'duplicate_participant',
    );
    const many = Array.from({ length: 101 }, (_, i) => ({ participantId: `p${i}` }));
    expect(errorCode(computeSplit(100000, 'equal', many))).toBe('too_many_participants');
  });

  it('always sums to the amount (property check)', () => {
    let seed = 42;
    const rand = (max: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % max;
    };
    for (let run = 0; run < 500; run++) {
      const n = 1 + rand(8);
      const amount = 1 + rand(10_000_000);
      const list = Array.from({ length: n }, (_, i) => ({
        participantId: `p${i}`,
        sharesHundredths: 1 + rand(1000),
      }));
      expect(shares(computeSplit(amount, 'shares', list)).reduce((a, b) => a + b, 0)).toBe(amount);
      expect(shares(computeSplit(amount, 'equal', list)).reduce((a, b) => a + b, 0)).toBe(amount);
    }
  });

  it('describes errors', () => {
    const fmt = (m: number) => `₹${m / 100}`;
    const outcome = computeSplit(
      1000,
      'percentage',
      people(2, () => ({ percentBp: 4500 })),
    );
    expect(!outcome.ok && splitErrorMessage(outcome.error, fmt)).toBe(
      'Percentages must add up to 100% (currently 90%).',
    );
    const exact = computeSplit(
      1000,
      'exact',
      people(2, () => ({ exactMinor: 400 })),
    );
    expect(!exact.ok && splitErrorMessage(exact.error, fmt)).toBe('₹2 is still unassigned.');
  });
});
