import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  addMember,
  affected,
  asUser,
  categoryOf,
  createExpense,
  createTestDb,
  createUser,
  createWorkspace,
  participantOf,
  rows,
} from './harness';

const DENIED = { code: '42501' };

let db: PGlite;
const u = { owner: '', admin: '', member: '', member2: '', outsider: '', removed: '' };
let ws = '';
let otherWs = '';
let archivedWs = '';
let guestId = '';
let expenseId = '';
let deletedExpenseId = '';
let otherExpenseId = '';
const p = { owner: '', admin: '', member: '', member2: '', outsider: '' };

beforeAll(async () => {
  db = await createTestDb();
  u.owner = await createUser(db, 'Olivia Owner', 'Olivia@Example.com');
  u.admin = await createUser(db, 'Arjun Admin', 'arjun@example.com');
  u.member = await createUser(db, 'Meera Member', 'meera@example.com');
  u.member2 = await createUser(db, 'Mohan Member', 'mohan@example.com');
  u.outsider = await createUser(db, 'Xavier Outsider', 'xavier@example.com');
  u.removed = await createUser(db, 'Rita Removed', 'rita@example.com');

  ws = await createWorkspace(db, u.owner, 'Goa Trip');
  await addMember(db, ws, u.admin, 'admin');
  await addMember(db, ws, u.member);
  await addMember(db, ws, u.member2);
  await addMember(db, ws, u.removed);
  await db.query(
    `update public.workspace_members set status = 'removed', left_at = now() where workspace_id = $1 and user_id = $2`,
    [ws, u.removed],
  );

  otherWs = await createWorkspace(db, u.outsider, 'Xavier Flat');
  archivedWs = await createWorkspace(db, u.owner, 'Old Trip');
  await addMember(db, archivedWs, u.member);
  await db.query(`update public.workspaces set archived_at = now(), archived_by = $2 where id = $1`, [
    archivedWs,
    u.owner,
  ]);

  p.owner = await participantOf(db, ws, u.owner);
  p.admin = await participantOf(db, ws, u.admin);
  p.member = await participantOf(db, ws, u.member);
  p.member2 = await participantOf(db, ws, u.member2);
  p.outsider = await participantOf(db, otherWs, u.outsider);

  const guest = await db.query<{ id: string }>(
    `insert into public.participants (workspace_id, display_name, created_by) values ($1, 'Amit (guest)', $2) returning id`,
    [ws, u.member],
  );
  guestId = guest.rows[0]!.id;
  await db.query(
    `insert into public.participant_contacts (participant_id, workspace_id, email, phone) values ($1, $2, 'amit@example.com', '+91 98765 43210')`,
    [guestId, ws],
  );

  expenseId = await createExpense(db, {
    workspaceId: ws,
    createdBy: u.member,
    paidBy: p.member,
    amountMinor: 100000,
    splits: [
      { participantId: p.member, shareMinor: 33334 },
      { participantId: p.admin, shareMinor: 33333 },
      { participantId: p.owner, shareMinor: 33333 },
    ],
  });
  deletedExpenseId = await createExpense(db, {
    workspaceId: ws,
    createdBy: u.member,
    paidBy: p.member,
    amountMinor: 5000,
    splits: [{ participantId: p.member, shareMinor: 5000 }],
    deleted: true,
  });
  otherExpenseId = await createExpense(db, {
    workspaceId: otherWs,
    createdBy: u.outsider,
    paidBy: p.outsider,
    amountMinor: 2500,
    splits: [{ participantId: p.outsider, shareMinor: 2500 }],
  });
}, 120_000);

afterAll(async () => {
  await db?.close();
});

