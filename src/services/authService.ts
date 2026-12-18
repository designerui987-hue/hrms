import type { User } from '@supabase/supabase-js';
import { getSupabaseClient } from '../lib/supabase';
import { validatePasswordStrength } from './provisioningPolicy';

export interface AuthUserSummary {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  emailVerified: boolean;
}

export interface PasswordResetResult {
  ok: boolean;
  message: string;
}

export const PASSWORD_RESET_NEUTRAL_MESSAGE =
  'If an active VetanOS account exists for that company email address, a password reset link has been sent.';

export function mapSupabaseUser(user: User | null): AuthUserSummary | null {
  if (!user) return null;
  const meta = user.user_metadata as Record<string, unknown> | undefined;
  const displayName =
    typeof meta?.display_name === 'string'
      ? meta.display_name
      : typeof meta?.full_name === 'string'
        ? meta.full_name
        : null;
  const photoURL = typeof meta?.avatar_url === 'string' ? meta.avatar_url : null;
  return {
    uid: user.id,
    email: user.email ?? null,
    displayName,
    photoURL,
    emailVerified: Boolean(user.email_confirmed_at),
  };
}

/**
 * Formats Supabase Auth error messages/codes into safe, non-enumerating user messages.
 * Never reveals whether an email address is registered on credential failures.
 */
export function formatAuthError(error: unknown): string {
  const rawCode =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  const rawMsg =
    error && typeof error === 'object' && 'message' in error
      ? String((error as { message?: unknown }).message).toLowerCase()
      : '';

  if (
    rawCode === 'invalid_credentials' ||
    rawCode === 'auth/invalid-credential' ||
    rawMsg.includes('invalid login credentials') ||
    rawMsg.includes('invalid email or password')
  ) {
    return 'Invalid company email or password. Please verify your credentials and try again.';
  }
  if (rawCode === 'user_banned' || rawMsg.includes('banned') || rawMsg.includes('disabled')) {
    return 'This VetanOS account has been disabled. Please contact your HR administrator.';
  }
  if (rawCode === 'over_request_rate_limit' || rawMsg.includes('rate limit')) {
    return 'Too many attempts detected. Please wait a few minutes before trying again or reset your password.';
  }
  if (rawMsg.includes('fetch') || rawMsg.includes('network')) {
    return 'Network error while contacting Supabase Authentication. Please check your connection and try again.';
  }
  if (rawCode === 'weak_password' || rawMsg.includes('password')) {
    return 'Please choose a stronger password (at least 12 characters including letters and numbers).';
  }
  return 'Unable to complete authentication request. Please check your connection and try again.';
}

export async function signInWithEmail(
  email: string,
  password: string
): Promise<AuthUserSummary> {
  const cleanEmail = email.trim();
  if (!cleanEmail || !password) {
    throw { code: 'invalid_credentials' };
  }
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: cleanEmail,
    password,
  });
  if (error) {
    throw error;
  }
  const mapped = mapSupabaseUser(data.user);
  if (!mapped) {
    throw new Error('Authentication completed without a valid user identity.');
  }
  return mapped;
}

export async function signOutUser(): Promise<void> {
  const supabase = getSupabaseClient();
  const { error } = await supabase.auth.signOut();
  if (error) {
    throw error;
  }
}

export async function executePasswordReset(
  email: string,
  sendResetFn: (targetEmail: string) => Promise<void>
): Promise<PasswordResetResult> {
  const cleanEmail = email.trim();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return {
      ok: false,
      message: 'Please enter a valid company email address.',
    };
  }

  try {
    await sendResetFn(cleanEmail);
    return {
      ok: true,
      message: PASSWORD_RESET_NEUTRAL_MESSAGE,
    };
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code)
        : '';

    if (code === 'over_request_rate_limit') {
      return {
        ok: false,
        message: formatAuthError(error),
      };
    }

    return {
      ok: true,
      message: PASSWORD_RESET_NEUTRAL_MESSAGE,
    };
  }
}

