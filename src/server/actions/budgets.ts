'use server';

import { createClient } from '@/lib/supabase/server';
import { fail, ok, validationFailure, type ActionResult } from '@/lib/action-result';
import { budgetFormSchema, budgetTargetSchema } from '@/lib/validation/budgets';
import { dbFailure } from '@/server/db-error';
import { INVALID_REQUEST, parseIds, revalidateApp } from '@/server/action-utils';

const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d{1,6})?([+-]\d{2}(:?\d{2})?|Z)$/;

export async function createBudgetAction(target: unknown, input: unknown): Promise<ActionResult<{ id: string }>> {
  const where = budgetTargetSchema.safeParse(target);
  if (!where.success) return fail(INVALID_REQUEST);
  const parsed = budgetFormSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('create_budget', {
    p_budget: { ...parsed.data, scope: where.data.scope, workspace_id: where.data.workspaceId },
  });
  if (error) return dbFailure(error, 'create_budget');
  revalidateApp();
  return ok({ id: data }, 'Budget created.');
}

/** `expectedUpdatedAt`: the version the editor loaded; the database rejects the save if it changed since. */
export async function updateBudgetAction(
  budgetId: unknown,
  input: unknown,
  expectedUpdatedAt: unknown,
): Promise<ActionResult> {
  const ids = parseIds({ budgetId });
  if (!ids || typeof expectedUpdatedAt !== 'string' || !ISO_TIMESTAMP.test(expectedUpdatedAt)) {
    return fail(INVALID_REQUEST);
  }
  const parsed = budgetFormSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  const supabase = await createClient();
  const { error } = await supabase.rpc('update_budget', {
    p_budget_id: ids.budgetId,
    p_budget: parsed.data,
    p_expected_updated_at: expectedUpdatedAt,
  });
  if (error) return dbFailure(error, 'update_budget');
  revalidateApp();
  return ok(undefined, 'Budget updated.');
}

const SIMPLE = {
  archive: ['archive_budget', 'Budget archived.'],
  restore: ['restore_budget', 'Budget restored.'],
  delete: ['delete_budget', 'Budget deleted.'],
} as const;

async function simple(kind: keyof typeof SIMPLE, budgetId: unknown): Promise<ActionResult> {
  const ids = parseIds({ budgetId });
  if (!ids) return fail(INVALID_REQUEST);
  const [fn, message] = SIMPLE[kind];
  const supabase = await createClient();
  const { error } = await supabase.rpc(fn, { p_budget_id: ids.budgetId });
  if (error) return dbFailure(error, fn);
  revalidateApp();
  return ok(undefined, message);
}

export async function archiveBudgetAction(budgetId: unknown): Promise<ActionResult> {
  return simple('archive', budgetId);
}

export async function restoreBudgetAction(budgetId: unknown): Promise<ActionResult> {
  return simple('restore', budgetId);
}

export async function deleteBudgetAction(budgetId: unknown): Promise<ActionResult> {
  return simple('delete', budgetId);
}
