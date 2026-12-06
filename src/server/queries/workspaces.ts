import 'server-only';
import { cache } from 'react';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { requireUserId } from '@/lib/auth/session';
import { permissionSet, type PermissionSet, type WorkspaceRole } from '@/lib/permissions';
import { publicObjectUrl } from '@/lib/storage';
import { uuidSchema } from '@/lib/validation/workspaces';
import type { Enums, Tables } from '@/types/database';

export function throwQueryError(context: string, error: { message: string; code?: string }): never {
  console.error(`[db] ${context} failed`, error);
  throw new Error(`Could not load ${context}.`);
}

/** A malformed id would fail in PostgREST as an invalid uuid; treat it as a missing workspace instead. */
export function validWorkspaceId(workspaceId: string): string {
  if (!uuidSchema.safeParse(workspaceId).success) notFound();
  return workspaceId;
}

const ROLE_ORDER: Record<WorkspaceRole, number> = { owner: 0, admin: 1, member: 2 };

export type Currency = Pick<Tables<'currencies'>, 'code' | 'name' | 'symbol' | 'locale'>;

export const listCurrencies = cache(async (): Promise<Currency[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('currencies')
    .select('code, name, symbol, locale')
    .order('sort_order');
  if (error) throwQueryError('currencies', error);
  return data;
});

export type WorkspaceSummary = {
  id: string;
  name: string;
  description: string | null;
  iconEmoji: string | null;
  iconUrl: string | null;
  defaultCurrency: string;
  archivedAt: string | null;
  role: WorkspaceRole;
  joinedAt: string;
  memberCount: number;
};

/** Workspaces the current user is an active member of (archived included), most recently joined first. */
export const listMyWorkspaces = cache(async (): Promise<WorkspaceSummary[]> => {
  const userId = await requireUserId();
  const supabase = await createClient();
  const [{ data, error }, { data: members, error: countError }] = await Promise.all([
    supabase
      .from('workspace_members')
      .select(
        'role, joined_at, workspace:workspaces!workspace_members_workspace_id_fkey(id, name, description, icon_emoji, icon_path, default_currency, archived_at)',
      )
      .eq('user_id', userId)
      .eq('status', 'active')
      .order('joined_at', { ascending: false }),
    // RLS limits this to the workspaces the caller is an active member of, so no id list is needed.
    supabase.from('workspace_members').select('workspace_id').eq('status', 'active'),
  ]);
  if (error) throwQueryError('workspaces', error);
  if (countError) throwQueryError('member counts', countError);

  const counts = new Map<string, number>();
  for (const m of members) counts.set(m.workspace_id, (counts.get(m.workspace_id) ?? 0) + 1);

  return data.map((m) => ({
    id: m.workspace.id,
    name: m.workspace.name,
    description: m.workspace.description,
    iconEmoji: m.workspace.icon_emoji,
    iconUrl: publicObjectUrl('workspace-icons', m.workspace.icon_path),
    defaultCurrency: m.workspace.default_currency,
    archivedAt: m.workspace.archived_at,
    role: m.role,
    joinedAt: m.joined_at,
    memberCount: counts.get(m.workspace.id) ?? 0,
  }));
});

export type WorkspaceContext = {
  userId: string;
  workspace: Tables<'workspaces'> & { iconUrl: string | null };
  settings: Tables<'workspace_settings'>;
  role: WorkspaceRole;
  archived: boolean;
  can: PermissionSet;
  myParticipantId: string | null;
};

/** Loads a workspace the current user belongs to, or renders the 404 page. */
export const getWorkspaceContext = cache(async (workspaceId: string): Promise<WorkspaceContext> => {
  validWorkspaceId(workspaceId);
  const userId = await requireUserId();
  const supabase = await createClient();

  const [workspaceRes, settingsRes, memberRes, participantRes] = await Promise.all([
    supabase.from('workspaces').select('*').eq('id', workspaceId).maybeSingle(),
    supabase.from('workspace_settings').select('*').eq('workspace_id', workspaceId).maybeSingle(),
    supabase
      .from('workspace_members')
      .select('role')
      .eq('workspace_id', workspaceId)
      .eq('user_id', userId)
      .eq('status', 'active')
      .maybeSingle(),
    supabase
      .from('participants')
      .select('id')
      .eq('workspace_id', workspaceId)
      .eq('user_id', userId)
      .maybeSingle(),
  ]);
  if (workspaceRes.error) throwQueryError('workspace', workspaceRes.error);
  if (settingsRes.error) throwQueryError('workspace settings', settingsRes.error);
  if (memberRes.error) throwQueryError('membership', memberRes.error);
  if (participantRes.error) throwQueryError('participant', participantRes.error);
  if (!workspaceRes.data || !settingsRes.data || !memberRes.data) notFound();

  const archived = workspaceRes.data.archived_at !== null;
  const role = memberRes.data.role;
  return {
    userId,
    workspace: {
      ...workspaceRes.data,
      iconUrl: publicObjectUrl('workspace-icons', workspaceRes.data.icon_path),
    },
    settings: settingsRes.data,
    role,
    archived,
    can: permissionSet(role, settingsRes.data, archived),
    myParticipantId: participantRes.data?.id ?? null,
  };
});

export type Member = {
  membershipId: string;
  userId: string;
  role: WorkspaceRole;
  joinedAt: string;
  fullName: string;
  email: string;
  avatarUrl: string | null;
};

