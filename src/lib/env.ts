import { z } from 'zod';

const publicEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url({ message: 'NEXT_PUBLIC_SUPABASE_URL must be a valid URL' }),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(20, 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is missing'),
  NEXT_PUBLIC_SITE_URL: z.url().optional(),
  NEXT_PUBLIC_GOOGLE_AUTH_ENABLED: z.enum(['true', 'false']).optional(),
});

// NEXT_PUBLIC_* must be referenced literally so Next.js can inline them into client bundles.
const parsed = publicEnvSchema.safeParse({
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL || undefined,
  NEXT_PUBLIC_GOOGLE_AUTH_ENABLED: process.env.NEXT_PUBLIC_GOOGLE_AUTH_ENABLED || undefined,
});

if (!parsed.success) {
  throw new Error(
    `Invalid environment configuration (see .env.example):\n${parsed.error.issues.map((i) => `- ${i.message}`).join('\n')}`,
  );
}

export const env = {
  supabaseUrl: parsed.data.NEXT_PUBLIC_SUPABASE_URL,
  supabasePublishableKey: parsed.data.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  siteUrl: parsed.data.NEXT_PUBLIC_SITE_URL,
  googleAuthEnabled: parsed.data.NEXT_PUBLIC_GOOGLE_AUTH_ENABLED === 'true',
} as const;
