import React, { useState } from 'react';
import { Columns2, ExternalLink, Maximize2 } from 'lucide-react';
import type { RestaurantDto, StaffUser, TableSessionInfo } from '../lib/types';
import { getTextDir, type LangCode } from '../shared/i18n';
import { canAccessStaffSubView, type StaffSubView } from '../shared/spaceRouting';

interface SplitWorkspaceViewProps {
  staffLang: LangCode;
  staffUser: StaffUser | null;
  staffView: StaffSubView;
  onChangeStaffView: (next: StaffSubView) => void;
  tableSession: TableSessionInfo | null;
  tableRestaurant: RestaurantDto | null;
  clientPane: React.ReactNode;
  staffPane: React.ReactNode;
}

type DesktopLayout = 'balanced' | 'menu-wide' | 'staff-wide';

const SPLIT_COPY: Record<
  LangCode,
  {
    tablePaneTitle: string;
    staffPaneTitle: string;
    noTableSelected: string;
    notSignedIn: string;
    openOwnTab: string;
    layoutBalanced: string;
    layoutMenu: string;
    layoutStaff: string;
    tabKitchen: string;
    tabFloor: string;
    tabAdmin: string;
  }
> = {
  en: {
    tablePaneTitle: 'Table Menu',
    staffPaneTitle: 'Staff Platform',
    noTableSelected: 'Pick a café & table',
    notSignedIn: 'Sign in required',
    openOwnTab: 'Own tab',
    layoutBalanced: '50 / 50',
    layoutMenu: 'Menu wide',
    layoutStaff: 'Staff wide',
    tabKitchen: 'Barista',
    tabFloor: 'Counter',
    tabAdmin: 'Admin',
  },
  fr: {
    tablePaneTitle: 'Menu Table',
    staffPaneTitle: 'Espace Staff',
    noTableSelected: 'Choisir café & table',
    notSignedIn: 'Connexion requise',
    openOwnTab: 'Onglet séparé',
    layoutBalanced: '50 / 50',
    layoutMenu: 'Menu large',
    layoutStaff: 'Staff large',
    tabKitchen: 'Barista',
    tabFloor: 'Comptoir',
    tabAdmin: 'Admin',
  },
  ar: {
    tablePaneTitle: 'قائمة الطاولة',
    staffPaneTitle: 'منصة الطاقم',
    noTableSelected: 'اختر مقهى وطاولة',
    notSignedIn: 'يلزم تسجيل الدخول',
    openOwnTab: 'تبويب مستقل',
    layoutBalanced: '50 / 50',
    layoutMenu: 'توسيع القائمة',
    layoutStaff: 'توسيع الطاقم',
    tabKitchen: 'باريستا',
    tabFloor: 'كاونتر',
    tabAdmin: 'الإدارة',
  },
};

