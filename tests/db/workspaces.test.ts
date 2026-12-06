import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createExpense, createTestDb, createUser, participantOf, rows } from './harness';

const DENIED = { code: '42501' };

let db: PGlite;

async function rpc<T = Record<string, unknown>>(userId: string | null, sql: string, params: unknown[] = []) {
  return rows<T>(db, userId, sql, params);
}

async function one<T>(userId: string | null, sql: string, params: unknown[] = []): Promise<T> {
  const result = await rpc<T>(userId, sql, params);
  return result[0]!;
}

async function newWorkspace(ownerId: string, name: string): Promise<string> {
  const row = await one<{ id: string }>(
    ownerId,
    `select public.create_workspace($1, 'Desc', 'INR', '🏖️') as id`,
    [name],
  );
  return row.id;
}

async function joinCode(workspaceId: string): Promise<string> {
  const result = await db.query<{ join_code: string }>(
    `select join_code from public.workspaces where id = $1`,
    [workspaceId],
  );
  return result.rows[0]!.join_code;
}

async function membership(workspaceId: string, userId: string) {
  const result = await db.query<{ role: string; status: string }>(
    `select role, status from public.workspace_members where workspace_id = $1 and user_id = $2`,
    [workspaceId, userId],
  );
  return result.rows[0] ?? null;
}

async function notificationsFor(userId: string, type: string) {
  const result = await db.query<{ title: string; link: string | null }>(
    `select title, link from public.notifications where user_id = $1 and type = $2 order by created_at`,
    [userId, type],
  );
  return result.rows;
}

const u = { owner: '', admin: '', member: '', joiner: '', outsider: '', invitee: '', spammer: '' };

beforeAll(async () => {
  db = await createTestDb();
  u.owner = await createUser(db, 'Olivia Owner', 'olivia@example.com');
  u.admin = await createUser(db, 'Arjun Admin', 'arjun@example.com');
  u.member = await createUser(db, 'Meera Member', 'meera@example.com');
  u.joiner = await createUser(db, 'Jai Joiner', 'jai@example.com');
  u.outsider = await createUser(db, 'Xavier Outsider', 'xavier@example.com');
  u.invitee = await createUser(db, 'Isha Invitee', 'isha@example.com');
  u.spammer = await createUser(db, 'Sam Spammer', 'sam@example.com');
}, 120_000);

afterAll(async () => {
  await db?.close();
});

describe('create_workspace', () => {
  it('creates the workspace with owner membership, participant, settings, categories and a join code', async () => {
    const ws = await newWorkspace(u.owner, '  Goa Trip  ');
    const workspace = await one<{ name: string; owner_id: string; join_code: string; icon_emoji: string }>(
      u.owner,
      `select name, owner_id, join_code, icon_emoji from public.workspaces where id = $1`,
      [ws],
    );
    expect(workspace).toMatchObject({ name: 'Goa Trip', owner_id: u.owner, icon_emoji: '🏖️' });
    expect(workspace.join_code).toMatch(/^[A-HJ-NP-Z2-9]{4}$/);
    expect(await membership(ws, u.owner)).toEqual({ role: 'owner', status: 'active' });
    expect(await participantOf(db, ws, u.owner)).toBeTruthy();
    const counts = await one<{ categories: number; settings: number }>(
      u.owner,
      `select (select count(*)::int from public.expense_categories where workspace_id = $1) as categories,
              (select count(*)::int from public.workspace_settings where workspace_id = $1) as settings`,
      [ws],
    );
    expect(counts).toEqual({ categories: 15, settings: 1 });
  });

  it('is not callable anonymously and validates input', async () => {
    await expect(rpc(null, `select public.create_workspace('Nope')`)).rejects.toMatchObject(DENIED);
    await expect(rpc(u.owner, `select public.create_workspace('   ')`)).rejects.toMatchObject({
      code: '23514',
    });
    await expect(rpc(u.owner, `select public.create_workspace('X', null, 'ZZZ')`)).rejects.toMatchObject({
      code: '23503',
    });
  });
});

