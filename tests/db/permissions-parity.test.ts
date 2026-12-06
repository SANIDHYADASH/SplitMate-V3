import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  hasPermission,
  type Permission,
  type WorkspaceRole,
  type WorkspaceSettings,
} from '@/lib/permissions';
import { addMember, createTestDb, createUser, rows } from './harness';

// The UI mirror in src/lib/permissions.ts must agree with private.has_permission for every combination.

const PERMS: Permission[] = [
  'member',
  'admin',
  'owner',
  'add_guests',
  'edit_any_expense',
  'delete_own_expense',
  'record_settlements',
  'manage_budgets',
  'view_reports',
  'manage_categories',
  'manage_members',
];

const FLAGS = [
  'members_can_add_guests',
  'members_can_edit_any_expense',
  'members_can_delete_own_expense',
  'members_can_record_settlements',
  'members_can_manage_budgets',
  'members_can_view_reports',
  'members_can_manage_categories',
  'admins_can_manage_members',
] as const satisfies ReadonlyArray<keyof WorkspaceSettings>;

const settingsWith = (on: (flag: string, i: number) => boolean) =>
  Object.fromEntries(FLAGS.map((f, i) => [f, on(f, i)])) as WorkspaceSettings;

const VARIANTS: WorkspaceSettings[] = [
  settingsWith(() => false),
  settingsWith(() => true),
  settingsWith((_, i) => i % 2 === 0),
  settingsWith((_, i) => i % 2 === 1),
];

let db: PGlite;
let ws = '';
const users: Record<WorkspaceRole | 'outsider', string> = { owner: '', admin: '', member: '', outsider: '' };

async function dbPermissions(userId: string): Promise<Record<string, boolean>> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ sub: userId, role: 'authenticated' }),
    ]);
    const result = await tx.query<{ perm: string; allowed: boolean }>(
      `select perm, private.has_permission($1, perm) as allowed from unnest($2::text[]) as perm`,
      [ws, PERMS],
    );
    return Object.fromEntries(result.rows.map((r) => [r.perm, r.allowed]));
  });
}

async function applySettings(settings: WorkspaceSettings) {
  await db.query(
    `update public.workspace_settings set ${FLAGS.map((f, i) => `${f} = $${i + 2}`).join(', ')} where workspace_id = $1`,
    [ws, ...FLAGS.map((f) => settings[f])],
  );
}

beforeAll(async () => {
  db = await createTestDb();
  users.owner = await createUser(db, 'Parity Owner', 'p-owner@example.com');
  users.admin = await createUser(db, 'Parity Admin', 'p-admin@example.com');
  users.member = await createUser(db, 'Parity Member', 'p-member@example.com');
  users.outsider = await createUser(db, 'Parity Outsider', 'p-outsider@example.com');
  const [row] = await rows<{ id: string }>(db, users.owner, `select public.create_workspace('Parity') as id`);
  ws = row!.id;
  await addMember(db, ws, users.admin, 'admin');
  await addMember(db, ws, users.member, 'member');
}, 120_000);

afterAll(async () => {
  await db?.close();
});

describe('hasPermission parity with private.has_permission', () => {
  for (const archived of [false, true]) {
    it(`matches for every role and settings variant (archived=${archived})`, async () => {
      if (archived) await rows(db, users.owner, `select public.archive_workspace($1)`, [ws]);
      for (const settings of VARIANTS) {
        await applySettings(settings);
        for (const role of ['owner', 'admin', 'member', 'outsider'] as const) {
          const expected = await dbPermissions(users[role]);
          const actual = Object.fromEntries(
            PERMS.map((p) => [p, hasPermission(role === 'outsider' ? null : role, settings, archived, p)]),
          );
          expect({ role, settings, actual }).toEqual({ role, settings, actual: expected });
        }
      }
    });
  }
});
