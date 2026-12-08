import { describe, expect, it } from 'vitest';
import {
  computeNetBalances,
  computePairwiseDebts,
  settleableAmount,
  suggestSettlements,
  type LedgerExpense,
  type NetBalance,
  type Transfer,
} from '@/lib/domain/balances';

function apply(balances: NetBalance[], transfers: Transfer[]): Map<string, number> {
  const out = new Map(balances.map((b) => [b.participantId, b.netMinor]));
  for (const t of transfers) {
    out.set(t.fromParticipantId, (out.get(t.fromParticipantId) ?? 0) + t.amountMinor);
    out.set(t.toParticipantId, (out.get(t.toParticipantId) ?? 0) - t.amountMinor);
  }
  return out;
}

const sum = (values: Iterable<number>) => [...values].reduce((a, b) => a + b, 0);

describe('computeNetBalances', () => {
  const dinner: LedgerExpense = {
    paidBy: 'a',
    amountMinor: 3000,
    splits: [
      { participantId: 'a', shareMinor: 1000 },
      { participantId: 'b', shareMinor: 1000 },
      { participantId: 'c', shareMinor: 1000 },
    ],
  };

  it('nets paid minus owed plus settlements, summing to zero', () => {
    const net = computeNetBalances([dinner], [{ from: 'b', to: 'a', amountMinor: 400 }]);
    expect(Object.fromEntries(net)).toEqual({ a: 1600, b: -600, c: -1000 });
    expect(sum(net.values())).toBe(0);
  });

  it('ignores deleted expenses and voided settlements', () => {
    const net = computeNetBalances(
      [{ ...dinner, deleted: true }],
      [{ from: 'b', to: 'a', amountMinor: 400, voided: true }],
    );
    expect(sum(net.values())).toBe(0);
    expect([...net.values()].every((v) => v === 0)).toBe(true);
  });

  it('rejects fractional amounts', () => {
    expect(() => computeNetBalances([{ ...dinner, amountMinor: 10.5 }], [])).toThrow(RangeError);
  });

  it('income: the receiver owes each share', () => {
    const net = computeNetBalances([{ ...dinner, kind: 'income' }], []);
    expect(Object.fromEntries(net)).toEqual({ a: -2000, b: 1000, c: 1000 });
  });
});

describe('computePairwiseDebts', () => {
  it('nets debts per pair and reduces them by settlements', () => {
    const expenses: LedgerExpense[] = [
      {
        paidBy: 'a',
        amountMinor: 2000,
        splits: [
          { participantId: 'a', shareMinor: 1000 },
          { participantId: 'b', shareMinor: 1000 },
        ],
      },
      {
        paidBy: 'b',
        amountMinor: 600,
        splits: [
          { participantId: 'a', shareMinor: 300 },
          { participantId: 'b', shareMinor: 300 },
        ],
      },
    ];
    expect(computePairwiseDebts(expenses, [])).toEqual([
      { fromParticipantId: 'b', toParticipantId: 'a', amountMinor: 700 },
    ]);
    expect(computePairwiseDebts(expenses, [{ from: 'b', to: 'a', amountMinor: 700 }])).toEqual([]);
    // Over-payment flips the direction.
    expect(computePairwiseDebts(expenses, [{ from: 'b', to: 'a', amountMinor: 1000 }])).toEqual([
      { fromParticipantId: 'a', toParticipantId: 'b', amountMinor: 300 },
    ]);
    // Income received by b and shared with a: b owes a.
    expect(
      computePairwiseDebts(
        [
          {
            kind: 'income',
            paidBy: 'b',
            amountMinor: 500,
            splits: [{ participantId: 'a', shareMinor: 500 }],
          },
        ],
        [],
      ),
    ).toEqual([{ fromParticipantId: 'b', toParticipantId: 'a', amountMinor: 500 }]);
  });

  it('agrees with net balances', () => {
    const expenses: LedgerExpense[] = [
      {
        paidBy: 'a',
        amountMinor: 1000,
        splits: [
          { participantId: 'b', shareMinor: 500 },
          { participantId: 'c', shareMinor: 500 },
        ],
      },
      {
        paidBy: 'c',
        amountMinor: 900,
        splits: [
          { participantId: 'a', shareMinor: 300 },
          { participantId: 'b', shareMinor: 300 },
          { participantId: 'c', shareMinor: 300 },
        ],
      },
      {
        kind: 'income',
        paidBy: 'b',
        amountMinor: 800,
        splits: [
          { participantId: 'a', shareMinor: 400 },
          { participantId: 'c', shareMinor: 400 },
        ],
      },
    ];
    const settlements = [{ from: 'b', to: 'c', amountMinor: 100 }];
    const net = computeNetBalances(expenses, settlements);
    const fromPairs = new Map<string, number>();
    for (const d of computePairwiseDebts(expenses, settlements)) {
      fromPairs.set(d.fromParticipantId, (fromPairs.get(d.fromParticipantId) ?? 0) - d.amountMinor);
      fromPairs.set(d.toParticipantId, (fromPairs.get(d.toParticipantId) ?? 0) + d.amountMinor);
    }
    for (const [id, value] of net) expect(fromPairs.get(id) ?? 0).toBe(value);
  });
});

