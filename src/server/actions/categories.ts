'use server';

import { createClient } from '@/lib/supabase/server';
import { fail, ok, validationFailure, type ActionResult } from '@/lib/action-result';
import { categorySchema, paymentMethodSchema } from '@/lib/validation/workspaces';
import { dbFailure } from '@/server/db-error';
import { INVALID_REQUEST, parseIds, revalidateApp } from '@/server/action-utils';

const NOT_ALLOWED = 'You do not have permission to manage categories here, or the workspace is archived.';
const CATEGORY_ERRORS = {
  '23505': 'A category with this name already exists.',
  '23503': 'This category is used by expenses. Archive it instead.',
  '42501': NOT_ALLOWED,
};
const METHOD_ERRORS = {
  '23505': 'A payment method with this name already exists.',
  '23503': 'This payment method is used by expenses or settlements. Archive it instead.',
  '42501': NOT_ALLOWED,
};

export async function createCategoryAction(workspaceId: unknown, input: unknown): Promise<ActionResult> {
  const ids = parseIds({ workspaceId });
  if (!ids) return fail(INVALID_REQUEST);
  const parsed = categorySchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase
    .from('expense_categories')
    .insert({ workspace_id: ids.workspaceId, ...parsed.data })
    .select('id')
    .single();
  if (error) return dbFailure(error, 'create category', CATEGORY_ERRORS);
  revalidateApp();
  return ok(undefined, 'Category added.');
}

export async function updateCategoryAction(categoryId: unknown, input: unknown): Promise<ActionResult> {
  const ids = parseIds({ categoryId });
  if (!ids) return fail(INVALID_REQUEST);
  const parsed = categorySchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('expense_categories')
    .update(parsed.data)
    .eq('id', ids.categoryId)
    .select('id');
  if (error) return dbFailure(error, 'update category', CATEGORY_ERRORS);
  if (data.length === 0) return fail(NOT_ALLOWED);
  revalidateApp();
  return ok(undefined, 'Category updated.');
}

export async function setCategoryArchivedAction(
  categoryId: unknown,
  archived: unknown,
): Promise<ActionResult> {
  const ids = parseIds({ categoryId });
  if (!ids || typeof archived !== 'boolean') return fail(INVALID_REQUEST);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('expense_categories')
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq('id', ids.categoryId)
    .select('id');
  if (error) return dbFailure(error, 'archive category', CATEGORY_ERRORS);
  if (data.length === 0) return fail(NOT_ALLOWED);
  revalidateApp();
  return ok(undefined, archived ? 'Category archived.' : 'Category restored.');
}

export async function deleteCategoryAction(categoryId: unknown): Promise<ActionResult> {
  const ids = parseIds({ categoryId });
  if (!ids) return fail(INVALID_REQUEST);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('expense_categories')
    .delete()
    .eq('id', ids.categoryId)
    .select('id');
  if (error) return dbFailure(error, 'delete category', CATEGORY_ERRORS);
  if (data.length === 0) return fail(NOT_ALLOWED);
  revalidateApp();
  return ok(undefined, 'Category deleted.');
}

export async function createPaymentMethodAction(workspaceId: unknown, input: unknown): Promise<ActionResult> {
  const ids = parseIds({ workspaceId });
  if (!ids) return fail(INVALID_REQUEST);
  const parsed = paymentMethodSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase
    .from('payment_methods')
    .insert({ workspace_id: ids.workspaceId, ...parsed.data })
    .select('id')
    .single();
  if (error) return dbFailure(error, 'create payment method', METHOD_ERRORS);
  revalidateApp();
  return ok(undefined, 'Payment method added.');
}

export async function updatePaymentMethodAction(methodId: unknown, input: unknown): Promise<ActionResult> {
  const ids = parseIds({ methodId });
  if (!ids) return fail(INVALID_REQUEST);
  const parsed = paymentMethodSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('payment_methods')
    .update(parsed.data)
    .eq('id', ids.methodId)
    .select('id');
  if (error) return dbFailure(error, 'update payment method', METHOD_ERRORS);
  if (data.length === 0) return fail(NOT_ALLOWED);
  revalidateApp();
  return ok(undefined, 'Payment method updated.');
}

export async function setPaymentMethodArchivedAction(
  methodId: unknown,
  archived: unknown,
): Promise<ActionResult> {
  const ids = parseIds({ methodId });
  if (!ids || typeof archived !== 'boolean') return fail(INVALID_REQUEST);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('payment_methods')
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq('id', ids.methodId)
    .select('id');
  if (error) return dbFailure(error, 'archive payment method', METHOD_ERRORS);
  if (data.length === 0) return fail(NOT_ALLOWED);
  revalidateApp();
  return ok(undefined, archived ? 'Payment method archived.' : 'Payment method restored.');
}

export async function deletePaymentMethodAction(methodId: unknown): Promise<ActionResult> {
  const ids = parseIds({ methodId });
  if (!ids) return fail(INVALID_REQUEST);
  const supabase = await createClient();
  const { data, error } = await supabase.from('payment_methods').delete().eq('id', ids.methodId).select('id');
  if (error) return dbFailure(error, 'delete payment method', METHOD_ERRORS);
  if (data.length === 0) return fail(NOT_ALLOWED);
  revalidateApp();
  return ok(undefined, 'Payment method deleted.');
}
