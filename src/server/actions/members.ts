'use server';

import { createClient } from '@/lib/supabase/server';
import { fail, ok, validationFailure, type ActionResult } from '@/lib/action-result';
import { inviteSchema, memberRoleSchema } from '@/lib/validation/workspaces';
import { dbFailure } from '@/server/db-error';
import { INVALID_REQUEST, parseIds, revalidateApp } from '@/server/action-utils';

export async function inviteMemberAction(workspaceId: unknown, input: unknown): Promise<ActionResult> {
  const ids = parseIds({ workspaceId });
  if (!ids) return fail(INVALID_REQUEST);
  const parsed = inviteSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  const supabase = await createClient();
  const { error } = await supabase.rpc('invite_by_email', {
    p_workspace_id: ids.workspaceId,
    p_email: parsed.data.email,
    p_role: parsed.data.role,
  });
  if (error) return dbFailure(error, 'invite_by_email');
  revalidateApp();
  return ok(undefined, `Invitation created for ${parsed.data.email}.`);
}

export async function revokeInvitationAction(invitationId: unknown): Promise<ActionResult> {
  const ids = parseIds({ invitationId });
  if (!ids) return fail(INVALID_REQUEST);
  const supabase = await createClient();
  const { error } = await supabase.rpc('revoke_invitation', { p_invitation_id: ids.invitationId });
  if (error) return dbFailure(error, 'revoke_invitation');
  revalidateApp();
  return ok(undefined, 'Invitation revoked.');
}

export async function respondJoinRequestAction(
  invitationId: unknown,
  accept: unknown,
): Promise<ActionResult> {
  const ids = parseIds({ invitationId });
  if (!ids || typeof accept !== 'boolean') return fail(INVALID_REQUEST);
  const supabase = await createClient();
  const { error } = await supabase.rpc('respond_join_request', {
    p_invitation_id: ids.invitationId,
    p_accept: accept,
  });
  if (error) return dbFailure(error, 'respond_join_request');
  revalidateApp();
  return ok(undefined, accept ? 'Request approved.' : 'Request declined.');
}

export async function respondInvitationAction(
  invitationId: unknown,
  accept: unknown,
): Promise<ActionResult<{ workspaceId: string }>> {
  const ids = parseIds({ invitationId });
  if (!ids || typeof accept !== 'boolean') return fail(INVALID_REQUEST);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('respond_invitation', {
    p_invitation_id: ids.invitationId,
    p_accept: accept,
  });
  if (error) return dbFailure(error, 'respond_invitation');
  revalidateApp();
  return ok({ workspaceId: data }, accept ? 'Invitation accepted.' : 'Invitation declined.');
}

export async function cancelJoinRequestAction(invitationId: unknown): Promise<ActionResult> {
  const ids = parseIds({ invitationId });
  if (!ids) return fail(INVALID_REQUEST);
  const supabase = await createClient();
  const { error } = await supabase.rpc('cancel_join_request', { p_invitation_id: ids.invitationId });
  if (error) return dbFailure(error, 'cancel_join_request');
  revalidateApp();
  return ok(undefined, 'Request cancelled.');
}

export async function setMemberRoleAction(
  workspaceId: unknown,
  userId: unknown,
  role: unknown,
): Promise<ActionResult> {
  const ids = parseIds({ workspaceId, userId });
  const parsedRole = memberRoleSchema.safeParse(role);
  if (!ids || !parsedRole.success) return fail(INVALID_REQUEST);
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_member_role', {
    p_workspace_id: ids.workspaceId,
    p_user_id: ids.userId,
    p_role: parsedRole.data,
  });
  if (error) return dbFailure(error, 'set_member_role');
  revalidateApp();
  return ok(undefined, 'Role updated.');
}

export async function removeMemberAction(workspaceId: unknown, userId: unknown): Promise<ActionResult> {
  const ids = parseIds({ workspaceId, userId });
  if (!ids) return fail(INVALID_REQUEST);
  const supabase = await createClient();
  const { error } = await supabase.rpc('remove_member', {
    p_workspace_id: ids.workspaceId,
    p_user_id: ids.userId,
  });
  if (error) return dbFailure(error, 'remove_member');
  revalidateApp();
  return ok(undefined, 'Member removed. Their expense history is kept.');
}
