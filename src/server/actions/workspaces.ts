'use server';

import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { fail, ok, validationFailure, type ActionResult } from '@/lib/action-result';
import {
  joinCodeSchema,
  joinSettingsSchema,
  permissionsSchema,
  workspaceSchema,
} from '@/lib/validation/workspaces';
import { dbFailure } from '@/server/db-error';
import { INVALID_REQUEST, parseIds, revalidateApp } from '@/server/action-utils';

const NOT_ALLOWED = 'You do not have permission to do this, or the workspace is archived.';

export async function createWorkspaceAction(input: unknown): Promise<ActionResult> {
  const parsed = workspaceSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  const { name, description, defaultCurrency, iconEmoji } = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('create_workspace', {
    p_name: name,
    p_description: description ?? undefined,
    p_default_currency: defaultCurrency,
    p_icon_emoji: iconEmoji ?? undefined,
  });
  if (error) return dbFailure(error, 'create_workspace', { '23503': 'Choose a supported currency.' });
  revalidateApp();
  redirect(`/w/${data}`);
}

export async function updateWorkspaceAction(workspaceId: unknown, input: unknown): Promise<ActionResult> {
  const ids = parseIds({ workspaceId });
  if (!ids) return fail(INVALID_REQUEST);
  const parsed = workspaceSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('workspaces')
    .update({
      name: parsed.data.name,
      description: parsed.data.description,
      default_currency: parsed.data.defaultCurrency,
      icon_emoji: parsed.data.iconEmoji,
    })
    .eq('id', ids.workspaceId)
    .select('id');
  if (error) return dbFailure(error, 'update workspace', { '23503': 'Choose a supported currency.' });
  if (data.length === 0) return fail(NOT_ALLOWED);
  revalidateApp();
  return ok(undefined, 'Workspace updated.');
}

const ICON_FILE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|png)$/;

/**
 * Sets (or with `null` removes) the workspace icon image. The browser uploads the compressed file to
 * `workspace-icons/{workspaceId}/{uuid}.{ext}` first (storage policy: admins only); this records the path
 * and removes the previous file.
 */
export async function setWorkspaceIconAction(workspaceId: unknown, path: unknown): Promise<ActionResult> {
  const ids = parseIds({ workspaceId });
  if (!ids) return fail(INVALID_REQUEST);
  const prefix = `${ids.workspaceId}/`;
  if (
    path !== null &&
    (typeof path !== 'string' || !path.startsWith(prefix) || !ICON_FILE.test(path.slice(prefix.length)))
  ) {
    return fail(INVALID_REQUEST);
  }
  const iconPath = path as string | null;

  const supabase = await createClient();
  const { data: current, error: readError } = await supabase
    .from('workspaces')
    .select('icon_path')
    .eq('id', ids.workspaceId)
    .maybeSingle();
  if (readError) return dbFailure(readError, 'read workspace icon');
  if (!current) return fail(NOT_ALLOWED);

  if (iconPath) {
    const fileName = iconPath.slice(prefix.length);
    const { data: objects, error: listError } = await supabase.storage
      .from('workspace-icons')
      .list(ids.workspaceId, { search: fileName, limit: 1 });
    if (listError || !objects.some((o) => o.name === fileName)) {
      return fail('The uploaded image could not be found. Please upload it again.');
    }
  }

  const { data, error } = await supabase
    .from('workspaces')
    .update({ icon_path: iconPath })
    .eq('id', ids.workspaceId)
    .select('id');
  if (error) return dbFailure(error, 'update workspace icon');
  if (data.length === 0) return fail(NOT_ALLOWED);

  if (current.icon_path && current.icon_path !== iconPath) {
    const { error: removeError } = await supabase.storage.from('workspace-icons').remove([current.icon_path]);
    if (removeError) console.error('[storage] removing previous workspace icon failed', removeError.message);
  }
  revalidateApp();
  return ok(undefined, iconPath ? 'Workspace image updated.' : 'Workspace image removed.');
}

export async function updatePermissionsAction(workspaceId: unknown, input: unknown): Promise<ActionResult> {
  const ids = parseIds({ workspaceId });
  if (!ids) return fail(INVALID_REQUEST);
  const parsed = permissionsSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('workspace_settings')
    .update(parsed.data)
    .eq('workspace_id', ids.workspaceId)
    .select('workspace_id');
  if (error) return dbFailure(error, 'update permissions');
  if (data.length === 0) return fail('Only the owner can change permissions of an active workspace.');
  revalidateApp();
  return ok(undefined, 'Permissions saved.');
}

export type JoinPreview = {
  workspaceId: string;
  name: string;
  description: string | null;
  iconEmoji: string | null;
  memberCount: number;
  requiresApproval: boolean;
  membership: 'member' | 'pending' | 'none';
};

