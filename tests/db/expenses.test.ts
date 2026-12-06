import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { computeSplit, type SplitEntry, type SplitMethod } from '@/lib/domain/splits';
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
const u = { owner: '', admin: '', member: '', member2: '', outsider: '', former: '' };
const p = {
  owner: '',
  admin: '',
  member: '',
  member2: '',
  former: '',
  guest: '',
  archivedGuest: '',
  outsider: '',
};
let ws = '';
let otherWs = '';
let category = '';
let foodCategory = '';

type Payload = {
  title: string;
  amount_minor: number;
  category_id: string;
  expense_date: string;
  paid_by_participant_id: string;
  split_method: SplitMethod;
  splits: Array<Record<string, unknown>>;
  payment_method_id?: string | null;
  description?: string | null;
  notes?: string | null;
};

function payload(overrides: Partial<Payload> = {}): Payload {
  return {
    title: 'Dinner',
    amount_minor: 100000,
    category_id: category,
    expense_date: '2026-12-01',
    paid_by_participant_id: p.member,
    split_method: 'equal',
    splits: [{ participant_id: p.member }, { participant_id: p.admin }, { participant_id: p.owner }],
    ...overrides,
  };
}

async function createAs(userId: string, body: Payload, workspaceId = ws): Promise<string> {
  const [row] = await rows<{ id: string }>(db, userId, `select public.create_expense($1, $2::jsonb) as id`, [
    workspaceId,
    JSON.stringify(body),
  ]);
  return row!.id;
}

async function updateAs(userId: string, expenseId: string, body: Payload, expected: string | null = null) {
  return rows(db, userId, `select public.update_expense($1, $2::jsonb, $3::timestamptz)`, [
    expenseId,
    JSON.stringify(body),
    expected,
  ]);
}

async function splitsOf(expenseId: string) {
  const result = await db.query<{
    participant_id: string;
    position: number;
    share_minor: string;
    input_percent_bp: number | null;
    input_shares: string | null;
    input_adjustment_minor: string | null;
  }>(
    `select participant_id, position, share_minor::text as share_minor, input_percent_bp,
            input_shares::text as input_shares, input_adjustment_minor::text as input_adjustment_minor
       from public.expense_splits where expense_id = $1 order by position`,
    [expenseId],
  );
  return result.rows;
}

async function notifications(userId: string, type: string) {
  const result = await db.query<{ title: string; body: string; link: string }>(
    `select title, body, link from public.notifications where user_id = $1 and type = $2 order by created_at, id`,
    [userId, type],
  );
  return result.rows;
}

async function clearNotifications() {
  await db.query(`delete from public.notifications`);
}

beforeAll(async () => {
  db = await createTestDb();
  u.owner = await createUser(db, 'Olivia Owner', 'olivia@example.com');
  u.admin = await createUser(db, 'Arjun Admin', 'arjun@example.com');
  u.member = await createUser(db, 'Meera Member', 'meera@example.com');
  u.member2 = await createUser(db, 'Mohan Member', 'mohan@example.com');
  u.outsider = await createUser(db, 'Xavier Outsider', 'xavier@example.com');
  u.former = await createUser(db, 'Farah Former', 'farah@example.com');

  ws = await createWorkspace(db, u.owner, 'Goa Trip');
  await addMember(db, ws, u.admin, 'admin');
  await addMember(db, ws, u.member);
  await addMember(db, ws, u.member2);
  await addMember(db, ws, u.former);
  await db.query(
    `update public.workspace_members set status = 'left', left_at = now() where workspace_id = $1 and user_id = $2`,
    [ws, u.former],
  );
  otherWs = await createWorkspace(db, u.outsider, 'Xavier Flat');

  p.owner = await participantOf(db, ws, u.owner);
  p.admin = await participantOf(db, ws, u.admin);
  p.member = await participantOf(db, ws, u.member);
  p.member2 = await participantOf(db, ws, u.member2);
  p.former = await participantOf(db, ws, u.former);
  p.outsider = await participantOf(db, otherWs, u.outsider);
  const guests = await db.query<{ id: string }>(
    `insert into public.participants (workspace_id, display_name, created_by, archived_at)
     values ($1, 'Gita Guest', $2, null), ($1, 'Old Guest', $2, now()) returning id`,
    [ws, u.member],
  );
  p.guest = guests.rows[0]!.id;
  p.archivedGuest = guests.rows[1]!.id;
  category = await categoryOf(db, ws);
  foodCategory = await categoryOf(db, ws, 'Food & Dining');
}, 120_000);