describe('schema hardening', () => {
  it('enables RLS on every public table', async () => {
    const { rows: missing } = await db.query<{ relname: string }>(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`,
    );
    expect(missing).toEqual([]);
  });

  it('grants anon nothing on public tables', async () => {
    const { rows: grants } = await db.query(
      `select table_name, privilege_type from information_schema.role_table_grants
        where grantee = 'anon' and table_schema = 'public'`,
    );
    expect(grants).toEqual([]);
  });

  it('limits authenticated writes to the allow-listed tables', async () => {
    const { rows: writable } = await db.query<{ table_name: string }>(
      `select distinct c.relname as table_name
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r'
          and (has_table_privilege('authenticated', c.oid, 'INSERT')
            or has_any_column_privilege('authenticated', c.oid, 'INSERT')
            or has_any_column_privilege('authenticated', c.oid, 'UPDATE')
            or has_table_privilege('authenticated', c.oid, 'DELETE')
            or has_table_privilege('authenticated', c.oid, 'TRUNCATE'))
        order by 1`,
    );
    expect(writable.map((r) => r.table_name)).toEqual([
      'expense_categories',
      'notification_preferences',
      'notifications',
      'participant_contacts',
      'participants',
      'payment_methods',
      'profiles',
      'receipts',
      'workspace_settings',
      'workspaces',
    ]);
  });

  it('keeps private helper functions non-executable for anon', async () => {
    await expect(rows(db, null, `select private.is_member(gen_random_uuid())`)).rejects.toMatchObject(DENIED);
  });

  it('exposes public RPCs to authenticated users only, all as SECURITY DEFINER with a fixed search_path', async () => {
    const { rows: functions } = await db.query<{
      proname: string;
      anon: boolean;
      public: boolean;
      authenticated: boolean;
      definer: boolean;
      config: string[] | null;
    }>(
      `select p.proname,
              has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
              exists (
                select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                 where a.grantee = 0 and a.privilege_type = 'EXECUTE'
              ) as public,
              has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated,
              p.prosecdef as definer,
              p.proconfig as config
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'`,
    );
    expect(functions.length).toBeGreaterThan(0);
    for (const fn of functions) {
      expect(fn, fn.proname).toMatchObject({
        anon: false,
        public: false,
        authenticated: true,
        definer: true,
      });
      expect(fn.config, fn.proname).toContain('search_path=""');
    }
  });
});

describe('profiles', () => {
  it('are created from auth.users with a lower-cased email and the metadata name', async () => {
    const [profile] = await rows<{ email: string; full_name: string; preferred_currency: string }>(
      db,
      u.owner,
      `select email, full_name, preferred_currency from public.profiles where id = $1`,
      [u.owner],
    );
    expect(profile).toEqual({
      email: 'olivia@example.com',
      full_name: 'Olivia Owner',
      preferred_currency: 'INR',
    });
  });

  it('follow email changes in auth.users', async () => {
    const user = await createUser(db, 'Temp', 'temp@example.com');
    await db.query(`update auth.users set email = 'NEW@example.com' where id = $1`, [user]);
    const { rows: r } = await db.query<{ email: string }>(`select email from public.profiles where id = $1`, [
      user,
    ]);
    expect(r[0]!.email).toBe('new@example.com');
  });

  it('are visible to co-members but not to outsiders', async () => {
    expect(await rows(db, u.member, `select id from public.profiles where id = $1`, [u.admin])).toHaveLength(
      1,
    );
    expect(
      await rows(db, u.outsider, `select id from public.profiles where id = $1`, [u.member]),
    ).toHaveLength(0);
  });

  it('can only be updated by their owner, and name changes reach participants', async () => {
    expect(
      await affected(db, u.member, `update public.profiles set full_name = 'Hacked' where id = $1`, [
        u.admin,
      ]),
    ).toBe(0);
    expect(
      await affected(db, u.member, `update public.profiles set full_name = 'Meera M.' where id = $1`, [
        u.member,
      ]),
    ).toBe(1);
    const [participant] = await rows<{ display_name: string }>(
      db,
      u.member,
      `select display_name from public.participants where id = $1`,
      [p.member],
    );
    expect(participant!.display_name).toBe('Meera M.');
  });

  it('reject unknown time zones and changes to the email column', async () => {
    await expect(
      affected(db, u.member, `update public.profiles set time_zone = 'Mars/Olympus' where id = $1`, [
        u.member,
      ]),
    ).rejects.toMatchObject({ code: '22023' });
    await expect(
      affected(db, u.member, `update public.profiles set email = 'x@example.com' where id = $1`, [u.member]),
    ).rejects.toMatchObject(DENIED);
  });
});

