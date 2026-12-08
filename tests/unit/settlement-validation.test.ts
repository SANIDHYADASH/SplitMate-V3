import { describe, expect, it } from 'vitest';
import { settlementBatchFormSchema, settlementFormSchema } from '@/lib/validation/settlements';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

const valid = {
  fromParticipantId: A,
  toParticipantId: B,
  amount: '1,250.5',
  settledOn: '2026-12-05',
  paymentMethodId: '',
  notes: '  cash ',
};

describe('settlementFormSchema', () => {
  it('produces the RPC payload with integer minor units', () => {
    expect(settlementFormSchema.parse(valid)).toEqual({
      from_participant_id: A,
      to_participant_id: B,
      amount_minor: 125050,
      settled_on: '2026-12-05',
      payment_method_id: null,
      notes: 'cash',
    });
  });

  it.each([
    [{ fromParticipantId: '' }, 'fromParticipantId'],
    [{ toParticipantId: A }, 'toParticipantId'],
    [{ amount: '0' }, 'amount'],
    [{ amount: '12.345' }, 'amount'],
    [{ amount: '-5' }, 'amount'],
    [{ amount: '1e3' }, 'amount'],
    [{ settledOn: '2026-02-30' }, 'settledOn'],
    [{ settledOn: '1999-12-31' }, 'settledOn'],
    [{ notes: 'x'.repeat(501) }, 'notes'],
  ])('rejects %o', (override, path) => {
    const result = settlementFormSchema.safeParse({ ...valid, ...override });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.path[0])).toContain(path);
  });
});

describe('settlementBatchFormSchema', () => {
  const C = '33333333-3333-4333-8333-333333333333';
  const batch = {
    fromParticipantIds: [A, C],
    toParticipantIds: [B],
    amount: '2000',
    settledOn: '2026-12-05',
    paymentMethodId: '',
    notes: '',
  };

  it('produces one payload per payer for several payers → one receiver', () => {
    const result = settlementBatchFormSchema.parse(batch);
    expect(result.map((s) => [s.from_participant_id, s.to_participant_id, s.amount_minor])).toEqual([
      [A, B, 200000],
      [C, B, 200000],
    ]);
    expect(result[0]).toMatchObject({ settled_on: '2026-12-05', payment_method_id: null, notes: null });
  });

  it('produces one payload per receiver for one payer → several receivers', () => {
    const result = settlementBatchFormSchema.parse({
      ...batch,
      fromParticipantIds: [B],
      toParticipantIds: [A, C],
    });
    expect(result.map((s) => [s.from_participant_id, s.to_participant_id])).toEqual([
      [B, A],
      [B, C],
    ]);
  });

  it.each([
    [{ fromParticipantIds: [] }, 'fromParticipantIds'],
    [{ toParticipantIds: [] }, 'toParticipantIds'],
    [{ fromParticipantIds: [A, A] }, 'fromParticipantIds'],
    [{ fromParticipantIds: [A], toParticipantIds: [B, B] }, 'toParticipantIds'],
    [{ toParticipantIds: [B, '44444444-4444-4444-8444-444444444444'] }, 'toParticipantIds'],
    [{ toParticipantIds: [A] }, 'toParticipantIds'],
    [{ fromParticipantIds: ['not-a-uuid'] }, 'fromParticipantIds'],
    [{ fromParticipantIds: Array.from({ length: 51 }, () => A) }, 'fromParticipantIds'],
    [{ amount: '0' }, 'amount'],
    [{ settledOn: '2101-01-01' }, 'settledOn'],
  ])('rejects %o', (override, path) => {
    const result = settlementBatchFormSchema.safeParse({ ...batch, ...override });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.path[0])).toContain(path);
  });
});
