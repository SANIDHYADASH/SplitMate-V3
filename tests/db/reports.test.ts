import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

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
const u = { owner: '', admin: '', member: '', member2: '', outsider: '' };
const p = { owner: '', admin: '', member: '', member2: '', guest: '', otherMember: '' };
let ws = '';
let otherWs = '';
let food = '';
let travel = '';
let otherFood = '';
let cash = '';
let card = '';

type Summary = {
  total_minor: number;
  count: number;
  max_minor: number;
  my_share_minor: number;
  paid_by_me_minor: number;
  workspace_count: number;
};
type ReportData = {
  summary: Summary;
  by_category: Array<{
    category_id: string;
    workspace_id: string;
    name: string;
    total_minor: number;
    count: number;
    my_share_minor: number;
  }>;
  by_person: Array<{
    participant_id: string;
    display_name: string;
    is_guest: boolean;
    is_me: boolean;
    paid_minor: number;
    paid_count: number;
    share_minor: number;
    share_count: number;
  }>;
  by_workspace: Array<{
    workspace_id: string;
    name: string;
    total_minor: number;
    count: number;
    my_share_minor: number;
  }>;
  by_method: Array<{ payment_method_id: string | null; name: string; total_minor: number; count: number }>;
  trend: Array<{ bucket_start: string; total_minor: number; count: number; my_share_minor: number }>;
};

type Filters = {
  workspaces?: string[];
  from?: string;
  to?: string;
  category?: string | null;
  participant?: string | null;
  method?: string | null;
  bucket?: string;
};

async function report(userId: string, f: Filters = {}): Promise<ReportData> {
  const [row] = await rows<{ r: ReportData }>(
    db,
    userId,
    `select public.report_data($1::uuid[], $2::date, $3::date, $4, $5, $6, $7) as r`,
    [
      f.workspaces ?? [ws],
      f.from ?? '2026-01-01',
      f.to ?? '2026-03-31',
      f.category ?? null,
      f.participant ?? null,
      f.method ?? null,
      f.bucket ?? 'month',
    ],
  );
  return row!.r;
}

async function expense(
  userId: string,
  opts: {
    amount: number;
    date: string;
    splits: Array<[string, number]>;
    payer: string;
    category?: string;
    method?: string | null;
    workspace?: string;
  },
): Promise<string> {
  const [row] = await rows<{ id: string }>(db, userId, `select public.create_expense($1, $2::jsonb) as id`, [
    opts.workspace ?? ws,
    JSON.stringify({
      title: `Spend ${opts.amount}`,
      amount_minor: opts.amount,
      category_id: opts.category ?? food,
      payment_method_id: opts.method ?? null,
      expense_date: opts.date,
      paid_by_participant_id: opts.payer,
      split_method: 'exact',
      splits: opts.splits.map(([participant_id, exact_minor]) => ({ participant_id, exact_minor })),
    }),
  ]);
  return row!.id;
}

/** Raw live expenses of a workspace in a range, with splits – the oracle for every aggregate. */
async function raw(workspaceIds: string[], from: string, to: string) {
  const expenses = await db.query<{
    id: string;
    workspace_id: string;
    amount_minor: number;
    expense_date: Date;
    category_id: string;
    payment_method_id: string | null;
    paid_by_participant_id: string;
  }>(
    `select id, workspace_id, amount_minor, expense_date, category_id, payment_method_id, paid_by_participant_id
       from public.expenses
      where workspace_id = any($1::uuid[]) and deleted_at is null and expense_date between $2 and $3`,
    [workspaceIds, from, to],
  );
  const splits = await db.query<{ expense_id: string; participant_id: string; share_minor: number }>(
    `select expense_id, participant_id, share_minor from public.expense_splits where expense_id = any($1::uuid[])`,
    [expenses.rows.map((e) => e.id)],
  );
  return {
    expenses: expenses.rows.map((e) => ({ ...e, expense_date: iso(e.expense_date) })),
    splits: splits.rows,
  };
}

function iso(value: unknown): string {
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value);
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

