'use server';

import { redirect } from 'next/navigation';
import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { getSiteOrigin } from '@/lib/auth/origin';
import { safeRedirectPath } from '@/lib/auth/routes';
import { env } from '@/lib/env';
import { fail, ok, validationFailure, type ActionResult } from '@/lib/action-result';
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  emailSchema,
} from '@/lib/validation/auth';

const GENERIC_AUTH_ERROR = 'Something went wrong. Please try again.';

function unexpectedAuthError(
  context: string,
  error: { code?: string; status?: number; message: string },
): ActionResult {
  console.error(`[auth] ${context} failed`, {
    code: error.code,
    status: error.status,
    message: error.message,
  });
  if (isAuthRetryableFetchError(error)) {
    return fail('Could not reach the sign-in service. Check your connection and try again.');
  }
  return fail(GENERIC_AUTH_ERROR);
}

export async function signInAction(input: unknown, next?: string): Promise<ActionResult> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    if (error.code === 'email_not_confirmed') {
      return fail('Please verify your email address first. Check your inbox for the confirmation link.');
    }
    if (error.code === 'invalid_credentials') return fail('Incorrect email or password.');
    if (error.status === 429) return fail('Too many attempts. Please wait a moment and try again.');
    return unexpectedAuthError('sign-in', error);
  }
  redirect(safeRedirectPath(next));
}

export async function signUpAction(input: unknown): Promise<ActionResult> {
  const parsed = registerSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  const { email, password, fullName } = parsed.data;
  const supabase = await createClient();
  const origin = await getSiteOrigin();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { full_name: fullName },
      emailRedirectTo: `${origin}/auth/callback?next=/dashboard`,
    },
  });

  if (error) {
    if (error.code === 'weak_password') return fail(error.message);
    if (error.code === 'user_already_exists') return fail('An account with this email already exists.');
    if (error.code === 'email_address_invalid') {
      return fail('This email address cannot be used. Please use a real, deliverable address.');
    }
    if (error.code === 'email_address_not_authorized') {
      return unexpectedAuthError(
        'sign-up (configure custom SMTP in Supabase to email non-team addresses)',
        error,
      );
    }
    if (error.code === 'signup_disabled' || error.code === 'email_provider_disabled') {
      return fail('New sign-ups are currently disabled.');
    }
    if (error.status === 429) return fail('Too many sign-up attempts. Please try again later.');
    return unexpectedAuthError('sign-up', error);
  }

  // With "Confirm email" enabled no session is returned until the address is verified.
  if (data.session) redirect('/dashboard');
  redirect(`/verify-email?email=${encodeURIComponent(email)}`);
}

export async function resendVerificationAction(emailInput: unknown): Promise<ActionResult> {
  const parsed = emailSchema.safeParse(emailInput);
  if (!parsed.success) return fail('Enter a valid email address.');

  const supabase = await createClient();
  const origin = await getSiteOrigin();
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email: parsed.data,
    options: { emailRedirectTo: `${origin}/auth/callback?next=/dashboard` },
  });
  if (error?.status === 429) return fail('Please wait before requesting another email.');
  if (error) return unexpectedAuthError('resend verification', error);
  return ok(undefined, 'Verification email sent.');
}

export async function requestPasswordResetAction(input: unknown): Promise<ActionResult> {
  const parsed = forgotPasswordSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  const supabase = await createClient();
  const origin = await getSiteOrigin();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${origin}/auth/callback?next=/reset-password`,
  });
  if (error?.status === 429) return fail('Please wait before requesting another reset email.');
  if (error) unexpectedAuthError('password reset request', error);
  // Same response whether or not the account exists (prevents account enumeration).
  return ok(undefined, 'If an account exists for that email, a reset link is on its way.');
}

export async function updatePasswordAction(input: unknown): Promise<ActionResult> {
  const parsed = resetPasswordSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return fail('Your reset link has expired. Please request a new one.');

  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    if (error.code === 'same_password') return fail('Choose a password different from your current one.');
    if (error.code === 'weak_password') return fail(error.message);
    return unexpectedAuthError('password update', error);
  }
  return ok(undefined, 'Password updated.');
}

export async function signInWithGoogleAction(next?: string): Promise<ActionResult> {
  if (!env.googleAuthEnabled) return fail('Google sign-in is not enabled.');

  const supabase = await createClient();
  const origin = await getSiteOrigin();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: `${origin}/auth/callback?next=${encodeURIComponent(safeRedirectPath(next))}` },
  });
  if (error || !data.url) return fail('Could not start Google sign-in.');
  redirect(data.url);
}
