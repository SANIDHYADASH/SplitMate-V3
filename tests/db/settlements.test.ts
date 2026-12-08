import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { computeNetBalances, computePairwiseDebts, type LedgerExpense } from '@/lib/domain/balances';
import {
  addMember,
  affected,
  createExpense,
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
const p = { owner: '', admin: '', member: '', member2: '', guest: '', outsider: '' };
let ws = '';
let otherWs = '';
const ledger: LedgerExpense[] = [];

type Payload = {
  from_participant_id: string;
  to_participant_id: string;
  amount_minor: number | string;
  settled_on: string;
  payment_method_id?: string | null;
  notes?: string | null;
};

function payload(overrides: Partial<Payload> = {}): Payload {
  return {
    from_participant_id: p.member,
    to_participant_id: p.owner,
    amount_minor: 1000,
    settled_on: '2026-12-05',
    ...overrides,
  };
}

async function record(userId: string, body: Payload, workspaceId = ws): Promise<string> {
  const [row] = await rows<{ id: string }>(
    db,
    userId,
    `select public.record_settlement($1, $2::jsonb) as id`,
    [workspaceId, JSON.stringify(body)],
  );
  return row!.id;
}

type BalanceRow = { participant_id: string; net_minor: number; paid_minor: number; owed_minor: number };

async function balances(userId = u.member): Promise<Map<string, number>> {
  const result = await rows<BalanceRow>(db, userId, `select * from public.workspace_balances($1)`, [ws]);
  return new Map(result.map((r) => [r.participant_id, Number(r.net_minor)]));
}

async function pairwise(userId = u.member) {
  const result = await rows<{ debtor_id: string; creditor_id: string; amount_minor: string }>(
    db,
    userId,
    `select * from public.pairwise_balances($1)`,
    [ws],
  );
  return result.map((r) => ({
    fromParticipantId: r.debtor_id,
    toParticipantId: r.creditor_id,
    amountMinor: Number(r.amount_minor),
  }));
}

async function ledgerSettlements() {
  const result = await db.query<{
    from_participant_id: string;
    to_participant_id: string;
    amount_minor: string;
    deleted_at: string | null;
  }>(
    `select from_participant_id, to_participant_id, amount_minor::text, deleted_at from public.settlements where workspace_id = $1`,
    [ws],
  );
  return result.rows.map((r) => ({
    from: r.from_participant_id,
    to: r.to_participant_id,
    amountMinor: Number(r.amount_minor),
    voided: r.deleted_at !== null,
  }));
}

async function expectParity() {
  const settlements = await ledgerSettlements();
  const sqlNet = await balances();
  const tsNet = computeNetBalances(ledger, settlements);
  for (const [id, net] of sqlNet) expect(net, id).toBe(tsNet.get(id) ?? 0);
  expect([...sqlNet.values()].reduce((a, b) => a + b, 0)).toBe(0);
  const sqlPairs = await pairwise();
  const tsPairs = computePairwiseDebts(ledger, settlements);
  const key = (t: { fromParticipantId: string; toParticipantId: string; amountMinor: number }) =>
    `${t.fromParticipantId}>${t.toParticipantId}:${t.amountMinor}`;
  expect(sqlPairs.map(key).sort()).toEqual(tsPairs.map(key).sort());
}

async function notifications(userId: string) {
  const result = await db.query<{ title: string; body: string; link: string }>(
    `select title, body, link from public.notifications where user_id = $1 and type = 'settlement_recorded' order by created_at, id`,
    [userId],
  );
  return result.rows;
}

async function addExpense(e: LedgerExpense & { deleted?: boolean }) {
  await createExpense(db, {
    workspaceId: ws,
    createdBy: u.owner,
    paidBy: e.paidBy,
    amountMinor: e.amountMinor,
    splits: e.splits,
    deleted: e.deleted,
  });
  ledger.push(e);
}

beforeAll(async () => {
  db = await createTestDb();
  u.owner = await createUser(db, 'Olivia Owner', 'olivia@example.com');
  u.admin = await createUser(db, 'Arjun Admin', 'arjun@example.com');
  u.member = await createUser(db, 'Meera Member', 'meera@example.com');
  u.member2 = await createUser(db, 'Mohan Member', 'mohan@example.com');
  u.outsider = await createUser(db, 'Xavier Outsider', 'xavier@example.com');

  ws = await createWorkspace(db, u.owner, 'Goa Trip');
  await addMember(db, ws, u.admin, 'admin');
  await addMember(db, ws, u.member);
  await addMember(db, ws, u.member2);
  otherWs = await createWorkspace(db, u.outsider, 'Xavier Flat');

  p.owner = await participantOf(db, ws, u.owner);
  p.admin = await participantOf(db, ws, u.admin);
  p.member = await participantOf(db, ws, u.member);
  p.member2 = await participantOf(db, ws, u.member2);
  p.outsider = await participantOf(db, otherWs, u.outsider);
  const guest = await db.query<{ id: string }>(
    `insert into public.participants (workspace_id, display_name, created_by) values ($1, 'Gita Guest', $2) returning id`,
    [ws, u.owner],
  );
  p.guest = guest.rows[0]!.id;

  // Owner paid 4000 split four ways; member paid 900 for owner, member, guest; a deleted expense is ignored.
  await addExpense({
    paidBy: p.owner,
    amountMinor: 4000,
    splits: [
      { participantId: p.owner, shareMinor: 1000 },
      { participantId: p.admin, shareMinor: 1000 },
      { participantId: p.member, shareMinor: 1000 },
      { participantId: p.guest, shareMinor: 1000 },
    ],
  });
  await addExpense({
    paidBy: p.member,
    amountMinor: 900,
    splits: [
      { participantId: p.owner, shareMinor: 300 },
      { participantId: p.member, shareMinor: 300 },
      { participantId: p.guest, shareMinor: 300 },
    ],
  });
  await addExpense({
    paidBy: p.member2,
    amountMinor: 5000,
    deleted: true,
    splits: [{ participantId: p.owner, shareMinor: 5000 }],
  });
}, 120_000);

afterAll(async () => {
  await db?.close();
});

describe('balances', () => {
  it('computes paid, owed and net per participant (deleted expenses excluded)', async () => {
    const result = await rows<BalanceRow>(db, u.member, `select * from public.workspace_balances($1)`, [ws]);
    const byId = new Map(result.map((r) => [r.participant_id, r]));
    expect(byId.get(p.owner)).toMatchObject({ paid_minor: 4000, owed_minor: 1300, net_minor: 2700 });
    expect(byId.get(p.member)).toMatchObject({ paid_minor: 900, owed_minor: 1300, net_minor: -400 });
    expect(byId.get(p.member2)).toMatchObject({ paid_minor: 0, owed_minor: 0, net_minor: 0 });
    expect(byId.get(p.guest)).toMatchObject({ net_minor: -1300 });
    await expectParity();
  });

  it('nets pairwise debts', async () => {
    const pairs = await pairwise();
    const find = (from: string, to: string) =>
      pairs.find((x) => x.fromParticipantId === from && x.toParticipantId === to)?.amountMinor;
    // member owes owner 1000, owner owes member 300 → member owes owner 700.
    expect(find(p.member, p.owner)).toBe(700);
    expect(find(p.owner, p.member)).toBeUndefined();
    expect(find(p.guest, p.owner)).toBe(1000);
    expect(find(p.guest, p.member)).toBe(300);
    expect(find(p.admin, p.owner)).toBe(1000);
  });

  it('is only visible to members', async () => {
    await expect(
      rows(db, u.outsider, `select * from public.workspace_balances($1)`, [ws]),
    ).rejects.toMatchObject(DENIED);
    await expect(
      rows(db, u.outsider, `select * from public.pairwise_balances($1)`, [ws]),
    ).rejects.toMatchObject(DENIED);
    await expect(rows(db, null, `select * from public.workspace_balances($1)`, [ws])).rejects.toMatchObject(
      DENIED,
    );
  });

  it("returns the caller's balance in each workspace", async () => {
    const mine = await rows<{ workspace_id: string; net_minor: string }>(
      db,
      u.owner,
      `select workspace_id, net_minor::text from public.my_workspace_balances()`,
    );
    expect(mine).toEqual([{ workspace_id: ws, net_minor: '2700' }]);
  });
});

describe('record_settlement', () => {
  it('records a partial settlement, updates balances and notifies the other party', async () => {
    const id = await record(u.member, payload({ amount_minor: 300, notes: '  UPI  ' }));
    const [row] = (
      await db.query<{ recorded_by: string; notes: string; amount_minor: string }>(
        `select recorded_by, notes, amount_minor::text from public.settlements where id = $1`,
        [id],
      )
    ).rows;
    expect(row).toEqual({ recorded_by: u.member, notes: 'UPI', amount_minor: '300' });
    expect((await balances()).get(p.member)).toBe(-100);
    expect((await pairwise()).find((x) => x.fromParticipantId === p.member)?.amountMinor).toBe(400);
    const [n] = await notifications(u.owner);
    expect(n).toMatchObject({ title: 'Meera Member recorded a settlement', link: `/w/${ws}/settlements` });
    expect(n!.body).toContain('Meera Member paid Olivia Owner');
    expect(await notifications(u.member)).toEqual([]);
    await expectParity();
  });

  it('records a full settlement on behalf of a guest', async () => {
    await record(
      u.admin,
      payload({ from_participant_id: p.guest, to_participant_id: p.owner, amount_minor: 1000 }),
    );
    await record(
      u.admin,
      payload({ from_participant_id: p.guest, to_participant_id: p.member, amount_minor: 300 }),
    );
    expect((await balances()).get(p.guest)).toBe(0);
    expect((await pairwise()).some((x) => x.fromParticipantId === p.guest)).toBe(false);
    await expectParity();
  });

  it('allows over-payment, which flips the debt direction', async () => {
    const id = await record(u.member, payload({ amount_minor: 1000 }));
    const pairs = await pairwise();
    expect(
      pairs.find((x) => x.fromParticipantId === p.owner && x.toParticipantId === p.member)?.amountMinor,
    ).toBe(600);
    await expectParity();
    await rows(db, u.member, `select public.void_settlement($1)`, [id]);
  });

  it('validates the payload', async () => {
    const bad: Payload[] = [
      payload({ from_participant_id: p.owner }),
      payload({ from_participant_id: p.outsider }),
      payload({ to_participant_id: 'not-a-uuid' }),
      payload({ amount_minor: 0 }),
      payload({ amount_minor: -5 }),
      payload({ amount_minor: 10.5 }),
      payload({ amount_minor: '12' }),
      payload({ amount_minor: 1_000_000_000_000 }),
      payload({ settled_on: '2026-02-30' }),
      payload({ settled_on: '1999-12-31' }),
      payload({ settled_on: 'yesterday' }),
      payload({ payment_method_id: '00000000-0000-0000-0000-000000000000' }),
      payload({ notes: 'x'.repeat(501) }),
    ];
    for (const body of bad) {
      await expect(record(u.member, body), JSON.stringify(body)).rejects.toMatchObject(USER_ERROR);
    }
  });

  it('checks permissions', async () => {
    await expect(record(u.outsider, payload())).rejects.toMatchObject(DENIED);
    await expect(
      record(
        u.outsider,
        payload({ from_participant_id: p.outsider, to_participant_id: p.outsider }),
        otherWs,
      ),
    ).rejects.toMatchObject(USER_ERROR);
    await db.query(
      `update public.workspace_settings set members_can_record_settlements = false where workspace_id = $1`,
      [ws],
    );
    try {
      await expect(record(u.member, payload())).rejects.toMatchObject(DENIED);
      await record(u.admin, payload({ amount_minor: 1 }));
    } finally {
      await db.query(
        `update public.workspace_settings set members_can_record_settlements = true where workspace_id = $1`,
        [ws],
      );
    }
  });

  it('cannot write settlements directly', async () => {
    await expect(
      affected(
        db,
        u.member,
        `insert into public.settlements (workspace_id, from_participant_id, to_participant_id, amount_minor, settled_on)
         values ($1, $2, $3, 100, current_date)`,
        [ws, p.member, p.owner],
      ),
    ).rejects.toMatchObject(DENIED);
    await expect(
      affected(db, u.admin, `update public.settlements set amount_minor = 1`),
    ).rejects.toMatchObject(DENIED);
    await expect(affected(db, u.admin, `delete from public.settlements`)).rejects.toMatchObject(DENIED);
  });
});

describe('update, void and restore', () => {
  let id = '';
  beforeAll(async () => {
    id = await record(
      u.member2,
      payload({ from_participant_id: p.member2, to_participant_id: p.owner, amount_minor: 500 }),
    );
  });

  async function updatedAt() {
    return (
      await db.query<{ updated_at: string }>(
        `select updated_at::text from public.settlements where id = $1`,
        [id],
      )
    ).rows[0]!.updated_at;
  }

  it('lets the recorder edit with optimistic concurrency', async () => {
    const stamp = await updatedAt();
    await rows(db, u.member2, `select public.update_settlement($1, $2::jsonb, $3::timestamptz)`, [
      id,
      JSON.stringify(
        payload({ from_participant_id: p.member2, to_participant_id: p.owner, amount_minor: 450 }),
      ),
      stamp,
    ]);
    expect((await balances()).get(p.member2)).toBe(450);
    await expect(
      rows(db, u.member2, `select public.update_settlement($1, $2::jsonb, $3::timestamptz)`, [
        id,
        JSON.stringify(
          payload({ from_participant_id: p.member2, to_participant_id: p.owner, amount_minor: 400 }),
        ),
        stamp,
      ]),
    ).rejects.toMatchObject(USER_ERROR);
    await expectParity();
  });

  it('blocks other members but allows admins', async () => {
    const body = JSON.stringify(
      payload({ from_participant_id: p.member2, to_participant_id: p.owner, amount_minor: 500 }),
    );
    await expect(
      rows(db, u.member, `select public.update_settlement($1, $2::jsonb)`, [id, body]),
    ).rejects.toMatchObject(DENIED);
    await expect(rows(db, u.member, `select public.void_settlement($1)`, [id])).rejects.toMatchObject(DENIED);
    await expect(rows(db, u.outsider, `select public.void_settlement($1)`, [id])).rejects.toMatchObject(
      USER_ERROR,
    );
    await rows(db, u.admin, `select public.update_settlement($1, $2::jsonb)`, [id, body]);
    expect((await balances()).get(p.member2)).toBe(500);
  });

  it('voids and restores, hiding voided rows from other members', async () => {
    await rows(db, u.member2, `select public.void_settlement($1)`, [id]);
    expect((await balances()).get(p.member2)).toBe(0);
    await expectParity();
    expect(await rows(db, u.member, `select id from public.settlements where id = $1`, [id])).toEqual([]);
    expect(await rows(db, u.member2, `select id from public.settlements where id = $1`, [id])).toHaveLength(
      1,
    );
    expect(await rows(db, u.admin, `select id from public.settlements where id = $1`, [id])).toHaveLength(1);
    await expect(rows(db, u.member2, `select public.void_settlement($1)`, [id])).rejects.toMatchObject(
      USER_ERROR,
    );
    await expect(
      rows(db, u.member2, `select public.update_settlement($1, $2::jsonb)`, [id, JSON.stringify(payload())]),
    ).rejects.toMatchObject(USER_ERROR);

    await rows(db, u.member2, `select public.restore_settlement($1)`, [id]);
    expect((await balances()).get(p.member2)).toBe(500);
    await expect(rows(db, u.member2, `select public.restore_settlement($1)`, [id])).rejects.toMatchObject(
      USER_ERROR,
    );
    await expectParity();
  });

  it('keeps an audit trail', async () => {
    const actions = await rows<{ action: string }>(
      db,
      u.member,
      `select action from public.audit_logs where entity_type = 'settlements' and entity_id = $1 order by id`,
      [id],
    );
    expect(actions.map((a) => a.action)).toEqual(['insert', 'update', 'update', 'soft_delete', 'restore']);
  });

  it('is read-only once the workspace is archived', async () => {
    await db.query(`update public.workspaces set archived_at = now() where id = $1`, [ws]);
    try {
      await expect(record(u.owner, payload())).rejects.toMatchObject(USER_ERROR);
      await expect(rows(db, u.owner, `select public.void_settlement($1)`, [id])).rejects.toMatchObject(
        USER_ERROR,
      );
      expect((await balances(u.member)).size).toBeGreaterThan(0);
    } finally {
      await db.query(`update public.workspaces set archived_at = null where id = $1`, [ws]);
    }
  });
});

describe('record_settlements (batch)', () => {
  async function recordMany(userId: string, items: unknown, workspaceId = ws): Promise<string[]> {
    const [row] = await rows<{ ids: string[] }>(
      db,
      userId,
      `select public.record_settlements($1, $2::jsonb) as ids`,
      [workspaceId, JSON.stringify(items)],
    );
    return row!.ids;
  }

  async function settlementCount() {
    const result = await db.query<{ n: number }>(
      `select count(*)::int as n from public.settlements where workspace_id = $1`,
      [ws],
    );
    return result.rows[0]!.n;
  }

  it('records several payers → one receiver atomically with one grouped notification', async () => {
    const before = await balances();
    const ownerNotes = (await notifications(u.owner)).length;
    const memberNotes = (await notifications(u.member)).length;
    const adminNotes = (await notifications(u.admin)).length;
    const ids = await recordMany(u.admin, [
      payload({ from_participant_id: p.member, amount_minor: 2000, notes: 'Allowance' }),
      payload({ from_participant_id: p.member2, amount_minor: 2000, notes: 'Allowance' }),
      payload({ from_participant_id: p.guest, amount_minor: 2000, notes: 'Allowance' }),
    ]);
    expect(ids).toHaveLength(3);

    const after = await balances();
    expect(after.get(p.member)! - before.get(p.member)!).toBe(2000);
    expect(after.get(p.member2)! - before.get(p.member2)!).toBe(2000);
    expect(after.get(p.guest)! - before.get(p.guest)!).toBe(2000);
    expect(after.get(p.owner)! - before.get(p.owner)!).toBe(-6000);
    await expectParity();

    const ownerNew = (await notifications(u.owner)).slice(ownerNotes);
    expect(ownerNew).toEqual([
      {
        title: 'Arjun Admin recorded 3 settlements',
        body: 'Gita Guest, Meera Member, Mohan Member paid Olivia Owner ₹20.00 each',
        link: `/w/${ws}/settlements`,
      },
    ]);
    expect((await notifications(u.member)).length - memberNotes).toBe(1);
    expect((await notifications(u.admin)).length).toBe(adminNotes);

    for (const id of ids) await rows(db, u.admin, `select public.void_settlement($1)`, [id]);
  });

  it('records one payer → several receivers and reports the total for different amounts', async () => {
    const memberNotes = (await notifications(u.member)).length;
    const ids = await recordMany(u.owner, [
      payload({ from_participant_id: p.owner, to_participant_id: p.member, amount_minor: 150 }),
      payload({ from_participant_id: p.owner, to_participant_id: p.admin, amount_minor: 250 }),
    ]);
    const [n] = (await notifications(u.member)).slice(memberNotes);
    expect(n).toMatchObject({
      title: 'Olivia Owner recorded 2 settlements',
      body: 'Olivia Owner paid Arjun Admin, Meera Member ₹4.00 in total',
    });
    await expectParity();
    for (const id of ids) await rows(db, u.owner, `select public.void_settlement($1)`, [id]);
  });

  it('uses the single-settlement notification for one item', async () => {
    const ownerNotes = (await notifications(u.owner)).length;
    const [id] = await recordMany(u.member, [payload({ amount_minor: 100 })]);
    const [n] = (await notifications(u.owner)).slice(ownerNotes);
    expect(n).toMatchObject({ title: 'Meera Member recorded a settlement' });
    await rows(db, u.member, `select public.void_settlement($1)`, [id]);
  });

  it('rejects invalid batches and writes nothing', async () => {
    const before = await settlementCount();
    const bad: unknown[] = [
      null,
      {},
      [],
      Array.from({ length: 51 }, () => payload({ amount_minor: 1 })),
      // several payers and several receivers
      [
        payload({ from_participant_id: p.member, to_participant_id: p.owner }),
        payload({ from_participant_id: p.member2, to_participant_id: p.admin }),
      ],
      // same pair twice
      [payload(), payload()],
      // one invalid item rolls back the valid one
      [payload({ from_participant_id: p.member2 }), payload({ amount_minor: 0 })],
      [payload({ from_participant_id: p.owner })],
    ];
    for (const items of bad) {
      await expect(recordMany(u.admin, items), JSON.stringify(items)).rejects.toMatchObject(USER_ERROR);
    }
    expect(await settlementCount()).toBe(before);
  });

  it('checks permissions', async () => {
    await expect(recordMany(u.outsider, [payload()])).rejects.toMatchObject(DENIED);
    await db.query(
      `update public.workspace_settings set members_can_record_settlements = false where workspace_id = $1`,
      [ws],
    );
    try {
      await expect(recordMany(u.member, [payload()])).rejects.toMatchObject(DENIED);
    } finally {
      await db.query(
        `update public.workspace_settings set members_can_record_settlements = true where workspace_id = $1`,
        [ws],
      );
    }
  });
});