export const listMembers = cache(async (workspaceId: string): Promise<Member[]> => {
  validWorkspaceId(workspaceId);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('workspace_members')
    .select(
      'id, user_id, role, joined_at, profile:profiles!workspace_members_user_id_fkey(full_name, email, avatar_path)',
    )
    .eq('workspace_id', workspaceId)
    .eq('status', 'active');
  if (error) throwQueryError('members', error);
  return data
    .map((m) => ({
      membershipId: m.id,
      userId: m.user_id,
      role: m.role,
      joinedAt: m.joined_at,
      fullName: m.profile.full_name || m.profile.email.split('@')[0] || 'Member',
      email: m.profile.email,
      avatarUrl: publicObjectUrl('avatars', m.profile.avatar_path),
    }))
    .sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.fullName.localeCompare(b.fullName));
});

export type PendingInvitation = {
  id: string;
  kind: Enums<'invitation_kind'>;
  email: string | null;
  role: WorkspaceRole;
  createdAt: string;
  expiresAt: string;
  requester: { fullName: string; email: string } | null;
};

/** Pending join requests and e-mail invites of a workspace (visible to owners/admins only via RLS). */
export const listWorkspaceInvitations = cache(async (workspaceId: string): Promise<PendingInvitation[]> => {
  validWorkspaceId(workspaceId);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('workspace_invitations')
    .select(
      'id, kind, email, role, created_at, expires_at, requester:profiles!workspace_invitations_user_id_fkey(full_name, email)',
    )
    .eq('workspace_id', workspaceId)
    .eq('status', 'pending')
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false });
  if (error) throwQueryError('invitations', error);
  return data.map((i) => ({
    id: i.id,
    kind: i.kind,
    email: i.email,
    role: i.role,
    createdAt: i.created_at,
    expiresAt: i.expires_at,
    requester: i.requester
      ? {
          fullName: i.requester.full_name || i.requester.email.split('@')[0] || 'User',
          email: i.requester.email,
        }
      : null,
  }));
});

export type MyInvitation = {
  id: string;
  kind: Enums<'invitation_kind'>;
  workspaceId: string;
  workspaceName: string;
  workspaceIconEmoji: string | null;
  role: WorkspaceRole;
  invitedByName: string | null;
  createdAt: string;
  expiresAt: string;
};

/** E-mail invitations addressed to me and my own outstanding join requests. */
export const listMyInvitations = cache(async (): Promise<MyInvitation[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('my_pending_invitations');
  if (error) throwQueryError('your invitations', error);
  // RETURNS TABLE columns are nullable at runtime even though the generated type says otherwise.
  return data.map((i) => ({
    id: i.id,
    kind: i.kind,
    workspaceId: i.workspace_id,
    workspaceName: i.workspace_name,
    workspaceIconEmoji: (i.workspace_icon_emoji as string | null) ?? null,
    role: i.role,
    invitedByName: (i.invited_by_name as string | null) ?? null,
    createdAt: i.created_at,
    expiresAt: i.expires_at,
  }));
});

export type Participant = {
  id: string;
  displayName: string;
  userId: string | null;
  isGuest: boolean;
  archivedAt: string | null;
  createdBy: string | null;
  email: string | null;
  phone: string | null;
};

/** All participants (members and guests). Guest contacts are only returned where RLS allows. */
export const listParticipants = cache(async (workspaceId: string): Promise<Participant[]> => {
  validWorkspaceId(workspaceId);
  const supabase = await createClient();
  const [participantsRes, contactsRes] = await Promise.all([
    supabase
      .from('participants')
      .select('id, display_name, user_id, archived_at, created_by')
      .eq('workspace_id', workspaceId)
      .order('name_normalized'),
    supabase
      .from('participant_contacts')
      .select('participant_id, email, phone')
      .eq('workspace_id', workspaceId),
  ]);
  if (participantsRes.error) throwQueryError('participants', participantsRes.error);
  if (contactsRes.error) throwQueryError('guest contacts', contactsRes.error);
  const contacts = new Map(contactsRes.data.map((c) => [c.participant_id, c]));
  return participantsRes.data.map((p) => ({
    id: p.id,
    displayName: p.display_name,
    userId: p.user_id,
    isGuest: p.user_id === null,
    archivedAt: p.archived_at,
    createdBy: p.created_by,
    email: contacts.get(p.id)?.email ?? null,
    phone: contacts.get(p.id)?.phone ?? null,
  }));
});

export type Category = Pick<
  Tables<'expense_categories'>,
  'id' | 'name' | 'icon' | 'color' | 'is_default' | 'sort_order' | 'archived_at'
>;

export const listCategories = cache(async (workspaceId: string): Promise<Category[]> => {
  validWorkspaceId(workspaceId);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('expense_categories')
    .select('id, name, icon, color, is_default, sort_order, archived_at')
    .eq('workspace_id', workspaceId)
    .order('sort_order')
    .order('name');
  if (error) throwQueryError('categories', error);
  return data;
});

export type PaymentMethod = Pick<
  Tables<'payment_methods'>,
  'id' | 'name' | 'icon' | 'is_system' | 'sort_order' | 'archived_at' | 'workspace_id'
>;

/** System payment methods plus the workspace's own ones. */
export const listPaymentMethods = cache(async (workspaceId: string): Promise<PaymentMethod[]> => {
  // Interpolated into a PostgREST filter below, so it must be a UUID.
  const id = validWorkspaceId(workspaceId);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('payment_methods')
    .select('id, name, icon, is_system, sort_order, archived_at, workspace_id')
    .or(`workspace_id.is.null,workspace_id.eq.${id}`)
    .order('sort_order')
    .order('name');
  if (error) throwQueryError('payment methods', error);
  return data;
});
