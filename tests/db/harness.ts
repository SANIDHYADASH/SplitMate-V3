import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { PGlite, type Transaction } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';

const root = path.resolve(import.meta.dirname, '../..');
const migrationsDir = path.join(root, 'supabase', 'migrations');

export function migrationFiles(): string[] {
  return readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'))
    .sort();
}

/** Fresh in-memory Postgres with the Supabase shim and every migration applied in order. */
export async function createTestDb(): Promise<PGlite> {
  const db = await PGlite.create({ extensions: { pg_trgm } });
  await db.exec(readFileSync(path.join(import.meta.dirname, 'supabase-shim.sql'), 'utf8'));
  for (const file of migrationFiles()) {
    try {
      await db.exec(readFileSync(path.join(migrationsDir, file), 'utf8'));
    } catch (error) {
      throw new Error(`Migration ${file} failed: ${(error as Error).message}`, { cause: error });
    }
  }
  return db;
}

/** Runs `fn` in a transaction as the given user (role `authenticated`) or as `anon` when null. */
export async function asUser<T>(
  db: PGlite,
  userId: string | null,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    const claims = userId ? { sub: userId, role: 'authenticated' } : { role: 'anon' };
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
    await tx.exec(`set local role ${userId ? 'authenticated' : 'anon'}`);
    return fn(tx);
  });
}

export async function rows<T>(
  db: PGlite,
  userId: string | null,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  return asUser(db, userId, async (tx) => (await tx.query<T>(sql, params)).rows);
}

export async function affected(db: PGlite, userId: string | null, sql: string, params: unknown[] = []) {
  return asUser(db, userId, async (tx) => (await tx.query(sql, params)).affectedRows ?? 0);
}

// ───────────── fixtures (run as the superuser, i.e. bypassing RLS like the SQL editor) ─────────────

export async function createUser(db: PGlite, fullName: string, email: string): Promise<string> {
  const result = await db.query<{ id: string }>(
    `insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`,
    [email, JSON.stringify({ full_name: fullName })],
  );
  return result.rows[0]!.id;
}

export async function createWorkspace(db: PGlite, ownerId: string, name: string): Promise<string> {
  const result = await db.query<{ id: string }>(
    `insert into public.workspaces (name, owner_id) values ($1, $2) returning id`,
    [name, ownerId],
  );
  return result.rows[0]!.id;
}

export async function addMember(
  db: PGlite,
  workspaceId: string,
  userId: string,
  role: 'admin' | 'member' = 'member',
): Promise<void> {
  await db.query(`insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, $3)`, [
    workspaceId,
    userId,
    role,
  ]);
}

export async function participantOf(db: PGlite, workspaceId: string, userId: string): Promise<string> {
  const result = await db.query<{ id: string }>(
    `select id from public.participants where workspace_id = $1 and user_id = $2`,
    [workspaceId, userId],
  );
  return result.rows[0]!.id;
}

export async function categoryOf(db: PGlite, workspaceId: string, name = 'Other'): Promise<string> {
  const result = await db.query<{ id: string }>(
    `select id from public.expense_categories where workspace_id = $1 and name = $2`,
    [workspaceId, name],
  );
  return result.rows[0]!.id;
}

export interface ExpenseFixture {
  workspaceId: string;
  createdBy: string;
  paidBy: string;
  amountMinor: number;
  splits: Array<{ participantId: string; shareMinor: number }>;
  title?: string;
  deleted?: boolean;
}

export async function createExpense(db: PGlite, fixture: ExpenseFixture): Promise<string> {
  const categoryId = await categoryOf(db, fixture.workspaceId);
  return db.transaction(async (tx) => {
    const result = await tx.query<{ id: string }>(
      `insert into public.expenses
         (workspace_id, title, amount_minor, category_id, expense_date, paid_by_participant_id,
          split_method, created_by, deleted_at)
       values ($1, $2, $3, $4, current_date, $5, 'exact', $6, $7)
       returning id`,
      [
        fixture.workspaceId,
        fixture.title ?? 'Dinner',
        fixture.amountMinor,
        categoryId,
        fixture.paidBy,
        fixture.createdBy,
        fixture.deleted ? new Date().toISOString() : null,
      ],
    );
    const expenseId = result.rows[0]!.id;
    for (const [position, split] of fixture.splits.entries()) {
      await tx.query(
        `insert into public.expense_splits (expense_id, workspace_id, participant_id, position, share_minor)
         values ($1, $2, $3, $4, $5)`,
        [expenseId, fixture.workspaceId, split.participantId, position, split.shareMinor],
      );
    }
    return expenseId;
  });
}