describe('workspaces', () => {
  it('get settings, owner membership, owner participant and default categories on creation', async () => {
    const { rows: r } = await db.query<Record<string, number | string>>(
      `select (select count(*)::int from public.workspace_settings where workspace_id = $1) as settings,
              (select role::text from public.workspace_members where workspace_id = $1 and user_id = $2) as role,
              (select count(*)::int from public.participants where workspace_id = $1 and user_id = $2) as participant,
              (select count(*)::int from public.expense_categories where workspace_id = $1) as categories,
              (select join_code from public.workspaces where id = $1) as code`,
      [ws, u.owner],
    );
    expect(r[0]).toMatchObject({ settings: 1, role: 'owner', participant: 1, categories: 15 });
    expect(r[0]!.code).toMatch(/^[A-HJ-NP-Z2-9]{4}$/);
  });

  it('generate join codes only from the unambiguous 32-symbol alphabet', async () => {
    const { rows: r } = await db.query<{ code: string }>(
      `select private.generate_join_code() as code from generate_series(1, 300)`,
    );
    for (const { code } of r) expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}$/);
    expect(new Set(r.map((x) => x.code)).size).toBeGreaterThan(250);
  });

  it('allow at most one active owner', async () => {
    await expect(
      db.query(
        `update public.workspace_members set role = 'owner' where workspace_id = $1 and user_id = $2`,
        [ws, u.admin],
      ),
    ).rejects.toMatchObject({ code: '23505' });
  });

  it('are visible to active members only', async () => {
    for (const user of [u.owner, u.admin, u.member]) {
      expect(await rows(db, user, `select id from public.workspaces where id = $1`, [ws])).toHaveLength(1);
    }
    expect(await rows(db, u.outsider, `select id from public.workspaces where id = $1`, [ws])).toHaveLength(
      0,
    );
    expect(await rows(db, u.removed, `select id from public.workspaces where id = $1`, [ws])).toHaveLength(0);
  });

  it('can be renamed by admins but not by members', async () => {
    expect(
      await affected(db, u.member, `update public.workspaces set name = 'Mine' where id = $1`, [ws]),
    ).toBe(0);
    expect(
      await affected(db, u.admin, `update public.workspaces set name = 'Goa Trip 2026' where id = $1`, [ws]),
    ).toBe(1);
  });

  it('protect ownership, join code and archive columns from direct updates', async () => {
    for (const column of [
      `owner_id = '${u.admin}'`,
      `join_code = 'AAAA'`,
      `archived_at = now()`,
      `join_enabled = false`,
    ]) {
      await expect(
        affected(db, u.owner, `update public.workspaces set ${column} where id = $1`, [ws]),
      ).rejects.toMatchObject(DENIED);
    }
  });

  it('cannot be created or deleted directly', async () => {
    await expect(
      affected(db, u.member, `insert into public.workspaces (name, owner_id) values ('x', $1)`, [u.member]),
    ).rejects.toMatchObject(DENIED);
    await expect(
      affected(db, u.owner, `delete from public.workspaces where id = $1`, [ws]),
    ).rejects.toMatchObject(DENIED);
  });

  it('settings are owner-only', async () => {
    expect(
      await affected(
        db,
        u.admin,
        `update public.workspace_settings set members_can_edit_any_expense = true where workspace_id = $1`,
        [ws],
      ),
    ).toBe(0);
    expect(
      await affected(
        db,
        u.owner,
        `update public.workspace_settings set members_can_view_reports = true where workspace_id = $1`,
        [ws],
      ),
    ).toBe(1);
  });

  it('are read-only once archived', async () => {
    expect(
      await rows(db, u.member, `select id from public.workspaces where id = $1`, [archivedWs]),
    ).toHaveLength(1);
    expect(
      await affected(db, u.owner, `update public.workspaces set name = 'Renamed' where id = $1`, [
        archivedWs,
      ]),
    ).toBe(0);
    await expect(
      affected(
        db,
        u.member,
        `insert into public.participants (workspace_id, display_name) values ($1, 'Late guest')`,
        [archivedWs],
      ),
    ).rejects.toMatchObject(DENIED);
    const [perm] = await rows<{ reports: boolean; admin: boolean }>(
      db,
      u.owner,
      `select private.has_permission($1, 'view_reports') as reports, private.has_permission($1, 'admin') as admin`,
      [archivedWs],
    );
    expect(perm).toEqual({ reports: true, admin: false });
  });
});

