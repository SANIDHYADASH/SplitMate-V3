import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  addMember,
  createExpense,
  createTestDb,
  createUser,
  createWorkspace,
  participantOf,
  rows,
} from './harness';

type Hit = { kind: string; id: string; workspace_id: string | null; title: string; subtitle: string | null };

let db: PGlite;
const u = { alice: '', bob: '', carol: '' };
let trip = '';
let secret = '';
const ids = { liveExpense: '', deletedExpense: '', secretExpense: '' };

async function search(userId: string | null, query: string, limit?: number): Promise<Hit[]> {
  return rows<Hit>(
    db,
    userId,
    limit === undefined ? `select * from public.search_all($1)` : `select * from public.search_all($1, $2)`,
    limit === undefined ? [query] : [query, limit],
  );
}

beforeAll(async () => {
  db = await createTestDb();
  u.alice = await createUser(db, 'Alice Rao', 'alice@example.com');
  u.bob = await createUser(db, 'Bob Mehta', 'bob@example.com');
  u.carol = await createUser(db, 'Carol Iyer', 'carol@example.com');
  trip = await createWorkspace(db, u.alice, 'Goa Trip');
  secret = await createWorkspace(db, u.carol, 'Carol Flat');
  await addMember(db, trip, u.bob);

  const alice = await participantOf(db, trip, u.alice);
  const bob = await participantOf(db, trip, u.bob);
  const carol = await participantOf(db, secret, u.carol);
  ids.liveExpense = await createExpense(db, {
    workspaceId: trip,
    createdBy: u.alice,
    paidBy: alice,
    amountMinor: 120000,
    splits: [
      { participantId: alice, shareMinor: 60000 },
      { participantId: bob, shareMinor: 60000 },
    ],
    title: 'Beach shack dinner',
  });
  ids.deletedExpense = await createExpense(db, {
    workspaceId: trip,
    createdBy: u.alice,
    paidBy: alice,
    amountMinor: 5000,
    splits: [{ participantId: alice, shareMinor: 5000 }],
    title: 'Beach towels',
    deleted: true,
  });
  ids.secretExpense = await createExpense(db, {
    workspaceId: secret,
    createdBy: u.carol,
    paidBy: carol,
    amountMinor: 9000,
    splits: [{ participantId: carol, shareMinor: 9000 }],
    title: 'Beach umbrella',
  });
  await db.query(
    `insert into public.settlements (workspace_id, from_participant_id, to_participant_id, amount_minor, settled_on, notes)
     values ($1, $2, $3, 60000, current_date, 'UPI for the shack')`,
    [trip, bob, alice],
  );
  await db.query(
    `insert into public.budgets (scope, owner_user_id, name, amount_minor, period, start_date)
     values ('personal', $1, 'Beach fund', 500000, 'monthly', date_trunc('month', current_date)::date),
            ('personal', $2, 'Beach secret', 500000, 'monthly', date_trunc('month', current_date)::date)`,
    [u.bob, u.carol],
  );
  await db.query(
    `insert into public.participants (workspace_id, display_name) values ($1, 'Beach guide Ravi')`,
    [trip],
  );
});

afterAll(async () => {
  await db?.close();
});

describe('search_all', () => {
  it('finds live expenses in my workspaces only', async () => {
    const hits = await search(u.bob, 'beach');
    const expenses = hits.filter((h) => h.kind === 'expense').map((h) => h.id);
    expect(expenses).toEqual([ids.liveExpense]);
    expect(expenses).not.toContain(ids.deletedExpense);
    expect(expenses).not.toContain(ids.secretExpense);
  });

  it('only returns my personal budgets', async () => {
    const budgets = (await search(u.bob, 'beach')).filter((h) => h.kind === 'budget').map((h) => h.title);
    expect(budgets).toEqual(['Beach fund']);
    const alice = (await search(u.alice, 'beach')).filter((h) => h.kind === 'budget');
    expect(alice).toEqual([]);
  });

  it('matches workspaces, participants, categories and settlements', async () => {
    expect((await search(u.bob, 'goa')).map((h) => [h.kind, h.title])).toContainEqual([
      'workspace',
      'Goa Trip',
    ]);
    expect((await search(u.bob, 'ravi')).map((h) => [h.kind, h.subtitle])).toContainEqual([
      'participant',
      'Guest',
    ]);
    expect((await search(u.bob, 'groceries')).map((h) => h.kind)).toContain('category');
    const settlement = (await search(u.bob, 'shack')).find((h) => h.kind === 'settlement');
    expect(settlement?.title).toBe('Bob Mehta → Alice Rao');
  });

  it('treats LIKE wildcards literally and ignores very short queries', async () => {
    expect(await search(u.bob, '%%')).toEqual([]);
    expect(await search(u.bob, '__')).toEqual([]);
    expect(await search(u.bob, 'b')).toEqual([]);
  });

  it('caps results per kind', async () => {
    for (let i = 0; i < 5; i += 1) {
      await db.query(`insert into public.participants (workspace_id, display_name) values ($1, $2)`, [
        trip,
        `Zed ${i}`,
      ]);
    }
    expect(await search(u.bob, 'zed', 3)).toHaveLength(3);
  });

  it('hides workspaces after leaving', async () => {
    await db.query(
      `update public.workspace_members set status = 'left', left_at = now() where workspace_id = $1 and user_id = $2`,
      [trip, u.bob],
    );
    const hits = await search(u.bob, 'beach');
    expect(hits.filter((h) => h.workspace_id === trip && h.kind !== 'budget')).toEqual([]);
    await db.query(
      `update public.workspace_members set status = 'active', left_at = null where workspace_id = $1 and user_id = $2`,
      [trip, u.bob],
    );
  });

  it('rejects anonymous callers', async () => {
    await expect(search(null, 'beach')).rejects.toMatchObject({ code: '42501' });
  });
});