afterAll(async () => {
  await db?.close();
});

describe('split computation parity (TypeScript ↔ SQL)', () => {
  const toPayload = (e: SplitEntry) => ({
    participant_id: e.participantId,
    exact_minor: e.exactMinor ?? null,
    percent_bp: e.percentBp ?? null,
    shares_hundredths: e.sharesHundredths ?? null,
    adjustment_minor: e.adjustmentMinor ?? null,
  });

  async function sql(
    amount: number,
    method: SplitMethod,
    entries: SplitEntry[],
  ): Promise<number[] | 'error'> {
    try {
      const result = await db.query<{ share_minor: string }>(
        `select share_minor::text as share_minor from private.compute_splits($1, $2::public.split_method, $3::jsonb) order by position`,
        [amount, method, JSON.stringify(entries.map(toPayload))],
      );
      return result.rows.map((r) => Number(r.share_minor));
    } catch {
      return 'error';
    }
  }

  it('produces identical shares and accepts/rejects the same inputs', async () => {
    let seed = 7;
    const rand = (max: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % max;
    };
    const ids = Array.from(
      { length: 12 },
      (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    );
    const methods: SplitMethod[] = ['equal', 'exact', 'percentage', 'shares', 'adjustment'];
    const amounts = [1, 2, 3, 7, 99, 100, 101, 1000, 33333, 100000, 999999999999];
    let compared = 0;
    let errors = 0;
    for (let run = 0; run < 250; run++) {
      const method = methods[run % methods.length]!;
      const n = 1 + rand(6);
      const amount = run < amounts.length * 5 ? amounts[Math.floor(run / 5)]! : 1 + rand(5_000_000);
      const entries: SplitEntry[] = ids.slice(0, n).map((participantId) => ({ participantId }));
      if (method === 'exact') {
        let left = amount;
        entries.forEach((e, i) => {
          const share = i === n - 1 ? left : rand(left + 1);
          e.exactMinor = share + (run % 7 === 0 && i === 0 ? 1 : 0); // sometimes off by one → both must reject
          left -= share;
        });
      } else if (method === 'percentage') {
        let left = 10_000;
        entries.forEach((e, i) => {
          const bp = i === n - 1 ? left : rand(left + 1);
          e.percentBp = bp;
          left -= bp;
        });
        if (run % 9 === 0) entries[0]!.percentBp = (entries[0]!.percentBp ?? 0) + 1;
      } else if (method === 'shares') {
        entries.forEach((e) => (e.sharesHundredths = 1 + rand(1000)));
      } else if (method === 'adjustment') {
        entries.forEach(
          (e) => (e.adjustmentMinor = rand(3) === 0 ? null : rand(amount) - Math.floor(amount / 3)),
        );
      }

      const ts = computeSplit(amount, method, entries);
      const db = await sql(amount, method, entries);
      if (ts.ok) {
        expect(db, `${method} ${amount} ${JSON.stringify(entries)}`).toEqual(
          ts.shares.map((s) => s.shareMinor),
        );
        compared++;
      } else {
        expect(db, `${method} ${amount} ${JSON.stringify(entries)} (${ts.error.code})`).toBe('error');
        errors++;
      }
    }
    expect(compared).toBeGreaterThan(150);
    expect(errors).toBeGreaterThan(5);
  }, 60_000);

  it('rejects duplicates, empty lists and malformed entries', async () => {
    const id = '00000000-0000-4000-8000-000000000001';
    expect(await sql(100, 'equal', [])).toBe('error');
    expect(await sql(100, 'equal', [{ participantId: id }, { participantId: id }])).toBe('error');
    expect(await sql(100, 'equal', [{ participantId: 'nope' }])).toBe('error');
    expect(await sql(0, 'equal', [{ participantId: id }])).toBe('error');
    await expect(
      db.query(
        `select * from private.compute_splits(100, 'exact', '[{"participant_id": "${id}", "exact_minor": 1.5}]')`,
      ),
    ).rejects.toMatchObject(USER_ERROR);
    await expect(
      db.query(
        `select * from private.compute_splits(100, 'exact', '[{"participant_id": "${id}", "exact_minor": "100"}]')`,
      ),
    ).rejects.toMatchObject(USER_ERROR);
  });
});

describe('create_expense', () => {
  it('creates an equal split with the extra paisa on the first person', async () => {
    const id = await createAs(u.member, payload());
    const [expense] = await rows<{
      created_by: string;
      updated_by: string;
      amount_minor: string;
      split_method: string;
    }>(
      db,
      u.member,
      `select created_by, updated_by, amount_minor::text, split_method from public.expenses where id = $1`,
      [id],
    );
    expect(expense).toEqual({
      created_by: u.member,
      updated_by: u.member,
      amount_minor: '100000',
      split_method: 'equal',
    });
    expect((await splitsOf(id)).map((s) => [s.participant_id, s.position, s.share_minor])).toEqual([
      [p.member, 0, '33334'],
      [p.admin, 1, '33333'],
      [p.owner, 2, '33333'],
    ]);
  });

  it('stores method inputs (percentages, shares, adjustments)', async () => {
    const pct = await createAs(
      u.member,
      payload({
        amount_minor: 1000,
        split_method: 'percentage',
        splits: [
          { participant_id: p.member, percent_bp: 3333 },
          { participant_id: p.admin, percent_bp: 6667 },
        ],
      }),
    );
    expect((await splitsOf(pct)).map((s) => [s.share_minor, s.input_percent_bp])).toEqual([
      ['333', 3333],
      ['667', 6667],
    ]);

    const shares = await createAs(
      u.member,
      payload({
        amount_minor: 500,
        split_method: 'shares',
        splits: [
          { participant_id: p.member, shares_hundredths: 150 },
          { participant_id: p.admin, shares_hundredths: 100 },
        ],
      }),
    );
    expect((await splitsOf(shares)).map((s) => [s.share_minor, s.input_shares])).toEqual([
      ['300', '1.50'],
      ['200', '1.00'],
    ]);

    const adj = await createAs(
      u.member,
      payload({
        amount_minor: 10000,
        split_method: 'adjustment',
        splits: [
          { participant_id: p.member, adjustment_minor: 2000 },
          { participant_id: p.admin, adjustment_minor: null },
        ],
      }),
    );
    expect((await splitsOf(adj)).map((s) => [s.share_minor, s.input_adjustment_minor])).toEqual([
      ['6000', '2000'],
      ['4000', '0'],
    ]);
  });

  it('supports adding on behalf of another payer and including guests', async () => {
    await clearNotifications();
    const id = await createAs(
      u.member,
      payload({
        title: 'Cab',
        amount_minor: 90000,
        paid_by_participant_id: p.admin,
        splits: [{ participant_id: p.admin }, { participant_id: p.guest }, { participant_id: p.member2 }],
      }),
    );
    const [expense] = await rows<{ created_by: string; paid_by_participant_id: string }>(
      db,
      u.admin,
      `select created_by, paid_by_participant_id from public.expenses where id = $1`,
      [id],
    );
    expect(expense).toEqual({ created_by: u.member, paid_by_participant_id: p.admin });

    const onBehalf = await notifications(u.admin, 'expense_on_behalf');
    expect(onBehalf).toEqual([
      {
        title: 'Meera Member recorded an expense paid by you',
        body: 'Cab · ₹900.00',
        link: `/w/${ws}/expenses/${id}`,
      },
    ]);
    expect(await notifications(u.admin, 'expense_created')).toEqual([]);
    expect(await notifications(u.member2, 'expense_created')).toEqual([
      {
        title: 'Meera Member added “Cab”',
        body: 'Total ₹900.00 · your share ₹300.00',
        link: `/w/${ws}/expenses/${id}`,
      },
    ]);
    expect(await notifications(u.member, 'expense_created')).toEqual([]);
  });

  it('allows former members as participants but does not notify them', async () => {
    await clearNotifications();
    await createAs(
      u.member,
      payload({ splits: [{ participant_id: p.member }, { participant_id: p.former }] }),
    );
    expect(await notifications(u.former, 'expense_created')).toEqual([]);
  });

  it('validates amounts, totals and inputs', async () => {
    for (const bad of [
      payload({ amount_minor: 0 }),
      payload({ amount_minor: -100 }),
      payload({ amount_minor: 10.5 }),
      payload({ amount_minor: 1_000_000_000_000 }),
      payload({ title: '   ' }),
      payload({ expense_date: '2026-02-30' }),
      payload({ expense_date: '1999-12-31' }),
      payload({ split_method: 'magic' as SplitMethod }),
      payload({ splits: [] }),
      payload({
        split_method: 'percentage',
        splits: [
          { participant_id: p.member, percent_bp: 5000 },
          { participant_id: p.admin, percent_bp: 4000 },
        ],
      }),
      payload({
        split_method: 'exact',
        splits: [
          { participant_id: p.member, exact_minor: 50000 },
          { participant_id: p.admin, exact_minor: 40000 },
        ],
      }),
      payload({ split_method: 'shares', splits: [{ participant_id: p.member, shares_hundredths: 0 }] }),
      payload({ splits: [{ participant_id: p.member }, { participant_id: p.member }] }),
    ]) {
      await expect(createAs(u.member, bad), JSON.stringify(bad)).rejects.toMatchObject(USER_ERROR);
    }
  });

  it('rejects references to other workspaces and archived entities', async () => {
    const foreignCategory = await categoryOf(db, otherWs);
    const { rows: pm } = await db.query<{ id: string }>(
      `insert into public.payment_methods (workspace_id, name) values ($1, 'Xavier card') returning id`,
      [otherWs],
    );
    for (const bad of [
      payload({ paid_by_participant_id: p.outsider }),
      payload({ splits: [{ participant_id: p.member }, { participant_id: p.outsider }] }),
      payload({ category_id: foreignCategory }),
      payload({ payment_method_id: pm[0]!.id }),
      payload({ splits: [{ participant_id: p.archivedGuest }] }),
      payload({ paid_by_participant_id: p.archivedGuest }),
    ]) {
      await expect(createAs(u.member, bad), JSON.stringify(bad)).rejects.toMatchObject(USER_ERROR);
    }
  });

  it('accepts system payment methods and trims text', async () => {
    const { rows: cash } = await db.query<{ id: string }>(
      `select id from public.payment_methods where name = 'Cash'`,
    );
    const id = await createAs(
      u.member,
      payload({
        title: '  Lunch  ',
        description: '  ',
        notes: ' paid in cash ',
        payment_method_id: cash[0]!.id,
      }),
    );
    const { rows: saved } = await db.query(
      `select title, description, notes, payment_method_id from public.expenses where id = $1`,
      [id],
    );
    expect(saved[0]).toEqual({
      title: 'Lunch',
      description: null,
      notes: 'paid in cash',
      payment_method_id: cash[0]!.id,
    });
  });

  it('is limited to active members of active workspaces', async () => {
    await expect(createAs(u.outsider, payload())).rejects.toMatchObject(DENIED);
    await expect(createAs(u.former, payload())).rejects.toMatchObject(DENIED);
    const archived = await createWorkspace(db, u.owner, 'Old Trip');
    const ownerP = await participantOf(db, archived, u.owner);
    await db.query(`update public.workspaces set archived_at = now() where id = $1`, [archived]);
    await expect(
      createAs(
        u.owner,
        payload({
          category_id: await categoryOf(db, archived),
          paid_by_participant_id: ownerP,
          splits: [{ participant_id: ownerP }],
        }),
        archived,
      ),
    ).rejects.toMatchObject({ code: 'P0001', message: 'This workspace is archived and read-only.' });
  });
});

describe('update_expense', () => {
  let id = '';

  it('lets the creator edit and replaces the splits', async () => {
    id = await createAs(u.member, payload({ paid_by_participant_id: p.admin }));
    await clearNotifications();
    await updateAs(
      u.member,
      id,
      payload({
        title: 'Dinner (edited)',
        amount_minor: 60000,
        paid_by_participant_id: p.admin,
        split_method: 'exact',
        splits: [
          { participant_id: p.member, exact_minor: 10000 },
          { participant_id: p.member2, exact_minor: 50000 },
        ],
      }),
    );
    expect((await splitsOf(id)).map((s) => [s.participant_id, s.share_minor])).toEqual([
      [p.member, '10000'],
      [p.member2, '50000'],
    ]);
    // owner was removed from the split → still told; admin (payer) and member2 too; not the actor.
    for (const user of [u.owner, u.admin, u.member2]) {
      expect(await notifications(user, 'expense_updated'), user).toHaveLength(1);
    }
    expect(await notifications(u.member, 'expense_updated')).toEqual([]);
  });

  it('lets the payer edit; other members need edit_any_expense', async () => {
    await updateAs(u.admin, id, payload({ title: 'By payer', paid_by_participant_id: p.admin }));
    const other = await createAs(u.member, payload());
    await expect(updateAs(u.member2, other, payload())).rejects.toMatchObject(DENIED);
    await db.query(
      `update public.workspace_settings set members_can_edit_any_expense = true where workspace_id = $1`,
      [ws],
    );
    await updateAs(u.member2, other, payload({ title: 'Anyone may edit' }));
    await db.query(
      `update public.workspace_settings set members_can_edit_any_expense = false where workspace_id = $1`,
      [ws],
    );
    await expect(updateAs(u.outsider, other, payload())).rejects.toMatchObject(USER_ERROR);
  });

  it('only rewrites splits when they change', async () => {
    const before = await db.query<{ count: number }>(
      `select count(*)::int as count from public.audit_logs where entity_type = 'expense_splits'`,
    );
    await updateAs(u.admin, id, payload({ title: 'Just a rename', paid_by_participant_id: p.admin }));
    const after = await db.query<{ count: number }>(
      `select count(*)::int as count from public.audit_logs where entity_type = 'expense_splits'`,
    );
    expect(after.rows[0]!.count).toBe(before.rows[0]!.count);
  });

  it('rejects stale edits (optimistic concurrency)', async () => {
    const { rows: current } = await db.query<{ updated_at: string }>(
      `select updated_at::text as updated_at from public.expenses where id = $1`,
      [id],
    );
    await updateAs(
      u.admin,
      id,
      payload({ title: 'Fresh', paid_by_participant_id: p.admin }),
      current[0]!.updated_at,
    );
    await expect(
      updateAs(
        u.admin,
        id,
        payload({ title: 'Stale', paid_by_participant_id: p.admin }),
        current[0]!.updated_at,
      ),
    ).rejects.toMatchObject({ code: 'P0001', message: expect.stringContaining('Someone else changed') });
  });

  it('keeps archived participants and categories that were already on the expense', async () => {
    const withGuest = await createAs(
      u.member,
      payload({
        category_id: foodCategory,
        splits: [{ participant_id: p.member }, { participant_id: p.guest }],
      }),
    );
    await db.query(`update public.participants set archived_at = now() where id = $1`, [p.guest]);
    await db.query(`update public.expense_categories set archived_at = now() where id = $1`, [foodCategory]);
    await updateAs(
      u.member,
      withGuest,
      payload({
        title: 'Still fine',
        category_id: foodCategory,
        splits: [{ participant_id: p.member }, { participant_id: p.guest }],
      }),
    );
    await expect(createAs(u.member, payload({ category_id: foodCategory }))).rejects.toMatchObject(
      USER_ERROR,
    );
    await db.query(`update public.participants set archived_at = null where id = $1`, [p.guest]);
    await db.query(`update public.expense_categories set archived_at = null where id = $1`, [foodCategory]);
  });
});

describe('delete_expense / restore_expense', () => {
  it('creator can delete own expenses (when allowed) and restore them', async () => {
    const id = await createAs(u.member, payload());
    await clearNotifications();
    await expect(rows(db, u.member2, `select public.delete_expense($1)`, [id])).rejects.toMatchObject(DENIED);
    await rows(db, u.member, `select public.delete_expense($1)`, [id]);
    expect(await notifications(u.admin, 'expense_deleted')).toHaveLength(1);
    expect(await rows(db, u.member2, `select 1 from public.expenses where id = $1`, [id])).toHaveLength(0);
    expect(await rows(db, u.member, `select 1 from public.expenses where id = $1`, [id])).toHaveLength(1);
    await expect(rows(db, u.member, `select public.delete_expense($1)`, [id])).rejects.toMatchObject(
      USER_ERROR,
    );
    await expect(updateAs(u.member, id, payload())).rejects.toMatchObject(USER_ERROR);

    await rows(db, u.member, `select public.restore_expense($1)`, [id]);
    expect(await rows(db, u.member2, `select 1 from public.expenses where id = $1`, [id])).toHaveLength(1);
    const { rows: actions } = await db.query<{ action: string }>(
      `select action from public.audit_logs where entity_type = 'expenses' and entity_id = $1 order by id`,
      [id],
    );
    expect(actions.map((a) => a.action)).toEqual(['insert', 'soft_delete', 'restore']);
  });

  it('respects members_can_delete_own_expense; admins can always delete', async () => {
    const id = await createAs(u.member, payload());
    await db.query(
      `update public.workspace_settings set members_can_delete_own_expense = false where workspace_id = $1`,
      [ws],
    );
    await expect(rows(db, u.member, `select public.delete_expense($1)`, [id])).rejects.toMatchObject(DENIED);
    await rows(db, u.admin, `select public.delete_expense($1)`, [id]);
    await rows(db, u.admin, `select public.restore_expense($1)`, [id]);
    await db.query(
      `update public.workspace_settings set members_can_delete_own_expense = true where workspace_id = $1`,
      [ws],
    );
    await expect(rows(db, u.outsider, `select public.delete_expense($1)`, [id])).rejects.toMatchObject(
      USER_ERROR,
    );
  });
});

describe('list_expenses', () => {
  let listWs = '';
  const lp = { owner: '', member: '', guest: '' };
  const lu = { owner: '', member: '' };

  beforeAll(async () => {
    lu.owner = await createUser(db, 'Lata Lister', 'lata@example.com');
    lu.member = await createUser(db, 'Nikhil Lister', 'nikhil@example.com');
    listWs = await createWorkspace(db, lu.owner, 'Listing');
    await addMember(db, listWs, lu.member);
    lp.owner = await participantOf(db, listWs, lu.owner);
    lp.member = await participantOf(db, listWs, lu.member);
    const guest = await db.query<{ id: string }>(
      `insert into public.participants (workspace_id, display_name) values ($1, 'Guest') returning id`,
      [listWs],
    );
    lp.guest = guest.rows[0]!.id;
    const cat = await categoryOf(db, listWs);
    const food = await categoryOf(db, listWs, 'Food & Dining');
    const entries: Array<[string, number, string, string, string[]]> = [
      ['Groceries at 50% off', 12000, '2026-11-01', cat, [lp.owner, lp.member]],
      ['Pizza night', 4500, '2026-11-05', food, [lp.owner, lp.guest]],
      ['Taxi to airport', 80000, '2026-11-10', cat, [lp.member]],
      ['Hotel booking', 250000, '2026-11-20', cat, [lp.owner, lp.member, lp.guest]],
    ];
    for (const [title, amount, date, categoryId, people] of entries) {
      await rows(db, lu.owner, `select public.create_expense($1, $2::jsonb)`, [
        listWs,
        JSON.stringify({
          title,
          amount_minor: amount,
          expense_date: date,
          category_id: categoryId,
          paid_by_participant_id: lp.owner,
          split_method: 'equal',
          splits: people.map((participant_id) => ({ participant_id })),
          notes: title === 'Pizza night' ? 'margherita and farmhouse' : null,
        }),
      ]);
    }
  });

  type Row = {
    title: string;
    total_count: string;
    total_amount_minor: string;
    my_share_minor: string | null;
    participant_count: number;
  };
  const list = (userId: string, args: Record<string, unknown> = {}) => {
    const names = Object.keys(args);
    const sql = `select title, total_count::text, total_amount_minor::text, my_share_minor::text, participant_count
                   from public.list_expenses(p_workspace_id => $1${names.map((n, i) => `, ${n} => $${i + 2}`).join('')})`;
    return rows<Row>(db, userId, sql, [listWs, ...Object.values(args)]);
  };

  it('lists newest first with totals and my share', async () => {
    const result = await list(lu.member);
    expect(result.map((r) => r.title)).toEqual([
      'Hotel booking',
      'Taxi to airport',
      'Pizza night',
      'Groceries at 50% off',
    ]);
    expect(result[0]).toMatchObject({
      total_count: '4',
      total_amount_minor: '346500',
      my_share_minor: '83333',
      participant_count: 3,
    });
    expect(result[2]!.my_share_minor).toBeNull();
  });

  it('filters by search, category, person, dates and amounts', async () => {
    expect((await list(lu.member, { p_search: 'pizza' })).map((r) => r.title)).toEqual(['Pizza night']);
    expect((await list(lu.member, { p_search: 'farmhouse' })).map((r) => r.title)).toEqual(['Pizza night']);
    expect((await list(lu.member, { p_search: '50%' })).map((r) => r.title)).toEqual([
      'Groceries at 50% off',
    ]);
    expect((await list(lu.member, { p_search: '%' })).map((r) => r.title)).toEqual(['Groceries at 50% off']);
    expect(await list(lu.member, { p_search: '_' })).toHaveLength(0);
    expect((await list(lu.member, { p_participant_id: lp.guest })).map((r) => r.title)).toEqual([
      'Hotel booking',
      'Pizza night',
    ]);
    expect(
      (await list(lu.member, { p_date_from: '2026-11-05', p_date_to: '2026-11-10' })).map((r) => r.title),
    ).toEqual(['Taxi to airport', 'Pizza night']);
    expect(
      (await list(lu.member, { p_min_amount: 10000, p_max_amount: 100000 })).map((r) => r.title),
    ).toEqual(['Taxi to airport', 'Groceries at 50% off']);
    const food = await categoryOf(db, listWs, 'Food & Dining');
    expect((await list(lu.member, { p_category_id: food })).map((r) => r.title)).toEqual(['Pizza night']);
  });

  it('sorts and paginates', async () => {
    expect((await list(lu.member, { p_sort: 'amount_asc' })).map((r) => r.title)[0]).toBe('Pizza night');
    expect((await list(lu.member, { p_sort: 'date_asc' })).map((r) => r.title)[0]).toBe(
      'Groceries at 50% off',
    );
    const page = await list(lu.member, { p_limit: 2, p_offset: 2 });
    expect(page.map((r) => r.title)).toEqual(['Pizza night', 'Groceries at 50% off']);
    expect(page[0]!.total_count).toBe('4');
  });

  it('shows deleted expenses only to their creator and admins, and denies outsiders', async () => {
    const [target] = await rows<{ id: string }>(
      db,
      lu.owner,
      `select id from public.expenses where title = 'Taxi to airport'`,
    );
    await rows(db, lu.owner, `select public.delete_expense($1)`, [target!.id]);
    expect((await list(lu.member)).map((r) => r.title)).not.toContain('Taxi to airport');
    expect(await list(lu.member, { p_deleted: true })).toHaveLength(0);
    expect((await list(lu.owner, { p_deleted: true })).map((r) => r.title)).toEqual(['Taxi to airport']);
    await expect(list(u.outsider)).rejects.toMatchObject(DENIED);
  });
});

describe('expense_history', () => {
  it('returns row and split changes with actor names; hidden from outsiders', async () => {
    const id = await createAs(u.member, payload({ title: 'History' }));
    await updateAs(u.member, id, payload({ title: 'History v2', splits: [{ participant_id: p.member }] }));
    const history = await rows<{ entity_type: string; action: string; actor_name: string }>(
      db,
      u.member2,
      `select entity_type, action, actor_name from public.expense_history($1)`,
      [id],
    );
    expect(history.filter((h) => h.entity_type === 'expenses').map((h) => h.action)).toEqual([
      'insert',
      'update',
    ]);
    expect(history.filter((h) => h.entity_type === 'expense_splits' && h.action === 'delete')).toHaveLength(
      3,
    );
    expect(history.filter((h) => h.entity_type === 'expense_splits' && h.action === 'insert')).toHaveLength(
      4,
    );
    expect(new Set(history.map((h) => h.actor_name))).toEqual(new Set(['Meera Member']));
    await expect(
      rows(db, u.outsider, `select * from public.expense_history($1)`, [id]),
    ).rejects.toMatchObject(USER_ERROR);
  });
});

describe('receipts', () => {
  it('allows at most 10 per expense', async () => {
    const id = await createAs(u.member, payload({ title: 'Receipts' }));
    for (let i = 0; i < 10; i++) {
      expect(
        await affected(
          db,
          u.member,
          `insert into public.receipts (expense_id, workspace_id, storage_path, file_name, mime_type, size_bytes)
           values ($1, $2, $3, 'r.jpg', 'image/jpeg', 100)`,
          [id, ws, `${ws}/${id}/${i}.jpg`],
        ),
      ).toBe(1);
    }
    await expect(
      affected(
        db,
        u.member,
        `insert into public.receipts (expense_id, workspace_id, storage_path, file_name, mime_type, size_bytes)
         values ($1, $2, $3, 'r.jpg', 'image/jpeg', 100)`,
        [id, ws, `${ws}/${id}/11.jpg`],
      ),
    ).rejects.toMatchObject({ code: 'P0001', message: 'An expense can have at most 10 receipts.' });
  });
});