export async function requestPasswordReset(email: string): Promise<PasswordResetResult> {
  const supabase = getSupabaseClient();
  return executePasswordReset(email, async (cleanEmail) => {
    const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail);
    if (error) throw error;
  });
}

export async function sendVerificationEmailToCurrentUser(): Promise<void> {
  const supabase = getSupabaseClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user?.email) {
    throw new Error('You must be signed in to request a verification email.');
  }
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email: data.user.email,
  });
  if (error) throw error;
}

export async function reloadCurrentAuthUser(): Promise<AuthUserSummary | null> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.auth.getUser();
  if (error) {
    throw error;
  }
  return mapSupabaseUser(data.user);
}

/**
 * Changes the signed-in user's password after verifying current credentials.
 */
export async function changeCurrentUserPassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const supabase = getSupabaseClient();
  const { data: userData } = await supabase.auth.getUser();
  const currentUser = userData.user;
  if (!currentUser || !currentUser.email) {
    throw new Error('No active email/password session found. Please sign in again.');
  }
  if (!currentPassword) {
    throw new Error('Please enter your current password.');
  }
  const strengthError = validatePasswordStrength(newPassword);
  if (strengthError) {
    throw new Error(strengthError);
  }
  if (currentPassword === newPassword) {
    throw new Error('Your new password must be different from your current password.');
  }

  const { error: reauthError } = await supabase.auth.signInWithPassword({
    email: currentUser.email,
    password: currentPassword,
  });
  if (reauthError) {
    throw new Error('Current password is incorrect.');
  }

  const { error: updateError } = await supabase.auth.updateUser({
    password: newPassword,
  });
  if (updateError) {
    throw updateError;
  }
}

/**
 * Sets a password on an authenticated invitation-activation or password-recovery
 * session without requiring an existing password.
 */
export async function setInitialOrRecoveredPassword(newPassword: string): Promise<void> {
  const supabase = getSupabaseClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user || !userData.user.email || !userData.user.email_confirmed_at) {
    throw new Error('A verified authentication session is required before setting a password.');
  }
  const strengthError = validatePasswordStrength(newPassword);
  if (strengthError) {
    throw new Error(strengthError);
  }
  const { error: updateError } = await supabase.auth.updateUser({
    password: newPassword,
  });
  if (updateError) {
    throw updateError;
  }
}

export interface StartupErrorClassification {
  kind: 'missing_env' | 'production_guard' | 'session_init';
  message: string;
}

export function classifyStartupError(error: unknown): StartupErrorClassification {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  if (/Startup guard blocked local dev execution against production/i.test(raw)) {
    return {
      kind: 'production_guard',
      message:
        'Local development is blocked from connecting to the production Supabase project by the safety guard. Configure a gitignored .env.local for your staging project and reload.',
    };
  }
  if (/Missing Supabase configuration|VITE_SUPABASE_URL|VITE_SUPABASE_PUBLISHABLE_KEY/i.test(raw)) {
    return {
      kind: 'missing_env',
      message:
        'Missing Supabase environment configuration. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local and reload.',
    };
  }
  return {
    kind: 'session_init',
    message:
      'Unable to initialize Supabase Authentication or restore the current session. Verify your environment configuration and network connection, then reload.',
  };
}

export function subscribeToAuthChanges(
  onUserChange: (user: AuthUserSummary | null) => void,
  onStartupError?: (error: unknown) => void
): () => void {
  const supabase = getSupabaseClient();

  void supabase.auth
    .getSession()
    .then(({ data, error }) => {
      if (error) {
        onStartupError?.(error);
        return;
      }
      onUserChange(mapSupabaseUser(data.session?.user ?? null));
    })
    .catch((err) => {
      onStartupError?.(err);
    });

  const { data } = supabase.auth.onAuthStateChange((_event, session) => {
    onUserChange(mapSupabaseUser(session?.user ?? null));
  });

  return () => {
    data.subscription.unsubscribe();
  };
}