describe('membership', () => {
  it('cannot be self-granted or escalated directly', async () => {
    await expect(
      affected(
        db,
        u.outsider,
        `insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'owner')`,
        [ws, u.outsider],
      ),
    ).rejects.toMatchObject(DENIED);
    await expect(
      affected(db, u.member, `update public.workspace_members set role = 'admin' where user_id = $1`, [
        u.member,
      ]),
    ).rejects.toMatchObject(DENIED);
  });

  it('removed members keep only their own membership row', async () => {
    const own = await rows<{ status: string }>(
      db,
      u.removed,
      `select status::text from public.workspace_members where workspace_id = $1`,
      [ws],
    );
    expect(own).toEqual([{ status: 'removed' }]);
    for (const table of [
      'participants',
      'expenses',
      'expense_splits',
      'expense_categories',
      'workspace_settings',
    ]) {
      expect(
        await rows(db, u.removed, `select 1 from public.${table} where workspace_id = $1`, [ws]),
      ).toHaveLength(0);
    }
  });

  it('rejoining re-activates the same participant (history preserved)', async () => {
    const before = await participantOf(db, ws, u.removed);
    await db.query(
      `update public.workspace_members set status = 'active', left_at = null where workspace_id = $1 and user_id = $2`,
      [ws, u.removed],
    );
    expect(await participantOf(db, ws, u.removed)).toBe(before);
    await db.query(
      `update public.workspace_members set status = 'removed', left_at = now() where workspace_id = $1 and user_id = $2`,
      [ws, u.removed],
    );
  });

  it('permission helper reflects roles and workspace settings', async () => {
    const check = async (user: string, perm: string) =>
      (await rows<{ ok: boolean }>(db, user, `select private.has_permission($1, $2) as ok`, [ws, perm]))[0]!
        .ok;
    expect(await check(u.owner, 'manage_members')).toBe(true);
    expect(await check(u.admin, 'manage_members')).toBe(true);
    expect(await check(u.member, 'manage_members')).toBe(false);
    expect(await check(u.member, 'manage_categories')).toBe(false);
    expect(await check(u.member, 'record_settlements')).toBe(true);
    expect(await check(u.outsider, 'member')).toBe(false);
    expect(await check(u.removed, 'member')).toBe(false);
    await expect(check(u.owner, 'superpower')).rejects.toMatchObject({ code: '22023' });
  });
});

describe('participants and guest privacy', () => {
  it('members can add guests when allowed; created_by is forced to the caller', async () => {
    const [guest] = await rows<{ created_by: string; is_guest: boolean }>(
      db,
      u.member2,
      `insert into public.participants (workspace_id, display_name) values ($1, 'Neha') returning created_by, is_guest`,
      [ws],
    );
    expect(guest).toEqual({ created_by: u.member2, is_guest: true });
  });

  it('guests cannot be linked to accounts or forged by outsiders', async () => {
    await expect(
      affected(
        db,
        u.member,
        `insert into public.participants (workspace_id, display_name, user_id) values ($1, 'Fake', $2)`,
        [ws, u.outsider],
      ),
    ).rejects.toMatchObject(DENIED);
    await expect(
      affected(
        db,
        u.outsider,
        `insert into public.participants (workspace_id, display_name) values ($1, 'Spy')`,
        [ws],
      ),
    ).rejects.toMatchObject(DENIED);
  });

  it('respects the members_can_add_guests setting', async () => {
    await db.query(
      `update public.workspace_settings set members_can_add_guests = false where workspace_id = $1`,
      [ws],
    );
    await expect(
      affected(
        db,
        u.member,
        `insert into public.participants (workspace_id, display_name) values ($1, 'Blocked')`,
        [ws],
      ),
    ).rejects.toMatchObject(DENIED);
    expect(
      await affected(
        db,
        u.admin,
        `insert into public.participants (workspace_id, display_name) values ($1, 'Admin guest')`,
        [ws],
      ),
    ).toBe(1);
    await db.query(
      `update public.workspace_settings set members_can_add_guests = true where workspace_id = $1`,
      [ws],
    );
  });

  it('member participants cannot be renamed directly', async () => {
    expect(
      await affected(db, u.owner, `update public.participants set display_name = 'X' where id = $1`, [
        p.member,
      ]),
    ).toBe(0);
  });

  it('guest contact details are limited to admins and the guest creator', async () => {
    const read = (user: string) =>
      rows(db, user, `select email from public.participant_contacts where participant_id = $1`, [guestId]);
    expect(await read(u.member)).toHaveLength(1);
    expect(await read(u.admin)).toHaveLength(1);
    expect(await read(u.owner)).toHaveLength(1);
    expect(await read(u.member2)).toHaveLength(0);
    expect(await read(u.outsider)).toHaveLength(0);
    expect(
      await rows(db, u.member2, `select id from public.participants where id = $1`, [guestId]),
    ).toHaveLength(1);
  });
});