describe('join codes', () => {
  let ws = '';
  beforeAll(async () => {
    ws = await newWorkspace(u.owner, 'Flat 4B');
    await db.query(
      `insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'admin')`,
      [ws, u.admin],
    );
  });

  it('previews a workspace by code (case/spacing-insensitive) without joining', async () => {
    const code = await joinCode(ws);
    const preview = await rpc<{
      name: string;
      member_count: number;
      membership: string;
      requires_approval: boolean;
    }>(u.joiner, `select * from public.preview_workspace_by_code($1)`, [
      ` ${code.slice(0, 2).toLowerCase()}-${code.slice(2)} `,
    ]);
    expect(preview).toEqual([
      expect.objectContaining({
        name: 'Flat 4B',
        member_count: 2,
        membership: 'none',
        requires_approval: false,
      }),
    ]);
    expect(await membership(ws, u.joiner)).toBeNull();
  });

  it('returns nothing for unknown codes and records the failed attempt', async () => {
    expect(await rpc(u.joiner, `select * from public.preview_workspace_by_code('0000')`)).toEqual([]);
    const attempts = await db.query<{ count: number }>(
      `select count(*)::int as count from public.workspace_join_attempts where user_id = $1 and not success`,
      [u.joiner],
    );
    expect(attempts.rows[0]!.count).toBe(1);
  });

  it('joins, creates the participant, notifies managers and is idempotent', async () => {
    const code = await joinCode(ws);
    expect(await rpc(u.joiner, `select * from public.join_workspace($1)`, [code])).toEqual([
      { status: 'joined', workspace_id: ws },
    ]);
    expect(await membership(ws, u.joiner)).toEqual({ role: 'member', status: 'active' });
    expect(await participantOf(db, ws, u.joiner)).toBeTruthy();
    expect(await notificationsFor(u.owner, 'member_joined')).toEqual([
      { title: 'Jai Joiner joined Flat 4B', link: `/w/${ws}/members` },
    ]);
    expect(await notificationsFor(u.admin, 'member_joined')).toHaveLength(1);
    expect(await rpc(u.joiner, `select * from public.join_workspace($1)`, [code])).toEqual([
      { status: 'already_member', workspace_id: ws },
    ]);
  });

  it('rate-limits failed attempts with a generic error', async () => {
    for (let i = 0; i < 5; i++) {
      expect(await rpc(u.spammer, `select * from public.join_workspace('ZZZZ')`)).toEqual([
        { status: 'invalid', workspace_id: null },
      ]);
    }
    const code = await joinCode(ws);
    await expect(rpc(u.spammer, `select * from public.join_workspace($1)`, [code])).rejects.toThrow(
      /Too many attempts/,
    );
    await expect(
      rpc(u.spammer, `select * from public.preview_workspace_by_code($1)`, [code]),
    ).rejects.toThrow(/Too many attempts/);
  });

  it('regenerating the code invalidates the old one (managers only)', async () => {
    const oldCode = await joinCode(ws);
    await expect(rpc(u.joiner, `select public.regenerate_join_code($1)`, [ws])).rejects.toMatchObject(DENIED);
    const { code } = await one<{ code: string }>(u.admin, `select public.regenerate_join_code($1) as code`, [
      ws,
    ]);
    expect(code).not.toBe(oldCode);
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}$/);
    expect(await rpc(u.outsider, `select * from public.preview_workspace_by_code($1)`, [oldCode])).toEqual(
      [],
    );
  });

  it('disabled joining makes the code invalid', async () => {
    await rpc(u.owner, `select public.set_join_settings($1, false, false)`, [ws]);
    expect(await rpc(u.outsider, `select * from public.join_workspace($1)`, [await joinCode(ws)])).toEqual([
      { status: 'invalid', workspace_id: null },
    ]);
    await rpc(u.owner, `select public.set_join_settings($1, true, false)`, [ws]);
  });

  it('admins lose join-code control when the owner disables admin member management', async () => {
    await db.query(
      `update public.workspace_settings set admins_can_manage_members = false where workspace_id = $1`,
      [ws],
    );
    await expect(
      rpc(u.admin, `select public.set_join_settings($1, false, false)`, [ws]),
    ).rejects.toMatchObject(DENIED);
    await db.query(
      `update public.workspace_settings set admins_can_manage_members = true where workspace_id = $1`,
      [ws],
    );
  });
});

