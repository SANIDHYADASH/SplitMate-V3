import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { categoryOf, createTestDb, createUser, createWorkspace, participantOf } from './harness';

let db: PGlite;

beforeAll(async () => {
  db = await createTestDb();
  // Realistic statistics so the planner's choices mean something.
  const owner = await createUser(db, 'Perf Owner', 'perf@example.com');
  const ws = await createWorkspace(db, owner, 'Perf');
  const payer = await participantOf(db, ws, owner);
  const category = await categoryOf(db, ws);
  await db.query(
    `with e as (
       insert into public.expenses (workspace_id, title, amount_minor, category_id, expense_date, paid_by_participant_id, split_method)
       select $1, 'Expense ' || md5(g::text), 100 + g, $2, date '2026-01-01' + (g % 300), $3, 'exact'
         from generate_series(1, 3000) g
       returning id, workspace_id, amount_minor
     )
     insert into public.expense_splits (expense_id, workspace_id, participant_id, position, share_minor)
     select e.id, e.workspace_id, $3, 0, e.amount_minor from e`,
    [ws, category, payer],
  );
  await db.exec('analyze');
});

afterAll(async () => {
  await db?.close();
});

// Tables are empty here, so force the planner off sequential (and, for GIN, plain index) scans.
async function plan(sql: string, bitmapOnly = false): Promise<string> {
  return db.transaction(async (tx) => {
    await tx.exec('set local enable_seqscan = off');
    if (bitmapOnly) await tx.exec('set local enable_indexscan = off');
    const result = await tx.query<{ 'QUERY PLAN': string }>(`explain ${sql}`);
    return result.rows.map((r) => r['QUERY PLAN']).join('\n');
  });
}

describe('indexes', () => {
  it('backs every foreign key with an index (audit actor columns excepted)', async () => {
    // A FK is covered when an index leads with one of its columns (not just workspace_id).
    const result = await db.query<{ name: string }>(`
      select c.conrelid::regclass::text || '.' || c.conname as name
        from pg_constraint c
       where c.contype = 'f' and c.connamespace = 'public'::regnamespace
         and not exists (
           select 1 from pg_index i
            where i.indrelid = c.conrelid
              and i.indkey[0] = any (c.conkey)
              and (
                cardinality(c.conkey) = 1
                or i.indkey[1] = any (c.conkey)
                or i.indkey[0] <> (select a.attnum from pg_attribute a
                                    where a.attrelid = c.conrelid and a.attname = 'workspace_id')
              )
         )
       order by 1`);
    // Only touched when a profile is deleted (account deletion), so not worth the write cost.
    expect(result.rows.map((r) => r.name)).toEqual([
      'expenses.expenses_deleted_by_fkey',
      'expenses.expenses_updated_by_fkey',
      'settlements.settlements_deleted_by_fkey',
      'settlements.settlements_updated_by_fkey',
    ]);
  });

  it('uses indexes for the hot paths', async () => {
    const ws = `'00000000-0000-0000-0000-000000000001'::uuid`;
    expect(
      await plan(
        `select * from public.expenses where workspace_id = ${ws} and deleted_at is null order by expense_date desc, created_at desc limit 50`,
      ),
    ).toContain('expenses_workspace_date_idx');
    expect(await plan(`select id from public.expenses where lower(title) like '%dinner%'`, true)).toContain(
      'expenses_title_trgm_idx',
    );
    expect(
      await plan(`select id from public.participants where name_normalized like '%ravi%'`, true),
    ).toContain('participants_name_trgm_idx');
    expect(
      await plan(
        `select id from public.notifications where user_id = ${ws} order by created_at desc limit 20`,
      ),
    ).toContain('notifications_user_created_idx');
    expect(
      await plan(`select count(*) from public.notifications where user_id = ${ws} and read_at is null`),
    ).toMatch(/notifications_user_(unread|created)_idx/);
    expect(
      await plan(`select sum(s.share_minor) from public.expense_splits s where s.participant_id = ${ws}`),
    ).toContain('expense_splits_participant_idx');
  });
});
