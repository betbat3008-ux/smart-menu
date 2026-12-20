import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, Pencil, Plus, Power, Save, Store, X } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { HandoverCredentials, PlatformCafeDto } from '../lib/types';
import { ONBOARDING_I18N, type LangCode } from '../shared/i18n';
import { HandoverPasswordBanner } from './HandoverPasswordBanner';

interface AdminCafesPanelProps {
  lang?: LangCode;
  staffToken: string;
  activeRestaurantId: string | null;
  refreshKey?: number;
  onOpenCreateCafe: () => void;
  onSwitchCafe: (cafeId: string) => Promise<void> | void;
  onCafesChanged?: () => Promise<void> | void;
  handoverCredentials?: HandoverCredentials | null;
  onShowHandoverCredentials?: (creds: HandoverCredentials) => void;
  onDismissHandoverCredentials?: () => void;
}

export const AdminCafesPanel: React.FC<AdminCafesPanelProps> = ({
  lang = 'en',
  staffToken,
  activeRestaurantId,
  refreshKey = 0,
  onOpenCreateCafe,
  onSwitchCafe,
  onCafesChanged,
  handoverCredentials = null,
  onShowHandoverCredentials,
  onDismissHandoverCredentials,
}) => {
  const t = ONBOARDING_I18N[lang] ?? ONBOARDING_I18N.en;

  const [cafes, setCafes] = useState<PlatformCafeDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyCafeId, setBusyCafeId] = useState<string | null>(null);

  const [editingCafeId, setEditingCafeId] = useState<string | null>(null);
  const [confirmResetCafeId, setConfirmResetCafeId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editCurrency, setEditCurrency] = useState<'TND' | 'EUR' | 'USD'>('TND');
  const [editLanguage, setEditLanguage] = useState<LangCode>('en');

  const loadCafes = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getPlatformCafes(staffToken);
      setCafes(res.cafes);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load cafés');
    } finally {
      setLoading(false);
    }
  }, [staffToken]);

  useEffect(() => {
    loadCafes();
  }, [loadCafes, refreshKey]);

  const startEdit = (cafe: PlatformCafeDto) => {
    setEditingCafeId(cafe.id);
    setEditName(cafe.name);
    setEditAddress(cafe.address);
    setEditPhone(cafe.phone);
    setEditCurrency(cafe.currency);
    setEditLanguage(cafe.defaultLanguage);
    setError(null);
    setNotice(null);
  };

  const handleSaveEdit = async (e: React.FormEvent, cafeId: string) => {
    e.preventDefault();
    if (!editName.trim()) return;
    setBusyCafeId(cafeId);
    setError(null);
    setNotice(null);
    try {
      const res = await api.updatePlatformCafe(staffToken, cafeId, {
        name: editName.trim(),
        address: editAddress.trim(),
        phone: editPhone.trim(),
        currency: editCurrency,
        defaultLanguage: editLanguage,
      });
      setCafes((prev) => prev.map((c) => (c.id === cafeId ? res.cafe : c)));
      setEditingCafeId(null);
      setNotice(t.cafeUpdatedNotice(res.cafe.name));
      await onCafesChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to save café profile');
    } finally {
      setBusyCafeId(null);
    }
  };

  const handleToggleActive = async (cafe: PlatformCafeDto) => {
    const nextIsActive = !cafe.isActive;
    setBusyCafeId(cafe.id);
    setError(null);
    setNotice(null);
    try {
      const res = await api.updatePlatformCafe(staffToken, cafe.id, { isActive: nextIsActive });
      setCafes((prev) => prev.map((c) => (c.id === cafe.id ? res.cafe : c)));
      setNotice(
        res.cafe.isActive
          ? t.cafeEnabledNotice(res.cafe.name)
          : t.cafeDisabledNotice(res.cafe.name)
      );
      await onCafesChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update café status');
    } finally {
      setBusyCafeId(null);
    }
  };

  const handleResetAdminPassword = async (cafe: PlatformCafeDto) => {
    setBusyCafeId(cafe.id);
    setError(null);
    setNotice(null);
    try {
      const res = await api.resetCafeAdminPassword(staffToken, cafe.id);
      setCafes((prev) => prev.map((c) => (c.id === cafe.id ? res.cafe : c)));
      setConfirmResetCafeId(null);
      setNotice(t.resetAdminPasswordNotice(res.adminEmail));
      onShowHandoverCredentials?.({
        cafeName: res.cafe.name,
        adminName: res.adminName,
        adminEmail: res.adminEmail,
        temporaryPassword: res.temporaryPassword,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to reset café admin password');
    } finally {
      setBusyCafeId(null);
    }
  };

  return (
    <section
      data-testid="admin-cafes-management"
      className="mt-6 space-y-5 rounded-xl border border-[#E6E3DC] bg-white p-5 sm:p-6"
    >
      <div className="flex flex-col justify-between gap-4 border-b border-[#E6E3DC] pb-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-lg font-bold text-[#18181B]">{t.cafesManagementTitle}</h2>
          <p className="mt-1 text-xs text-[#57534E]">{t.cafesManagementSubtitle}</p>
        </div>
        <button
          type="button"
          data-testid="admin-create-cafe-btn"
          onClick={onOpenCreateCafe}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#14532D] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0F3F22] whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          {t.createCafeBtn}
        </button>
      </div>

      {handoverCredentials && onDismissHandoverCredentials && (
        <HandoverPasswordBanner
          lang={lang}
          credentials={handoverCredentials}
          onDismiss={onDismissHandoverCredentials}
        />
      )}

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-[#DC2626]/25 bg-[#DC2626]/5 px-4 py-3 text-xs font-medium text-[#B91C1C]"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="rounded-lg border border-[#14532D]/25 bg-[#14532D]/5 px-4 py-3 text-xs font-medium text-[#14532D]"
        >
          {notice}
        </div>
      )}

      {loading && cafes.length === 0 ? (
        <div className="space-y-3">
          <div className="h-24 animate-pulse rounded-xl bg-[#F8F7F4]" />
          <div className="h-24 animate-pulse rounded-xl bg-[#F8F7F4]" />
        </div>
      ) : (
        <div className="space-y-4">
          {cafes.map((cafe) => {
            const isEditing = editingCafeId === cafe.id;
            const isBusy = busyCafeId === cafe.id;
            const isActiveWorkspace = activeRestaurantId === cafe.id;

            return (
              <article
                key={cafe.id}
                data-testid={`platform-cafe-card-${cafe.id}`}
                className={`rounded-xl border p-4 sm:p-5 transition-colors ${
                  cafe.isActive
                    ? 'border-[#E6E3DC] bg-[#F8F7F4]/60'
                    : 'border-[#DC2626]/30 bg-[#DC2626]/[0.03]'
                }`}
              >
                <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        data-testid={`cafe-status-${cafe.id}`}
                        className={`font-bold ${
                          cafe.isActive ? 'text-[#15803D]' : 'text-[#B91C1C]'
                        }`}
                      >
                        {cafe.isActive ? t.statusEnabled : t.statusDisabled}
                      </span>
                      <span aria-hidden="true" className="text-[#A8A29E]">
                        ·
                      </span>
                      <span className="font-mono text-[#57534E]">{cafe.currency}</span>
                      <span aria-hidden="true" className="text-[#A8A29E]">
                        ·
                      </span>
                      <span className="uppercase text-[#57534E]">{cafe.defaultLanguage}</span>
                      <span aria-hidden="true" className="text-[#A8A29E]">
                        ·
                      </span>
                      <span className="font-mono text-[#57534E]">/{cafe.slug}</span>
                      {isActiveWorkspace && (
                        <>
                          <span aria-hidden="true" className="text-[#A8A29E]">
                            ·
                          </span>
                          <span className="font-semibold text-[#14532D]">
                            {t.activeWorkspaceBadge}
                          </span>
                        </>
                      )}
                    </div>

                    <h3 className="mt-1 flex items-center gap-2 text-lg font-bold text-[#18181B]">
                      <Store className="h-4 w-4 text-[#14532D] shrink-0" />
                      <span className="truncate">{cafe.name}</span>
                    </h3>

                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#57534E]">
                      {cafe.address && <span>{cafe.address}</span>}
                      {cafe.phone && (
                        <span dir="ltr" className="font-mono">
                          {cafe.phone}
                        </span>
                      )}
                      <span className="font-mono tabular-nums">
                        {t.tablesCountLabel(cafe.tableCount)} · {t.itemsCountLabel(cafe.productCount)}{' '}
                        · {t.ordersCountLabel(cafe.orderCount)}
                      </span>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-[#57534E]">{t.cafeAdminLabel}:</span>
                      {cafe.adminUser ? (
                        <>
                          <span className="font-medium text-[#18181B]">{cafe.adminUser.name}</span>
                          <span dir="ltr" className="font-mono text-[#57534E]">
                            ({cafe.adminUser.email})
                          </span>
                          {cafe.adminUser.mustChangePassword && (
                            <span
                              data-testid={`cafe-admin-pending-${cafe.id}`}
                              className="rounded border border-[#F59E0B]/40 bg-[#FFFBEB] px-1.5 py-0.5 text-[10px] font-bold text-[#92400E]"
                            >
                              {t.pendingFirstLoginBadge}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="text-[#78716C]">{t.noCafeAdminLabel}</span>
                      )}
                    </div>

                    {!cafe.isActive && (
                      <p className="mt-2 text-xs font-medium text-[#B91C1C]">
                        {t.disabledOrderingWarning}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {!isActiveWorkspace && (
                      <button
                        type="button"
                        onClick={() => onSwitchCafe(cafe.id)}
                        disabled={isBusy}
                        className="rounded-lg border border-[#D6D3CB] bg-white px-3 py-1.5 text-xs font-semibold text-[#18181B] hover:bg-[#EFECE6] disabled:opacity-50"
                      >
                        {t.switchToWorkspaceBtn}
                      </button>
                    )}

                    <button
                      type="button"
                      data-testid={`edit-cafe-btn-${cafe.id}`}
                      onClick={() => (isEditing ? setEditingCafeId(null) : startEdit(cafe))}
                      disabled={isBusy}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6D3CB] bg-white px-3 py-1.5 text-xs font-semibold text-[#18181B] hover:bg-[#EFECE6] disabled:opacity-50"
                    >
                      {isEditing ? <X className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
                      {isEditing ? t.cancel : t.editProfileBtn}
                    </button>

                    {cafe.adminUser && (
                      <button
                        type="button"
                        data-testid={`reset-admin-pw-btn-${cafe.id}`}
                        onClick={() =>
                          setConfirmResetCafeId((prev) => (prev === cafe.id ? null : cafe.id))
                        }
                        disabled={isBusy}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#B45309]/35 bg-white px-3 py-1.5 text-xs font-semibold text-[#92400E] hover:bg-[#FFFBEB] disabled:opacity-50"
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        {t.resetAdminPasswordBtn}
                      </button>
                    )}

                    <button
                      type="button"
                      data-testid={`toggle-cafe-active-${cafe.id}`}
                      onClick={() => handleToggleActive(cafe)}
                      disabled={isBusy}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                        cafe.isActive
                          ? 'border border-[#DC2626]/30 bg-white text-[#B91C1C] hover:bg-[#DC2626]/5'
                          : 'bg-[#14532D] text-white hover:bg-[#0F3F22]'
                      }`}
                    >
                      <Power className="h-3.5 w-3.5" />
                      {cafe.isActive ? t.disableCafeBtn : t.enableCafeBtn}
                    </button>
                  </div>
                </div>

                {confirmResetCafeId === cafe.id && cafe.adminUser && (
                  <div
                    role="alert"
                    data-testid={`confirm-reset-admin-panel-${cafe.id}`}
                    className="mt-3 flex flex-col justify-between gap-3 rounded-lg border border-[#F59E0B]/40 bg-[#FFFBEB] px-3.5 py-2.5 sm:flex-row sm:items-center"
                  >
                    <p className="text-xs font-medium text-[#78350F]">
                      {t.confirmResetAdminPassword(cafe.adminUser.email)}
                    </p>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        data-testid={`confirm-reset-admin-pw-${cafe.id}`}
                        disabled={isBusy}
                        onClick={() => handleResetAdminPassword(cafe)}
                        className="rounded-lg bg-[#B45309] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#92400E] disabled:opacity-60"
                      >
                        {isBusy ? t.resettingPasswordBtn : t.confirmResetBtn}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmResetCafeId(null)}
                        className="rounded-lg border border-[#D6D3CB] bg-white px-3 py-1.5 text-xs font-semibold text-[#57534E] hover:bg-[#EFECE6]"
                      >
                        {t.cancel}
                      </button>
                    </div>
                  </div>
                )}

                {isEditing && (
                  <form
                    onSubmit={(e) => handleSaveEdit(e, cafe.id)}
                    data-testid={`edit-cafe-form-${cafe.id}`}
                    className="mt-4 grid grid-cols-1 gap-3 border-t border-[#E6E3DC] pt-4 sm:grid-cols-2 lg:grid-cols-5"
                  >
                    <div>
                      <label className="block text-[11px] font-semibold text-[#18181B]">
                        {t.fieldCafeName}
                      </label>
                      <input
                        type="text"
                        required
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-3 py-1.5 text-xs text-[#18181B] focus:border-[#14532D] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#18181B]">
                        {t.fieldAddress}
                      </label>
                      <input
                        type="text"
                        value={editAddress}
                        onChange={(e) => setEditAddress(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-3 py-1.5 text-xs text-[#18181B] focus:border-[#14532D] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#18181B]">
                        {t.fieldPhone}
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        value={editPhone}
                        onChange={(e) => setEditPhone(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-3 py-1.5 text-xs text-[#18181B] focus:border-[#14532D] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#18181B]">
                        {t.fieldCurrency}
                      </label>
                      <select
                        value={editCurrency}
                        onChange={(e) => setEditCurrency(e.target.value as 'TND' | 'EUR' | 'USD')}
                        className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-3 py-1.5 text-xs text-[#18181B] focus:border-[#14532D] focus:outline-none"
                      >
                        <option value="TND">TND</option>
                        <option value="EUR">EUR</option>
                        <option value="USD">USD</option>
                      </select>
                    </div>
                    <div className="flex items-end gap-2">
                      <div className="flex-1">
                        <label className="block text-[11px] font-semibold text-[#18181B]">
                          {t.fieldDefaultLanguage}
                        </label>
                        <select
                          value={editLanguage}
                          onChange={(e) => setEditLanguage(e.target.value as LangCode)}
                          className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-3 py-1.5 text-xs text-[#18181B] focus:border-[#14532D] focus:outline-none"
                        >
                          <option value="en">EN</option>
                          <option value="fr">FR</option>
                          <option value="ar">AR</option>
                        </select>
                      </div>
                      <button
                        type="submit"
                        disabled={isBusy}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#14532D] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0F3F22] disabled:opacity-60 whitespace-nowrap shrink-0"
                      >
                        <Save className="h-3.5 w-3.5" />
                        {isBusy ? t.savingProfile : t.saveProfileBtn}
                      </button>
                    </div>
                  </form>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
