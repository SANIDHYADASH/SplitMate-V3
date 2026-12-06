'use server';

import { createClient } from '@/lib/supabase/server';
import { fail, ok, validationFailure, type ActionResult } from '@/lib/action-result';
import { settlementFormSchema } from '@/lib/validation/settlements';
import { dbFailure } from '@/server/db-error';
import { INVALID_REQUEST, parseIds, revalidateApp } from '@/server/action-utils';

const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d{1,6})?([+-]\d{2}(:?\d{2})?|Z)$/;

export async function recordSettlementAction(workspaceId: unknown, input: unknown): Promise<ActionResult> {
  const ids = parseIds({ workspaceId });
  if (!ids) return fail(INVALID_REQUEST);
  const parsed = settlementFormSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  const supabase = await createClient();
  const { error } = await supabase.rpc('record_settlement', {
    p_workspace_id: ids.workspaceId,
    p_settlement: parsed.data,
  });
  if (error) return dbFailure(error, 'record_settlement');
  revalidateApp();
  return ok(undefined, 'Settlement recorded.');
}

/** `expectedUpdatedAt`: the version the editor loaded; the database rejects the save if it changed since. */
export async function updateSettlementAction(
  settlementId: unknown,
  input: unknown,
  expectedUpdatedAt: unknown,
): Promise<ActionResult> {
  const ids = parseIds({ settlementId });
  if (!ids || typeof expectedUpdatedAt !== 'string' || !ISO_TIMESTAMP.test(expectedUpdatedAt)) {
    return fail(INVALID_REQUEST);
  }
  const parsed = settlementFormSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  const supabase = await createClient();
  const { error } = await supabase.rpc('update_settlement', {
    p_settlement_id: ids.settlementId,
    p_settlement: parsed.data,
    p_expected_updated_at: expectedUpdatedAt,
  });
  if (error) return dbFailure(error, 'update_settlement');
  revalidateApp();
  return ok(undefined, 'Settlement updated.');
}

export async function voidSettlementAction(settlementId: unknown): Promise<ActionResult> {
  const ids = parseIds({ settlementId });
  if (!ids) return fail(INVALID_REQUEST);
  const supabase = await createClient();
  const { error } = await supabase.rpc('void_settlement', { p_settlement_id: ids.settlementId });
  if (error) return dbFailure(error, 'void_settlement');
  revalidateApp();
  return ok(undefined, 'Settlement voided.');
}

export async function restoreSettlementAction(settlementId: unknown): Promise<ActionResult> {
  const ids = parseIds({ settlementId });
  if (!ids) return fail(INVALID_REQUEST);
  const supabase = await createClient();
  const { error } = await supabase.rpc('restore_settlement', { p_settlement_id: ids.settlementId });
  if (error) return dbFailure(error, 'restore_settlement');
  revalidateApp();
  return ok(undefined, 'Settlement restored.');
}