const INVALID_CODE = 'No active workspace uses this code. Check it with the person who shared it.';

export async function previewJoinCodeAction(code: unknown): Promise<ActionResult<JoinPreview>> {
  const parsed = joinCodeSchema.safeParse(code);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? INVALID_CODE);

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('preview_workspace_by_code', { p_code: parsed.data });
  if (error) return dbFailure(error, 'preview_workspace_by_code');
  const row = data[0];
  if (!row) return fail(INVALID_CODE);
  return ok({
    workspaceId: row.workspace_id,
    name: row.name,
    description: (row.description as string | null) ?? null,
    iconEmoji: (row.icon_emoji as string | null) ?? null,
    memberCount: row.member_count,
    requiresApproval: row.requires_approval,
    membership: row.membership === 'member' || row.membership === 'pending' ? row.membership : 'none',
  });
}

export type JoinOutcome = { status: 'joined' | 'pending' | 'already_member'; workspaceId: string };

export async function joinWorkspaceAction(code: unknown): Promise<ActionResult<JoinOutcome>> {
  const parsed = joinCodeSchema.safeParse(code);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? INVALID_CODE);

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('join_workspace', { p_code: parsed.data });
  if (error) return dbFailure(error, 'join_workspace');
  const row = data[0];
  if (!row || row.status === 'invalid' || !row.workspace_id) return fail(INVALID_CODE);
  const status = row.status as JoinOutcome['status'];
  revalidateApp();
  return ok(
    { status, workspaceId: row.workspace_id },
    status === 'pending' ? 'Request sent. An admin needs to approve it.' : 'You joined the workspace.',
  );
}

export async function regenerateJoinCodeAction(workspaceId: unknown): Promise<ActionResult<string>> {
  const ids = parseIds({ workspaceId });
  if (!ids) return fail(INVALID_REQUEST);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('regenerate_join_code', { p_workspace_id: ids.workspaceId });
  if (error) return dbFailure(error, 'regenerate_join_code');
  revalidateApp();
  return ok(data, 'New join code generated. The old code no longer works.');
}

export async function setJoinSettingsAction(workspaceId: unknown, input: unknown): Promise<ActionResult> {
  const ids = parseIds({ workspaceId });
  if (!ids) return fail(INVALID_REQUEST);
  const parsed = joinSettingsSchema.safeParse(input);
  if (!parsed.success) return fail(INVALID_REQUEST);
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_join_settings', {
    p_workspace_id: ids.workspaceId,
    p_enabled: parsed.data.enabled,
    p_requires_approval: parsed.data.requiresApproval,
  });
  if (error) return dbFailure(error, 'set_join_settings');
  revalidateApp();
  return ok(undefined, 'Join settings saved.');
}

export async function archiveWorkspaceAction(workspaceId: unknown): Promise<ActionResult> {
  const ids = parseIds({ workspaceId });
  if (!ids) return fail(INVALID_REQUEST);
  const supabase = await createClient();
  const { error } = await supabase.rpc('archive_workspace', { p_workspace_id: ids.workspaceId });
  if (error) return dbFailure(error, 'archive_workspace');
  revalidateApp();
  return ok(undefined, 'Workspace archived. It is now read-only.');
}

export async function restoreWorkspaceAction(workspaceId: unknown): Promise<ActionResult> {
  const ids = parseIds({ workspaceId });
  if (!ids) return fail(INVALID_REQUEST);
  const supabase = await createClient();
  const { error } = await supabase.rpc('restore_workspace', { p_workspace_id: ids.workspaceId });
  if (error) return dbFailure(error, 'restore_workspace');
  revalidateApp();
  return ok(undefined, 'Workspace restored.');
}

export async function transferOwnershipAction(
  workspaceId: unknown,
  newOwnerId: unknown,
): Promise<ActionResult> {
  const ids = parseIds({ workspaceId, newOwnerId });
  if (!ids) return fail(INVALID_REQUEST);
  const supabase = await createClient();
  const { error } = await supabase.rpc('transfer_ownership', {
    p_workspace_id: ids.workspaceId,
    p_new_owner_id: ids.newOwnerId,
  });
  if (error) return dbFailure(error, 'transfer_ownership');
  revalidateApp();
  return ok(undefined, 'Ownership transferred. You are now an admin.');
}

export async function leaveWorkspaceAction(workspaceId: unknown): Promise<ActionResult> {
  const ids = parseIds({ workspaceId });
  if (!ids) return fail(INVALID_REQUEST);
  const supabase = await createClient();
  const { error } = await supabase.rpc('leave_workspace', { p_workspace_id: ids.workspaceId });
  if (error) return dbFailure(error, 'leave_workspace');
  revalidateApp();
  redirect('/workspaces');
}