export const SplitWorkspaceView: React.FC<SplitWorkspaceViewProps> = ({
  staffLang,
  staffUser,
  staffView,
  onChangeStaffView,
  tableSession,
  tableRestaurant,
  clientPane,
  staffPane,
}) => {
  const c = SPLIT_COPY[staffLang] ?? SPLIT_COPY.en;
  const dir = getTextDir(staffLang);

  const [desktopLayout, setDesktopLayout] = useState<DesktopLayout>('balanced');
  const [mobilePane, setMobilePane] = useState<'client' | 'staff'>('client');

  const gridTemplateClass =
    desktopLayout === 'menu-wide'
      ? 'lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]'
      : desktopLayout === 'staff-wide'
        ? 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1.65fr)]'
        : 'lg:grid-cols-2';

  const staffSubTabs: Array<{ id: StaffSubView; label: string }> = [
    ...(!staffUser || canAccessStaffSubView(staffUser.role, 'kitchen')
      ? [{ id: 'kitchen' as const, label: c.tabKitchen }]
      : []),
    ...(!staffUser || canAccessStaffSubView(staffUser.role, 'floor')
      ? [{ id: 'floor' as const, label: c.tabFloor }]
      : []),
    ...(!staffUser || canAccessStaffSubView(staffUser.role, 'admin')
      ? [{ id: 'admin' as const, label: c.tabAdmin }]
      : []),
  ];

  const clientBadge = tableSession
    ? `${tableRestaurant?.name ? `${tableRestaurant.name} · ` : ''}${tableSession.tableLabel}`
    : c.noTableSelected;

  const staffBadge = staffUser
    ? `${staffUser.restaurantName ? `${staffUser.restaurantName} · ` : ''}${staffUser.name}`
    : c.notSignedIn;

  return (
    <div dir={dir} data-testid="split-workspace-view" className="bg-[#EFECE6]/55">
      {/* Compact split workspace control bar */}
      <div className="border-b border-[#E6E3DC] bg-white px-3 py-2 sm:px-5">
        <div className="mx-auto flex max-w-[1920px] flex-wrap items-center justify-between gap-2">
          {/* Mobile pane switcher (keeps both panes mounted) */}
          <div className="inline-flex rounded-lg border border-[#D6D3CB] bg-[#F8F7F4] p-0.5 lg:hidden">
            <button
              type="button"
              data-testid="split-mobile-client-tab"
              onClick={() => setMobilePane('client')}
              className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                mobilePane === 'client'
                  ? 'bg-[#14532D] text-white'
                  : 'text-[#57534E] hover:text-[#18181B]'
              }`}
            >
              {c.tablePaneTitle}
            </button>
            <button
              type="button"
              data-testid="split-mobile-staff-tab"
              onClick={() => setMobilePane('staff')}
              className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                mobilePane === 'staff'
                  ? 'bg-[#18181B] text-white'
                  : 'text-[#57534E] hover:text-[#18181B]'
              }`}
            >
              {c.staffPaneTitle}
            </button>
          </div>

          {/* Desktop ratio toggle */}
          <div className="hidden items-center gap-1 rounded-lg border border-[#D6D3CB] bg-[#F8F7F4] p-0.5 lg:inline-flex">
            <button
              type="button"
              data-testid="split-layout-menu"
              onClick={() => setDesktopLayout('menu-wide')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                desktopLayout === 'menu-wide'
                  ? 'bg-[#14532D] text-white'
                  : 'text-[#57534E] hover:text-[#18181B]'
              }`}
            >
              <Maximize2 className="h-3 w-3" />
              {c.layoutMenu}
            </button>
            <button
              type="button"
              data-testid="split-layout-balanced"
              onClick={() => setDesktopLayout('balanced')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                desktopLayout === 'balanced'
                  ? 'bg-[#18181B] text-white'
                  : 'text-[#57534E] hover:text-[#18181B]'
              }`}
            >
              <Columns2 className="h-3 w-3" />
              {c.layoutBalanced}
            </button>
            <button
              type="button"
              data-testid="split-layout-staff"
              onClick={() => setDesktopLayout('staff-wide')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                desktopLayout === 'staff-wide'
                  ? 'bg-[#B45309] text-white'
                  : 'text-[#57534E] hover:text-[#18181B]'
              }`}
            >
              <Maximize2 className="h-3 w-3" />
              {c.layoutStaff}
            </button>
          </div>

          {/* Right quick staff view selector */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-[#D6D3CB] bg-[#F8F7F4] p-0.5">
              {staffSubTabs.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`split-staff-subview-${item.id}`}
                  onClick={() => {
                    onChangeStaffView(item.id);
                    setMobilePane('staff');
                  }}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    staffView === item.id
                      ? 'bg-[#18181B] text-white'
                      : 'text-[#57534E] hover:text-[#18181B]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Dual live panes — both stay mounted so neither loses state */}
      <div
        className={`mx-auto grid max-w-[1920px] grid-cols-1 gap-3 p-2 sm:p-3 ${gridTemplateClass}`}
      >
        {/* Left Pane: Guest Table Menu */}
        <section
          aria-label={c.tablePaneTitle}
          data-testid="split-pane-client"
          className={`flex min-w-0 flex-col overflow-hidden rounded-xl border border-[#D6D3CB] bg-[#F8F7F4] lg:h-[calc(100vh-126px)] ${
            mobilePane === 'client' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#E6E3DC] bg-white px-3.5 py-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="h-2 w-2 shrink-0 rounded-full bg-[#14532D]" />
              <span className="text-xs font-bold text-[#18181B] whitespace-nowrap">
                {c.tablePaneTitle}
              </span>
              <span className="truncate text-[11px] font-medium text-[#57534E]">
                {clientBadge}
              </span>
            </div>
            <a
              href="/client"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#D6D3CB] bg-[#F8F7F4] px-2 py-1 text-[11px] font-semibold text-[#18181B] hover:bg-[#EFECE6]"
            >
              <ExternalLink className="h-3 w-3" />
              {c.openOwnTab}
            </a>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">{clientPane}</div>
        </section>

        {/* Right Pane: Staff Operations Platform */}
        <section
          aria-label={c.staffPaneTitle}
          data-testid="split-pane-staff"
          className={`flex min-w-0 flex-col overflow-hidden rounded-xl border border-[#D6D3CB] bg-[#F8F7F4] lg:h-[calc(100vh-126px)] ${
            mobilePane === 'staff' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#E6E3DC] bg-white px-3.5 py-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="h-2 w-2 shrink-0 rounded-full bg-[#B45309]" />
              <span className="text-xs font-bold text-[#18181B] whitespace-nowrap">
                {c.staffPaneTitle}
              </span>
              <span className="truncate text-[11px] font-medium text-[#57534E]">
                {staffBadge}
              </span>
            </div>
            <a
              href={`/staff/${staffView}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#D6D3CB] bg-[#F8F7F4] px-2 py-1 text-[11px] font-semibold text-[#18181B] hover:bg-[#EFECE6]"
            >
              <ExternalLink className="h-3 w-3" />
              {c.openOwnTab}
            </a>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">{staffPane}</div>
        </section>
      </div>
    </div>
  );
};
