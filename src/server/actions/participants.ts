'use server';

import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { fail, ok, validationFailure, type ActionResult } from '@/lib/action-result';
import { guestSchema } from '@/lib/validation/workspaces';
import { dbFailure, GENERIC_ERROR } from '@/server/db-error';
import { INVALID_REQUEST, parseIds, revalidateApp } from '@/server/action-utils';

const candidateSchema = z.object({
  id: z.string(),
  display_name: z.string(),
  is_guest: z.boolean(),
  archived: z.boolean(),
  reason: z.enum(['email', 'phone', 'name', 'similar_name']),
});
export type DuplicateCandidate = z.infer<typeof candidateSchema>;

const createGuestResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('created'), id: z.string() }),
  z.object({ status: z.literal('duplicates'), candidates: z.array(candidateSchema) }),
]);
export type CreateGuestResult = z.infer<typeof createGuestResultSchema>;

const CONTACT_TAKEN = { '23505': 'Another participant in this workspace already uses that email.' };

/**
 * Creates a guest. Unless `confirm` is true the database first checks for likely duplicates
 * (same email/phone, same or similar name) and returns them instead of creating anything.
 */
export async function createGuestAction(
  workspaceId: unknown,
  input: unknown,
  confirm: unknown,
): Promise<ActionResult<CreateGuestResult>> {
  const ids = parseIds({ workspaceId });
  if (!ids || typeof confirm !== 'boolean') return fail(INVALID_REQUEST);
  const parsed = guestSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('create_guest', {
    p_workspace_id: ids.workspaceId,
    p_display_name: parsed.data.displayName,
    p_email: parsed.data.email ?? undefined,
    p_phone: parsed.data.phone ?? undefined,
    p_confirm: confirm,
  });
  if (error) return dbFailure(error, 'create_guest', CONTACT_TAKEN);
  const result = createGuestResultSchema.safeParse(data);
  if (!result.success) {
    console.error('[db] create_guest returned an unexpected shape', result.error);
    return fail(GENERIC_ERROR);
  }
  if (result.data.status === 'created') revalidateApp();
  return ok(result.data, result.data.status === 'created' ? `${parsed.data.displayName} added.` : undefined);
}

export async function updateGuestAction(participantId: unknown, input: unknown): Promise<ActionResult> {
  const ids = parseIds({ participantId });
  if (!ids) return fail(INVALID_REQUEST);
  const parsed = guestSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  const supabase = await createClient();
  const { error } = await supabase.rpc('update_guest', {
    p_participant_id: ids.participantId,
    p_display_name: parsed.data.displayName,
    p_email: parsed.data.email ?? undefined,
    p_phone: parsed.data.phone ?? undefined,
  });
  if (error) return dbFailure(error, 'update_guest', CONTACT_TAKEN);
  revalidateApp();
  return ok(undefined, 'Guest updated.');
}

export async function setGuestArchivedAction(
  participantId: unknown,
  archived: unknown,
): Promise<ActionResult> {
  const ids = parseIds({ participantId });
  if (!ids || typeof archived !== 'boolean') return fail(INVALID_REQUEST);
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_guest_archived', {
    p_participant_id: ids.participantId,
    p_archived: archived,
  });
  if (error) return dbFailure(error, 'set_guest_archived');
  revalidateApp();
  return ok(undefined, archived ? 'Guest archived.' : 'Guest restored.');
}

export async function linkGuestToMemberAction(
  guestId: unknown,
  memberParticipantId: unknown,
): Promise<ActionResult> {
  const ids = parseIds({ guestId, memberParticipantId });
  if (!ids) return fail(INVALID_REQUEST);
  const supabase = await createClient();
  const { error } = await supabase.rpc('link_guest_to_member', {
    p_guest_id: ids.guestId,
    p_member_participant_id: ids.memberParticipantId,
  });
  if (error) return dbFailure(error, 'link_guest_to_member');
  revalidateApp();
  return ok(undefined, 'Guest history merged into the member.');
}
