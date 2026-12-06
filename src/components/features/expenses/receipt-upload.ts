'use client';

import { extensionFor, prepareReceipt } from '@/lib/images';
import { createClient } from '@/lib/supabase/client';
import type { ActionResult } from '@/lib/action-result';
import { attachReceiptsAction } from '@/server/actions/expenses';

export type UploadedReceipt = { path: string; fileName: string; mimeType: string; sizeBytes: number };

async function uploadOne(workspaceId: string, expenseId: string, file: File): Promise<UploadedReceipt> {
  let prepared;
  try {
    prepared = await prepareReceipt(file);
  } catch (e) {
    throw new Error(e instanceof Error ? e.message : 'This file could not be read.');
  }
  const path = `${workspaceId}/${expenseId}/${crypto.randomUUID()}.${extensionFor(prepared.mimeType)}`;
  const { error } = await createClient()
    .storage.from('receipts')
    .upload(path, prepared.blob, { contentType: prepared.mimeType, upsert: false });
  if (error) throw new Error(`Uploading “${file.name}” failed. Check your connection and try again.`);
  return { path, fileName: prepared.fileName, mimeType: prepared.mimeType, sizeBytes: prepared.sizeBytes };
}

/**
 * Compresses (images) and uploads all files in parallel to `receipts/{workspaceId}/{expenseId}/{uuid}.{ext}`.
 * Returns the stored objects plus one message per file that failed; record them with `recordReceipts`.
 */
export async function uploadReceiptFiles(
  workspaceId: string,
  expenseId: string,
  files: File[],
): Promise<{ uploaded: UploadedReceipt[]; errors: string[] }> {
  const results = await Promise.allSettled(files.map((f) => uploadOne(workspaceId, expenseId, f)));
  const uploaded: UploadedReceipt[] = [];
  const errors: string[] = [];
  for (const r of results) {
    if (r.status === 'fulfilled') uploaded.push(r.value);
    else errors.push(r.reason instanceof Error ? r.reason.message : 'This file could not be uploaded.');
  }
  return { uploaded, errors };
}

/**
 * Records uploaded receipts in one action call. When the server rejects them the objects are removed
 * again, so no orphan files are left behind. With `openExpense` a successful call redirects (throws a
 * navigation error, which callers must let through or treat as success).
 */
export async function recordReceipts(
  workspaceId: string,
  expenseId: string,
  uploaded: UploadedReceipt[],
  openExpense = false,
): Promise<ActionResult> {
  const result = await attachReceiptsAction(workspaceId, expenseId, uploaded, openExpense);
  if (!result.ok && uploaded.length > 0)
    await createClient()
      .storage.from('receipts')
      .remove(uploaded.map((r) => r.path));
  return result;
}