beforeAll(async () => {
  db = await createTestDb();
  u.owner = await createUser(db, 'Olivia Owner', 'olivia@example.com');
  u.admin = await createUser(db, 'Arjun Admin', 'arjun@example.com');
  u.member = await createUser(db, 'Meera Member', 'meera@example.com');
  u.member2 = await createUser(db, 'Mohan Member', 'mohan@example.com');
  u.outsider = await createUser(db, 'Xavier Outsider', 'xavier@example.com');

  ws = await createWorkspace(db, u.owner, 'Flat 4B');
  await addMember(db, ws, u.admin, 'admin');
  await addMember(db, ws, u.member);
  await addMember(db, ws, u.member2);
  otherWs = await createWorkspace(db, u.member, 'Meera Trips');

  p.owner = await participantOf(db, ws, u.owner);
  p.admin = await participantOf(db, ws, u.admin);
  p.member = await participantOf(db, ws, u.member);
  p.member2 = await participantOf(db, ws, u.member2);
  p.otherMember = await participantOf(db, otherWs, u.member);
  const guest = await db.query<{ id: string }>(
    `insert into public.participants (workspace_id, display_name, created_by) values ($1, 'Gita Guest', $2) returning id`,
    [ws, u.owner],
  );
  p.guest = guest.rows[0]!.id;

  food = await categoryOf(db, ws, 'Food & Dining');
  travel = await categoryOf(db, ws, 'Travel');
  otherFood = await categoryOf(db, otherWs, 'Food & Dining');
  const methods = await db.query<{ id: string; name: string }>(
    `select id, name from public.payment_methods where workspace_id is null order by sort_order`,
  );
  cash = methods.rows.find((m) => m.name === 'Cash')!.id;
  card = methods.rows.find((m) => m.name !== 'Cash')!.id;

  // January
  await expense(u.owner, {
    amount: 30000,
    date: '2026-01-05',
    payer: p.owner,
    method: cash,
    splits: [
      [p.owner, 10000],
      [p.member, 10000],
      [p.guest, 10000],
    ],
  });
  await expense(u.member, {
    amount: 12001,
    date: '2026-01-20',
    payer: p.member,
    method: card,
    category: travel,
    splits: [
      [p.member, 6001],
      [p.member2, 6000],
    ],
  });
  // February: none (gap). March
  await expense(u.admin, {
    amount: 5000,
    date: '2026-03-02',
    payer: p.admin,
    splits: [
      [p.admin, 2500],
      [p.owner, 2500],
    ],
  });
  await expense(u.owner, {
    amount: 999,
    date: '2026-03-31',
    payer: p.guest,
    method: cash,
    category: travel,
    splits: [[p.guest, 999]],
  });
  // Outside the range and deleted
  await expense(u.owner, { amount: 77777, date: '2025-12-31', payer: p.owner, splits: [[p.owner, 77777]] });
  await expense(u.owner, { amount: 88888, date: '2026-04-01', payer: p.owner, splits: [[p.owner, 88888]] });
  const deleted = await expense(u.owner, {
    amount: 55555,
    date: '2026-02-14',
    payer: p.owner,
    splits: [[p.owner, 55555]],
  });
  await rows(db, u.owner, `select public.delete_expense($1)`, [deleted]);
  // Other workspace
  await expense(u.member, {
    amount: 4000,
    date: '2026-02-10',
    payer: p.otherMember,
    category: otherFood,
    workspace: otherWs,
    splits: [[p.otherMember, 4000]],
  });
}, 120_000);

afterAll(async () => {
  await db?.close();
});

