'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { fail, ok, validationFailure, type ActionResult } from '@/lib/action-result';
import { MAX_RECEIPTS_PER_EXPENSE } from '@/lib/images';
import { expenseFormSchema, receiptSchema } from '@/lib/validation/expenses';
import { dbFailure } from '@/server/db-error';
import { INVALID_REQUEST, parseIds, revalidateApp } from '@/server/action-utils';

const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d{1,6})?([+-]\d{2}(:?\d{2})?|Z)$/;
const RECEIPT_FILE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|pdf)$/;

const expenseHref = (workspaceId: string, expenseId: string) => `/w/${workspaceId}/expenses/${expenseId}`;

/**
 * On success this redirects to the new expense, so the page arrives in the same round trip.
 * With `receiptsPending` it returns the id instead; `attachReceiptsAction` finishes the flow.
 */
export async function createExpenseAction(
  workspaceId: unknown,
  input: unknown,
  receiptsPending: unknown = false,
): Promise<ActionResult<{ id: string }>> {
  const ids = parseIds({ workspaceId });
  if (!ids || typeof receiptsPending !== 'boolean') return fail(INVALID_REQUEST);
  const parsed = expenseFormSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('create_expense', {
    p_workspace_id: ids.workspaceId,
    p_expense: parsed.data,
  });
  if (error) return dbFailure(error, 'create_expense');
  if (receiptsPending) return ok({ id: data });
  revalidateApp();
  redirect(expenseHref(ids.workspaceId, data));
}

/**
 * `expectedUpdatedAt` is the `updated_at` the editor loaded; the database rejects the save when the
 * expense changed since (someone else edited it). Redirects to the expense on success.
 */
export async function updateExpenseAction(
  workspaceId: unknown,
  expenseId: unknown,
  input: unknown,
  expectedUpdatedAt: unknown,
): Promise<ActionResult> {
  const ids = parseIds({ workspaceId, expenseId });
  if (!ids) return fail(INVALID_REQUEST);
  if (
    expectedUpdatedAt !== null &&
    (typeof expectedUpdatedAt !== 'string' || !ISO_TIMESTAMP.test(expectedUpdatedAt))
  ) {
    return fail(INVALID_REQUEST);
  }
  const parsed = expenseFormSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  const supabase = await createClient();
  const { error } = await supabase.rpc('update_expense', {
    p_expense_id: ids.expenseId,
    p_expense: parsed.data,
    p_expected_updated_at: expectedUpdatedAt ?? undefined,
  });
  if (error) return dbFailure(error, 'update_expense');
  revalidateApp();
  redirect(expenseHref(ids.workspaceId, ids.expenseId));
}

/** Redirects to the expense list on success. */
export async function deleteExpenseAction(workspaceId: unknown, expenseId: unknown): Promise<ActionResult> {
  const ids = parseIds({ workspaceId, expenseId });
  if (!ids) return fail(INVALID_REQUEST);
  const supabase = await createClient();
  const { error } = await supabase.rpc('delete_expense', { p_expense_id: ids.expenseId });
  if (error) return dbFailure(error, 'delete_expense');
  revalidateApp();
  redirect(`/w/${ids.workspaceId}/expenses`);
}

export async function restoreExpenseAction(expenseId: unknown): Promise<ActionResult> {
  const ids = parseIds({ expenseId });
  if (!ids) return fail(INVALID_REQUEST);
  const supabase = await createClient();
  const { error } = await supabase.rpc('restore_expense', { p_expense_id: ids.expenseId });
  if (error) return dbFailure(error, 'restore_expense');
  revalidateApp();
  return ok(undefined, 'Expense restored.');
}

const receiptsSchema = z.array(receiptSchema).max(MAX_RECEIPTS_PER_EXPENSE);

/**
 * Records receipts the browser already uploaded to `receipts/{workspaceId}/{expenseId}/{uuid}.{ext}`
 * (the storage policy only lets people who can edit the expense upload there). RLS on `receipts`
 * checks the same permission again; the database limits an expense to 10 receipts.
 * `openExpense` finishes the create flow: on success it redirects to the expense, even when there is
 * nothing to attach.
 */
export async function attachReceiptsAction(
  workspaceId: unknown,
  expenseId: unknown,
  input: unknown,
  openExpense: unknown = false,
): Promise<ActionResult> {
  const ids = parseIds({ workspaceId, expenseId });
  if (!ids || typeof openExpense !== 'boolean') return fail(INVALID_REQUEST);
  const parsed = receiptsSchema.safeParse(input);
  if (!parsed.success) return fail(INVALID_REQUEST);
  const prefix = `${ids.workspaceId}/${ids.expenseId}/`;
  const receipts = parsed.data;
  if (receipts.some((r) => !r.path.startsWith(prefix) || !RECEIPT_FILE.test(r.path.slice(prefix.length))))
    return fail(INVALID_REQUEST);

  const result = await insertReceipts(ids.workspaceId, ids.expenseId, prefix, receipts);
  revalidateApp();
  if (openExpense && result.ok) redirect(expenseHref(ids.workspaceId, ids.expenseId));
  return result;
}

async function insertReceipts(
  workspaceId: string,
  expenseId: string,
  prefix: string,
  receipts: z.output<typeof receiptsSchema>,
): Promise<ActionResult> {
  if (receipts.length === 0) return ok(undefined);
  const supabase = await createClient();
  const { data: objects, error: listError } = await supabase.storage
    .from('receipts')
    .list(prefix.slice(0, -1), { limit: 100 });
  if (listError) return dbFailure({ message: listError.message }, 'list receipt objects');
  const stored = new Set(objects.map((o) => `${prefix}${o.name}`));
  if (receipts.some((r) => !stored.has(r.path))) return fail('An upload did not finish. Try again.');

  const { error } = await supabase.from('receipts').insert(
    receipts.map((r) => ({
      workspace_id: workspaceId,
      expense_id: expenseId,
      storage_path: r.path,
      file_name: r.fileName,
      mime_type: r.mimeType,
      size_bytes: r.sizeBytes,
    })),
  );
  if (error) return dbFailure(error, 'attach receipts');
  return ok(undefined, receipts.length === 1 ? 'Receipt attached.' : `${receipts.length} receipts attached.`);
}

export async function deleteReceiptAction(receiptId: unknown): Promise<ActionResult> {
  const ids = parseIds({ receiptId });
  if (!ids) return fail(INVALID_REQUEST);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('receipts')
    .delete()
    .eq('id', ids.receiptId)
    .select('storage_path');
  if (error) return dbFailure(error, 'delete receipt');
  const removed = data[0];
  if (!removed) return fail('You do not have permission to remove this receipt.');
  const { error: storageError } = await supabase.storage.from('receipts').remove([removed.storage_path]);
  if (storageError)
    console.error('[storage] could not remove receipt object', removed.storage_path, storageError.message);
  revalidateApp();
  return ok(undefined, 'Receipt removed.');
}
