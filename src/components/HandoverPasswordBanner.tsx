import React, { useState } from 'react';
import { Check, Copy, KeyRound, X } from 'lucide-react';
import type { HandoverCredentials } from '../lib/types';
import { getTextDir, ONBOARDING_I18N, type LangCode } from '../shared/i18n';

interface HandoverPasswordBannerProps {
  lang?: LangCode;
  credentials: HandoverCredentials;
  onDismiss: () => void;
}

export const HandoverPasswordBanner: React.FC<HandoverPasswordBannerProps> = ({
  lang = 'en',
  credentials,
  onDismiss,
}) => {
  const t = ONBOARDING_I18N[lang] ?? ONBOARDING_I18N.en;
  const dir = getTextDir(lang);
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(credentials.temporaryPassword);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback: password stays selectable in the box
    }
  };

  return (
    <div
      role="status"
      dir={dir}
      lang={lang}
      data-testid="handover-password-banner"
      className="rounded-xl border-2 border-[#B45309]/40 bg-[#FFFBEB] p-4 sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#B45309]/15 text-[#92400E]">
            <KeyRound className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-[#78350F]">{t.handoverTitle}</h3>
            <p className="mt-1 text-xs leading-relaxed text-[#92400E]">{t.handoverWarning}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t.dismissBtn}
          data-testid="handover-dismiss-btn"
          className="rounded-lg p-1.5 text-[#92400E] hover:bg-[#B45309]/10 hover:text-[#78350F]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 rounded-lg border border-[#F59E0B]/30 bg-white p-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <p className="text-[11px] font-semibold text-[#78716C]">{t.handoverCafeLabel}</p>
          <p className="mt-0.5 truncate text-xs font-bold text-[#18181B]">{credentials.cafeName}</p>
        </div>
        {credentials.adminName && (
          <div>
            <p className="text-[11px] font-semibold text-[#78716C]">{t.handoverAdminLabel}</p>
            <p className="mt-0.5 truncate text-xs font-semibold text-[#18181B]">
              {credentials.adminName}
            </p>
          </div>
        )}
        <div>
          <p className="text-[11px] font-semibold text-[#78716C]">{t.handoverEmailLabel}</p>
          <p dir="ltr" className="mt-0.5 truncate font-mono text-xs text-[#18181B]">
            {credentials.adminEmail}
          </p>
        </div>
        <div>
          <p className="text-[11px] font-semibold text-[#78716C]">{t.handoverPasswordLabel}</p>
          <div className="mt-0.5 flex items-center gap-2">
            <code
              dir="ltr"
              data-testid="handover-temp-password"
              className="select-all rounded border border-[#E6E3DC] bg-[#F8F7F4] px-2 py-0.5 font-mono text-xs font-bold text-[#14532D]"
            >
              {credentials.temporaryPassword}
            </code>
            <button
              type="button"
              onClick={handleCopy}
              data-testid="handover-copy-btn"
              className="inline-flex items-center gap-1 rounded-md border border-[#D6D3CB] bg-white px-2 py-1 text-[11px] font-semibold text-[#18181B] hover:bg-[#EFECE6]"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-[#15803D]" />
                  {t.copiedPasswordBtn}
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  {t.copyPasswordBtn}
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
