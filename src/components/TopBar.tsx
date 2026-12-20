import React, { useState } from 'react';
import { Menu, X } from 'lucide-react';
import type { AccessibleCafeDto, StaffUser } from '../lib/types';
import {
  getTextDir,
  GUEST_I18N,
  ONBOARDING_I18N,
  STAFF_SHARED_I18N,
  SUPPORTED_LANGUAGES,
  type LangCode,
} from '../shared/i18n';
import {
  canAccessStaffSubView,
  getDefaultStaffSubView,
  type AppSpace,
  type StaffSubView,
} from '../shared/spaceRouting';

export type AppView = 'hub' | 'customer' | 'kitchen' | 'floor' | 'admin';

interface TopBarProps {
  space: AppSpace;
  staffView: StaffSubView;
  onEnterPortal: () => void;
  onEnterClientSpace: () => void;
  onEnterStaffSpace: (subView: StaffSubView) => void;
  onEnterSplitSpace?: () => void;
  onResetTableSession: () => void;
  onStartDemoSession: () => void;
  staffUser: StaffUser | null;
  accessibleCafes?: AccessibleCafeDto[];
  switchingCafe?: boolean;
  onSwitchStaffCafe?: (restaurantId: string) => void;
  selectedGuestCafeName?: string | null;
  hasTableSession: boolean;
  guestLang?: LangCode;
  staffLang?: LangCode;
  onChangeStaffLang?: (lang: LangCode) => void;
  onOpenSignIn: () => void;
  onSignOut: () => void;
  lockedForPasswordChange?: boolean;
}

interface NavItem {
  id: string;
  label: string;
  active: boolean;
  onClick: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  space,
  staffView,
  onEnterPortal,
  onEnterClientSpace,
  onEnterStaffSpace,
  onEnterSplitSpace,
  onResetTableSession,
  onStartDemoSession,
  staffUser,
  accessibleCafes = [],
  switchingCafe = false,
  onSwitchStaffCafe,
  selectedGuestCafeName = null,
  hasTableSession,
  guestLang = 'en',
  staffLang = 'en',
  onChangeStaffLang,
  onOpenSignIn,
  onSignOut,
  lockedForPasswordChange = false,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const gt = GUEST_I18N[guestLang] ?? GUEST_I18N.en;
  const st = STAFF_SHARED_I18N[staffLang] ?? STAFF_SHARED_I18N.en;
  const ot = ONBOARDING_I18N[staffLang] ?? ONBOARDING_I18N.en;
  const headerDir =
    space === 'client'
      ? getTextDir(guestLang)
      : space === 'staff' || space === 'split' || lockedForPasswordChange
        ? getTextDir(staffLang)
        : 'ltr';

  const splitNavLabel =
    space === 'client'
      ? guestLang === 'fr'
        ? 'Table + Staff'
        : guestLang === 'ar'
          ? 'طاولة + طاقم'
          : 'Table + Staff'
      : staffLang === 'fr'
        ? 'Table + Staff'
        : staffLang === 'ar'
          ? 'طاولة + طاقم'
          : 'Table + Staff';

  const defaultStaffView: StaffSubView = staffUser ? getDefaultStaffSubView(staffUser.role) : 'admin';

  const staffSubNav: NavItem[] = [
    ...(!staffUser || canAccessStaffSubView(staffUser.role, 'kitchen')
      ? [
          {
            id: 'kitchen',
            label: st.navBaristaBar,
            active: staffView === 'kitchen',
            onClick: () => onEnterStaffSpace('kitchen'),
          },
        ]
      : []),
    ...(!staffUser || canAccessStaffSubView(staffUser.role, 'floor')
      ? [
          {
            id: 'floor',
            label: st.navFloor,
            active: staffView === 'floor',
            onClick: () => onEnterStaffSpace('floor'),
          },
        ]
      : []),
    ...(!staffUser || canAccessStaffSubView(staffUser.role, 'admin')
      ? [
          {
            id: 'admin',
            label: st.navAdmin,
            active: staffView === 'admin',
            onClick: () => onEnterStaffSpace('admin'),
          },
        ]
      : []),
    ...(onEnterSplitSpace
      ? [
          {
            id: 'split',
            label: splitNavLabel,
            active: false,
            onClick: onEnterSplitSpace,
          },
        ]
      : []),
    {
      id: 'portal',
      label: st.navAllSpaces,
      active: false,
      onClick: onEnterPortal,
    },
  ];

  const navItems: NavItem[] =
    space === 'client'
      ? [
          {
            id: 'client-menu',
            label: hasTableSession ? gt.guestMenuNav : gt.tableCheckInNav,
            active: true,
            onClick: onEnterClientSpace,
          },
          ...(onEnterSplitSpace
            ? [
                {
                  id: 'split',
                  label: splitNavLabel,
                  active: false,
                  onClick: onEnterSplitSpace,
                },
              ]
            : []),
          {
            id: 'portal',
            label: gt.allSpacesNav,
            active: false,
            onClick: onEnterPortal,
          },
        ]
      : space === 'split'
        ? [
            {
              id: 'split',
              label: splitNavLabel,
              active: true,
              onClick: () => onEnterSplitSpace?.(),
            },
            {
              id: 'client',
              label: gt.guestMenuNav,
              active: false,
              onClick: onEnterClientSpace,
            },
            {
              id: 'staff',
              label: st.navAdmin,
              active: false,
              onClick: () => onEnterStaffSpace(defaultStaffView),
            },
            {
              id: 'portal',
              label: st.navAllSpaces,
              active: false,
              onClick: onEnterPortal,
            },
          ]
        : space === 'staff'
          ? staffSubNav
          : [
              {
                id: 'portal',
                label: 'Portal',
                active: true,
                onClick: onEnterPortal,
              },
              {
                id: 'client',
                label: 'Client Space',
                active: false,
                onClick: onEnterClientSpace,
              },
              {
                id: 'staff',
                label: 'Staff Space',
                active: false,
                onClick: () => onEnterStaffSpace(defaultStaffView),
              },
              ...(onEnterSplitSpace
                ? [
                    {
                      id: 'split',
                      label: 'Table + Staff',
                      active: false,
                      onClick: onEnterSplitSpace,
                    },
                  ]
                : []),
            ];

