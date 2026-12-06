import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { budgetWindow, crossedLevels, recentWindows, type BudgetPeriod } from '@/lib/domain/budgets';
import {
  addMember,
  affected,
  categoryOf,
  createTestDb,
  createUser,
  createWorkspace,
  participantOf,
  rows,
} from './harness';

const DENIED = { code: '42501' };
const USER_ERROR = { code: 'P0001' };

let db: PGlite;
const u = { owner: '', admin: '', member: '', member2: '', outsider: '' };
const p = { owner: '', admin: '', member: '', member2: '', guest: '' };
let ws = '';
let otherWs = '';
let food = '';
let travel = '';
let otherFood = '';
let today = '';

type BudgetPayload = {
  scope?: 'workspace' | 'personal';
  workspace_id?: string | null;
  name?: string;
  description?: string | null;
  amount_minor?: number | string;
  period?: BudgetPeriod | string;
  start_date?: string;
  end_date?: string | null;
  is_recurring?: boolean | string;
  alert_thresholds?: unknown;
  notify?: boolean;
  category_ids?: unknown;
};

type BudgetRow = {
  id: string;
  scope: string;
  workspace_id: string | null;
  name: string;
  amount_minor: number;
  period_start: string;
  period_end: string;
  spent_minor: number;
  tx_count: number;
  category_ids: string[];
  alert_thresholds: number[];
  archived_at: string | null;
  updated_at: string;
};

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** PGlite returns `date` columns as JS Dates at UTC midnight. */
function iso(value: unknown): string {
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value);
}

function budget(overrides: BudgetPayload = {}): BudgetPayload {
  return {
    scope: 'workspace',
    workspace_id: ws,
    name: 'Food',
    amount_minor: 10000,
    period: 'monthly',
    start_date: '2026-01-01',
    is_recurring: true,
    ...overrides,
  };
}

async function create(userId: string, body: BudgetPayload): Promise<string> {
  const [row] = await rows<{ id: string }>(db, userId, `select public.create_budget($1::jsonb) as id`, [
    JSON.stringify(body),
  ]);
  return row!.id;
}

async function list(
  userId: string,
  workspaceId: string | null = null,
  asOf: string | null = null,
  archived = false,
) {
  const result = await rows<BudgetRow>(db, userId, `select * from public.list_budgets($1, $2::date, $3)`, [
    workspaceId,
    asOf,
    archived,
  ]);
  return result.map((r) => ({ ...r, period_start: iso(r.period_start), period_end: iso(r.period_end) }));
}

async function find(userId: string, id: string, asOf: string | null = null) {
  const result = await rows<BudgetRow>(
    db,
    userId,
    `select * from public.list_budgets(null, $2::date, false, $1)`,
    [id, asOf],
  );
  expect(result.length).toBeLessThanOrEqual(1);
  const row = result[0];
  return row && { ...row, period_start: iso(row.period_start), period_end: iso(row.period_end) };
}

async function expense(
  userId: string,
  opts: {
    amount: number;
    date?: string;
    category?: string;
    splits: string[];
    payer?: string;
    workspace?: string;
  },
): Promise<string> {
  const [row] = await rows<{ id: string }>(db, userId, `select public.create_expense($1, $2::jsonb) as id`, [
    opts.workspace ?? ws,
    JSON.stringify({
      title: 'Spend',
      amount_minor: opts.amount,
      category_id: opts.category ?? food,
      expense_date: opts.date ?? today,
      paid_by_participant_id: opts.payer ?? opts.splits[0],
      split_method: 'equal',
      splits: opts.splits.map((participant_id) => ({ participant_id })),
    }),
  ]);
  return row!.id;
}

async function alerts(budgetId: string) {
  const result = await db.query<{ level: number; spent_minor: number; period_start: Date }>(
    `select level, spent_minor, period_start from public.budget_alerts where budget_id = $1 order by level`,
    [budgetId],
  );
  return result.rows.map((r) => ({ ...r, period_start: iso(r.period_start) }));
}

