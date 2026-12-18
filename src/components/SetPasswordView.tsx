import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { MIN_PASSWORD_LENGTH, validatePasswordStrength } from '../services/provisioningPolicy';

interface SetPasswordViewProps {
  mode: 'activation' | 'recovery';
  email: string | null;
  onSubmitPassword: (password: string) => Promise<void>;
  onCancelToLogin: () => void;
}

export function SetPasswordView({
  mode,
  email,
  onSubmitPassword,
  onCancelToLogin,
}: SetPasswordViewProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const policyErr = validatePasswordStrength(password);
    if (policyErr) {
      setError(policyErr);
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match. Please re-enter both fields.');
      return;
    }

    setSubmitting(true);
    try {
      await onSubmitPassword(password);
      setPassword('');
      setConfirmPassword('');
      setDone(true);
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : 'Unable to update your password. Please request a new link or contact your HR administrator.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-[460px] mx-auto bg-white border border-[#e6e7ea] p-6 sm:p-8 space-y-5">
      <div>
        <div className="text-[11px] uppercase tracking-[0.06em] text-[#2b8bf2] font-medium">
          {mode === 'activation' ? 'Account Activation' : 'Password Recovery'}
        </div>
        <h2 className="text-[20px] font-normal text-[#14161c] m-0 mt-1">
          {mode === 'activation'
            ? 'Set Your VetanOS Password'
            : 'Choose a New Workspace Password'}
        </h2>
        <p className="text-[13px] text-[#7b7f8a] m-0 mt-1.5 leading-relaxed">
          {email
            ? `Verified identity: ${email}. `
            : ''}
          Use a strong passphrase of at least {MIN_PASSWORD_LENGTH} characters containing letters and
          numbers.
        </p>
      </div>

      {done && (
        <div className="border border-[#bbf7d0] bg-[#f0fdf4] p-4 space-y-2 text-[13px] text-[#166534]">
          <div className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Password Saved</span>
          </div>
          <p className="m-0">
            Your credentials have been updated and your VetanOS workspace profile is ready.
          </p>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="border border-[#f5c2c7] bg-[#fff5f5] p-3.5 flex items-start gap-2 text-[13px] text-[#991b1b]"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {!done ? (
        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="block space-y-1.5">
            <span className="text-[12.5px] font-medium text-[#14161c]">New Password</span>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={MIN_PASSWORD_LENGTH}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={`Minimum ${MIN_PASSWORD_LENGTH} characters`}
                className="w-full h-[40px] pl-3 pr-10 border border-[#e6e7ea] text-[13.5px] focus:border-[#2b8bf2] focus:outline-none"
              />
              <button
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#7b7f8a] hover:text-[#14161c] cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </label>

          <label className="block space-y-1.5">
            <span className="text-[12.5px] font-medium text-[#14161c]">Confirm Password</span>
            <input
              type={showPassword ? 'text' : 'password'}
              required
              minLength={MIN_PASSWORD_LENGTH}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter your password"
              className="w-full h-[40px] px-3 border border-[#e6e7ea] text-[13.5px] focus:border-[#2b8bf2] focus:outline-none"
            />
          </label>

          <div className="flex items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={onCancelToLogin}
              className="h-[40px] px-3.5 border border-[#e6e7ea] hover:border-[#14161c] text-[13px] text-[#14161c] cursor-pointer"
            >
              Back to Sign In
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-[40px] px-4 bg-[#2b8bf2] hover:bg-[#1f78dc] disabled:opacity-60 text-white text-[13.5px] font-medium inline-flex items-center gap-2 cursor-pointer"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <KeyRound className="w-4 h-4" />
              )}
              <span>{mode === 'activation' ? 'Save Password & Activate' : 'Update Password'}</span>
            </button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          onClick={onCancelToLogin}
          className="w-full h-[40px] bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[13.5px] font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <ShieldCheck className="w-4 h-4" />
          <span>Continue to Workspace</span>
        </button>
      )}
    </div>
  );
}
