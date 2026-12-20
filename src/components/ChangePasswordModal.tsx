import React, { useEffect, useState } from 'react';
import { KeyRound, X } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { AccessibleCafeDto, StaffUser } from '../lib/types';
import { getTextDir, STAFF_AUTH_I18N, type LangCode } from '../shared/i18n';

interface ChangePasswordModalProps {
  open: boolean;
  lang?: LangCode;
  staffToken: string | null;
  onClose: () => void;
  onPasswordChanged: (payload: {
    accessToken: string;
    refreshToken: string;
    user: StaffUser;
    accessibleCafes: AccessibleCafeDto[];
  }) => void;
}

export const ChangePasswordModal: React.FC<ChangePasswordModalProps> = ({
  open,
  lang = 'en',
  staffToken,
  onClose,
  onPasswordChanged,
}) => {
  const t = STAFF_AUTH_I18N[lang] ?? STAFF_AUTH_I18N.en;
  const textDir = getTextDir(lang);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setError(null);
  }, [open]);

  if (!open || !staffToken) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError(t.passwordMinLengthHint);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(t.passwordMismatchError);
      return;
    }
    setLoading(true);
    try {
      const res = await api.changeOwnPassword(staffToken, currentPassword, newPassword);
      onPasswordChanged(res);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.signInFailed);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      dir={textDir}
      lang={lang}
      role="dialog"
      aria-modal="true"
      aria-labelledby="change-password-title"
      data-testid="change-password-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
    >
      <div className="w-full max-w-md rounded-xl border border-[#E6E3DC] bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#14532D]/10 text-[#14532D]">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h2 id="change-password-title" className="text-lg font-bold text-[#18181B]">
                {t.changePasswordTitle}
              </h2>
              <p className="mt-1 text-xs text-[#57534E]">{t.changePasswordSubtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.cancelBtn}
            className="rounded-lg p-1.5 text-[#57534E] hover:bg-[#F3F1EC] hover:text-[#18181B]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-[#DC2626]/25 bg-[#DC2626]/5 px-3.5 py-2.5 text-sm text-[#B91C1C]"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="own-current-pw" className="block text-xs font-semibold text-[#18181B]">
              {t.currentPasswordLabel}
            </label>
            <input
              id="own-current-pw"
              data-testid="change-pw-current"
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#D6D3CB] bg-white px-3.5 py-2.5 text-sm text-[#18181B] focus:border-[#14532D] focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="own-new-pw" className="block text-xs font-semibold text-[#18181B]">
              {t.newPasswordLabel}
            </label>
            <input
              id="own-new-pw"
              data-testid="change-pw-new"
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#D6D3CB] bg-white px-3.5 py-2.5 text-sm text-[#18181B] focus:border-[#14532D] focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="own-confirm-pw" className="block text-xs font-semibold text-[#18181B]">
              {t.confirmPasswordLabel}
            </label>
            <input
              id="own-confirm-pw"
              data-testid="change-pw-confirm"
              type="password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#D6D3CB] bg-white px-3.5 py-2.5 text-sm text-[#18181B] focus:border-[#14532D] focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#D6D3CB] px-4 py-2 text-xs font-semibold text-[#18181B] hover:bg-[#EFECE6]"
            >
              {t.cancelBtn}
            </button>
            <button
              type="submit"
              data-testid="change-pw-submit"
              disabled={loading}
              className="rounded-lg bg-[#14532D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F3F22] disabled:opacity-60"
            >
              {loading ? t.updatingPasswordBtn : t.updatePasswordBtn}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