async function budgetNotifications(userId: string, budgetId: string) {
  const result = await db.query<{ type: string; title: string; body: string; link: string }>(
    `select type, title, body, link from public.notifications
      where user_id = $1 and data ->> 'budget_id' = $2 order by created_at, id`,
    [userId, budgetId],
  );
  return result.rows;
}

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
  const guest = await db.query<{ id: string }>(
    `insert into public.participants (workspace_id, display_name, created_by) values ($1, 'Gita Guest', $2) returning id`,
    [ws, u.owner],
  );
  p.guest = guest.rows[0]!.id;

  food = await categoryOf(db, ws, 'Food & Dining');
  travel = await categoryOf(db, ws, 'Travel');
  otherFood = await categoryOf(db, otherWs, 'Food & Dining');

  const [t] = await rows<{ d: Date }>(db, u.owner, `select private.user_today(auth.uid()) as d`);
  today = iso(t!.d);
}, 120_000);

afterAll(async () => {
  await db?.close();
});

describe('budget_window parity', () => {
  it('matches the TypeScript window calculation', async () => {
    const periods: BudgetPeriod[] = ['weekly', 'monthly', 'yearly', 'custom'];
    let seed = 7;
    const rand = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    for (let i = 0; i < 150; i++) {
      const period = periods[rand(4)]!;
      const recurring = period !== 'custom' && rand(2) === 0;
      const start = addDays('2024-01-01', rand(1200));
      const end = period === 'custom' ? addDays(start, rand(90)) : null;
      const asOf = addDays('2023-12-01', rand(1400));
      const result = await db.query<{ period_start: Date; period_end: Date }>(
        `select * from private.budget_window($1, $2, $3, $4, $5)`,
        [period, recurring, start, end, asOf],
      );
      const sql = { start: iso(result.rows[0]!.period_start), end: iso(result.rows[0]!.period_end) };
      const ts = budgetWindow({ period, isRecurring: recurring, startDate: start, endDate: end }, asOf);
      expect(sql, `${period} recurring=${recurring} start=${start} asOf=${asOf}`).toEqual(ts);
    }
  });
});

describe('create_budget', () => {
  it('lets admins create workspace budgets; members only when the workspace allows it', async () => {
    const id = await create(u.admin, budget({ name: 'Groceries', category_ids: [food] }));
    expect(await find(u.member, id)).toMatchObject({ name: 'Groceries', category_ids: [food] });
    await expect(create(u.member, budget())).rejects.toMatchObject(DENIED);
    await expect(create(u.outsider, budget())).rejects.toMatchObject(DENIED);

    await db.query(
      `update public.workspace_settings set members_can_manage_budgets = true where workspace_id = $1`,
      [ws],
    );
    const memberBudget = await create(u.member, budget({ name: 'Member made' }));
    await db.query(
      `update public.workspace_settings set members_can_manage_budgets = false where workspace_id = $1`,
      [ws],
    );
    await expect(rows(db, u.member, `select public.delete_budget($1)`, [memberBudget])).rejects.toMatchObject(
      DENIED,
    );
    await rows(db, u.owner, `select public.delete_budget($1)`, [memberBudget]);
  });

  it('creates personal budgets for the caller, optionally limited to a workspace they belong to', async () => {
    const id = await create(u.member, budget({ scope: 'personal', workspace_id: null, name: 'My spending' }));
    const row = await find(u.member, id);
    expect(row).toMatchObject({ scope: 'personal', workspace_id: null });
    expect(await find(u.owner, id)).toBeUndefined();
    await expect(create(u.outsider, budget({ scope: 'personal', workspace_id: ws }))).rejects.toMatchObject(
      DENIED,
    );
    await expect(
      create(u.member, budget({ scope: 'personal', workspace_id: null, category_ids: [food] })),
    ).rejects.toMatchObject({ ...USER_ERROR, message: expect.stringMatching(/limited to one workspace/) });
    await rows(db, u.member, `select public.delete_budget($1)`, [id]);
  });

  it('validates the payload', async () => {
    const bad: Array<[BudgetPayload, RegExp]> = [
      [{ name: '  ' }, /budget name/],
      [{ name: 'x'.repeat(81) }, /budget name/],
      [{ amount_minor: 0 }, /greater than zero/],
      [{ amount_minor: 10.5 }, /Invalid value/],
      [{ amount_minor: '1e3' }, /Invalid value/],
      [{ period: 'daily' }, /budget period/],
      [{ start_date: '2026-02-30' }, /valid start date/],
      [{ start_date: '1999-12-31' }, /between 2000 and 2100/],
      [{ period: 'custom', end_date: null }, /valid end date/],
      [{ period: 'custom', start_date: '2026-05-01', end_date: '2026-04-30' }, /on or after the start date/],
      [{ alert_thresholds: [0] }, /whole percentages/],
      [{ alert_thresholds: [50.5] }, /whole percentages/],
      [{ alert_thresholds: ['50'] }, /whole percentages/],
      [{ alert_thresholds: [] }, /between 1 and 10/],
      [{ alert_thresholds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] }, /between 1 and 10/],
      [{ is_recurring: 'yes' }, /Invalid value/],
      [{ category_ids: ['nope'] }, /valid categories/],
      [{ category_ids: [otherFood] }, /valid categories/],
      [{ scope: 'team' as 'workspace' }, /budget type/],
      [{ workspace_id: null }, /Choose a workspace/],
    ];
    for (const [overrides, message] of bad) {
      await expect(create(u.owner, budget(overrides)), JSON.stringify(overrides)).rejects.toMatchObject({
        ...USER_ERROR,
        message: expect.stringMatching(message),
      });
    }
  });

  it('normalises thresholds, forces custom budgets to be one-off and rejects archived categories', async () => {
    const id = await create(
      u.owner,
      budget({
        period: 'custom',
        start_date: '2026-12-20',
        end_date: '2027-01-05',
        is_recurring: true,
        alert_thresholds: [90, 50, 90],
      }),
    );
    const [row] = await db
      .query<{ is_recurring: boolean; alert_thresholds: number[]; end_date: Date }>(
        `select is_recurring, alert_thresholds, end_date from public.budgets where id = $1`,
        [id],
      )
      .then((r) => r.rows);
    expect(row).toMatchObject({ is_recurring: false, alert_thresholds: [50, 90] });
    expect(iso(row!.end_date)).toBe('2027-01-05');

    const archivedCat = await db.query<{ id: string }>(
      `insert into public.expense_categories (workspace_id, name, archived_at) values ($1, 'Old', now()) returning id`,
      [ws],
    );
    await expect(create(u.owner, budget({ category_ids: [archivedCat.rows[0]!.id] }))).rejects.toMatchObject(
      USER_ERROR,
    );
    await rows(db, u.owner, `select public.delete_budget($1)`, [id]);
  });

  it('rejects direct writes', async () => {
    await expect(
      affected(
        db,
        u.owner,
        `insert into public.budgets (scope, workspace_id, name, amount_minor, period, start_date) values ('workspace', $1, 'X', 1, 'monthly', '2026-01-01')`,
        [ws],
      ),
    ).rejects.toMatchObject(DENIED);
  });
});

