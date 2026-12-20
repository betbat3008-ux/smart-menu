import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { AccessibleCafeDto, StaffUser } from '../lib/types';
import { getTextDir, STAFF_AUTH_I18N, type LangCode } from '../shared/i18n';

interface StaffLoginModalProps {
  open: boolean;
  lang?: LangCode;
  onClose: () => void;
  contextHint?: string | null;
  onAuthenticated: (payload: {
    accessToken: string;
    refreshToken: string;
    user: StaffUser;
    accessibleCafes?: AccessibleCafeDto[];
  }) => void;
}

export const StaffLoginModal: React.FC<StaffLoginModalProps> = ({
  open,
  lang = 'en',
  onClose,
  contextHint = null,
  onAuthenticated,
}) => {
  const t = STAFF_AUTH_I18N[lang] ?? STAFF_AUTH_I18N.en;
  const textDir = getTextDir(lang);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pendingToken, setPendingToken] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setPendingToken(null);
    setTotpCode('');
    setEmail('');
    setPassword('');
  }, [open]);

  if (!open) return null;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.login(email.trim(), password);
      if (res.requiresTwoFactor && res.pendingToken) {
        setPendingToken(res.pendingToken);
      } else if (res.accessToken && res.refreshToken && res.user) {
        onAuthenticated({
          accessToken: res.accessToken,
          refreshToken: res.refreshToken,
          user: res.user,
          accessibleCafes: res.accessibleCafes,
        });
        onClose();
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ACCOUNT_DISABLED') {
        setError(t.accountDisabledNotice);
      } else {
        setError(err instanceof ApiError ? err.message : t.signInFailed);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingToken) return;
    setError(null);
    setLoading(true);
    try {
      const res = await api.verifyTwoFactor(pendingToken, totpCode);
      onAuthenticated({
        accessToken: res.accessToken,
        refreshToken: res.refreshToken,
        user: res.user,
        accessibleCafes: res.accessibleCafes,
      });
      setPendingToken(null);
      setTotpCode('');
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
      aria-labelledby="staff-signin-title"
      data-testid="staff-login-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
    >
      <div className="w-full max-w-md rounded-xl border border-[#E6E3DC] bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="staff-signin-title" className="text-xl font-bold text-[#18181B]">
              {pendingToken ? t.twoFactorTitle : t.loginTitle}
            </h2>
            <p className="mt-1 text-sm text-[#57534E]">
              {pendingToken ? t.twoFactorSubtitle : contextHint || t.loginSubtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.closeSignInLabel}
            className="rounded-lg p-1.5 text-[#57534E] hover:bg-[#F3F1EC] hover:text-[#18181B]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            data-testid="staff-login-error"
            className="mt-4 rounded-lg border border-[#DC2626]/25 bg-[#DC2626]/5 px-3.5 py-2.5 text-sm text-[#B91C1C]"
          >
            {error}
          </div>
        )}

        {!pendingToken ? (
          <form onSubmit={handleLogin} className="mt-5 space-y-4">
            <div>
              <label htmlFor="staff-email" className="block text-xs font-semibold text-[#18181B]">
                {t.emailLabel}
              </label>
              <input
                id="staff-email"
                data-testid="staff-login-email"
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t.emailPlaceholder}
                className="mt-1.5 w-full rounded-lg border border-[#D6D3CB] bg-white px-3.5 py-2.5 text-sm text-[#18181B] focus:border-[#14532D] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="staff-password" className="block text-xs font-semibold text-[#18181B]">
                {t.passwordLabel}
              </label>
              <input
                ref={passwordInputRef}
                id="staff-password"
                data-testid="staff-login-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t.passwordPlaceholder}
                className="mt-1.5 w-full rounded-lg border border-[#D6D3CB] bg-white px-3.5 py-2.5 text-sm text-[#18181B] focus:border-[#14532D] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              data-testid="staff-login-submit"
              disabled={loading}
              className="w-full rounded-lg bg-[#14532D] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0F3F22] disabled:opacity-60"
            >
              {loading ? t.signingInBtn : t.signInSubmit}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyTotp} className="mt-5 space-y-4">
            <div>
              <label htmlFor="totp-code" className="block text-xs font-semibold text-[#18181B]">
                {t.twoFactorCodeLabel}
              </label>
              <input
                id="totp-code"
                type="text"
                inputMode="numeric"
                pattern="\d{6}"
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                placeholder="123456"
                className="mt-1.5 w-full rounded-lg border border-[#D6D3CB] px-3.5 py-2.5 font-mono text-base tracking-widest text-[#18181B] focus:border-[#14532D] focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setPendingToken(null);
                  setTotpCode('');
                  setError(null);
                }}
                className="flex-1 rounded-lg border border-[#D6D3CB] px-4 py-2.5 text-sm font-medium text-[#18181B] hover:bg-[#F3F1EC]"
              >
                {t.backBtn}
              </button>
              <button
                type="submit"
                disabled={loading}
                className="flex-1 rounded-lg bg-[#14532D] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0F3F22] disabled:opacity-60"
              >
                {loading ? t.verifyingBtn : t.verifyCodeBtn}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