describe('expenses', () => {
  it('are visible to members only', async () => {
    expect(
      await rows(db, u.member2, `select id from public.expenses where id = $1`, [expenseId]),
    ).toHaveLength(1);
    expect(
      await rows(db, u.outsider, `select id from public.expenses where id = $1`, [expenseId]),
    ).toHaveLength(0);
    expect(
      await rows(db, u.member, `select id from public.expenses where id = $1`, [otherExpenseId]),
    ).toHaveLength(0);
    expect(
      await rows(db, u.outsider, `select 1 from public.expense_splits where expense_id = $1`, [expenseId]),
    ).toHaveLength(0);
  });

  it('soft-deleted ones are visible only to the creator and admins', async () => {
    const read = (user: string) =>
      rows(db, user, `select id from public.expenses where id = $1`, [deletedExpenseId]);
    expect(await read(u.member)).toHaveLength(1);
    expect(await read(u.admin)).toHaveLength(1);
    expect(await read(u.member2)).toHaveLength(0);
  });

  it('cannot be written directly (RPC only)', async () => {
    const category = await categoryOf(db, ws);
    await expect(
      affected(
        db,
        u.member,
        `insert into public.expenses (workspace_id, title, amount_minor, category_id, expense_date, paid_by_participant_id, split_method)
         values ($1, 'x', 100, $2, current_date, $3, 'equal')`,
        [ws, category, p.member],
      ),
    ).rejects.toMatchObject(DENIED);
    await expect(
      affected(db, u.member, `update public.expenses set amount_minor = 1 where id = $1`, [expenseId]),
    ).rejects.toMatchObject(DENIED);
    await expect(
      affected(db, u.member, `update public.expense_splits set share_minor = 0 where expense_id = $1`, [
        expenseId,
      ]),
    ).rejects.toMatchObject(DENIED);
    await expect(
      affected(db, u.owner, `delete from public.expenses where id = $1`, [expenseId]),
    ).rejects.toMatchObject(DENIED);
  });

  it('must have splits summing exactly to the amount (checked at commit)', async () => {
    await expect(
      createExpense(db, {
        workspaceId: ws,
        createdBy: u.member,
        paidBy: p.member,
        amountMinor: 1000,
        splits: [
          { participantId: p.member, shareMinor: 333 },
          { participantId: p.admin, shareMinor: 333 },
          { participantId: p.owner, shareMinor: 333 },
        ],
      }),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      createExpense(db, {
        workspaceId: ws,
        createdBy: u.member,
        paidBy: p.member,
        amountMinor: 1000,
        splits: [],
      }),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      db.query(`update public.expenses set amount_minor = amount_minor + 1 where id = $1`, [expenseId]),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('reject non-positive amounts and negative shares', async () => {
    await expect(
      createExpense(db, {
        workspaceId: ws,
        createdBy: u.member,
        paidBy: p.member,
        amountMinor: 0,
        splits: [],
      }),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      createExpense(db, {
        workspaceId: ws,
        createdBy: u.member,
        paidBy: p.member,
        amountMinor: 100,
        splits: [
          { participantId: p.member, shareMinor: 150 },
          { participantId: p.admin, shareMinor: -50 },
        ],
      }),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('cannot reference participants or categories from another workspace', async () => {
    await expect(
      createExpense(db, {
        workspaceId: ws,
        createdBy: u.member,
        paidBy: p.outsider,
        amountMinor: 100,
        splits: [{ participantId: p.member, shareMinor: 100 }],
      }),
    ).rejects.toMatchObject({ code: '23503' });
    await expect(
      createExpense(db, {
        workspaceId: ws,
        createdBy: u.member,
        paidBy: p.member,
        amountMinor: 100,
        splits: [{ participantId: p.outsider, shareMinor: 100 }],
      }),
    ).rejects.toMatchObject({ code: '23503' });
    const foreignCategory = await categoryOf(db, otherWs);
    await expect(
      db.query(`update public.expenses set category_id = $2 where id = $1`, [expenseId, foreignCategory]),
    ).rejects.toMatchObject({ code: '23503' });
  });

  it('reject payment methods from another workspace', async () => {
    const { rows: pm } = await db.query<{ id: string }>(
      `insert into public.payment_methods (workspace_id, name) values ($1, 'Xavier card') returning id`,
      [otherWs],
    );
    await expect(
      db.query(`update public.expenses set payment_method_id = $2 where id = $1`, [expenseId, pm[0]!.id]),
    ).rejects.toMatchObject({ code: '23503' });
  });

  it('are audited, and members see financial history but not membership history', async () => {
    const memberView = await rows<{ entity_type: string }>(
      db,
      u.member2,
      `select distinct entity_type from public.audit_logs where workspace_id = $1 order by 1`,
      [ws],
    );
    expect(memberView.map((r) => r.entity_type)).toEqual(['expense_splits', 'expenses']);
    const adminView = await rows<{ entity_type: string }>(
      db,
      u.admin,
      `select distinct entity_type from public.audit_logs where workspace_id = $1`,
      [ws],
    );
    expect(adminView.map((r) => r.entity_type)).toEqual(
      expect.arrayContaining(['workspace_members', 'workspaces']),
    );
    expect(
      await rows(db, u.outsider, `select 1 from public.audit_logs where workspace_id = $1`, [ws]),
    ).toHaveLength(0);
    await expect(
      affected(db, u.admin, `insert into public.audit_logs (entity_type, action) values ('x', 'insert')`),
    ).rejects.toMatchObject(DENIED);
  });
});

describe('categories and payment methods', () => {
  it('categories are managed by admins unless members are allowed', async () => {
    await expect(
      affected(
        db,
        u.member,
        `insert into public.expense_categories (workspace_id, name) values ($1, 'Snacks')`,
        [ws],
      ),
    ).rejects.toMatchObject(DENIED);
    expect(
      await affected(
        db,
        u.admin,
        `insert into public.expense_categories (workspace_id, name) values ($1, 'Snacks')`,
        [ws],
      ),
    ).toBe(1);
    await expect(
      affected(
        db,
        u.admin,
        `insert into public.expense_categories (workspace_id, name) values ($1, 'snacks')`,
        [ws],
      ),
    ).rejects.toMatchObject({ code: '23505' });
  });

  it('system payment methods are global; custom ones are workspace-scoped', async () => {
    const system = await rows(db, u.outsider, `select 1 from public.payment_methods where is_system`);
    expect(system).toHaveLength(7);
    expect(
      await affected(
        db,
        u.admin,
        `insert into public.payment_methods (workspace_id, name) values ($1, 'Trip kitty')`,
        [ws],
      ),
    ).toBe(1);
    expect(
      await rows(db, u.outsider, `select 1 from public.payment_methods where workspace_id = $1`, [ws]),
    ).toHaveLength(0);
    await expect(
      affected(
        db,
        u.admin,
        `insert into public.payment_methods (workspace_id, name, is_system) values (null, 'Fake', true)`,
      ),
    ).rejects.toMatchObject(DENIED);
  });
});

describe('budgets', () => {
  it('workspace budgets are shared with members; personal budgets are private', async () => {
    await db.query(
      `insert into public.budgets (scope, workspace_id, name, amount_minor, period, start_date, created_by)
       values ('workspace', $1, 'Trip food', 500000, 'monthly', current_date, $2)`,
      [ws, u.owner],
    );
    await db.query(
      `insert into public.budgets (scope, owner_user_id, name, amount_minor, period, start_date)
       values ('personal', $1, 'My month', 200000, 'monthly', current_date)`,
      [u.member],
    );
    expect(
      await rows(db, u.member2, `select 1 from public.budgets where workspace_id = $1`, [ws]),
    ).toHaveLength(1);
    expect(
      await rows(db, u.outsider, `select 1 from public.budgets where workspace_id = $1`, [ws]),
    ).toHaveLength(0);
    expect(await rows(db, u.member, `select 1 from public.budgets where scope = 'personal'`)).toHaveLength(1);
    expect(await rows(db, u.admin, `select 1 from public.budgets where scope = 'personal'`)).toHaveLength(0);
    await expect(
      affected(db, u.owner, `update public.budgets set amount_minor = 1 where workspace_id = $1`, [ws]),
    ).rejects.toMatchObject(DENIED);
  });

  it('validate period, scope and thresholds', async () => {
    const insert = (sql: string) => db.query(sql, [ws]);
    await expect(
      insert(`insert into public.budgets (scope, workspace_id, name, amount_minor, period, start_date)
              values ('workspace', $1, 'x', 100, 'custom', current_date)`),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      insert(`insert into public.budgets (scope, workspace_id, name, amount_minor, period, start_date, alert_thresholds)
              values ('workspace', $1, 'x', 100, 'monthly', current_date, '{50,150}')`),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      insert(`insert into public.budgets (scope, name, amount_minor, period, start_date)
              select 'workspace', 'x', 100, 'monthly', current_date where $1::uuid is not null`),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('category filters must belong to the budget workspace', async () => {
    const { rows: b } = await db.query<{ id: string }>(
      `select id from public.budgets where workspace_id = $1`,
      [ws],
    );
    const foreignCategory = await categoryOf(db, otherWs);
    await expect(
      db.query(
        `insert into public.budget_categories (budget_id, workspace_id, category_id) values ($1, $2, $3)`,
        [b[0]!.id, ws, foreignCategory],
      ),
    ).rejects.toMatchObject({ code: '23503' });
  });
});

describe('receipts and storage', () => {
  const path = () => `${ws}/${expenseId}/receipt.jpg`;

  it('expense editors can upload and attach receipts', async () => {
    expect(
      await affected(db, u.member, `insert into storage.objects (bucket_id, name) values ('receipts', $1)`, [
        path(),
      ]),
    ).toBe(1);
    const [receipt] = await rows<{ uploaded_by: string }>(
      db,
      u.member,
      `insert into public.receipts (expense_id, workspace_id, storage_path, file_name, mime_type, size_bytes)
       values ($1, $2, $3, 'receipt.jpg', 'image/jpeg', 2048) returning uploaded_by`,
      [expenseId, ws, path()],
    );
    expect(receipt!.uploaded_by).toBe(u.member);
  });

  it('other members cannot upload to expenses they cannot edit; outsiders cannot read', async () => {
    await expect(
      affected(db, u.member2, `insert into storage.objects (bucket_id, name) values ('receipts', $1)`, [
        `${ws}/${expenseId}/other.jpg`,
      ]),
    ).rejects.toMatchObject(DENIED);
    await expect(
      affected(db, u.outsider, `insert into storage.objects (bucket_id, name) values ('receipts', $1)`, [
        `${ws}/${expenseId}/spy.jpg`,
      ]),
    ).rejects.toMatchObject(DENIED);
    await expect(
      affected(db, u.member, `insert into storage.objects (bucket_id, name) values ('receipts', $1)`, [
        `${otherWs}/${otherExpenseId}/x.jpg`,
      ]),
    ).rejects.toMatchObject(DENIED);
    await expect(
      affected(db, u.member, `insert into storage.objects (bucket_id, name) values ('receipts', $1)`, [
        `not-a-uuid/${expenseId}/x.jpg`,
      ]),
    ).rejects.toMatchObject(DENIED);
    expect(await rows(db, u.member2, `select 1 from storage.objects where name = $1`, [path()])).toHaveLength(
      1,
    );
    expect(
      await rows(db, u.outsider, `select 1 from storage.objects where name = $1`, [path()]),
    ).toHaveLength(0);
  });

  it('avatars can only be written to the own folder', async () => {
    expect(
      await affected(db, u.member, `insert into storage.objects (bucket_id, name) values ('avatars', $1)`, [
        `${u.member}/me.png`,
      ]),
    ).toBe(1);
    await expect(
      affected(db, u.member, `insert into storage.objects (bucket_id, name) values ('avatars', $1)`, [
        `${u.admin}/me.png`,
      ]),
    ).rejects.toMatchObject(DENIED);
  });

  it('workspace icons are admin-only', async () => {
    await expect(
      affected(db, u.member, `insert into storage.objects (bucket_id, name) values ('workspace-icons', $1)`, [
        `${ws}/icon.png`,
      ]),
    ).rejects.toMatchObject(DENIED);
    expect(
      await affected(
        db,
        u.admin,
        `insert into storage.objects (bucket_id, name) values ('workspace-icons', $1)`,
        [`${ws}/icon.png`],
      ),
    ).toBe(1);
  });
});

describe('notifications', () => {
  it('are private, can be marked read, and honour preferences', async () => {
    await db.query(
      `insert into public.notification_preferences (user_id, type, in_app) values ($1, 'expense_created', false)`,
      [u.admin],
    );
    await db.query(
      `select private.notify(array[$1, $2, $1]::uuid[], $3, 'expense_created', 'New expense', 'Dinner', '/workspaces')`,
      [u.member, u.admin, ws],
    );
    expect(await rows(db, u.member, `select 1 from public.notifications`)).toHaveLength(1);
    expect(await rows(db, u.admin, `select 1 from public.notifications`)).toHaveLength(0);
    expect(await affected(db, u.member, `update public.notifications set read_at = now()`)).toBe(1);
    await expect(
      affected(db, u.member, `update public.notifications set title = 'changed'`),
    ).rejects.toMatchObject(DENIED);
    await expect(
      affected(
        db,
        u.member,
        `insert into public.notifications (user_id, type, title) values ($1, 'invitation', 'x')`,
        [u.admin],
      ),
    ).rejects.toMatchObject(DENIED);
  });

  it('reject external links', async () => {
    await expect(
      db.query(`select private.notify(array[$1]::uuid[], null, 'invitation', 'x', null, '//evil.example')`, [
        u.member,
      ]),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('preferences can only be managed for oneself', async () => {
    await expect(
      affected(
        db,
        u.member,
        `insert into public.notification_preferences (user_id, type, in_app) values ($1, 'invitation', false)`,
        [u.admin],
      ),
    ).rejects.toMatchObject(DENIED);
  });
});

describe('invitations and join attempts', () => {
  it('join-attempt ledger is not accessible to users', async () => {
    await expect(rows(db, u.member, `select * from public.workspace_join_attempts`)).rejects.toMatchObject(
      DENIED,
    );
  });

  it('invitations are visible to admins and the invitee only', async () => {
    await db.query(
      `insert into public.workspace_invitations (workspace_id, kind, email, invited_by) values ($1, 'email_invite', 'xavier@example.com', $2)`,
      [ws, u.admin],
    );
    expect(await rows(db, u.outsider, `select 1 from public.workspace_invitations`)).toHaveLength(1);
    expect(
      await rows(db, u.admin, `select 1 from public.workspace_invitations where workspace_id = $1`, [ws]),
    ).toHaveLength(1);
    expect(
      await rows(db, u.member, `select 1 from public.workspace_invitations where workspace_id = $1`, [ws]),
    ).toHaveLength(0);
  });
});

describe('anonymous access', () => {
  it('sees nothing and cannot write', async () => {
    await expect(rows(db, null, `select * from public.workspaces`)).rejects.toMatchObject(DENIED);
    await expect(rows(db, null, `select * from public.profiles`)).rejects.toMatchObject(DENIED);
    await expect(
      asUser(db, null, (tx) =>
        tx.query(`insert into storage.objects (bucket_id, name) values ('avatars', 'x/y.png')`),
      ),
    ).rejects.toMatchObject(DENIED);
  });
});
