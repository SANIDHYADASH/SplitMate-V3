/**
 * Balance maths shared by the settlements UI and tests. All amounts are integer minor units.
 *
 *   net = paid − owed − income received + income share + sent − received   (net > 0: the group owes this person)
 *
 * The database (`workspace_balances`, `pairwise_balances`) is the source of truth; these helpers
 * turn its output into settle-up suggestions and mirror the formulas for parity tests.
 */

export type NetBalance = { participantId: string; netMinor: number };
export type Transfer = { fromParticipantId: string; toParticipantId: string; amountMinor: number };

export type LedgerExpense = {
  /** Income runs the other way: `paidBy` received the money and owes each split participant. */
  kind?: 'expense' | 'income';
  paidBy: string;
  amountMinor: number;
  deleted?: boolean;
  splits: Array<{ participantId: string; shareMinor: number }>;
};
export type LedgerSettlement = { from: string; to: string; amountMinor: number; voided?: boolean };

function assertMinor(value: number, label: string): void {
  if (!Number.isSafeInteger(value)) throw new RangeError(`${label} must be an integer amount of minor units`);
}

/** Net balance per participant, mirroring `workspace_balances`. Σ net = 0 when every expense's splits sum to its amount. */
export function computeNetBalances(
  expenses: LedgerExpense[],
  settlements: LedgerSettlement[],
): Map<string, number> {
  const net = new Map<string, number>();
  const add = (id: string, delta: number) => net.set(id, (net.get(id) ?? 0) + delta);
  for (const e of expenses) {
    if (e.deleted) continue;
    assertMinor(e.amountMinor, 'Expense amount');
    const sign = e.kind === 'income' ? -1 : 1;
    add(e.paidBy, sign * e.amountMinor);
    for (const s of e.splits) {
      assertMinor(s.shareMinor, 'Share');
      add(s.participantId, -sign * s.shareMinor);
    }
  }
  for (const s of settlements) {
    if (s.voided) continue;
    assertMinor(s.amountMinor, 'Settlement amount');
    add(s.from, s.amountMinor);
    add(s.to, -s.amountMinor);
  }
  return net;
}

/** Who owes whom, netted per pair – mirrors `pairwise_balances`. */
export function computePairwiseDebts(expenses: LedgerExpense[], settlements: LedgerSettlement[]): Transfer[] {
  // key "a|b" with a < b → positive: a owes b.
  const pairs = new Map<string, number>();
  const owe = (debtor: string, creditor: string, amount: number) => {
    if (debtor === creditor || amount === 0) return;
    const [a, b] = debtor < creditor ? [debtor, creditor] : [creditor, debtor];
    const key = `${a}|${b}`;
    pairs.set(key, (pairs.get(key) ?? 0) + (debtor === a ? amount : -amount));
  };
  for (const e of expenses) {
    if (e.deleted) continue;
    for (const s of e.splits) {
      if (s.shareMinor <= 0) continue;
      if (e.kind === 'income') owe(e.paidBy, s.participantId, s.shareMinor);
      else owe(s.participantId, e.paidBy, s.shareMinor);
    }
  }
  for (const s of settlements) if (!s.voided) owe(s.to, s.from, s.amountMinor);

  const out: Transfer[] = [];
  for (const [key, value] of pairs) {
    if (value === 0) continue;
    const [a, b] = key.split('|') as [string, string];
    out.push(
      value > 0
        ? { fromParticipantId: a, toParticipantId: b, amountMinor: value }
        : { fromParticipantId: b, toParticipantId: a, amountMinor: -value },
    );
  }
  return out.sort(
    (x, y) =>
      y.amountMinor - x.amountMinor ||
      x.fromParticipantId.localeCompare(y.fromParticipantId) ||
      x.toParticipantId.localeCompare(y.toParticipantId),
  );
}

/**
 * Simplified settle-up plan: repeatedly pays the largest creditor from the largest debtor.
 * Deterministic (ties break on participant id), integer-only, and produces at most n − 1 transfers.
 * Applying every transfer brings all balances to zero. Throws when the balances do not sum to zero.
 */
export function suggestSettlements(balances: NetBalance[]): Transfer[] {
  let total = 0;
  for (const b of balances) {
    assertMinor(b.netMinor, 'Balance');
    total += b.netMinor;
  }
  if (total !== 0) throw new RangeError('Balances must sum to zero');

  const byLargest = (a: { id: string; left: number }, b: { id: string; left: number }) =>
    b.left - a.left || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const creditors = balances
    .filter((b) => b.netMinor > 0)
    .map((b) => ({ id: b.participantId, left: b.netMinor }));
  const debtors = balances
    .filter((b) => b.netMinor < 0)
    .map((b) => ({ id: b.participantId, left: -b.netMinor }));

  const transfers: Transfer[] = [];
  while (creditors.length > 0 && debtors.length > 0) {
    creditors.sort(byLargest);
    debtors.sort(byLargest);
    const creditor = creditors[0]!;
    const debtor = debtors[0]!;
    const amount = Math.min(creditor.left, debtor.left);
    transfers.push({ fromParticipantId: debtor.id, toParticipantId: creditor.id, amountMinor: amount });
    creditor.left -= amount;
    debtor.left -= amount;
    if (creditor.left === 0) creditors.shift();
    if (debtor.left === 0) debtors.shift();
  }
  return transfers;
}

/**
 * The largest payment from `from` to `to` that does not overshoot: what `from` owes overall, capped by
 * what `to` is owed overall. Paying more flips someone's balance, so the UI asks for confirmation.
 */
export function settleableAmount(nets: Map<string, number>, from: string, to: string): number {
  const owes = Math.max(0, -(nets.get(from) ?? 0));
  const owed = Math.max(0, nets.get(to) ?? 0);
  return Math.min(owes, owed);
}
