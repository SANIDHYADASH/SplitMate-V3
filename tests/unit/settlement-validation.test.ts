import { describe, expect, it } from 'vitest';
import { settlementFormSchema } from '@/lib/validation/settlements';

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
