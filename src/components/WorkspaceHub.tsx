import React, { useState } from 'react';
import {
  ArrowRight,
  Coffee,
  Columns2,
  ExternalLink,
  Plus,
  QrCode,
  ShieldCheck,
  Store,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type {
  AccessibleCafeDto,
  PublicCafeDto,
  RestaurantDto,
  StaffUser,
  TableSessionInfo,
} from '../lib/types';
import {
  canAccessStaffSubView,
  extractQrToken,
  getDefaultStaffSubView,
  type StaffSubView,
} from '../shared/spaceRouting';

interface WorkspaceHubProps {
  staffUser: StaffUser | null;
  accessibleCafes?: AccessibleCafeDto[];
  switchingCafe?: boolean;
  onSwitchStaffCafe?: (restaurantId: string) => void;
  publicCafes?: PublicCafeDto[];
  selectedClientCafeId?: string;
  selectedClientTableId?: string;
  onSelectClientCafeId?: (cafeId: string) => void;
  onSelectClientTableId?: (tableId: string) => void;
  onStartCafeSession?: (cafeId: string, tableId?: string) => Promise<void>;
  onRequestCreateCafe?: () => void;
  onOpenManageCafes?: () => void;
  tableSession: TableSessionInfo | null;
  onStartTableSession: (payload: {
    sessionToken: string;
    session: TableSessionInfo;
    restaurant: RestaurantDto;
  }) => void;
  onOpenSignIn: () => void;
  onEnterClientSpace: () => void;
  onEnterStaffSpace: (subView: StaffSubView) => void;
  onEnterSplitSpace?: () => void;
}

export const WorkspaceHub: React.FC<WorkspaceHubProps> = ({
  staffUser,
  accessibleCafes = [],
  switchingCafe = false,
  onSwitchStaffCafe,
  publicCafes = [],
  selectedClientCafeId = '',
  selectedClientTableId = '',
  onSelectClientCafeId,
  onSelectClientTableId,
  onStartCafeSession,
  onRequestCreateCafe,
  onOpenManageCafes,
  tableSession,
  onStartTableSession,
  onOpenSignIn,
  onEnterClientSpace,
  onEnterStaffSpace,
  onEnterSplitSpace,
}) => {
  const [qrInput, setQrInput] = useState('');
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [loadingQr, setLoadingQr] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedCafe =
    publicCafes.find((c) => c.id === selectedClientCafeId) ?? publicCafes[0] ?? null;
  const selectedCafeTables = selectedCafe?.tables ?? [];
  const selectedTable =
    selectedCafeTables.find((tb) => tb.id === selectedClientTableId) ??
    selectedCafeTables[0] ??
    null;

  const handleLaunchSelectedCafe = async () => {
    setError(null);
    setLoadingDemo(true);
    try {
      if (selectedCafe && onStartCafeSession) {
        await onStartCafeSession(selectedCafe.id, selectedTable?.id);
      } else {
        const res = await api.openDemoShowcaseSession();
        onStartTableSession(res);
        onEnterClientSpace();
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to open table guest menu');
    } finally {
      setLoadingDemo(false);
    }
  };

  const handleExchangeToken = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = extractQrToken(qrInput);
    if (!token) return;
    setError(null);
    setLoadingQr(true);
    try {
      const res = await api.exchangeQrToken(token);
      setQrInput('');
      onStartTableSession(res);
      onEnterClientSpace();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Invalid or rotated QR token');
    } finally {
      setLoadingQr(false);
    }
  };

  const defaultStaffTarget: StaffSubView = staffUser
    ? getDefaultStaffSubView(staffUser.role)
    : 'admin';

  const isSelectedTableCurrentlyActive =
    Boolean(tableSession) &&
    Boolean(selectedCafe) &&
    tableSession?.restaurantId === selectedCafe?.id &&
    (!selectedTable || tableSession?.tableId === selectedTable.id);

  return (
    <main className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:py-12">
      <section className="grid grid-cols-1 items-stretch gap-10 lg:grid-cols-12">
        <div className="flex flex-col justify-center lg:col-span-6">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#14532D]">
            Multi-Tenant Coffee Shop Platform
          </p>
          <h1 className="mt-3 text-balance text-4xl font-bold tracking-tight text-[#18181B] sm:text-5xl">
            Two dedicated spaces for café guests and baristas.
          </h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-[#57534E]">
            Launch the Client Space for table QR ordering and live drink tracking, or open the Staff
            Space in its own window for Barista Queue, Counter Service, and Real-Time Sales Circle
            Analytics.
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            {onEnterSplitSpace && (
              <button
                type="button"
                data-testid="portal-open-split-btn"
                onClick={onEnterSplitSpace}
                className="inline-flex items-center gap-2 rounded-lg bg-[#14532D] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0F3F22] whitespace-nowrap shrink-0"
              >
                <Columns2 className="h-4 w-4" />
                Open Table + Staff Together
              </button>
            )}
            {onRequestCreateCafe && (
              <button
                type="button"
                data-testid="portal-create-cafe-btn"
                onClick={onRequestCreateCafe}
                className="inline-flex items-center gap-2 rounded-lg border border-[#D6D3CB] bg-white px-4 py-2.5 text-sm font-semibold text-[#18181B] transition-colors hover:bg-[#EFECE6] whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" />
                Create a café
              </button>
            )}
            {staffUser?.role === 'SUPER_ADMIN' && onOpenManageCafes && (
              <button
                type="button"
                data-testid="portal-manage-cafes-btn"
                onClick={onOpenManageCafes}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6D3CB] bg-white px-4 py-2.5 text-sm font-semibold text-[#18181B] transition-colors hover:bg-[#EFECE6] whitespace-nowrap shrink-0"
              >
                <Store className="h-4 w-4 text-[#14532D]" />
                Manage Cafés ({accessibleCafes.length})
              </button>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="mt-5 rounded-lg border border-[#DC2626]/25 bg-[#DC2626]/5 px-4 py-3 text-sm text-[#B91C1C]"
            >
              {error}
            </div>
          )}
        </div>

        <div className="lg:col-span-6">
          <div className="h-full min-h-[260px] max-h-[340px] overflow-hidden rounded-xl border border-[#E6E3DC] bg-[#EFECE6]">
            <img
              src="/src/assets/images/hero_coffee_bar_1796238280302.jpg"
              alt="Specialty espresso bar counter at Café Lumière with pour-over and ceramic cups"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          </div>
        </div>
      </section>

      {/* Split Portal Spaces: Client Space vs Staff Space */}
      <section
        aria-label="Dedicated application spaces"
        className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-2"
      >
        {/* Client Space Window */}
        <article
          data-testid="portal-client-card"
          className="flex flex-col justify-between rounded-xl border border-[#E6E3DC] bg-white p-6"
        >
          <div>
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#14532D]">
                  Customer Window
                </p>
                <h2 className="mt-1 text-2xl font-bold text-[#18181B]">Client Space</h2>
              </div>
              <a
                href="/client"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6D3CB] bg-[#F8F7F4] px-3 py-1.5 text-xs font-semibold text-[#18181B] transition-colors hover:bg-[#EFECE6] whitespace-nowrap shrink-0"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                New Window
              </a>
            </div>

            <p className="mt-3 text-sm leading-relaxed text-[#57534E]">
              Isolated café guest window. Choose a café below to browse its live menu in Tunisian
              Dinars (DT), manage your table tray, and track drink prep without staff controls.
            </p>

            {/* Client Tenant & Table Picker */}
            {publicCafes.length > 0 && (
              <div className="mt-4 grid grid-cols-1 gap-2.5 rounded-lg border border-[#E6E3DC] bg-[#F8F7F4] p-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="portal-client-cafe-picker"
                    className="block text-[11px] font-semibold text-[#18181B]"
                  >
                    Select Café
                  </label>
                  <select
                    id="portal-client-cafe-picker"
                    data-testid="portal-client-cafe-picker"
                    value={selectedCafe?.id || ''}
                    onChange={(e) => onSelectClientCafeId?.(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#18181B] focus:border-[#14532D] focus:outline-none"
                  >
                    {publicCafes.map((cafe) => (
                      <option key={cafe.id} value={cafe.id}>
                        {cafe.name} ({cafe.currency})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="portal-client-table-picker"
                    className="block text-[11px] font-semibold text-[#18181B]"
                  >
                    Table
                  </label>
                  <select
                    id="portal-client-table-picker"
                    data-testid="portal-client-table-picker"
                    value={selectedTable?.id || ''}
                    disabled={selectedCafeTables.length === 0}
                    onChange={(e) => onSelectClientTableId?.(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#18181B] focus:border-[#14532D] focus:outline-none disabled:opacity-60"
                  >
                    {selectedCafeTables.length === 0 ? (
                      <option value="">No active tables</option>
                    ) : (
                      selectedCafeTables.map((tb) => (
                        <option key={tb.id} value={tb.id}>
                          {tb.label} · {tb.area}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                type="button"
                data-testid="portal-open-selected-cafe-btn"
                onClick={handleLaunchSelectedCafe}
                disabled={
                  loadingDemo ||
                  (publicCafes.length > 0 && (!selectedCafe || selectedCafeTables.length === 0))
                }
                className="inline-flex items-center gap-2 rounded-lg bg-[#14532D] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0F3F22] disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <Coffee className="h-4 w-4" />
                {loadingDemo
                  ? 'Opening Guest Menu...'
                  : isSelectedTableCurrentlyActive && tableSession
                    ? `Resume ${selectedCafe?.name} (${tableSession.tableLabel})`
                    : selectedCafe
                      ? `Open ${selectedCafe.name} Guest Menu`
                      : 'Open Guest Menu'}
              </button>

              <button
                type="button"
                onClick={onEnterClientSpace}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6D3CB] bg-white px-4 py-2.5 text-sm font-semibold text-[#18181B] transition-colors hover:bg-[#EFECE6] whitespace-nowrap shrink-0"
              >
                Enter Client Space
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <form onSubmit={handleExchangeToken} className="mt-6 border-t border-[#F0EDE6] pt-5">
            <label
              htmlFor="qr-token-input"
              className="flex items-center gap-2 text-xs font-semibold text-[#18181B]"
            >
              <QrCode className="h-4 w-4 text-[#14532D]" />
              Exchange Table QR Link or Token
            </label>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <input
                id="qr-token-input"
                type="text"
                value={qrInput}
                onChange={(e) => setQrInput(e.target.value)}
                placeholder="Paste a QR URL or rotated table token..."
                className="flex-1 rounded-lg border border-[#D6D3CB] bg-[#F8F7F4] px-3.5 py-2 font-mono text-xs text-[#18181B] focus:border-[#14532D] focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                disabled={loadingQr || !qrInput.trim()}
                className="rounded-lg bg-[#18181B] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#27272A] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {loadingQr ? 'Validating...' : 'Start Session'}
              </button>
            </div>
          </form>
        </article>

        {/* Staff Space Window */}
        <article
          data-testid="portal-staff-card"
          className="flex flex-col justify-between rounded-xl border border-[#E6E3DC] bg-white p-6"
        >
          <div>
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#B45309]">
                  Operations Window
                </p>
                <h2 className="mt-1 text-2xl font-bold text-[#18181B]">Staff Space</h2>
              </div>
              <a
                href="/staff"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6D3CB] bg-[#F8F7F4] px-3 py-1.5 text-xs font-semibold text-[#18181B] transition-colors hover:bg-[#EFECE6] whitespace-nowrap shrink-0"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                New Window
              </a>
            </div>

            <p className="mt-3 text-sm leading-relaxed text-[#57534E]">
              Dedicated coffee bar and management window for Barista Queue, Counter &amp; Floor
              Service, QR provisioning, D3 Most-Sold Product Circle Graphs, product photos, and PDF
              exports.
            </p>

            {/* Staff Tenant Switcher when authenticated */}
            {staffUser && accessibleCafes.length > 0 && (
              <div className="mt-4 rounded-lg border border-[#E6E3DC] bg-[#F8F7F4] p-3">
                <label
                  htmlFor="portal-staff-cafe-switcher"
                  className="block text-[11px] font-semibold text-[#18181B]"
                >
                  Active Staff Café Workspace
                </label>
                {accessibleCafes.length > 1 || staffUser.role === 'SUPER_ADMIN' ? (
                  <select
                    id="portal-staff-cafe-switcher"
                    data-testid="portal-staff-tenant-switcher"
                    value={staffUser.restaurantId || ''}
                    disabled={switchingCafe}
                    onChange={(e) => {
                      if (e.target.value && onSwitchStaffCafe) {
                        onSwitchStaffCafe(e.target.value);
                      }
                    }}
                    className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#18181B] focus:border-[#14532D] focus:outline-none disabled:opacity-60"
                  >
                    {accessibleCafes.map((cafe) => (
                      <option key={cafe.id} value={cafe.id}>
                        {cafe.name} ({cafe.currency}) {!cafe.isActive ? '· Disabled' : ''}
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="mt-1 text-xs font-semibold text-[#14532D]">
                    {accessibleCafes[0].name} ({accessibleCafes[0].currency})
                  </p>
                )}
              </div>
            )}

            <div className="mt-5 flex flex-wrap items-center gap-3">
              {staffUser ? (
                <button
                  type="button"
                  onClick={() => onEnterStaffSpace(defaultStaffTarget)}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#18181B] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#27272A] whitespace-nowrap shrink-0"
                >
                  Open {staffUser.restaurantName || 'Staff'} Workspace
                  <ArrowRight className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenSignIn}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#18181B] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#27272A] whitespace-nowrap shrink-0"
                >
                  Sign In to Staff Space
                  <ArrowRight className="h-4 w-4" />
                </button>
              )}

              <button
                type="button"
                onClick={() => onEnterStaffSpace(defaultStaffTarget)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6D3CB] bg-white px-4 py-2.5 text-sm font-semibold text-[#18181B] transition-colors hover:bg-[#EFECE6] whitespace-nowrap shrink-0"
              >
                Enter Staff Space
              </button>
            </div>
          </div>

          <div className="mt-6 border-t border-[#F0EDE6] pt-5">
            <p className="text-xs font-semibold text-[#18181B]">Direct Staff Views</p>
            <div className="mt-2.5 grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={Boolean(staffUser && !canAccessStaffSubView(staffUser.role, 'kitchen'))}
                onClick={() => onEnterStaffSpace('kitchen')}
                className="rounded-lg border border-[#E6E3DC] bg-[#F8F7F4] px-3 py-2 text-xs font-semibold text-[#18181B] transition-colors hover:border-[#14532D]/40 hover:bg-[#EFECE6] disabled:cursor-not-allowed disabled:opacity-45"
              >
                Barista Queue
              </button>
              <button
                type="button"
                disabled={Boolean(staffUser && !canAccessStaffSubView(staffUser.role, 'floor'))}
                onClick={() => onEnterStaffSpace('floor')}
                className="rounded-lg border border-[#E6E3DC] bg-[#F8F7F4] px-3 py-2 text-xs font-semibold text-[#18181B] transition-colors hover:border-[#14532D]/40 hover:bg-[#EFECE6] disabled:cursor-not-allowed disabled:opacity-45"
              >
                Counter &amp; Floor
              </button>
              <button
                type="button"
                disabled={Boolean(staffUser && !canAccessStaffSubView(staffUser.role, 'admin'))}
                onClick={() => onEnterStaffSpace('admin')}
                className="rounded-lg border border-[#E6E3DC] bg-[#F8F7F4] px-3 py-2 text-xs font-semibold text-[#18181B] transition-colors hover:border-[#14532D]/40 hover:bg-[#EFECE6] disabled:cursor-not-allowed disabled:opacity-45"
              >
                Admin Console
              </button>
            </div>
          </div>
        </article>
      </section>

      <section className="mt-12 border-t border-[#E6E3DC] pt-10">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-[#18181B]">
              <QrCode className="h-4 w-4 text-[#14532D]" />
              <span>Cryptographic Table Sessions</span>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-[#57534E]">
              Every table QR holds a 192-bit random token stored strictly as a SHA-256 hash. Rotating
              a QR immediately invalidates prior prints, and session tokens stay out of URLs.
            </p>
          </div>

          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-[#18181B]">
              <Coffee className="h-4 w-4 text-[#14532D]" />
              <span>Atomic Orders &amp; Live Bar</span>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-[#57534E]">
              Prices in Tunisian Dinar (DT), totals, and sequential order numbers are computed inside
              a single database transaction with scoped idempotency keys and tenant-isolated rooms.
            </p>
          </div>

          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-[#18181B]">
              <ShieldCheck className="h-4 w-4 text-[#14532D]" />
              <span>Multi-Tenant Isolation</span>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-[#57534E]">
              Seeded and newly onboarded coffee shops operate with strict server tenant predicates,
              RBAC transitions, and cursor-paginated audit trails.
            </p>
          </div>
        </div>
      </section>
    </main>
  );
};