describe('report_data', () => {
  it('matches aggregates computed from the raw rows', async () => {
    const r = await report(u.member);
    const { expenses, splits } = await raw([ws], '2026-01-01', '2026-03-31');
    expect(expenses).toHaveLength(4);
    const mine = (id: string) =>
      sum(
        splits.filter((s) => s.expense_id === id && s.participant_id === p.member).map((s) => s.share_minor),
      );

    expect(r.summary).toEqual({
      total_minor: sum(expenses.map((e) => e.amount_minor)),
      count: 4,
      max_minor: 30000,
      my_share_minor: sum(expenses.map((e) => mine(e.id))),
      paid_by_me_minor: 12001,
      workspace_count: 1,
    });
    expect(r.summary.total_minor).toBe(30000 + 12001 + 5000 + 999);
    expect(r.summary.my_share_minor).toBe(16001);

    // Categories
    for (const c of r.by_category) {
      const list = expenses.filter((e) => e.category_id === c.category_id);
      expect(c.total_minor).toBe(sum(list.map((e) => e.amount_minor)));
      expect(c.count).toBe(list.length);
      expect(c.my_share_minor).toBe(sum(list.map((e) => mine(e.id))));
    }
    expect(r.by_category.map((c) => c.name)).toEqual(['Food & Dining', 'Travel']);
    expect(sum(r.by_category.map((c) => c.total_minor))).toBe(r.summary.total_minor);

    // People: paid and shares, guests included
    for (const person of r.by_person) {
      expect(person.paid_minor).toBe(
        sum(
          expenses
            .filter((e) => e.paid_by_participant_id === person.participant_id)
            .map((e) => e.amount_minor),
        ),
      );
      expect(person.share_minor).toBe(
        sum(splits.filter((s) => s.participant_id === person.participant_id).map((s) => s.share_minor)),
      );
    }
    expect(sum(r.by_person.map((x) => x.paid_minor))).toBe(r.summary.total_minor);
    expect(sum(r.by_person.map((x) => x.share_minor))).toBe(r.summary.total_minor);
    const guest = r.by_person.find((x) => x.participant_id === p.guest)!;
    expect(guest).toMatchObject({
      is_guest: true,
      is_me: false,
      paid_minor: 999,
      share_minor: 10999,
      share_count: 2,
    });
    expect(r.by_person.find((x) => x.is_me)!.participant_id).toBe(p.member);

    // Workspaces and methods
    expect(r.by_workspace).toEqual([
      expect.objectContaining({
        workspace_id: ws,
        total_minor: r.summary.total_minor,
        count: 4,
        my_share_minor: 16001,
      }),
    ]);
    expect(sum(r.by_method.map((m) => m.total_minor))).toBe(r.summary.total_minor);
    expect(r.by_method.find((m) => m.payment_method_id === null)).toMatchObject({
      name: 'Not specified',
      total_minor: 5000,
    });
    expect(r.by_method.find((m) => m.payment_method_id === cash)).toMatchObject({
      total_minor: 30999,
      count: 2,
    });
  });

  it('fills trend gaps and buckets by day, Monday week and month', async () => {
    const months = await report(u.member);
    expect(months.trend.map((t) => [iso(t.bucket_start), t.total_minor, t.count])).toEqual([
      ['2026-01-01', 42001, 2],
      ['2026-02-01', 0, 0],
      ['2026-03-01', 5999, 2],
    ]);
    expect(sum(months.trend.map((t) => t.my_share_minor))).toBe(months.summary.my_share_minor);

    const weeks = await report(u.member, { from: '2026-01-01', to: '2026-01-31', bucket: 'week' });
    // 1 Jan 2026 is a Thursday; its week starts Monday 29 Dec 2025.
    expect(weeks.trend[0]!.bucket_start).toBe('2025-12-29');
    expect(weeks.trend.every((t) => new Date(`${t.bucket_start}T00:00:00Z`).getUTCDay() === 1)).toBe(true);
    expect(weeks.trend.find((t) => t.bucket_start === '2026-01-05')).toMatchObject({ total_minor: 30000 });
    expect(weeks.trend.find((t) => t.bucket_start === '2026-01-19')).toMatchObject({ total_minor: 12001 });
    // The 2025-12-31 expense is in the first week bucket's dates but outside the range.
    expect(weeks.trend[0]!.total_minor).toBe(0);

    const days = await report(u.member, { from: '2026-03-01', to: '2026-03-31', bucket: 'day' });
    expect(days.trend).toHaveLength(31);
    expect(days.trend.filter((t) => t.count > 0).map((t) => t.bucket_start)).toEqual([
      '2026-03-02',
      '2026-03-31',
    ]);
  });

  it('applies category, participant and payment method filters', async () => {
    const travelOnly = await report(u.member, { category: travel });
    expect(travelOnly.summary).toMatchObject({ total_minor: 13000, count: 2 });
    expect(travelOnly.by_category.map((c) => c.category_id)).toEqual([travel]);

    // Participant filter keeps expenses they paid for or share in.
    const guestOnly = await report(u.member, { participant: p.guest });
    expect(guestOnly.summary).toMatchObject({ total_minor: 30999, count: 2 });
    const adminOnly = await report(u.member, { participant: p.admin });
    expect(adminOnly.summary).toMatchObject({ total_minor: 5000, count: 1 });

    const cashOnly = await report(u.member, { method: cash });
    expect(cashOnly.summary).toMatchObject({ total_minor: 30999, count: 2 });

    const combined = await report(u.member, { method: cash, category: travel, participant: p.guest });
    expect(combined.summary).toMatchObject({ total_minor: 999, count: 1 });
  });

  it('covers several workspaces and leaves out ones the caller cannot report on', async () => {
    const both = await report(u.member, { workspaces: [ws, otherWs] });
    expect(both.summary.workspace_count).toBe(2);
    expect(both.summary.total_minor).toBe(48000 + 4000);
    expect(both.by_workspace.map((w) => [w.name, w.total_minor])).toEqual([
      ['Flat 4B', 48000],
      ['Meera Trips', 4000],
    ]);

    // The owner is not in Meera Trips: it is silently excluded.
    const owner = await report(u.owner, { workspaces: [ws, otherWs] });
    expect(owner.summary).toMatchObject({ workspace_count: 1, total_minor: 48000 });

    const outsider = await report(u.outsider);
    expect(outsider.summary).toEqual({
      total_minor: 0,
      count: 0,
      max_minor: 0,
      my_share_minor: 0,
      paid_by_me_minor: 0,
      workspace_count: 0,
    });
    expect(outsider.by_person).toEqual([]);
    expect(outsider.by_workspace).toEqual([]);
  });

  it('honours the view_reports setting and keeps archived workspaces reportable', async () => {
    await db.query(
      `update public.workspace_settings set members_can_view_reports = false where workspace_id = $1`,
      [ws],
    );
    try {
      expect((await report(u.member)).summary.workspace_count).toBe(0);
      expect((await report(u.admin)).summary.workspace_count).toBe(1);
    } finally {
      await db.query(
        `update public.workspace_settings set members_can_view_reports = true where workspace_id = $1`,
        [ws],
      );
    }

    await db.query(`update public.workspaces set archived_at = now() where id = $1`, [ws]);
    try {
      expect((await report(u.member)).summary).toMatchObject({ workspace_count: 1, total_minor: 48000 });
    } finally {
      await db.query(`update public.workspaces set archived_at = null where id = $1`, [ws]);
    }
  });

  it('rejects invalid ranges, groupings and workspace lists', async () => {
    for (const f of [
      { from: '2026-03-01', to: '2026-02-01' },
      { from: '1999-12-31', to: '2000-01-31' },
      { from: '2000-01-01', to: '2100-12-31' },
    ]) {
      await expect(report(u.member, f)).rejects.toMatchObject({
        ...USER_ERROR,
        message: 'Choose a valid date range.',
      });
    }
    await expect(report(u.member, { bucket: 'hour' })).rejects.toMatchObject({
      ...USER_ERROR,
      message: 'Choose a valid grouping.',
    });
    await expect(
      report(u.member, { from: '2020-01-01', to: '2026-01-01', bucket: 'day' }),
    ).rejects.toMatchObject({
      ...USER_ERROR,
      message: 'Choose a coarser grouping for this date range.',
    });
    await expect(report(u.member, { workspaces: [] })).rejects.toMatchObject({
      ...USER_ERROR,
      message: 'Choose between 1 and 100 workspaces.',
    });
    const many = Array.from({ length: 101 }, () => ws);
    await expect(report(u.member, { workspaces: many })).rejects.toMatchObject(USER_ERROR);
  });

  it('is not executable by anonymous users', async () => {
    await expect(
      rows(db, null, `select public.report_data(array[$1]::uuid[], '2026-01-01', '2026-01-31')`, [ws]),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('report_transactions', () => {
  type Tx = {
    id: string;
    workspace_name: string;
    title: string;
    expense_date: Date;
    amount_minor: number;
    category_name: string;
    paid_by_name: string;
    payment_method_name: string;
    participant_count: number;
    my_share_minor: number;
    total_count: number;
  };
  const tx = (userId: string, limit = 100, offset = 0, f: Filters = {}) =>
    rows<Tx>(
      db,
      userId,
      `select * from public.report_transactions($1::uuid[], $2::date, $3::date, $4, $5, $6, $7, $8)`,
      [
        f.workspaces ?? [ws],
        f.from ?? '2026-01-01',
        f.to ?? '2026-03-31',
        f.category ?? null,
        f.participant ?? null,
        f.method ?? null,
        limit,
        offset,
      ],
    );

  it('lists filtered expenses newest first with totals matching report_data', async () => {
    const list = await tx(u.member);
    expect(list.map((t) => iso(t.expense_date))).toEqual([
      '2026-03-31',
      '2026-03-02',
      '2026-01-20',
      '2026-01-05',
    ]);
    expect(list.every((t) => t.total_count === 4)).toBe(true);
    const data = await report(u.member);
    expect(sum(list.map((t) => t.amount_minor))).toBe(data.summary.total_minor);
    expect(sum(list.map((t) => t.my_share_minor))).toBe(data.summary.my_share_minor);
    expect(list[0]).toMatchObject({
      workspace_name: 'Flat 4B',
      category_name: 'Travel',
      paid_by_name: 'Gita Guest',
      payment_method_name: 'Cash',
      participant_count: 1,
      my_share_minor: 0,
    });
    expect(list[2]).toMatchObject({ my_share_minor: 6001, participant_count: 2 });
  });

  it('pages and filters', async () => {
    const page2 = await tx(u.member, 2, 2);
    expect(page2.map((t) => t.amount_minor)).toEqual([12001, 30000]);
    expect(page2[0]!.total_count).toBe(4);
    const travelOnly = await tx(u.member, 100, 0, { category: travel });
    expect(travelOnly.map((t) => t.amount_minor)).toEqual([999, 12001]);
    expect(await tx(u.outsider)).toEqual([]);
    await expect(tx(u.member, 0)).rejects.toMatchObject({ ...USER_ERROR, message: 'Invalid page.' });
    await expect(tx(u.member, 1001)).rejects.toMatchObject(USER_ERROR);
  });
});

describe('report_settlements', () => {
  type St = {
    from_name: string;
    to_name: string;
    amount_minor: number;
    involves_me: boolean;
    total_count: number;
    total_minor: number;
    settled_on: Date;
  };
  const st = (userId: string, participant: string | null = null) =>
    rows<St>(
      db,
      userId,
      `select * from public.report_settlements(array[$1]::uuid[], '2026-01-01', '2026-03-31', $2, null, 100, 0)`,
      [ws, participant],
    );

  it('lists recorded settlements in the range, excluding voided ones', async () => {
    const record = async (from: string, to: string, amount: number, date: string) => {
      const [row] = await rows<{ id: string }>(
        db,
        u.owner,
        `select public.record_settlement($1, $2::jsonb) as id`,
        [
          ws,
          JSON.stringify({
            from_participant_id: from,
            to_participant_id: to,
            amount_minor: amount,
            settled_on: date,
          }),
        ],
      );
      return row!.id;
    };
    await record(p.member, p.owner, 10000, '2026-02-01');
    await record(p.guest, p.owner, 5000, '2026-03-15');
    await record(p.member2, p.member, 6000, '2026-04-02'); // outside the range
    const voided = await record(p.admin, p.owner, 100, '2026-02-02');
    await rows(db, u.owner, `select public.void_settlement($1)`, [voided]);

    const all = await st(u.member);
    expect(all.map((s) => [s.from_name, s.to_name, s.amount_minor])).toEqual([
      ['Gita Guest', 'Olivia Owner', 5000],
      ['Meera Member', 'Olivia Owner', 10000],
    ]);
    expect(all[0]).toMatchObject({ total_count: 2, involves_me: false });
    expect(Number(all[0]!.total_minor)).toBe(15000);
    expect(all[1]!.involves_me).toBe(true);

    expect((await st(u.member, p.guest)).map((s) => s.amount_minor)).toEqual([5000]);
    expect(await st(u.outsider)).toEqual([]);
  });
});
