import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { computeNetBalances, computePairwiseDebts, type LedgerExpense } from '@/lib/domain/balances';
import {
  addMember,
  categoryOf,
  createTestDb,
  createUser,
  createWorkspace,
  participantOf,
  rows,
} from './harness';

const USER_ERROR = { code: 'P0001' };

let db: PGlite;
const u = { owner: '', admin: '', member: '' };
const p = { owner: '', admin: '', member: '' };
let ws = '';
let food = '';

type Entry = {
  kind?: string;
  title?: string;
  amount_minor: number;
  category_id?: string | null;
  expense_date?: string;
  paid_by_participant_id: string;
  splits: string[];
};

async function add(userId: string, e: Entry): Promise<string> {
  const [row] = await rows<{ id: string }>(db, userId, `select public.create_expense($1, $2::jsonb) as id`, [
    ws,
    JSON.stringify({
      title: 'Entry',
      expense_date: '2026-12-01',
      split_method: 'equal',
      ...e,
      splits: e.splits.map((participant_id) => ({ participant_id })),
    }),
  ]);
  return row!.id;
}

async function ledger(): Promise<LedgerExpense[]> {
  const expenses = await db.query<{
    id: string;
    kind: 'expense' | 'income';
    paid_by: string;
    amount: string;
  }>(
    `select id, kind, paid_by_participant_id as paid_by, amount_minor::text as amount
       from public.expenses where workspace_id = $1 and deleted_at is null`,
    [ws],
  );
  const splits = await db.query<{ expense_id: string; participant_id: string; share: string }>(
    `select expense_id, participant_id, share_minor::text as share from public.expense_splits where workspace_id = $1`,
    [ws],
  );
  return expenses.rows.map((e) => ({
    kind: e.kind,
    paidBy: e.paid_by,
    amountMinor: Number(e.amount),
    splits: splits.rows
      .filter((s) => s.expense_id === e.id)
      .map((s) => ({ participantId: s.participant_id, shareMinor: Number(s.share) })),
  }));
}

async function balances() {
  const result = await rows<{
    participant_id: string;
    paid_minor: string;
    owed_minor: string;
    income_received_minor: string;
    income_share_minor: string;
    net_minor: string;
  }>(db, u.member, `select * from public.workspace_balances($1)`, [ws]);
  return new Map(
    result.map((r) => [
      r.participant_id,
      {
        paid: Number(r.paid_minor),
        owed: Number(r.owed_minor),
        incomeReceived: Number(r.income_received_minor),
        incomeShare: Number(r.income_share_minor),
        net: Number(r.net_minor),
      },
    ]),
  );
}

async function expectParity() {
  const entries = await ledger();
  const sql = await balances();
  const ts = computeNetBalances(entries, []);
  for (const [id, b] of sql) expect(b.net, id).toBe(ts.get(id) ?? 0);

  const pairs = await rows<{ debtor_id: string; creditor_id: string; amount_minor: string }>(
    db,
    u.member,
    `select * from public.pairwise_balances($1)`,
    [ws],
  );
  const key = (from: string, to: string, amount: number) => `${from}>${to}:${amount}`;
  expect(pairs.map((r) => key(r.debtor_id, r.creditor_id, Number(r.amount_minor))).sort()).toEqual(
    computePairwiseDebts(entries, [])
      .map((d) => key(d.fromParticipantId, d.toParticipantId, d.amountMinor))
      .sort(),
  );
}

beforeAll(async () => {
  db = await createTestDb();
  u.owner = await createUser(db, 'Olivia Owner', 'olivia@example.com');
  u.admin = await createUser(db, 'Arjun Admin', 'arjun@example.com');
  u.member = await createUser(db, 'Meera Member', 'meera@example.com');
  ws = await createWorkspace(db, u.owner, 'Flat 4B');
  await addMember(db, ws, u.admin, 'admin');
  await addMember(db, ws, u.member);
  p.owner = await participantOf(db, ws, u.owner);
  p.admin = await participantOf(db, ws, u.admin);
  p.member = await participantOf(db, ws, u.member);
  food = await categoryOf(db, ws, 'Food & Dining');
}, 120_000);

afterAll(async () => {
  await db?.close();
});

