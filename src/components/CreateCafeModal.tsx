import React, { useState } from 'react';
import { Store, X } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { PlatformCafeDto, StarterMenuOption } from '../lib/types';
import { getTextDir, ONBOARDING_I18N, type LangCode } from '../shared/i18n';

interface CreateCafeModalProps {
  open: boolean;
  lang?: LangCode;
  staffToken: string | null;
  onClose: () => void;
  onCreated: (
    cafe: PlatformCafeDto,
    createdStaffEmail: string | null,
    createdStaffName: string | null,
    temporaryAdminPassword: string | null
  ) => Promise<void> | void;
}

export const CreateCafeModal: React.FC<CreateCafeModalProps> = ({
  open,
  lang = 'en',
  staffToken,
  onClose,
  onCreated,
}) => {
  const t = ONBOARDING_I18N[lang] ?? ONBOARDING_I18N.en;
  const dir = getTextDir(lang);

  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [currency, setCurrency] = useState<'TND' | 'EUR' | 'USD'>('TND');
  const [defaultLanguage, setDefaultLanguage] = useState<LangCode>('en');
  const [starterMenu, setStarterMenu] = useState<StarterMenuOption>('starter');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminName, setAdminName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const resetForm = () => {
    setName('');
    setAddress('');
    setPhone('');
    setCurrency('TND');
    setDefaultLanguage('en');
    setStarterMenu('starter');
    setAdminEmail('');
    setAdminName('');
    setError(null);
  };

  const handleClose = () => {
    if (submitting) return;
    setError(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staffToken) {
      setError(t.ownerSignInHint);
      return;
    }
    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setError('Café name must be at least 2 characters.');
      return;
    }
    const trimmedEmail = adminEmail.trim();
    const trimmedAdminName = adminName.trim();
    if (trimmedAdminName && !trimmedEmail) {
      setError(t.adminAccountEmailRequired);
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const res = await api.createPlatformCafe(staffToken, {
        name: trimmedName,
        address: address.trim(),
        phone: phone.trim(),
        currency,
        defaultLanguage,
        starterMenu,
        ...(trimmedEmail
          ? {
              adminEmail: trimmedEmail,
              adminName: trimmedAdminName || `${trimmedName} Admin`,
            }
          : {}),
      });
      await onCreated(
        res.cafe,
        res.createdStaffEmail,
        res.createdStaffName ?? null,
        res.temporaryAdminPassword ?? null
      );
      resetForm();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to create café.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-cafe-modal-title"
      data-testid="create-cafe-modal"
      dir={dir}
      lang={lang}
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/45 p-4"
    >
      <div className="my-8 w-full max-w-xl rounded-xl border border-[#E6E3DC] bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-[#E6E3DC] pb-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#14532D]/10 text-[#14532D]">
              <Store className="h-5 w-5" />
            </div>
            <div>
              <h2 id="create-cafe-modal-title" className="text-lg font-bold text-[#18181B]">
                {t.createCafeTitle}
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-[#57534E]">{t.createCafeSubtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label={t.cancel}
            className="rounded-lg p-1.5 text-[#57534E] hover:bg-[#F3F1EC] hover:text-[#18181B]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-[#DC2626]/25 bg-[#DC2626]/5 px-3.5 py-2.5 text-xs font-medium text-[#B91C1C]"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="create-cafe-name" className="block text-xs font-semibold text-[#18181B]">
              {t.fieldCafeName} *
            </label>
            <input
              id="create-cafe-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t.placeholderCafeName}
              className="mt-1.5 w-full rounded-lg border border-[#D6D3CB] bg-white px-3.5 py-2 text-sm text-[#18181B] focus:border-[#14532D] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="create-cafe-address"
                className="block text-xs font-semibold text-[#18181B]"
              >
                {t.fieldAddress}
              </label>
              <input
                id="create-cafe-address"
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder={t.placeholderAddress}
                className="mt-1.5 w-full rounded-lg border border-[#D6D3CB] bg-white px-3.5 py-2 text-sm text-[#18181B] focus:border-[#14532D] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="create-cafe-phone"
                className="block text-xs font-semibold text-[#18181B]"
              >
                {t.fieldPhone}
              </label>
              <input
                id="create-cafe-phone"
                type="text"
                dir="ltr"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder={t.placeholderPhone}
                className="mt-1.5 w-full rounded-lg border border-[#D6D3CB] bg-white px-3.5 py-2 text-sm text-[#18181B] focus:border-[#14532D] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="create-cafe-currency"
                className="block text-xs font-semibold text-[#18181B]"
              >
                {t.fieldCurrency}
              </label>
              <select
                id="create-cafe-currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as 'TND' | 'EUR' | 'USD')}
                className="mt-1.5 w-full rounded-lg border border-[#D6D3CB] bg-white px-3.5 py-2 text-sm font-medium text-[#18181B] focus:border-[#14532D] focus:outline-none"
              >
                <option value="TND">TND (DT · 3 decimals)</option>
                <option value="EUR">EUR (€ · 2 decimals)</option>
                <option value="USD">USD ($ · 2 decimals)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="create-cafe-lang"
                className="block text-xs font-semibold text-[#18181B]"
              >
                {t.fieldDefaultLanguage}
              </label>
              <select
                id="create-cafe-lang"
                value={defaultLanguage}
                onChange={(e) => setDefaultLanguage(e.target.value as LangCode)}
                className="mt-1.5 w-full rounded-lg border border-[#D6D3CB] bg-white px-3.5 py-2 text-sm font-medium text-[#18181B] focus:border-[#14532D] focus:outline-none"
              >
                <option value="en">{t.languageNames.en}</option>
                <option value="fr">{t.languageNames.fr}</option>
                <option value="ar">{t.languageNames.ar}</option>
              </select>
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold text-[#18181B]">{t.fieldStarterMenu}</p>
            <div className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <label
                className={`cursor-pointer rounded-lg border p-3 text-start transition-colors ${
                  starterMenu === 'empty'
                    ? 'border-[#14532D] bg-[#14532D]/5'
                    : 'border-[#E6E3DC] bg-[#F8F7F4] hover:border-[#D6D3CB]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="starterMenu"
                    value="empty"
                    checked={starterMenu === 'empty'}
                    onChange={() => setStarterMenu('empty')}
                    className="accent-[#14532D]"
                  />
                  <span className="text-xs font-bold text-[#18181B]">{t.starterMenuEmpty}</span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[#57534E]">
                  {t.starterMenuEmptyDesc}
                </p>
              </label>

              <label
                className={`cursor-pointer rounded-lg border p-3 text-start transition-colors ${
                  starterMenu === 'starter'
                    ? 'border-[#14532D] bg-[#14532D]/5'
                    : 'border-[#E6E3DC] bg-[#F8F7F4] hover:border-[#D6D3CB]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="starterMenu"
                    value="starter"
                    checked={starterMenu === 'starter'}
                    onChange={() => setStarterMenu('starter')}
                    className="accent-[#14532D]"
                  />
                  <span className="text-xs font-bold text-[#18181B]">{t.starterMenuGeneric}</span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[#57534E]">
                  {t.starterMenuGenericDesc}
                </p>
              </label>
            </div>
          </div>

          <div className="border-t border-[#E6E3DC] pt-4">
            <p className="text-xs font-semibold text-[#18181B]">{t.adminAccountSection}</p>
            <p className="mt-0.5 text-[11px] text-[#57534E]">{t.adminAccountOptionalHint}</p>
            <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="create-cafe-admin-name" className="block text-[11px] font-medium text-[#57534E]">
                  {t.fieldAdminName}
                </label>
                <input
                  id="create-cafe-admin-name"
                  type="text"
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  placeholder="Samir Ben Ali"
                  className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-3 py-1.5 text-xs text-[#18181B] focus:border-[#14532D] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="create-cafe-admin-email" className="block text-[11px] font-medium text-[#57534E]">
                  {t.fieldAdminEmail}
                </label>
                <input
                  id="create-cafe-admin-email"
                  type="email"
                  dir="ltr"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="owner@newcafe.local"
                  className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-3 py-1.5 text-xs text-[#18181B] focus:border-[#14532D] focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#E6E3DC] pt-4">
            <button
              type="button"
              onClick={handleClose}
              disabled={submitting}
              className="rounded-lg border border-[#D6D3CB] bg-white px-4 py-2 text-xs font-semibold text-[#18181B] hover:bg-[#EFECE6]"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={submitting}
              data-testid="create-cafe-submit"
              className="rounded-lg bg-[#14532D] px-5 py-2 text-xs font-semibold text-white hover:bg-[#0F3F22] disabled:opacity-60"
            >
              {submitting ? t.creatingCafe : t.createCafeSubmit}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