  const handleItemClick = (fn: () => void) => {
    fn();
    setMobileMenuOpen(false);
  };

  return (
    <header
      dir={headerDir}
      className="sticky top-0 z-30 border-b border-[#E6E3DC] bg-[#F8F7F4]/95 backdrop-blur-sm print:hidden"
    >
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3.5 sm:gap-8 sm:px-6">
        <button
          type="button"
          onClick={() => {
            if (lockedForPasswordChange) return;
            handleItemClick(
              space === 'client'
                ? onEnterClientSpace
                : space === 'staff'
                  ? () => onEnterStaffSpace(staffView)
                  : onEnterPortal
            );
          }}
          className="font-display text-lg font-bold tracking-tight text-[#18181B] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14532D]"
        >
          Smart Menu
        </button>

        {!lockedForPasswordChange && (
          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-6 md:flex"
          >
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleItemClick(item.onClick)}
                className={`border-b-2 py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14532D] ${
                  item.active
                    ? 'border-[#14532D] text-[#18181B]'
                    : 'border-transparent text-[#57534E] hover:text-[#18181B]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
        )}

        <div className="flex items-center gap-2 shrink-0">
          {!lockedForPasswordChange &&
            space === 'staff' &&
            staffUser &&
            onSwitchStaffCafe &&
            accessibleCafes.length > 0 &&
            (accessibleCafes.length > 1 || staffUser.role === 'SUPER_ADMIN') && (
              <select
                aria-label={ot.tenantSwitcherLabel}
                data-testid="topbar-staff-tenant-switcher"
                value={staffUser.restaurantId || ''}
                disabled={switchingCafe}
                onChange={(e) => {
                  if (e.target.value) onSwitchStaffCafe(e.target.value);
                }}
                className="max-w-[180px] rounded-lg border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#18181B] focus:border-[#14532D] focus:outline-none disabled:opacity-60"
              >
                {accessibleCafes.map((cafe) => (
                  <option key={cafe.id} value={cafe.id}>
                    {cafe.name}
                    {!cafe.isActive ? ` (${ot.statusDisabled})` : ''}
                  </option>
                ))}
              </select>
            )}

          {(space === 'staff' || space === 'split' || lockedForPasswordChange) && onChangeStaffLang && (
            <div
              role="group"
              aria-label="Staff language switcher"
              className="inline-flex rounded-lg border border-[#D6D3CB] bg-white p-0.5"
            >
              {SUPPORTED_LANGUAGES.map((code) => (
                <button
                  key={code}
                  type="button"
                  data-testid={`staff-lang-${code}`}
                  onClick={() => onChangeStaffLang(code)}
                  className={`rounded-md px-2 py-1 text-[11px] font-bold uppercase transition-colors ${
                    staffLang === code
                      ? 'bg-[#14532D] text-white'
                      : 'text-[#57534E] hover:text-[#18181B]'
                  }`}
                >
                  {code}
                </button>
              ))}
            </div>
          )}

          {!lockedForPasswordChange && (
            <button
              type="button"
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#D6D3CB] bg-white text-[#18181B] hover:bg-[#EFECE6] md:hidden"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          )}

          {space === 'client' ? (
            hasTableSession ? (
              <button
                type="button"
                onClick={onResetTableSession}
                className="rounded-lg border border-[#D6D3CB] bg-white px-4 py-2 text-xs font-semibold text-[#18181B] transition-colors hover:bg-[#EFECE6] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14532D]"
              >
                {gt.switchTableBtn}
              </button>
            ) : (
              <button
                type="button"
                onClick={onStartDemoSession}
                className="max-w-[200px] truncate rounded-lg bg-[#14532D] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0F3F22] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14532D]"
              >
                {selectedGuestCafeName
                  ? gt.openSelectedCafeMenu(selectedGuestCafeName)
                  : gt.demoTable4Btn}
              </button>
            )
          ) : staffUser ? (
            <button
              type="button"
              onClick={onSignOut}
              className="rounded-lg border border-[#D6D3CB] bg-white px-4 py-2 text-xs font-semibold text-[#18181B] transition-colors hover:bg-[#EFECE6] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14532D]"
            >
              {space === 'staff' || space === 'split' || lockedForPasswordChange ? st.signOut : 'Sign Out'}
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenSignIn}
              className="rounded-lg bg-[#14532D] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0F3F22] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14532D]"
            >
              {space === 'staff' || space === 'split' ? st.signIn : 'Staff Sign In'}
            </button>
          )}
        </div>
      </div>

      {mobileMenuOpen && !lockedForPasswordChange && (
        <nav
          aria-label="Mobile navigation"
          className="border-t border-[#E6E3DC] bg-white px-4 py-3 md:hidden"
        >
          <div className="flex flex-wrap gap-2">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleItemClick(item.onClick)}
                className={`rounded-lg px-3 py-2 text-xs font-semibold whitespace-nowrap ${
                  item.active
                    ? 'bg-[#14532D] text-white'
                    : 'bg-[#F3F1EC] text-[#18181B] hover:bg-[#E6E3DC]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </nav>
      )}
    </header>
  );
};
