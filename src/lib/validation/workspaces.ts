import { z } from 'zod';
import { emailSchema } from '@/lib/validation/auth';
import { CATEGORY_ICONS, PAYMENT_METHOD_ICONS } from '@/lib/icons';

export const uuidSchema = z.uuid('Invalid id');

// Optional fields accept '' / null / undefined and normalise to null, so parsed output re-validates unchanged.
const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} must be at most ${max} characters`)
    .nullish()
    .transform((v) => (v ? v : null));

// One grapheme-ish emoji (or empty). Max length matches the DB check.
const emojiSchema = z
  .string()
  .trim()
  .max(16, 'Choose a single emoji')
  .refine((v) => v === '' || /\p{Extended_Pictographic}/u.test(v), 'Choose an emoji')
  .nullish()
  .transform((v) => (v ? v : null));

export const workspaceSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(80, 'Name must be at most 80 characters'),
  description: optionalText(500, 'Description'),
  defaultCurrency: z
    .string()
    .trim()
    .regex(/^[A-Z]{3}$/, 'Choose a currency'),
  iconEmoji: emojiSchema,
});
export type WorkspaceInput = z.input<typeof workspaceSchema>;

export const JOIN_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{4}$/;

export function normalizeJoinCode(value: string): string {
  return value
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4);
}

export const joinCodeSchema = z
  .string()
  .transform(normalizeJoinCode)
  .pipe(z.string().regex(JOIN_CODE_PATTERN, 'Codes are 4 characters (letters and digits 2–9)'));

export const joinSettingsSchema = z.object({
  enabled: z.boolean(),
  requiresApproval: z.boolean(),
});

export const permissionsSchema = z.object({
  members_can_add_guests: z.boolean(),
  members_can_edit_any_expense: z.boolean(),
  members_can_delete_own_expense: z.boolean(),
  members_can_record_settlements: z.boolean(),
  members_can_manage_budgets: z.boolean(),
  members_can_view_reports: z.boolean(),
  members_can_manage_categories: z.boolean(),
  admins_can_manage_members: z.boolean(),
});
export type PermissionsInput = z.infer<typeof permissionsSchema>;

export const inviteSchema = z.object({
  email: emailSchema,
  role: z.enum(['member', 'admin']),
});
export type InviteInput = z.input<typeof inviteSchema>;

export const memberRoleSchema = z.enum(['member', 'admin']);

const phoneSchema = z
  .string()
  .trim()
  .refine((v) => v === '' || /^\+?[0-9][0-9 ()-]{5,19}$/.test(v), 'Enter a valid phone number')
  .nullish()
  .transform((v) => (v ? v : null));

export const guestSchema = z.object({
  displayName: z.string().trim().min(1, 'Enter a name').max(80, 'Name must be at most 80 characters'),
  email: z
    .union([z.literal(''), emailSchema])
    .nullish()
    .transform((v) => (v ? v : null)),
  phone: phoneSchema,
});
export type GuestInput = z.input<typeof guestSchema>;

export const categorySchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(50, 'Name must be at most 50 characters'),
  icon: z.enum(CATEGORY_ICONS, 'Choose an icon'),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Choose a colour'),
});
export type CategoryInput = z.input<typeof categorySchema>;

export const paymentMethodSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(40, 'Name must be at most 40 characters'),
  icon: z.enum(PAYMENT_METHOD_ICONS, 'Choose an icon'),
});
export type PaymentMethodInput = z.input<typeof paymentMethodSchema>;