describe('progress (attribution)', () => {
  let wsBudget = '';
  let foodBudget = '';
  let personal = '';
  let personalWs = '';
  let customPast = '';

  beforeAll(async () => {
    const quiet = { notify: false };
    wsBudget = await create(u.owner, budget({ name: 'Everything', amount_minor: 1_000_000, ...quiet }));
    foodBudget = await create(
      u.owner,
      budget({ name: 'Food only', amount_minor: 1_000_000, category_ids: [food], ...quiet }),
    );
    personal = await create(
      u.member,
      budget({ scope: 'personal', workspace_id: null, name: 'Me', amount_minor: 1_000_000, ...quiet }),
    );
    personalWs = await create(
      u.member,
      budget({
        scope: 'personal',
        name: 'Me in flat',
        amount_minor: 1_000_000,
        category_ids: [travel],
        ...quiet,
      }),
    );
    customPast = await create(
      u.owner,
      budget({
        name: 'Past trip',
        period: 'custom',
        start_date: '2025-01-01',
        end_date: '2025-01-31',
        ...quiet,
      }),
    );

    // Member pays 3000 food split with owner and guest → member share 1000.
    await expense(u.member, { amount: 3000, splits: [p.member, p.owner, p.guest] });
    // Owner pays 2000 travel split with member → member share 1000.
    await expense(u.owner, { amount: 2000, category: travel, splits: [p.owner, p.member] });
    // Deleted expense never counts.
    const deleted = await expense(u.owner, { amount: 50000, splits: [p.owner, p.member] });
    await rows(db, u.owner, `select public.delete_expense($1)`, [deleted]);
    // Last year's expense falls outside the current window but inside the custom one.
    await expense(u.owner, { amount: 700, date: '2025-01-15', splits: [p.owner] });
    // Member's own workspace: 400 food, all theirs.
    await expense(u.member, {
      amount: 400,
      category: otherFood,
      splits: [await participantOf(db, otherWs, u.member)],
      workspace: otherWs,
    });
    // Settlements never count.
    await rows(db, u.member, `select public.record_settlement($1, $2::jsonb)`, [
      ws,
      JSON.stringify({
        from_participant_id: p.member,
        to_participant_id: p.owner,
        amount_minor: 900,
        settled_on: today,
      }),
    ]);
  });

  it('counts the full amount of workspace expenses, filtered by category', async () => {
    expect(await find(u.member, wsBudget)).toMatchObject({ spent_minor: 5000, tx_count: 2 });
    expect(await find(u.member, foodBudget)).toMatchObject({ spent_minor: 3000, tx_count: 1 });
    expect(await find(u.owner, customPast)).toMatchObject({
      spent_minor: 700,
      tx_count: 1,
      period_start: '2025-01-01',
      period_end: '2025-01-31',
    });
  });

  it("counts only the owner's own share for personal budgets", async () => {
    // 1000 (food) + 1000 (travel) in the flat + 400 in their own workspace.
    expect(await find(u.member, personal)).toMatchObject({ spent_minor: 2400, tx_count: 3 });
    // Limited to the flat and travel.
    expect(await find(u.member, personalWs)).toMatchObject({ spent_minor: 1000, tx_count: 1 });
  });

  it('breaks spending down by category with the same attribution', async () => {
    for (const [userId, id] of [
      [u.member, personal],
      [u.owner, wsBudget],
      [u.owner, foodBudget],
    ] as const) {
      const b = (await find(userId, id))!;
      const parts = await rows<{
        category_id: string;
        category_name: string;
        spent_minor: number;
        tx_count: number;
      }>(db, userId, `select * from public.budget_breakdown($1, $2::date, $3::date)`, [
        id,
        b.period_start,
        b.period_end,
      ]);
      expect(parts.reduce((s, x) => s + x.spent_minor, 0)).toBe(b.spent_minor);
      expect(parts.reduce((s, x) => s + x.tx_count, 0)).toBe(b.tx_count);
    }
    const parts = await rows<{ category_name: string; spent_minor: number }>(
      db,
      u.member,
      `select category_name, spent_minor from public.budget_breakdown($1, $2::date, $3::date)`,
      [personal, '2000-01-01', '2100-01-01'],
    ).catch((e: unknown) => e);
    expect(parts).toMatchObject({ code: 'P0001', message: 'Choose a valid date range.' });
    await expect(
      rows(db, u.owner, `select * from public.budget_breakdown($1, $2::date, $3::date)`, [
        personal,
        today,
        today,
      ]),
    ).rejects.toMatchObject({ ...USER_ERROR, message: 'Budget not found.' });
  });

  it('reports the window containing the as-of date', async () => {
    const row = await find(u.member, wsBudget, '2026-02-10');
    expect(row).toMatchObject({ period_start: '2026-02-01', period_end: '2026-02-28', spent_minor: 0 });
  });

  it('filters by workspace and hides budgets from non-members', async () => {
    const inFlat = await list(u.member, ws);
    expect(inFlat.map((b) => b.id)).toEqual(expect.arrayContaining([wsBudget, foodBudget, personalWs]));
    expect(inFlat.map((b) => b.id)).not.toContain(personal);
    expect(await list(u.outsider)).toEqual([]);
    await expect(
      rows(db, u.outsider, `select * from public.budget_history($1)`, [wsBudget]),
    ).rejects.toMatchObject({ ...USER_ERROR, message: 'Budget not found.' });
    expect(await rows(db, u.outsider, `select * from public.budgets where id = $1`, [wsBudget])).toEqual([]);
  });

  it('returns planned vs actual history matching the TypeScript windows', async () => {
    const id = await create(
      u.owner,
      budget({ name: 'History', start_date: '2026-09-15', amount_minor: 5000, notify: false }),
    );
    const history = await rows<{
      period_start: Date;
      period_end: Date;
      amount_minor: number;
      spent_minor: number;
    }>(db, u.owner, `select * from public.budget_history($1, $2::date, 6)`, [id, '2026-12-05']);
    const windows = recentWindows(
      { period: 'monthly', isRecurring: true, startDate: '2026-09-15', endDate: null },
      '2026-12-05',
      6,
    );
    expect(history.map((h) => ({ start: iso(h.period_start), end: iso(h.period_end) }))).toEqual(windows);
    expect(history.every((h) => h.amount_minor === 5000)).toBe(true);
  });
});

