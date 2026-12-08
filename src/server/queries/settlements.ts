import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { throwQueryError, validWorkspaceId } from '@/server/queries/workspaces';

export type ParticipantBalance = {
  participantId: string;
  paidMinor: number;
  owedMinor: number;
  incomeReceivedMinor: number;
  incomeShareMinor: number;
  sentMinor: number;
  receivedMinor: number;
  netMinor: number;
};

export type PairwiseDebt = { fromParticipantId: string; toParticipantId: string; amountMinor: number };

export async function getWorkspaceBalances(workspaceId: string): Promise<ParticipantBalance[]> {
  validWorkspaceId(workspaceId);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('workspace_balances', { p_workspace_id: workspaceId });
  if (error) throwQueryError('balances', error);
  return data.map((b) => ({
    participantId: b.participant_id,
    paidMinor: b.paid_minor,
    owedMinor: b.owed_minor,
    incomeReceivedMinor: b.income_received_minor,
    incomeShareMinor: b.income_share_minor,
    sentMinor: b.sent_minor,
    receivedMinor: b.received_minor,
    netMinor: b.net_minor,
  }));
}

export async function getPairwiseBalances(workspaceId: string): Promise<PairwiseDebt[]> {
  validWorkspaceId(workspaceId);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('pairwise_balances', { p_workspace_id: workspaceId });
  if (error) throwQueryError('balances', error);
  return data.map((d) => ({
    fromParticipantId: d.debtor_id,
    toParticipantId: d.creditor_id,
    amountMinor: d.amount_minor,
  }));
}

/** The caller's net balance per active workspace (positive: they are owed). */
export async function getMyWorkspaceBalances(): Promise<Map<string, number>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('my_workspace_balances');
  if (error) throwQueryError('balances', error);
  return new Map(data.map((b) => [b.workspace_id, b.net_minor]));
}

export const SETTLEMENT_PAGE_SIZE = 25;

export type Settlement = {
  id: string;
  fromParticipantId: string;
  toParticipantId: string;
  amountMinor: number;
  settledOn: string;
  paymentMethodId: string | null;
  notes: string | null;
  recordedBy: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};

export type SettlementList = { items: Settlement[]; totalCount: number };

/**
 * Settlement history, newest first. `voided` lists voided settlements instead – RLS only returns
 * those to their recorder and to admins.
 */
export async function listSettlements(
  workspaceId: string,
  { voided = false, page = 1 }: { voided?: boolean; page?: number } = {},
): Promise<SettlementList> {
  validWorkspaceId(workspaceId);
  const supabase = await createClient();
  const from = (page - 1) * SETTLEMENT_PAGE_SIZE;
  let query = supabase
    .from('settlements')
    .select(
      'id, from_participant_id, to_participant_id, amount_minor, settled_on, payment_method_id, notes, recorded_by, created_at, updated_at, deleted_at',
      { count: 'exact' },
    )
    .eq('workspace_id', workspaceId);
  query = voided ? query.not('deleted_at', 'is', null) : query.is('deleted_at', null);
  const { data, error, count } = await query
    .order('settled_on', { ascending: false })
    .order('created_at', { ascending: false })
    .order('id')
    .range(from, from + SETTLEMENT_PAGE_SIZE - 1);
  if (error) throwQueryError('settlements', error);
  return {
    totalCount: count ?? data.length,
    items: data.map((s) => ({
      id: s.id,
      fromParticipantId: s.from_participant_id,
      toParticipantId: s.to_participant_id,
      amountMinor: s.amount_minor,
      settledOn: s.settled_on,
      paymentMethodId: s.payment_method_id,
      notes: s.notes,
      recordedBy: s.recorded_by,
      createdAt: s.created_at,
      updatedAt: s.updated_at,
      deletedAt: s.deleted_at,
    })),
  };
}