describe('suggestSettlements', () => {
  it('returns nothing when everyone is settled', () => {
    expect(suggestSettlements([])).toEqual([]);
    expect(suggestSettlements([{ participantId: 'a', netMinor: 0 }])).toEqual([]);
  });

  it('pays the largest creditor from the largest debtor', () => {
    expect(
      suggestSettlements([
        { participantId: 'a', netMinor: 1600 },
        { participantId: 'b', netMinor: -600 },
        { participantId: 'c', netMinor: -1000 },
      ]),
    ).toEqual([
      { fromParticipantId: 'c', toParticipantId: 'a', amountMinor: 1000 },
      { fromParticipantId: 'b', toParticipantId: 'a', amountMinor: 600 },
    ]);
  });

  it('is deterministic regardless of input order and breaks ties on id', () => {
    const balances: NetBalance[] = [
      { participantId: 'd', netMinor: 500 },
      { participantId: 'b', netMinor: -500 },
      { participantId: 'a', netMinor: -500 },
      { participantId: 'c', netMinor: 500 },
    ];
    const expected = [
      { fromParticipantId: 'a', toParticipantId: 'c', amountMinor: 500 },
      { fromParticipantId: 'b', toParticipantId: 'd', amountMinor: 500 },
    ];
    expect(suggestSettlements(balances)).toEqual(expected);
    expect(suggestSettlements([...balances].reverse())).toEqual(expected);
  });

  it('settles everyone with at most n − 1 integer transfers (randomised)', () => {
    let seed = 42;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let round = 0; round < 200; round++) {
      const n = 2 + Math.floor(rand() * 9);
      const nets = Array.from({ length: n - 1 }, () => Math.floor(rand() * 2_000_001) - 1_000_000);
      nets.push(-sum(nets));
      const balances = nets.map((netMinor, i) => ({ participantId: `p${i}`, netMinor }));
      const transfers = suggestSettlements(balances);
      expect(transfers.length).toBeLessThanOrEqual(n - 1);
      for (const t of transfers) {
        expect(Number.isSafeInteger(t.amountMinor)).toBe(true);
        expect(t.amountMinor).toBeGreaterThan(0);
      }
      for (const value of apply(balances, transfers).values()) expect(value).toBe(0);
    }
  });

  it('rejects balances that do not sum to zero or are not integers', () => {
    expect(() => suggestSettlements([{ participantId: 'a', netMinor: 1 }])).toThrow(RangeError);
    expect(() =>
      suggestSettlements([
        { participantId: 'a', netMinor: 0.5 },
        { participantId: 'b', netMinor: -0.5 },
      ]),
    ).toThrow(RangeError);
  });
});

describe('settleableAmount', () => {
  const nets = new Map([
    ['a', 1600],
    ['b', -600],
    ['c', -1000],
  ]);
  it('caps at what the payer owes and the receiver is owed', () => {
    expect(settleableAmount(nets, 'b', 'a')).toBe(600);
    expect(settleableAmount(nets, 'c', 'a')).toBe(1000);
    expect(settleableAmount(nets, 'a', 'b')).toBe(0);
    expect(settleableAmount(nets, 'b', 'c')).toBe(0);
    expect(settleableAmount(nets, 'x', 'a')).toBe(0);
  });
});