describe('approval-required joining', () => {
  let ws = '';
  let requestId = '';
  beforeAll(async () => {
    ws = await newWorkspace(u.owner, 'Office Lunch');
    await rpc(u.owner, `select public.set_join_settings($1, true, true)`, [ws]);
  });

  it('creates a pending join request instead of a membership', async () => {
    const code = await joinCode(ws);
    const preview = await one<{ requires_approval: boolean }>(
      u.outsider,
      `select requires_approval from public.preview_workspace_by_code($1)`,
      [code],
    );
    expect(preview.requires_approval).toBe(true);
    expect(await rpc(u.outsider, `select * from public.join_workspace($1)`, [code])).toEqual([
      { status: 'pending', workspace_id: ws },
    ]);
    expect(await rpc(u.outsider, `select * from public.join_workspace($1)`, [code])).toEqual([
      { status: 'pending', workspace_id: ws },
    ]);
    expect(await membership(ws, u.outsider)).toBeNull();

    const mine = await rpc<{ id: string; kind: string; workspace_name: string }>(
      u.outsider,
      `select id, kind, workspace_name from public.my_pending_invitations()`,
    );
    expect(mine).toEqual([expect.objectContaining({ kind: 'join_request', workspace_name: 'Office Lunch' })]);
    requestId = mine[0]!.id;
    expect(await notificationsFor(u.owner, 'join_request')).toEqual([
      { title: 'Xavier Outsider asked to join Office Lunch', link: `/w/${ws}/members` },
    ]);
  });

  it('lets the requester see the pending state, and managers see the requester', async () => {
    const preview = await one<{ membership: string }>(
      u.outsider,
      `select membership from public.preview_workspace_by_code($1)`,
      [await joinCode(ws)],
    );
    expect(preview.membership).toBe('pending');
    expect(await rpc(u.owner, `select full_name from public.profiles where id = $1`, [u.outsider])).toEqual([
      { full_name: 'Xavier Outsider' },
    ]);
  });

  it('only managers can approve, and approval activates the membership', async () => {
    await expect(
      rpc(u.outsider, `select public.respond_join_request($1, true)`, [requestId]),
    ).rejects.toMatchObject(DENIED);
    await rpc(u.owner, `select public.respond_join_request($1, true)`, [requestId]);
    expect(await membership(ws, u.outsider)).toEqual({ role: 'member', status: 'active' });
    expect(await notificationsFor(u.outsider, 'join_request')).toEqual([
      { title: 'You can now access Office Lunch', link: `/w/${ws}` },
    ]);
    await expect(rpc(u.owner, `select public.respond_join_request($1, false)`, [requestId])).rejects.toThrow(
      /no longer pending/,
    );
  });

  it('removed members need approval to come back, even when the workspace is open', async () => {
    await rpc(u.owner, `select public.set_join_settings($1, true, false)`, [ws]);
    await rpc(u.owner, `select public.remove_member($1, $2)`, [ws, u.outsider]);
    expect(await membership(ws, u.outsider)).toEqual({ role: 'member', status: 'removed' });
    expect(await rpc(u.outsider, `select id from public.workspaces where id = $1`, [ws])).toEqual([]);

    expect(await rpc(u.outsider, `select * from public.join_workspace($1)`, [await joinCode(ws)])).toEqual([
      { status: 'pending', workspace_id: ws },
    ]);
    const [request] = await rpc<{ id: string }>(u.outsider, `select id from public.my_pending_invitations()`);
    await rpc(u.outsider, `select public.cancel_join_request($1)`, [request!.id]);
    expect(await rpc(u.outsider, `select id from public.my_pending_invitations()`)).toEqual([]);
  });
});

