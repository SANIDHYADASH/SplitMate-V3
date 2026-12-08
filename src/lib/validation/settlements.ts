import { z } from 'zod';
import { parseMinor } from '@/lib/domain/money';
import { isValidIsoDate } from '@/lib/validation/expenses';
import { uuidSchema } from '@/lib/validation/workspaces';

export type SettlementPayload = {
  from_participant_id: string;
  to_participant_id: string;
  amount_minor: number;
  settled_on: string;
  payment_method_id: string | null;
  notes: string | null;
};

/** Fields shared by single and batch settlements. */
const detailsShape = {
  amount: z.string().max(24, 'Enter a valid amount'),
  settledOn: z.string(),
  paymentMethodId: uuidSchema.or(z.literal('')),
  notes: z
    .string()
    .trim()
    .max(500, 'Notes must be at most 500 characters')
    .nullish()
    .transform((v) => (v ? v : null)),
};

function checkDetails(v: { amount: string; settledOn: string }, ctx: z.RefinementCtx) {
  const amount = parseMinor(v.amount);
  if (amount === null || amount < 1) {
    ctx.addIssue({
      code: 'custom',
      path: ['amount'],
      message: 'Enter an amount greater than zero (up to 2 decimals)',
    });
  }
  if (!isValidIsoDate(v.settledOn)) {
    ctx.addIssue({ code: 'custom', path: ['settledOn'], message: 'Choose a valid date' });
  } else if (v.settledOn < '2000-01-01' || v.settledOn > '2100-12-31') {
    ctx.addIssue({ code: 'custom', path: ['settledOn'], message: 'Choose a date between 2000 and 2100' });
  }
}

/** Settle-up form (inputs as typed). The `record_settlement` / `update_settlement` RPCs re-validate. */
export const settlementFormSchema = z
  .object({
    fromParticipantId: uuidSchema.or(z.literal('')),
    toParticipantId: uuidSchema.or(z.literal('')),
    ...detailsShape,
  })
  .superRefine((v, ctx) => {
    if (!v.fromParticipantId) {
      ctx.addIssue({ code: 'custom', path: ['fromParticipantId'], message: 'Choose who paid' });
    }
    if (!v.toParticipantId) {
      ctx.addIssue({ code: 'custom', path: ['toParticipantId'], message: 'Choose who received the money' });
    } else if (v.toParticipantId === v.fromParticipantId) {
      ctx.addIssue({
        code: 'custom',
        path: ['toParticipantId'],
        message: 'The payer and the receiver must be different people',
      });
    }
    checkDetails(v, ctx);
  })
  .transform((v): SettlementPayload => ({
    from_participant_id: v.fromParticipantId,
    to_participant_id: v.toParticipantId,
    amount_minor: parseMinor(v.amount) ?? 0,
    settled_on: v.settledOn,
    payment_method_id: v.paymentMethodId || null,
    notes: v.notes,
  }));
export type SettlementFormValues = z.input<typeof settlementFormSchema>;

/** Mirrors the `record_settlements` RPC limit. */
export const MAX_BATCH_SETTLEMENTS = 50;

/**
 * Several payers → one receiver, or one payer → several receivers, each for the same amount.
 * Produces one `record_settlements` payload per pair.
 */
export const settlementBatchFormSchema = z
  .object({
    fromParticipantIds: z
      .array(uuidSchema)
      .max(MAX_BATCH_SETTLEMENTS, `Choose at most ${MAX_BATCH_SETTLEMENTS} people`),
    toParticipantIds: z
      .array(uuidSchema)
      .max(MAX_BATCH_SETTLEMENTS, `Choose at most ${MAX_BATCH_SETTLEMENTS} people`),
    ...detailsShape,
  })
  .superRefine((v, ctx) => {
    const from = v.fromParticipantIds;
    const to = v.toParticipantIds;
    if (from.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['fromParticipantIds'], message: 'Choose who paid' });
    } else if (new Set(from).size !== from.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['fromParticipantIds'],
        message: 'Each person can be chosen only once',
      });
    }
    if (to.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['toParticipantIds'], message: 'Choose who received the money' });
    } else if (new Set(to).size !== to.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['toParticipantIds'],
        message: 'Each person can be chosen only once',
      });
    } else if (from.length > 1 && to.length > 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['toParticipantIds'],
        message: 'Choose one payer or one receiver when recording several payments',
      });
    } else if (to.some((id) => from.includes(id))) {
      ctx.addIssue({
        code: 'custom',
        path: ['toParticipantIds'],
        message: 'The payer and the receiver must be different people',
      });
    }
    checkDetails(v, ctx);
  })
  .transform((v): SettlementPayload[] =>
    v.fromParticipantIds.flatMap((from) =>
      v.toParticipantIds.map((to) => ({
        from_participant_id: from,
        to_participant_id: to,
        amount_minor: parseMinor(v.amount) ?? 0,
        settled_on: v.settledOn,
        payment_method_id: v.paymentMethodId || null,
        notes: v.notes,
      })),
    ),
  );
export type SettlementBatchFormValues = z.input<typeof settlementBatchFormSchema>;