describe('alerts', () => {
  it('records each crossed level once per period and notifies the highest new level', async () => {
    const cat = await db.query<{ id: string }>(
      `insert into public.expense_categories (workspace_id, name) values ($1, 'Utilities test') returning id`,
      [ws],
    );
    const utilities = cat.rows[0]!.id;
    const id = await create(
      u.owner,
      budget({ name: 'Alerted', amount_minor: 10000, category_ids: [utilities] }),
    );
    await expense(u.member, { amount: 5500, category: utilities, splits: [p.member, p.owner] });
    const first = await alerts(id);
    expect(first.map((a) => a.level)).toEqual([50]);
    expect(first[0]!.spent_minor).toBe(5500);

    // 5500 + 3600 = 9100 → 75 and 90 crossed together; only one (90 %) notification.
    await expense(u.member, { amount: 3600, category: utilities, splits: [p.member] });
    expect((await alerts(id)).map((a) => a.level)).toEqual([50, 75, 90]);

    // Over budget → 100 and 101, notified as exceeded.
    await expense(u.member, { amount: 1000, category: utilities, splits: [p.member] });
    expect((await alerts(id)).map((a) => a.level)).toEqual([50, 75, 90, 100, 101]);
    expect(crossedLevels(10100, 10000, [50, 75, 90, 100])).toEqual([50, 75, 90, 100, 101]);

    // Further spending does not repeat alerts.
    await expense(u.member, { amount: 100, category: utilities, splits: [p.member] });
    expect(await alerts(id)).toHaveLength(5);

    const received = await budgetNotifications(u.member2, id);
    expect(received.map((n) => [n.type, n.title])).toEqual([
      ['budget_threshold', 'Budget 50% used: Alerted'],
      ['budget_threshold', 'Budget 90% used: Alerted'],
      ['budget_exceeded', 'Budget exceeded: Alerted'],
    ]);
    expect(received[0]!.body).toMatch(/^Spent ₹55\.00 of ₹100\.00 \(/);
    expect(received[0]!.link).toBe(`/w/${ws}/budgets/${id}`);
    // Every active member is told, including the person who added the expense.
    expect(await budgetNotifications(u.member, id)).toHaveLength(3);
    expect(await budgetNotifications(u.outsider, id)).toHaveLength(0);
  });

  it('alerts personal budgets for the owner only, honouring preferences and the notify flag', async () => {
    const id = await create(
      u.member2,
      budget({
        scope: 'personal',
        workspace_id: null,
        name: 'Mohan',
        amount_minor: 1000,
        alert_thresholds: [80],
      }),
    );
    await expense(u.owner, { amount: 1800, category: travel, splits: [p.owner, p.member2] });
    expect((await alerts(id)).map((a) => a.level)).toEqual([80]);
    const n = await budgetNotifications(u.member2, id);
    expect(n).toHaveLength(1);
    expect(n[0]!.link).toBe(`/budgets/${id}`);
    expect(await budgetNotifications(u.owner, id)).toHaveLength(0);

    // Preference off → alert recorded, no notification.
    await db.query(
      `insert into public.notification_preferences (user_id, type, in_app) values ($1, 'budget_exceeded', false)`,
      [u.member2],
    );
    await expense(u.owner, { amount: 400, category: travel, splits: [p.member2] });
    expect((await alerts(id)).map((a) => a.level)).toEqual([80, 101]);
    expect(await budgetNotifications(u.member2, id)).toHaveLength(1);

    const silent = await create(u.owner, budget({ name: 'Silent', amount_minor: 100, notify: false }));
    expect((await alerts(silent)).length).toBeGreaterThan(0); // already over on creation
    expect(await budgetNotifications(u.owner, silent)).toHaveLength(0);
  });

  it('ignores expenses outside the current window and archived budgets', async () => {
    const id = await create(
      u.owner,
      budget({ name: 'Window', amount_minor: 100, category_ids: [travel], notify: false }),
    );
    const before = (await alerts(id)).length;
    const archived = await create(
      u.owner,
      budget({ name: 'Archived', amount_minor: 1_000_000_000, category_ids: [travel], notify: false }),
    );
    await rows(db, u.owner, `select public.archive_budget($1)`, [archived]);
    await db.query(`update public.budgets set amount_minor = 1 where id = $1`, [archived]);
    await expense(u.owner, { amount: 100000, date: '2025-06-01', category: travel, splits: [p.owner] });
    expect(await alerts(id)).toHaveLength(before);
    await expense(u.owner, { amount: 100, category: travel, splits: [p.owner] });
    expect(await alerts(archived)).toEqual([]);
  });
});

describe('update / archive / restore / delete', () => {
  it('updates with optimistic concurrency and keeps scope immutable', async () => {
    const id = await create(u.owner, budget({ name: 'Editable', category_ids: [food], notify: false }));
    const before = (await find(u.owner, id))!;
    await rows(db, u.admin, `select public.update_budget($1, $2::jsonb, $3::timestamptz)`, [
      id,
      JSON.stringify(
        budget({ name: 'Edited', scope: 'personal', workspace_id: otherWs, category_ids: [travel] }),
      ),
      before.updated_at,
    ]);
    const after = (await find(u.owner, id))!;
    expect(after).toMatchObject({
      name: 'Edited',
      scope: 'workspace',
      workspace_id: ws,
      category_ids: [travel],
    });

    await expect(
      rows(db, u.owner, `select public.update_budget($1, $2::jsonb, $3::timestamptz)`, [
        id,
        JSON.stringify(budget({ name: 'Stale' })),
        before.updated_at,
      ]),
    ).rejects.toMatchObject({ ...USER_ERROR, message: expect.stringMatching(/Someone else changed/) });
    await expect(
      rows(db, u.member, `select public.update_budget($1, $2::jsonb)`, [id, JSON.stringify(budget())]),
    ).rejects.toMatchObject(DENIED);
  });

  it('archives, restores and deletes with an audit trail', async () => {
    const id = await create(u.owner, budget({ name: 'Lifecycle', notify: false }));
    await rows(db, u.owner, `select public.archive_budget($1)`, [id]);
    expect((await list(u.owner, ws)).map((b) => b.id)).not.toContain(id);
    expect((await find(u.owner, id))?.archived_at).not.toBeNull();
    await expect(
      rows(db, u.owner, `select public.update_budget($1, $2::jsonb)`, [id, JSON.stringify(budget())]),
    ).rejects.toMatchObject({ ...USER_ERROR, message: expect.stringMatching(/Restore it/) });
    await expect(rows(db, u.owner, `select public.archive_budget($1)`, [id])).rejects.toMatchObject(
      USER_ERROR,
    );
    await rows(db, u.owner, `select public.restore_budget($1)`, [id]);
    await rows(db, u.owner, `select public.delete_budget($1)`, [id]);
    expect(await find(u.owner, id)).toBeUndefined();

    const audit = await db.query<{ action: string }>(
      `select action from public.audit_logs where entity_type = 'budgets' and entity_id = $1 order by id`,
      [id],
    );
    expect(audit.rows.map((r) => r.action)).toEqual(['insert', 'archive', 'restore', 'delete']);
  });

  it('only lets the owner manage a personal budget', async () => {
    const id = await create(
      u.member,
      budget({ scope: 'personal', workspace_id: ws, name: 'Mine', notify: false }),
    );
    await expect(rows(db, u.owner, `select public.delete_budget($1)`, [id])).rejects.toMatchObject({
      ...USER_ERROR,
      message: 'Budget not found.',
    });
    await rows(db, u.member, `select public.delete_budget($1)`, [id]);
  });

  it('blocks writes in archived workspaces', async () => {
    const archivedWs = await createWorkspace(db, u.owner, 'Old flat');
    const id = await create(u.owner, budget({ workspace_id: archivedWs, name: 'Old', notify: false }));
    await db.query(`update public.workspaces set archived_at = now() where id = $1`, [archivedWs]);
    await expect(create(u.owner, budget({ workspace_id: archivedWs }))).rejects.toMatchObject({
      ...USER_ERROR,
      message: 'This workspace is archived and read-only.',
    });
    await expect(rows(db, u.owner, `select public.archive_budget($1)`, [id])).rejects.toMatchObject(
      USER_ERROR,
    );
    expect((await list(u.owner, archivedWs)).map((b) => b.id)).toEqual([id]);
  });
});