describe('income entries', () => {
  it('validates kind, category and receiver', async () => {
    const base = { amount_minor: 900, paid_by_participant_id: p.member, splits: [p.member, p.owner] };
    await expect(add(u.member, { ...base, kind: 'transfer', category_id: food })).rejects.toMatchObject({
      ...USER_ERROR,
      message: 'Choose expense or income.',
    });
    await expect(add(u.member, { ...base, category_id: null })).rejects.toMatchObject({
      ...USER_ERROR,
      message: 'Choose a category.',
    });
    await expect(
      add(u.member, { ...base, kind: 'income', paid_by_participant_id: '' }),
    ).rejects.toMatchObject({ ...USER_ERROR, message: 'Choose who received the money.' });

    const id = await add(u.member, { ...base, kind: 'income' });
    const saved = await db.query<{ kind: string; category_id: string | null }>(
      `select kind, category_id from public.expenses where id = $1`,
      [id],
    );
    expect(saved.rows[0]).toEqual({ kind: 'income', category_id: null });
    await db.query(`delete from public.expenses where id = $1`, [id]);
  });

  it('keeps the category required for expenses at the table level', async () => {
    const id = await add(u.owner, {
      amount_minor: 100,
      category_id: food,
      paid_by_participant_id: p.owner,
      splits: [p.owner],
    });
    await expect(
      db.query(`update public.expenses set category_id = null where id = $1`, [id]),
    ).rejects.toMatchObject({
      code: '23514',
    });
    await db.query(`delete from public.expenses where id = $1`, [id]);
  });

  it('makes the receiver owe each member their share', async () => {
    await add(u.owner, {
      kind: 'income',
      title: 'Deposit refund',
      amount_minor: 3000,
      paid_by_participant_id: p.member,
      splits: [p.owner, p.admin, p.member],
    });

    const b = await balances();
    expect(b.get(p.member)).toEqual({
      paid: 0,
      owed: 0,
      incomeReceived: 3000,
      incomeShare: 1000,
      net: -2000,
    });
    expect(b.get(p.owner)).toEqual({ paid: 0, owed: 0, incomeReceived: 0, incomeShare: 1000, net: 1000 });
    await expectParity();

    const pairs = await rows<{ debtor_id: string; creditor_id: string; amount_minor: string }>(
      db,
      u.member,
      `select * from public.pairwise_balances($1)`,
      [ws],
    );
    expect(pairs.map((r) => [r.debtor_id, r.creditor_id, Number(r.amount_minor)]).sort()).toEqual(
      [
        [p.member, p.owner, 1000],
        [p.member, p.admin, 1000],
      ].sort(),
    );

    const [mine] = await rows<{ net_minor: string }>(
      db,
      u.member,
      `select net_minor::text from public.my_workspace_balances() where workspace_id = $1`,
      [ws],
    );
    expect(Number(mine!.net_minor)).toBe(-2000);
  });

  it('nets income against expenses', async () => {
    await add(u.member, {
      title: 'Groceries',
      amount_minor: 1200,
      category_id: food,
      paid_by_participant_id: p.member,
      splits: [p.owner, p.admin, p.member],
    });
    const b = await balances();
    expect(b.get(p.member)!.net).toBe(-2000 + 800);
    expect([...b.values()].reduce((sum, x) => sum + x.net, 0)).toBe(0);
    await expectParity();
  });

  it('tells the receiver when someone else records it', async () => {
    const count = async () =>
      (
        await db.query(
          `select 1 from public.notifications where user_id = $1 and type = 'expense_on_behalf'`,
          [u.admin],
        )
      ).rows.length;
    const before = await count();
    await add(u.owner, {
      kind: 'income',
      title: 'Cashback',
      amount_minor: 500,
      paid_by_participant_id: p.admin,
      splits: [p.owner, p.admin],
    });
    expect(await count()).toBe(before + 1);
    const latest = await db.query<{ title: string }>(
      `select title from public.notifications where user_id = $1 and type = 'expense_on_behalf'
        order by created_at desc, id desc limit 1`,
      [u.admin],
    );
    expect(latest.rows[0]!.title).toBe('Olivia Owner recorded income received by you');
  });

  it('is left out of budgets and reports', async () => {
    const [budget] = await rows<{ id: string }>(db, u.owner, `select public.create_budget($1::jsonb) as id`, [
      JSON.stringify({
        scope: 'workspace',
        workspace_id: ws,
        name: 'Food',
        amount_minor: 100000,
        period: 'monthly',
        start_date: '2026-01-01',
        is_recurring: true,
        category_ids: [food],
      }),
    ]);
    const spent = async () => {
      const [row] = await rows<{ spent_minor: string }>(
        db,
        u.owner,
        `select spent_minor::text from public.list_budgets(null, '2026-12-05'::date, false, $1)`,
        [budget!.id],
      );
      return Number(row!.spent_minor);
    };
    const report = async () => {
      const [row] = await rows<{ r: { summary: { total_minor: number; count: number } } }>(
        db,
        u.owner,
        `select public.report_data($1::uuid[], '2026-12-01', '2026-12-31', null, null, null, 'month') as r`,
        [[ws]],
      );
      return row!.r.summary;
    };
    const spentBefore = await spent();
    const reportBefore = await report();
    expect(spentBefore).toBe(1200);
    expect(reportBefore).toMatchObject({ total_minor: 1200, count: 1 });

    await add(u.owner, {
      kind: 'income',
      amount_minor: 7000,
      category_id: food,
      paid_by_participant_id: p.owner,
      splits: [p.owner, p.member],
    });
    expect(await spent()).toBe(spentBefore);
    expect(await report()).toEqual(reportBefore);
  });

  it('filters the list by type and totals income separately', async () => {
    const list = async (kind: string | null) =>
      rows<{ kind: string; total_count: string; total_amount_minor: string; total_income_minor: string }>(
        db,
        u.member,
        `select kind, total_count::text, total_amount_minor::text, total_income_minor::text
           from public.list_expenses($1, p_kind => $2::public.entry_kind)`,
        [ws, kind],
      );
    const all = await list(null);
    expect(all).toHaveLength(4);
    expect(all[0]).toMatchObject({
      total_count: '4',
      total_amount_minor: '1200',
      total_income_minor: '10500',
    });

    const income = await list('income');
    expect(income.map((r) => r.kind)).toEqual(['income', 'income', 'income']);
    expect(income[0]).toMatchObject({ total_amount_minor: '0', total_income_minor: '10500' });

    const expenses = await list('expense');
    expect(expenses).toHaveLength(1);
    expect(expenses[0]).toMatchObject({ kind: 'expense', total_income_minor: '0' });
  });
});
