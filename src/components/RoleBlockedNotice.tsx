import React from 'react';
import { ShieldAlert } from 'lucide-react';
import type { StaffUser } from '../lib/types';
import { getTextDir, STAFF_AUTH_I18N, type LangCode } from '../shared/i18n';
import { getDefaultStaffSubView, type StaffSubView } from '../shared/spaceRouting';

interface RoleBlockedNoticeProps {
  lang?: LangCode;
  staffUser: StaffUser;
  blockedScreen: StaffSubView;
  onGoToAllowedScreen: (target: StaffSubView) => void;
}

export const RoleBlockedNotice: React.FC<RoleBlockedNoticeProps> = ({
  lang = 'en',
  staffUser,
  blockedScreen,
  onGoToAllowedScreen,
}) => {
  const t = STAFF_AUTH_I18N[lang] ?? STAFF_AUTH_I18N.en;
  const textDir = getTextDir(lang);

  const roleLabel =
    t.roleLabels[staffUser.role as keyof typeof t.roleLabels] ?? staffUser.role;

  const blockedScreenLabel =
    blockedScreen === 'admin'
      ? t.screenAdminLabel
      : blockedScreen === 'kitchen'
        ? t.screenKitchenLabel
        : t.screenFloorLabel;

  const allowedTarget = getDefaultStaffSubView(staffUser.role);
  const allowedScreenLabel =
    allowedTarget === 'admin'
      ? t.screenAdminLabel
      : allowedTarget === 'kitchen'
        ? t.screenKitchenLabel
        : t.screenFloorLabel;

  return (
    <main dir={textDir} lang={lang} className="mx-auto max-w-xl px-4 py-16 text-center">
      <div
        role="alert"
        data-testid="role-blocked-notice"
        className="rounded-xl border border-[#DC2626]/25 bg-white p-8 shadow-sm"
      >
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#DC2626]/10 text-[#B91C1C]">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h1 className="mt-4 text-xl font-bold text-[#18181B]">{t.roleBlockedHeading}</h1>
        <p className="mt-2 text-sm leading-relaxed text-[#57534E]">
          {t.roleBlockedBody(staffUser.name, roleLabel, blockedScreenLabel)}
        </p>
        <button
          type="button"
          data-testid="role-blocked-back-btn"
          onClick={() => onGoToAllowedScreen(allowedTarget)}
          className="mt-6 rounded-lg bg-[#14532D] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0F3F22]"
        >
          {t.goToAllowedScreenBtn(allowedScreenLabel)}
        </button>
      </div>
    </main>
  );
};