describe('email invitations', () => {
  let ws = '';
  beforeAll(async () => {
    ws = await newWorkspace(u.owner, 'Book Club');
    await db.query(
      `insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'admin')`,
      [ws, u.admin],
    );
  });

  it('validates the email and role rules', async () => {
    await expect(rpc(u.owner, `select public.invite_by_email($1, 'not-an-email')`, [ws])).rejects.toThrow(
      /valid email/,
    );
    await expect(
      rpc(u.admin, `select public.invite_by_email($1, 'isha@example.com', 'admin')`, [ws]),
    ).rejects.toMatchObject(DENIED);
    await expect(
      rpc(u.owner, `select public.invite_by_email($1, 'ARJUN@example.com')`, [ws]),
    ).rejects.toThrow(/already a member/);
    await expect(
      rpc(u.outsider, `select public.invite_by_email($1, 'isha@example.com')`, [ws]),
    ).rejects.toMatchObject(DENIED);
  });

  it('shows the invitation only to the matching account, which can accept it', async () => {
    const { id } = await one<{ id: string }>(
      u.owner,
      `select public.invite_by_email($1, ' Isha@Example.com ', 'admin') as id`,
      [ws],
    );
    // Re-inviting refreshes the same pending invitation.
    const again = await one<{ id: string }>(
      u.owner,
      `select public.invite_by_email($1, 'isha@example.com', 'admin') as id`,
      [ws],
    );
    expect(again.id).toBe(id);
    expect(await notificationsFor(u.invitee, 'invitation')).toHaveLength(2);

    expect(await rpc(u.outsider, `select id from public.my_pending_invitations()`)).toEqual([]);
    await expect(rpc(u.outsider, `select public.respond_invitation($1, true)`, [id])).rejects.toThrow(
      /not found/,
    );

    const mine = await rpc<{ id: string; role: string; invited_by_name: string }>(
      u.invitee,
      `select id, role, invited_by_name from public.my_pending_invitations()`,
    );
    expect(mine).toEqual([{ id, role: 'admin', invited_by_name: 'Olivia Owner' }]);

    expect(await one(u.invitee, `select public.respond_invitation($1, true) as ws`, [id])).toEqual({ ws });
    expect(await membership(ws, u.invitee)).toEqual({ role: 'admin', status: 'active' });
    await expect(rpc(u.invitee, `select public.respond_invitation($1, true)`, [id])).rejects.toThrow(
      /no longer valid/,
    );
  });

  it('can be revoked by managers', async () => {
    const { id } = await one<{ id: string }>(
      u.admin,
      `select public.invite_by_email($1, 'jai@example.com') as id`,
      [ws],
    );
    await rpc(u.admin, `select public.revoke_invitation($1)`, [id]);
    expect(await rpc(u.joiner, `select id from public.my_pending_invitations()`)).toEqual([]);
  });
});

