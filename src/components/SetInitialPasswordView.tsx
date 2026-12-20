import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, LogOut } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { AccessibleCafeDto, StaffUser } from '../lib/types';
import { getTextDir, STAFF_AUTH_I18N, type LangCode } from '../shared/i18n';

interface SetInitialPasswordViewProps {
  lang: LangCode;
  staffToken: string;
  staffUser: StaffUser;
  onPasswordSet: (payload: {
    accessToken: string;
    refreshToken: string;
    user: StaffUser;
    accessibleCafes: AccessibleCafeDto[];
  }) => void;
  onSignOut: () => void;
}

export const SetInitialPasswordView: React.FC<SetInitialPasswordViewProps> = ({
  lang,
  staffToken,
  staffUser,
  onPasswordSet,
  onSignOut,
}) => {
  const t = STAFF_AUTH_I18N[lang] ?? STAFF_AUTH_I18N.en;
  const dir = getTextDir(lang);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cafeDisplayName = staffUser.restaurantName || 'Smart Menu';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      setError(t.passwordMinLengthHint);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(t.passwordMismatchError);
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const res = await api.setInitialPassword(staffToken, newPassword);
      setNewPassword('');
      setConfirmPassword('');
      onPasswordSet(res);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'PASSWORD_UNCHANGED') {
          setError(t.passwordUnchangedError);
        } else {
          setError(err.message);
        }
      } else {
        setError('Unable to save your new password.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main
      dir={dir}
      lang={lang}
      data-testid="set-initial-password-view"
      className="flex min-h-[calc(100vh-64px)] items-center justify-center bg-[#F8F7F4] px-4 py-12"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#E6E3DC] bg-white p-6 shadow-sm sm:p-8">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#14532D]/10 text-[#14532D]">
            <KeyRound className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold text-[#18181B]">
              {t.setInitialPasswordTitle}
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-[#57534E]">
              {t.setInitialPasswordSubtitle(cafeDisplayName)}
            </p>
          </div>
        </div>

        <div className="mt-5 rounded-xl border border-[#E6E3DC] bg-[#F8F7F4] px-4 py-3">
          <p className="text-xs font-bold text-[#18181B]">{staffUser.name}</p>
          <p dir="ltr" className="mt-0.5 font-mono text-xs text-[#57534E]">
            {staffUser.email}
          </p>
          <p className="mt-1 text-[11px] font-semibold text-[#14532D]">{cafeDisplayName}</p>
        </div>

        {error && (
          <div
            role="alert"
            data-testid="initial-pw-error"
            className="mt-4 rounded-lg border border-[#DC2626]/25 bg-[#DC2626]/5 px-3.5 py-2.5 text-xs font-medium text-[#B91C1C]"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="initial-pw-new"
              className="block text-xs font-semibold text-[#18181B]"
            >
              {t.newPasswordLabel}
            </label>
            <div className="relative mt-1.5">
              <input
                id="initial-pw-new"
                data-testid="initial-pw-new"
                type={showNew ? 'text' : 'password'}
                autoComplete="new-password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-lg border border-[#D6D3CB] bg-white py-2.5 pe-10 ps-3.5 text-sm text-[#18181B] focus:border-[#14532D] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowNew((v) => !v)}
                aria-label={showNew ? t.hidePasswordLabel : t.showPasswordLabel}
                className="absolute inset-y-0 end-0 flex items-center px-3 text-[#78716C] hover:text-[#18181B]"
              >
                {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <p className="mt-1 text-[11px] text-[#78716C]">{t.passwordMinLengthHint}</p>
          </div>

          <div>
            <label
              htmlFor="initial-pw-confirm"
              className="block text-xs font-semibold text-[#18181B]"
            >
              {t.confirmPasswordLabel}
            </label>
            <div className="relative mt-1.5">
              <input
                id="initial-pw-confirm"
                data-testid="initial-pw-confirm"
                type={showConfirm ? 'text' : 'password'}
                autoComplete="new-password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-lg border border-[#D6D3CB] bg-white py-2.5 pe-10 ps-3.5 text-sm text-[#18181B] focus:border-[#14532D] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowConfirm((v) => !v)}
                aria-label={showConfirm ? t.hidePasswordLabel : t.showPasswordLabel}
                className="absolute inset-y-0 end-0 flex items-center px-3 text-[#78716C] hover:text-[#18181B]"
              >
                {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            data-testid="initial-pw-submit"
            className="w-full rounded-lg bg-[#14532D] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0F3F22] disabled:opacity-60"
          >
            {submitting ? t.savingPasswordBtn : t.setInitialPasswordSubmit}
          </button>
        </form>

        <div className="mt-5 border-t border-[#E6E3DC] pt-4 text-center">
          <button
            type="button"
            onClick={onSignOut}
            data-testid="initial-pw-signout"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#57534E] hover:text-[#18181B]"
          >
            <LogOut className="h-3.5 w-3.5" />
            {t.signOutBtn}
          </button>
        </div>
      </div>
    </main>
  );
};