describe('member management', () => {
  let ws = '';
  beforeAll(async () => {
    ws = await newWorkspace(u.owner, 'Team Offsite');
    for (const [userId, role] of [
      [u.admin, 'admin'],
      [u.member, 'member'],
      [u.joiner, 'member'],
      [u.invitee, 'admin'],
    ] as const) {
      await db.query(
        `insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, $3)`,
        [ws, userId, role],
      );
    }
  });

  it('only the owner changes roles', async () => {
    await expect(
      rpc(u.admin, `select public.set_member_role($1, $2, 'admin')`, [ws, u.member]),
    ).rejects.toMatchObject(DENIED);
    await expect(
      rpc(u.owner, `select public.set_member_role($1, $2, 'owner')`, [ws, u.member]),
    ).rejects.toThrow(/Transfer ownership/);
    await rpc(u.owner, `select public.set_member_role($1, $2, 'admin')`, [ws, u.member]);
    expect(await membership(ws, u.member)).toEqual({ role: 'admin', status: 'active' });
    expect(await notificationsFor(u.member, 'role_changed')).toEqual([
      { title: 'You are now an admin of Team Offsite', link: `/w/${ws}` },
    ]);
    await rpc(u.owner, `select public.set_member_role($1, $2, 'member')`, [ws, u.member]);
  });

  it('admins remove members but not admins or the owner', async () => {
    await expect(rpc(u.admin, `select public.remove_member($1, $2)`, [ws, u.invitee])).rejects.toMatchObject(
      DENIED,
    );
    await expect(rpc(u.admin, `select public.remove_member($1, $2)`, [ws, u.owner])).rejects.toMatchObject(
      DENIED,
    );
    await expect(rpc(u.member, `select public.remove_member($1, $2)`, [ws, u.joiner])).rejects.toMatchObject(
      DENIED,
    );
    await rpc(u.admin, `select public.remove_member($1, $2)`, [ws, u.joiner]);
    expect(await membership(ws, u.joiner)).toEqual({ role: 'member', status: 'removed' });
    // The participant stays for history.
    expect(await participantOf(db, ws, u.joiner)).toBeTruthy();
  });

  it('members can leave; the owner cannot until ownership is transferred', async () => {
    await expect(rpc(u.owner, `select public.leave_workspace($1)`, [ws])).rejects.toThrow(
      /Transfer ownership/,
    );
    await rpc(u.member, `select public.leave_workspace($1)`, [ws]);
    expect(await membership(ws, u.member)).toEqual({ role: 'member', status: 'left' });
    expect(await notificationsFor(u.owner, 'member_left')).toEqual(
      expect.arrayContaining([{ title: 'Meera Member left Team Offsite', link: `/w/${ws}/members` }]),
    );
  });

  it('transfers ownership atomically', async () => {
    await expect(rpc(u.owner, `select public.transfer_ownership($1, $2)`, [ws, u.member])).rejects.toThrow(
      /active member/,
    );
    await expect(
      rpc(u.admin, `select public.transfer_ownership($1, $2)`, [ws, u.admin]),
    ).rejects.toMatchObject(DENIED);
    await rpc(u.owner, `select public.transfer_ownership($1, $2)`, [ws, u.admin]);
    expect(await membership(ws, u.admin)).toEqual({ role: 'owner', status: 'active' });
    expect(await membership(ws, u.owner)).toEqual({ role: 'admin', status: 'active' });
    const owner = await db.query<{ owner_id: string }>(
      `select owner_id from public.workspaces where id = $1`,
      [ws],
    );
    expect(owner.rows[0]!.owner_id).toBe(u.admin);
  });
});

describe('archiving', () => {
  let ws = '';
  beforeAll(async () => {
    ws = await newWorkspace(u.owner, 'Old Trip');
    await db.query(
      `insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'admin')`,
      [ws, u.admin],
    );
  });

  it('owner archives; the workspace becomes read-only and its code stops working', async () => {
    await expect(rpc(u.admin, `select public.archive_workspace($1)`, [ws])).rejects.toMatchObject(DENIED);
    await rpc(u.owner, `select public.archive_workspace($1)`, [ws]);
    await expect(rpc(u.admin, `select public.regenerate_join_code($1)`, [ws])).rejects.toThrow(/archived/);
    expect(await rpc(u.outsider, `select * from public.join_workspace($1)`, [await joinCode(ws)])).toEqual([
      { status: 'invalid', workspace_id: null },
    ]);
    expect(await notificationsFor(u.admin, 'workspace_updated')).toEqual([
      { title: 'Old Trip was archived', link: `/w/${ws}` },
    ]);
  });

  it('only the owner restores', async () => {
    await expect(rpc(u.admin, `select public.restore_workspace($1)`, [ws])).rejects.toMatchObject(DENIED);
    await rpc(u.owner, `select public.restore_workspace($1)`, [ws]);
    await expect(rpc(u.owner, `select public.restore_workspace($1)`, [ws])).rejects.toThrow(/not archived/);
  });
});

describe('guest participants', () => {
  let ws = '';
  let guest = '';
  const p = { owner: '', member: '' };
  beforeAll(async () => {
    ws = await newWorkspace(u.owner, 'Road Trip');
    await db.query(`insert into public.workspace_members (workspace_id, user_id) values ($1, $2)`, [
      ws,
      u.member,
    ]);
    p.owner = await participantOf(db, ws, u.owner);
    p.member = await participantOf(db, ws, u.member);
  });

  it('creates a guest with contact details when no similar participant exists', async () => {
    const { result } = await one<{ result: { status: string; id: string } }>(
      u.member,
      `select public.create_guest($1, ' Amit Sharma ', 'Amit@Example.com', '+91 98765 43210') as result`,
      [ws],
    );
    expect(result.status).toBe('created');
    guest = result.id;
    const row = await one<{ display_name: string; is_guest: boolean; created_by: string }>(
      u.owner,
      `select display_name, is_guest, created_by from public.participants where id = $1`,
      [guest],
    );
    expect(row).toEqual({ display_name: 'Amit Sharma', is_guest: true, created_by: u.member });
    expect(
      await rpc(u.owner, `select email, phone from public.participant_contacts where participant_id = $1`, [
        guest,
      ]),
    ).toEqual([{ email: 'amit@example.com', phone: '+91 98765 43210' }]);
  });

  it('returns duplicate candidates (name, email, phone) until the user confirms', async () => {
    const similar = await one<{
      result: { status: string; candidates: Array<{ id: string; reason: string }> };
    }>(u.member, `select public.create_guest($1, 'amit sharmaa') as result`, [ws]);
    expect(similar.result.status).toBe('duplicates');
    expect(similar.result.candidates[0]).toMatchObject({ id: guest, reason: 'similar_name' });

    const byPhone = await one<{ result: { candidates: Array<{ reason: string }> } }>(
      u.member,
      `select public.create_guest($1, 'A. S.', null, '9876543210') as result`,
      [ws],
    );
    expect(byPhone.result.candidates[0]!.reason).toBe('phone');

    const byMemberName = await one<{ result: { candidates: Array<{ is_guest: boolean; reason: string }> } }>(
      u.member,
      `select public.create_guest($1, 'Olivia Owner') as result`,
      [ws],
    );
    expect(byMemberName.result.candidates[0]).toMatchObject({ is_guest: false, reason: 'name' });

    const confirmed = await one<{ result: { status: string } }>(
      u.member,
      `select public.create_guest($1, 'Amit Sharma', null, null, true) as result`,
      [ws],
    );
    expect(confirmed.result.status).toBe('created');

    await expect(
      rpc(u.member, `select public.create_guest($1, 'Other Amit', 'amit@example.com', null, true)`, [ws]),
    ).rejects.toThrow(/already uses this email/);
  });

  it('respects the add-guests permission and guest editor rules', async () => {
    await expect(rpc(u.outsider, `select public.create_guest($1, 'Zed')`, [ws])).rejects.toMatchObject(
      DENIED,
    );
    await db.query(
      `update public.workspace_settings set members_can_add_guests = false where workspace_id = $1`,
      [ws],
    );
    await expect(rpc(u.member, `select public.create_guest($1, 'Zed')`, [ws])).rejects.toMatchObject(DENIED);
    // Creator lost add_guests → can no longer edit; admins/owner still can.
    await expect(rpc(u.member, `select public.update_guest($1, 'Amit S')`, [guest])).rejects.toMatchObject(
      DENIED,
    );
    await db.query(
      `update public.workspace_settings set members_can_add_guests = true where workspace_id = $1`,
      [ws],
    );

    await rpc(u.member, `select public.update_guest($1, 'Amit S', 'amit@example.com', null)`, [guest]);
    expect(
      await rpc(u.owner, `select email, phone from public.participant_contacts where participant_id = $1`, [
        guest,
      ]),
    ).toEqual([{ email: 'amit@example.com', phone: null }]);
    await rpc(u.owner, `select public.update_guest($1, 'Amit S')`, [guest]);
    expect(
      await rpc(u.owner, `select 1 from public.participant_contacts where participant_id = $1`, [guest]),
    ).toEqual([]);
    await expect(rpc(u.member, `select public.update_guest($1, 'Owner?')`, [p.owner])).rejects.toThrow(
      /not found/,
    );

    await rpc(u.member, `select public.set_guest_archived($1, true)`, [guest]);
    await rpc(u.member, `select public.set_guest_archived($1, false)`, [guest]);
  });

  it('merges a guest into a member, keeping every total intact', async () => {
    // Guest and member share one expense; guest paid another; guest settled with member and owner.
    const shared = await createExpense(db, {
      workspaceId: ws,
      createdBy: u.owner,
      paidBy: p.owner,
      amountMinor: 100000,
      splits: [
        { participantId: p.owner, shareMinor: 33334 },
        { participantId: guest, shareMinor: 33333 },
        { participantId: p.member, shareMinor: 33333 },
      ],
    });
    const guestPaid = await createExpense(db, {
      workspaceId: ws,
      createdBy: u.owner,
      paidBy: guest,
      amountMinor: 5000,
      splits: [
        { participantId: guest, shareMinor: 2500 },
        { participantId: p.owner, shareMinor: 2500 },
      ],
    });
    const settlement = await db.query<{ id: string }>(
      `insert into public.settlements (workspace_id, from_participant_id, to_participant_id, amount_minor, settled_on)
       values ($1, $2, $3, 1000, current_date), ($1, $2, $4, 2000, current_date) returning id`,
      [ws, guest, p.member, p.owner],
    );
    const [withMember, withOwner] = settlement.rows.map((r) => r.id);

    await expect(
      rpc(u.member, `select public.link_guest_to_member($1, $2)`, [guest, p.member]),
    ).rejects.toMatchObject(DENIED);
    await rpc(u.owner, `select public.link_guest_to_member($1, $2)`, [guest, p.member]);

    expect(
      await rpc(
        u.owner,
        `select participant_id, share_minor, input_exact_minor from public.expense_splits where expense_id = $1 order by position`,
        [shared],
      ),
    ).toEqual([
      { participant_id: p.owner, share_minor: 33334, input_exact_minor: 33334 },
      { participant_id: p.member, share_minor: 66666, input_exact_minor: 66666 },
    ]);
    expect(await rpc(u.owner, `select split_method from public.expenses where id = $1`, [shared])).toEqual([
      { split_method: 'exact' },
    ]);
    expect(
      await rpc(u.owner, `select paid_by_participant_id from public.expenses where id = $1`, [guestPaid]),
    ).toEqual([{ paid_by_participant_id: p.member }]);
    expect(
      await rpc(
        u.owner,
        `select id, from_participant_id, deleted_at is not null as voided from public.settlements where workspace_id = $1 order by amount_minor`,
        [ws],
      ),
    ).toEqual([
      { id: withMember, from_participant_id: guest, voided: true },
      { id: withOwner, from_participant_id: p.member, voided: false },
    ]);
    expect(
      await rpc(
        u.owner,
        `select archived_at is not null as archived from public.participants where id = $1`,
        [guest],
      ),
    ).toEqual([{ archived: true }]);
    expect(
      await rpc(u.owner, `select count(*)::int as n from public.expense_splits where participant_id = $1`, [
        guest,
      ]),
    ).toEqual([{ n: 0 }]);
  });
});
