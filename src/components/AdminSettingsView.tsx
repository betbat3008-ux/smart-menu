import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  Clock,
  Coins,
  CreditCard,
  Eye,
  Globe,
  ImagePlus,
  Lock,
  Monitor,
  Palette,
  Plus,
  Receipt,
  RotateCcw,
  Save,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Trash2,
  HardDrive,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type {
  BusinessDayScheduleDto,
  BusinessType,
  CategoryDto,
  FullRestaurantSettingsDto,
  OrderingMode,
  PaymentGateway,
  PaymentMode,
  ProductDto,
  RestaurantHolidayDto,
} from '../lib/types';
import { evaluateBusinessAvailability } from '../shared/businessHours';
import { BUSINESS_PRESETS, computePresetMergePlan } from '../shared/businessPresets';
import { formatCents, getCurrencyDecimals, getCurrencyDivisor } from '../shared/orderRules';
import {
  ALLOWED_BODY_FONTS,
  ALLOWED_HEADING_FONTS,
  BUSINESS_TYPE_LABELS,
  DAY_OF_WEEK_LABELS,
  ORDERING_MODE_LABELS,
  toPublicRestaurantConfig,
} from '../shared/restaurantSettings';
import { STAFF_AUTH_I18N, type LangCode } from '../shared/i18n';
import { CustomerMenuContent } from './CustomerMenuContent';

interface AdminSettingsViewProps {
  lang?: LangCode;
  staffToken: string;
  categories: CategoryDto[];
  products: ProductDto[];
  onSettingsSaved: (settings: FullRestaurantSettingsDto) => Promise<void> | void;
  onOpenChangePassword?: () => void;
}

type SettingsSectionId =
  | 'profile'
  | 'presets'
  | 'regional'
  | 'appearance'
  | 'hours'
  | 'ordering'
  | 'currency'
  | 'tax'
  | 'payment'
  | 'persistence';

const NAV_GROUPS: Array<{
  group: string;
  items: Array<{ id: SettingsSectionId; label: string; icon: React.FC<{ className?: string }> }>;
}> = [
  {
    group: 'A. General',
    items: [
      { id: 'profile', label: 'Business Profile', icon: Building2 },
      { id: 'presets', label: 'Business Type & Presets', icon: Sparkles },
      { id: 'regional', label: 'Regional & Language', icon: Globe },
    ],
  },
  {
    group: 'B. Customer Experience',
    items: [{ id: 'appearance', label: 'Appearance & Preview', icon: Palette }],
  },
  {
    group: 'C. Restaurant Operations',
    items: [
      { id: 'hours', label: 'Hours & Holidays', icon: Clock },
      { id: 'ordering', label: 'Ordering & Service', icon: ShoppingBag },
    ],
  },
  {
    group: 'D. Business Settings',
    items: [
      { id: 'currency', label: 'Currency & Display', icon: Coins },
      { id: 'tax', label: 'Tax & Fees', icon: Receipt },
    ],
  },
  {
    group: 'E. System & Persistence',
    items: [{ id: 'persistence', label: 'Persistence Status', icon: HardDrive }],
  },
];

const COMMON_TIMEZONES = [
  'Africa/Tunis',
  'Europe/Paris',
  'Europe/London',
  'America/New_York',
  'America/Chicago',
  'Asia/Dubai',
  'UTC',
];

const ALL_STATUSES = ['PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'SERVED', 'CANCELLED'] as const;

export const AdminSettingsView: React.FC<AdminSettingsViewProps> = ({
  staffToken,
  categories,
  products,
  onSettingsSaved,
  lang = 'en',
  onOpenChangePassword,
}) => {
  const authT = STAFF_AUTH_I18N[lang] ?? STAFF_AUTH_I18N.en;
  const [section, setSection] = useState<SettingsSectionId>('profile');
  const [saved, setSaved] = useState<FullRestaurantSettingsDto | null>(null);
  const [draft, setDraft] = useState<FullRestaurantSettingsDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingField, setUploadingField] = useState<'logo' | 'cover' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Unsaved-changes modal when switching sections
  const [pendingSection, setPendingSection] = useState<SettingsSectionId | null>(null);

  // Business preset modal state
  const [presetTarget, setPresetTarget] = useState<BusinessType | null>(null);
  const [presetApplyCats, setPresetApplyCats] = useState(true);
  const [presetApplyPrep, setPresetApplyPrep] = useState(true);

  // Live preview device frame toggle
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');

  // New holiday draft inputs
  const [holDate, setHolDate] = useState('');
  const [holEndDate, setHolEndDate] = useState('');
  const [holLabel, setHolLabel] = useState('');
  const [holClosed, setHolClosed] = useState(true);
  const [holOpenTime, setHolOpenTime] = useState('09:00');
  const [holCloseTime, setHolCloseTime] = useState('17:00');

  // Min order decimal string helper
  const [minOrderInput, setMinOrderInput] = useState('0.000');

  // Unmasked secret key input (kept blank unless admin enters a replacement secret key)
  const [paymentSecretInput, setPaymentSecretInput] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .getSettings(staffToken)
      .then((res) => {
        if (!active) return;
        setSaved(res.settings);
        setDraft(res.settings);
        const div = getCurrencyDivisor(res.settings.regional.currency);
        setMinOrderInput(
          (res.settings.ordering.minOrderCents / div).toFixed(res.settings.regional.currencyDecimals)
        );
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof ApiError ? err.message : 'Unable to load restaurant settings.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [staffToken]);

  const isSectionDirty = useMemo(() => {
    if (!saved || !draft) return false;
    switch (section) {
      case 'profile':
        return JSON.stringify(saved.profile) !== JSON.stringify(draft.profile);
      case 'regional':
        return (
          saved.regional.timezone !== draft.regional.timezone ||
          saved.regional.defaultLanguage !== draft.regional.defaultLanguage ||
          JSON.stringify(saved.regional.enabledLanguages) !==
            JSON.stringify(draft.regional.enabledLanguages)
        );
      case 'currency':
        return (
          saved.regional.currency !== draft.regional.currency ||
          saved.regional.currencyDecimals !== draft.regional.currencyDecimals
        );
      case 'appearance':
        return JSON.stringify(saved.appearance) !== JSON.stringify(draft.appearance);
      case 'hours':
        return (
          JSON.stringify(saved.businessHours) !== JSON.stringify(draft.businessHours) ||
          JSON.stringify(saved.holidays) !== JSON.stringify(draft.holidays)
        );
      case 'ordering':
        return JSON.stringify(saved.ordering) !== JSON.stringify(draft.ordering);
      case 'payment':
        return (
          JSON.stringify(saved.payment) !== JSON.stringify(draft.payment) ||
          paymentSecretInput.trim().length > 0
        );
      case 'presets':
        return false;
    }
  }, [saved, draft, section, paymentSecretInput]);

  const handleSelectSection = (next: SettingsSectionId) => {
    if (next === section) return;
    if (isSectionDirty) {
      setPendingSection(next);
      return;
    }
    setNotice(null);
    setError(null);
    setSection(next);
  };

  const handleDiscardSection = () => {
    if (!saved || !draft) return;
    setError(null);
    setNotice(null);
    if (section === 'profile') setDraft({ ...draft, profile: saved.profile });
    if (section === 'regional' || section === 'currency') {
      setDraft({ ...draft, regional: saved.regional });
    }
    if (section === 'appearance') setDraft({ ...draft, appearance: saved.appearance });
    if (section === 'hours') {
      setDraft({ ...draft, businessHours: saved.businessHours, holidays: saved.holidays });
    }
    if (section === 'ordering') {
      setDraft({ ...draft, ordering: saved.ordering });
      const div = getCurrencyDivisor(saved.regional.currency);
      setMinOrderInput(
        (saved.ordering.minOrderCents / div).toFixed(saved.regional.currencyDecimals)
      );
    }
    if (section === 'tax') {
      setDraft({ ...draft, tax: saved.tax });
    }
    if (section === 'payment') {
      setDraft({ ...draft, payment: saved.payment });
      setPaymentSecretInput('');
    }
  };

  const handleSaveCurrentSection = async () => {
    if (!draft) return;
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      let updated: FullRestaurantSettingsDto | null = null;
      if (section === 'profile') {
        const res = await api.updateProfileSettings(staffToken, draft.profile);
        updated = res.settings;
      } else if (section === 'regional') {
        const res = await api.updateRegionalSettings(staffToken, {
          timezone: draft.regional.timezone,
          defaultLanguage: draft.regional.defaultLanguage,
          enabledLanguages: draft.regional.enabledLanguages,
        });
        updated = res.settings;
      } else if (section === 'currency') {
        const res = await api.updateRegionalSettings(staffToken, {
          currency: draft.regional.currency,
          currencyDecimals: draft.regional.currencyDecimals,
        });
        updated = res.settings;
      } else if (section === 'appearance') {
        const res = await api.updateAppearanceSettings(staffToken, draft.appearance);
        updated = res.settings;
      } else if (section === 'hours') {
        const res = await api.updateHoursSettings(staffToken, {
          businessHours: draft.businessHours,
          holidays: draft.holidays,
        });
        updated = res.settings;
      } else if (section === 'ordering') {
        const res = await api.updateOrderingSettings(staffToken, draft.ordering);
        updated = res.settings;
      } else if (section === 'tax') {
        const res = await api.updateTaxSettings(staffToken, {
          vatRatePercent: draft.tax.vatRatePercent,
          serviceFeeRatePercent: draft.tax.serviceFeeRatePercent,
          phone: draft.tax.phone,
          taxNumber: draft.tax.taxNumber,
        });
        updated = res.settings;
      } else if (section === 'payment') {
        const res = await api.updatePaymentSettings(staffToken, {
          gateway: draft.payment.gateway,
          mode: draft.payment.mode,
          publishableKey: draft.payment.publishableKey,
          ...(paymentSecretInput.trim() ? { secretKey: paymentSecretInput.trim() } : {}),
        });
        updated = res.settings;
        setPaymentSecretInput('');
      }

      if (updated) {
        setSaved(updated);
        setDraft(updated);
        const div = getCurrencyDivisor(updated.regional.currency);
        setMinOrderInput(
          (updated.ordering.minOrderCents / div).toFixed(updated.regional.currencyDecimals)
        );
        setNotice('Settings saved and published to active guest menus.');
        await onSettingsSaved(updated);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadMedia = async (target: 'logo' | 'cover', file: File) => {
    if (!draft) return;
    setUploadingField(target);
    setError(null);
    try {
      const res = await api.uploadSettingsMedia(staffToken, file);
      setDraft({
        ...draft,
        profile: {
          ...draft.profile,
          logoUrl: target === 'logo' ? res.imageUrl : draft.profile.logoUrl,
          coverUrl: target === 'cover' ? res.imageUrl : draft.profile.coverUrl,
        },
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to upload image.');
    } finally {
      setUploadingField(null);
    }
  };

  const handleApplyPresetConfirmed = async () => {
    if (!presetTarget) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.applyBusinessPreset(staffToken, {
        businessType: presetTarget,
        applyCategories: presetApplyCats,
        applyDefaultPrepMinutes: presetApplyPrep,
      });
      setSaved(res.settings);
      setDraft(res.settings);
      setPresetTarget(null);
      setNotice(
        res.addedCategories.length > 0
          ? `Applied ${BUSINESS_TYPE_LABELS[presetTarget]} preset and added categories: ${res.addedCategories.join(', ')}.`
          : `Updated business type to ${BUSINESS_TYPE_LABELS[presetTarget]} (all recommended categories were already present).`
      );
      await onSettingsSaved(res.settings);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to apply preset.');
    } finally {
      setSaving(false);
    }
  };

  const liveAvailability = useMemo(() => {
    if (!draft) return null;
    return evaluateBusinessAvailability({
      timezone: draft.regional.timezone,
      restaurantStatus: draft.profile.status,
      schedule: draft.businessHours,
      holidays: draft.holidays,
    });
  }, [draft]);

  const previewConfig = useMemo(() => (draft ? toPublicRestaurantConfig(draft) : null), [draft]);

  if (loading || !draft || !saved) {
    return (
      <div className="mt-6 rounded-xl border border-[#E6E3DC] bg-white p-8">
        <div className="h-5 w-48 animate-pulse rounded bg-[#EFECE6]" />
        <div className="mt-4 h-40 animate-pulse rounded-lg bg-[#F8F7F4]" />
      </div>
    );
  }

  const mergePlan = presetTarget
    ? computePresetMergePlan(
        categories.map((c) => c.name),
        presetTarget
      )
    : null;

  return (
    <section
      data-testid="admin-settings-section"
      aria-label="Restaurant Settings"
      className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12"
    >
      {/* Left Settings Navigation */}
      <aside className="lg:col-span-3">
        <nav
          aria-label="Settings sections"
          className="space-y-5 rounded-xl border border-[#E6E3DC] bg-white p-4"
        >
          {NAV_GROUPS.map((grp) => (
            <div key={grp.group}>
              <p className="px-2.5 text-[11px] font-bold uppercase tracking-wider text-[#78716C]">
                {grp.group}
              </p>
              <div className="mt-1.5 space-y-1">
                {grp.items.map((item) => {
                  const Icon = item.icon;
                  const active = section === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`settings-nav-${item.id}`}
                      onClick={() => handleSelectSection(item.id)}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-semibold transition-colors ${
                        active
                          ? 'bg-[#14532D] text-white'
                          : 'text-[#18181B] hover:bg-[#F3F1EC]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {onOpenChangePassword && (
            <div className="border-t border-[#E6E3DC] pt-3">
              <p className="px-2.5 text-[11px] font-bold uppercase tracking-wider text-[#78716C]">
                {authT.accountSecurityGroup}
              </p>
              <p className="mt-1 px-2.5 text-[11px] leading-relaxed text-[#78716C]">
                {authT.accountSecurityDesc}
              </p>
              <button
                type="button"
                data-testid="settings-change-password-btn"
                onClick={onOpenChangePassword}
                className="mt-2 flex w-full items-center gap-2 rounded-lg border border-[#D6D3CB] bg-white px-2.5 py-2 text-start text-xs font-semibold text-[#18181B] transition-colors hover:bg-[#F3F1EC]"
              >
                <Lock className="h-3.5 w-3.5 shrink-0 text-[#14532D]" />
                <span>{authT.changePasswordBtn}</span>
              </button>
            </div>
          )}

          <div className="border-t border-[#E6E3DC] pt-3 px-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#78716C]">
              Upcoming Phases
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-[#78716C]">
              Phase 2 (Modifiers, Kitchen Stations, Staff &amp; Tables) and Phase 3 (Taxes, Receipts,
              Promos &amp; Feedback) unlock next.
            </p>
          </div>
        </nav>
      </aside>

      {/* Right Workspace */}
      <div className="space-y-5 lg:col-span-9">
        {error && (
          <div
            role="alert"
            className="rounded-lg border border-[#DC2626]/30 bg-[#DC2626]/5 px-4 py-3 text-sm text-[#B91C1C]"
          >
            {error}
          </div>
        )}
        {notice && (
          <div
            role="status"
            className="rounded-lg border border-[#14532D]/30 bg-[#14532D]/5 px-4 py-3 text-sm font-medium text-[#14532D]"
          >
            {notice}
          </div>
        )}

        {/* Section Action Bar */}
        {section !== 'presets' && (
          <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#E6E3DC] bg-white px-5 py-3.5 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2.5">
              <span className="text-sm font-bold text-[#18181B]">
                {NAV_GROUPS.flatMap((g) => g.items).find((i) => i.id === section)?.label}
              </span>
              {isSectionDirty && (
                <span
                  data-testid="settings-unsaved-badge"
                  className="rounded bg-[#FEF3C7] px-2 py-0.5 text-[11px] font-semibold text-[#92400E]"
                >
                  Unsaved changes
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {isSectionDirty && (
                <button
                  type="button"
                  onClick={handleDiscardSection}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6D3CB] px-3 py-1.5 text-xs font-semibold text-[#57534E] hover:bg-[#F3F1EC]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Discard
                </button>
              )}
              <button
                type="button"
                data-testid="settings-save-btn"
                disabled={saving || !isSectionDirty}
                onClick={handleSaveCurrentSection}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#14532D] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0F3F22] disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        )}

        {/* SECTION: PROFILE & VISIBILITY */}
        {section === 'profile' && (
          <div className="space-y-6 rounded-xl border border-[#E6E3DC] bg-white p-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-[#57534E]">Venue Name</label>
                <input
                  type="text"
                  data-testid="settings-profile-name"
                  value={draft.profile.name}
                  onChange={(e) =>
                    setDraft({ ...draft, profile: { ...draft.profile, name: e.target.value } })
                  }
                  className="mt-1 w-full rounded-lg border border-[#D6D3CB] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#57534E]">Tagline</label>
                <input
                  type="text"
                  value={draft.profile.tagline}
                  onChange={(e) =>
                    setDraft({ ...draft, profile: { ...draft.profile, tagline: e.target.value } })
                  }
                  className="mt-1 w-full rounded-lg border border-[#D6D3CB] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#57534E]">Venue Status</label>
                <select
                  data-testid="settings-profile-status"
                  value={draft.profile.status}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      profile: {
                        ...draft.profile,
                        status: e.target.value as FullRestaurantSettingsDto['profile']['status'],
                      },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-3 py-2 text-sm"
                >
                  <option value="ACTIVE">Active (Accepting Orders During Hours)</option>
                  <option value="TEMPORARILY_CLOSED">Temporarily Closed</option>
                  <option value="INACTIVE">Inactive (Offline)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#57534E]">Phone Number</label>
                <input
                  type="text"
                  value={draft.profile.phone}
                  onChange={(e) =>
                    setDraft({ ...draft, profile: { ...draft.profile, phone: e.target.value } })
                  }
                  className="mt-1 w-full rounded-lg border border-[#D6D3CB] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#57534E]">
                  Contact Email (Staff Only)
                </label>
                <input
                  type="email"
                  value={draft.profile.email}
                  onChange={(e) =>
                    setDraft({ ...draft, profile: { ...draft.profile, email: e.target.value } })
                  }
                  className="mt-1 w-full rounded-lg border border-[#D6D3CB] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#57534E]">Website</label>
                <input
                  type="text"
                  value={draft.profile.website}
                  onChange={(e) =>
                    setDraft({ ...draft, profile: { ...draft.profile, website: e.target.value } })
                  }
                  className="mt-1 w-full rounded-lg border border-[#D6D3CB] px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#57534E]">Street Address</label>
              <input
                type="text"
                value={draft.profile.address}
                onChange={(e) =>
                  setDraft({ ...draft, profile: { ...draft.profile, address: e.target.value } })
                }
                className="mt-1 w-full rounded-lg border border-[#D6D3CB] px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#57534E]">About / Description</label>
              <textarea
                rows={2}
                value={draft.profile.description}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    profile: { ...draft.profile, description: e.target.value },
                  })
                }
                className="mt-1 w-full rounded-lg border border-[#D6D3CB] px-3 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-[#57534E]">Welcome Message</label>
                <input
                  type="text"
                  value={draft.profile.welcomeMessage}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      profile: { ...draft.profile, welcomeMessage: e.target.value },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-[#D6D3CB] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#57534E]">
                  Announcement Banner
                </label>
                <input
                  type="text"
                  value={draft.profile.announcementMessage}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      profile: { ...draft.profile, announcementMessage: e.target.value },
                    })
                  }
                  placeholder="Optional promo or notice..."
                  className="mt-1 w-full rounded-lg border border-[#D6D3CB] px-3 py-2 text-sm"
                />
              </div>
            </div>

            {/* Logo & Cover Media */}
            <div className="grid grid-cols-1 gap-4 border-t border-[#E6E3DC] pt-4 sm:grid-cols-2">
              <div>
                <p className="text-xs font-semibold text-[#57534E]">Logo Image</p>
                <div className="mt-2 flex items-center gap-3">
                  <div className="h-12 w-12 overflow-hidden rounded-lg border border-[#E6E3DC] bg-[#F8F7F4]">
                    {draft.profile.logoUrl && (
                      <img
                        src={draft.profile.logoUrl}
                        alt="Logo preview"
                        className="h-full w-full object-cover"
                      />
                    )}
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#D6D3CB] px-3 py-1.5 text-xs font-semibold hover:bg-[#F3F1EC]">
                    <ImagePlus className="h-3.5 w-3.5 text-[#14532D]" />
                    {uploadingField === 'logo' ? 'Uploading...' : 'Upload Logo'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="sr-only"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) handleUploadMedia('logo', f);
                      }}
                    />
                  </label>
                  {draft.profile.logoUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({ ...draft, profile: { ...draft.profile, logoUrl: null } })
                      }
                      className="text-xs text-[#B91C1C] hover:underline"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <div>
                <p className="text-xs font-semibold text-[#57534E]">Cover Banner Image</p>
                <div className="mt-2 flex items-center gap-3">
                  <div className="h-12 w-20 overflow-hidden rounded-lg border border-[#E6E3DC] bg-[#F8F7F4]">
                    {draft.profile.coverUrl && (
                      <img
                        src={draft.profile.coverUrl}
                        alt="Cover preview"
                        className="h-full w-full object-cover"
                      />
                    )}
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#D6D3CB] px-3 py-1.5 text-xs font-semibold hover:bg-[#F3F1EC]">
                    <ImagePlus className="h-3.5 w-3.5 text-[#14532D]" />
                    {uploadingField === 'cover' ? 'Uploading...' : 'Upload Cover'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="sr-only"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) handleUploadMedia('cover', f);
                      }}
                    />
                  </label>
                  {draft.profile.coverUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({ ...draft, profile: { ...draft.profile, coverUrl: null } })
                      }
                      className="text-xs text-[#B91C1C] hover:underline"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Public Visibility Toggles */}
            <div className="border-t border-[#E6E3DC] pt-4">
              <p className="text-xs font-bold text-[#18181B]">Guest Page Visibility Controls</p>
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {(
                  [
                    ['showName', 'Show Venue Name'],
                    ['showDescription', 'Show Description'],
                    ['showAddress', 'Show Address'],
                    ['showPhone', 'Show Phone'],
                    ['showSocialLinks', 'Show Social & Web'],
                  ] as const
                ).map(([field, label]) => (
                  <label
                    key={field}
                    className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#E6E3DC] bg-[#F8F7F4] px-3 py-2 text-xs font-medium"
                  >
                    <input
                      type="checkbox"
                      checked={draft.profile[field]}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          profile: { ...draft.profile, [field]: e.target.checked },
                        })
                      }
                      className="h-3.5 w-3.5 accent-[#14532D]"
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>

            {/* Social Handles */}
            <div className="grid grid-cols-1 gap-3 border-t border-[#E6E3DC] pt-4 sm:grid-cols-3">
              {(
                [
                  ['instagram', 'Instagram Handle'],
                  ['facebook', 'Facebook Page'],
                  ['tiktok', 'TikTok Handle'],
                ] as const
              ).map(([net, label]) => (
                <div key={net}>
                  <label className="block text-xs font-medium text-[#57534E]">{label}</label>
                  <input
                    type="text"
                    value={draft.profile.socialLinks[net] ?? ''}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        profile: {
                          ...draft.profile,
                          socialLinks: {
                            ...draft.profile.socialLinks,
                            [net]: e.target.value,
                          },
                        },
                      })
                    }
                    placeholder={`@venue`}
                    className="mt-1 w-full rounded-lg border border-[#D6D3CB] px-3 py-1.5 text-xs"
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* SECTION: BUSINESS TYPE & PRESETS */}
        {section === 'presets' && (
          <div className="rounded-xl border border-[#E6E3DC] bg-white p-6">
            <h2 className="text-base font-bold text-[#18181B]">Business Type &amp; Starter Presets</h2>
            <p className="mt-1 text-xs text-[#57534E]">
              Current type:{' '}
              <span className="font-semibold text-[#14532D]">
                {BUSINESS_TYPE_LABELS[saved.profile.businessType]}
              </span>
              . Applying a preset safely merges missing categories without overwriting or deleting
              existing menu items.
            </p>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {(Object.keys(BUSINESS_PRESETS) as BusinessType[]).map((bt) => {
                const preset = BUSINESS_PRESETS[bt];
                const isCurrent = saved.profile.businessType === bt;
                return (
                  <div
                    key={bt}
                    data-testid={`preset-card-${bt}`}
                    className={`flex flex-col justify-between rounded-xl border p-4 ${
                      isCurrent ? 'border-[#14532D] bg-[#14532D]/5' : 'border-[#E6E3DC] bg-[#F8F7F4]'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-[#18181B]">{preset.label}</h3>
                        {isCurrent && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#14532D]">
                            <Check className="h-3.5 w-3.5" />
                            Active
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#57534E]">
                        {preset.description}
                      </p>
                      <p className="mt-2 font-mono text-[11px] text-[#57534E]">
                        Default prep: {preset.defaultPrepMinutes} min · {preset.suggestedCategories.length}{' '}
                        categories
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setPresetTarget(bt);
                        setPresetApplyCats(true);
                        setPresetApplyPrep(true);
                      }}
                      className="mt-4 w-full rounded-lg border border-[#D6D3CB] bg-white px-3 py-2 text-xs font-semibold text-[#18181B] hover:bg-[#EFECE6]"
                    >
                      Configure &amp; Apply
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* SECTION: REGIONAL & LANGUAGE */}
        {section === 'regional' && (
          <div className="space-y-5 rounded-xl border border-[#E6E3DC] bg-white p-6">
            <div>
              <label className="block text-xs font-semibold text-[#57534E]">Venue Timezone</label>
              <select
                data-testid="settings-timezone-select"
                value={draft.regional.timezone}
                onChange={(e) =>
                  setDraft({ ...draft, regional: { ...draft.regional, timezone: e.target.value } })
                }
                className="mt-1 w-full max-w-md rounded-lg border border-[#D6D3CB] bg-white px-3 py-2 text-sm"
              >
                {COMMON_TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-[#78716C]">
                All business hours and holiday schedules are evaluated using this timezone.
              </p>
            </div>

            <div className="border-t border-[#E6E3DC] pt-4">
              <label className="block text-xs font-semibold text-[#57534E]">
                Default Guest Language
              </label>
              <select
                value={draft.regional.defaultLanguage}
                onChange={(e) => {
                  const nextDefault = e.target.value as 'en' | 'fr' | 'ar';
                  const nextEnabled = draft.regional.enabledLanguages.includes(nextDefault)
                    ? draft.regional.enabledLanguages
                    : [...draft.regional.enabledLanguages, nextDefault];
                  setDraft({
                    ...draft,
                    regional: {
                      ...draft.regional,
                      defaultLanguage: nextDefault,
                      enabledLanguages: nextEnabled,
                    },
                  });
                }}
                className="mt-1 w-full max-w-xs rounded-lg border border-[#D6D3CB] bg-white px-3 py-2 text-sm"
              >
                <option value="en">English (EN)</option>
                <option value="fr">Français (FR)</option>
                <option value="ar">العربية (AR · RTL)</option>
              </select>
            </div>

            <div className="border-t border-[#E6E3DC] pt-4">
              <p className="text-xs font-semibold text-[#57534E]">
                Enabled Languages on Guest Menu
              </p>
              <div className="mt-2 flex flex-wrap gap-3">
                {(
                  [
                    ['en', 'English'],
                    ['fr', 'Français'],
                    ['ar', 'العربية (RTL)'],
                  ] as const
                ).map(([code, label]) => {
                  const checked = draft.regional.enabledLanguages.includes(code);
                  const isDefault = draft.regional.defaultLanguage === code;
                  return (
                    <label
                      key={code}
                      className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#E6E3DC] bg-[#F8F7F4] px-3.5 py-2 text-xs font-semibold"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={isDefault}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? [...draft.regional.enabledLanguages, code]
                            : draft.regional.enabledLanguages.filter((l) => l !== code);
                          setDraft({
                            ...draft,
                            regional: { ...draft.regional, enabledLanguages: next },
                          });
                        }}
                        className="h-3.5 w-3.5 accent-[#14532D]"
                      />
                      {label}
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* SECTION: APPEARANCE & LIVE PREVIEW */}
        {section === 'appearance' && previewConfig && (
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            {/* Appearance Controls */}
            <div className="space-y-5 rounded-xl border border-[#E6E3DC] bg-white p-5 xl:col-span-5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#57534E]">Theme Mode</label>
                  <select
                    data-testid="appearance-theme-mode"
                    value={draft.appearance.themeMode}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        appearance: {
                          ...draft.appearance,
                          themeMode: e.target.value as 'light' | 'dark' | 'auto',
                        },
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="light">Light</option>
                    <option value="dark">Dark</option>
                    <option value="auto">Auto (System)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#57534E]">Menu Layout</label>
                  <select
                    data-testid="appearance-layout-mode"
                    value={draft.appearance.layoutMode}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        appearance: {
                          ...draft.appearance,
                          layoutMode: e.target.value as 'grid' | 'list',
                        },
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="grid">Grid Cards</option>
                    <option value="list">Compact List</option>
                  </select>
                </div>
              </div>

              {/* Brand Colors */}
              <div>
                <p className="text-xs font-semibold text-[#57534E]">Brand Colors</p>
                <div className="mt-2 grid grid-cols-2 gap-3">
                  {(
                    [
                      ['primaryColor', 'Primary'],
                      ['accentColor', 'Accent'],
                      ['backgroundColor', 'Background'],
                      ['textColor', 'Text'],
                    ] as const
                  ).map(([key, label]) => (
                    <label
                      key={key}
                      className="flex items-center justify-between rounded-lg border border-[#E6E3DC] px-2.5 py-1.5 text-xs"
                    >
                      <span>{label}</span>
                      <input
                        type="color"
                        data-testid={`appearance-color-${key}`}
                        value={draft.appearance[key]}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            appearance: {
                              ...draft.appearance,
                              [key]: e.target.value.toUpperCase(),
                            },
                          })
                        }
                        className="h-6 w-8 cursor-pointer border-0 bg-transparent p-0"
                      />
                    </label>
                  ))}
                </div>
              </div>

              {/* Typography */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#57534E]">Heading Font</label>
                  <select
                    value={draft.appearance.headingFont}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        appearance: {
                          ...draft.appearance,
                          headingFont: e.target.value as (typeof ALLOWED_HEADING_FONTS)[number],
                        },
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs"
                  >
                    {ALLOWED_HEADING_FONTS.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#57534E]">Body Font</label>
                  <select
                    value={draft.appearance.bodyFont}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        appearance: {
                          ...draft.appearance,
                          bodyFont: e.target.value as (typeof ALLOWED_BODY_FONTS)[number],
                        },
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs"
                  >
                    {ALLOWED_BODY_FONTS.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Structure & Card Controls */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#57534E]">Card Style</label>
                  <select
                    value={draft.appearance.cardStyle}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        appearance: {
                          ...draft.appearance,
                          cardStyle: e.target.value as 'elevated' | 'bordered' | 'minimal',
                        },
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="elevated">Elevated</option>
                    <option value="bordered">Bordered</option>
                    <option value="minimal">Minimal</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#57534E]">Category Nav</label>
                  <select
                    value={draft.appearance.categoryNavStyle}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        appearance: {
                          ...draft.appearance,
                          categoryNavStyle: e.target.value as 'tabs' | 'sidebar' | 'dropdown',
                        },
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="tabs">Horizontal Tabs</option>
                    <option value="sidebar">Left Sidebar</option>
                    <option value="dropdown">Dropdown</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#57534E]">Header Layout</label>
                  <select
                    value={draft.appearance.headerLayout}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        appearance: {
                          ...draft.appearance,
                          headerLayout: e.target.value as 'standard' | 'centered' | 'compact',
                        },
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="standard">Standard</option>
                    <option value="centered">Centered</option>
                    <option value="compact">Compact</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#57534E]">Density</label>
                  <select
                    value={draft.appearance.density}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        appearance: {
                          ...draft.appearance,
                          density: e.target.value as 'comfortable' | 'compact',
                        },
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="comfortable">Comfortable</option>
                    <option value="compact">Compact</option>
                  </select>
                </div>
              </div>

              {/* Card Visibility Toggles */}
              <div className="grid grid-cols-2 gap-2 border-t border-[#E6E3DC] pt-3">
                {(
                  [
                    ['showProductImages', 'Show Images'],
                    ['showProductDescriptions', 'Descriptions'],
                    ['showPrepTime', 'Prep Time'],
                    ['showDietaryTags', 'Dietary Tags'],
                  ] as const
                ).map(([field, label]) => (
                  <label
                    key={field}
                    className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#E6E3DC] bg-[#F8F7F4] px-2.5 py-1.5 text-xs font-medium"
                  >
                    <input
                      type="checkbox"
                      checked={draft.appearance[field]}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          appearance: { ...draft.appearance, [field]: e.target.checked },
                        })
                      }
                      className="h-3.5 w-3.5 accent-[#14532D]"
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>

            {/* Live Unsaved-Isolated Preview Panel */}
            <div className="rounded-xl border border-[#E6E3DC] bg-white p-4 xl:col-span-7">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#E6E3DC] pb-3">
                <div className="flex items-center gap-2">
                  <Eye className="h-4 w-4 text-[#14532D]" />
                  <span className="text-xs font-bold text-[#18181B]">
                    Live Guest Menu Preview (Unsaved Isolated)
                  </span>
                </div>
                <div className="inline-flex rounded-lg bg-[#EFECE6] p-0.5">
                  <button
                    type="button"
                    onClick={() => setPreviewDevice('desktop')}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                      previewDevice === 'desktop' ? 'bg-white text-[#18181B]' : 'text-[#57534E]'
                    }`}
                  >
                    <Monitor className="h-3 w-3" />
                    Desktop
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewDevice('mobile')}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                      previewDevice === 'mobile' ? 'bg-white text-[#18181B]' : 'text-[#57534E]'
                    }`}
                  >
                    <Smartphone className="h-3 w-3" />
                    Mobile
                  </button>
                </div>
              </div>

              <div className="flex justify-center overflow-hidden rounded-xl border border-[#E6E3DC] bg-[#F3F1EC] p-2">
                <div
                  data-testid="settings-live-preview-frame"
                  className={`max-h-[600px] overflow-y-auto rounded-lg border border-[#D6D3CB] transition-all ${
                    previewDevice === 'mobile' ? 'w-[375px]' : 'w-full'
                  }`}
                >
                  <CustomerMenuContent
                    previewMode
                    restaurant={previewConfig}
                    session={{
                      id: 'preview_sess',
                      restaurantId: draft.restaurantId,
                      tableId: 'preview_tbl',
                      tableLabel: 'Table 4',
                      seats: 4,
                      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
                    }}
                    tableToken={null}
                    categories={categories.filter((c) => c.isActive !== false)}
                    products={products.slice(0, 6)}
                    orders={[]}
                    cart={{}}
                    customerNotes=""
                    activeTab="menu"
                    loyaltyAccount={null}
                    loyaltyTransactions={[]}
                    reservedRewardPoints={0}
                    pointsAvailableAfterCart={0}
                    onTabChange={() => undefined}
                    onUpdateCartQty={() => undefined}
                    onUpdateItemNotes={() => undefined}
                    onChangeCustomerNotes={() => undefined}
                    onSubmitOrder={() => undefined}
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SECTION: HOURS & HOLIDAYS */}
        {section === 'hours' && (
          <div className="space-y-6 rounded-xl border border-[#E6E3DC] bg-white p-6">
            {liveAvailability && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E6E3DC] bg-[#F8F7F4] px-4 py-3 text-xs">
                <div>
                  <span className="font-bold text-[#18181B]">Current Live Status ({draft.regional.timezone}): </span>
                  <span className={liveAvailability.isOpen ? 'font-bold text-[#15803D]' : 'font-bold text-[#B91C1C]'}>
                    {liveAvailability.message}
                  </span>
                </div>
                {liveAvailability.todayHoursLabel && (
                  <span className="font-mono text-[#57534E]">{liveAvailability.todayHoursLabel}</span>
                )}
              </div>
            )}

            <div className="space-y-2.5">
              {draft.businessHours.map((day: BusinessDayScheduleDto) => (
                <div
                  key={day.dayOfWeek}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E6E3DC] p-3"
                >
                  <div className="flex min-w-[115px] items-center gap-2">
                    <input
                      type="checkbox"
                      aria-label={`Open on ${DAY_OF_WEEK_LABELS[day.dayOfWeek]}`}
                      checked={day.isOpen}
                      onChange={(e) => {
                        const nextHours = draft.businessHours.map((d) =>
                          d.dayOfWeek === day.dayOfWeek ? { ...d, isOpen: e.target.checked } : d
                        );
                        setDraft({ ...draft, businessHours: nextHours });
                      }}
                      className="h-4 w-4 accent-[#14532D]"
                    />
                    <span className="text-xs font-bold text-[#18181B]">
                      {DAY_OF_WEEK_LABELS[day.dayOfWeek]}
                    </span>
                  </div>

                  {day.isOpen ? (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="time"
                          value={day.openTime}
                          onChange={(e) => {
                            const nextHours = draft.businessHours.map((d) =>
                              d.dayOfWeek === day.dayOfWeek
                                ? { ...d, openTime: e.target.value }
                                : d
                            );
                            setDraft({ ...draft, businessHours: nextHours });
                          }}
                          className="rounded border border-[#D6D3CB] px-2 py-1 font-mono text-xs"
                        />
                        <span className="text-xs text-[#78716C]">to</span>
                        <input
                          type="time"
                          value={day.closeTime}
                          onChange={(e) => {
                            const nextHours = draft.businessHours.map((d) =>
                              d.dayOfWeek === day.dayOfWeek
                                ? { ...d, closeTime: e.target.value }
                                : d
                            );
                            setDraft({ ...draft, businessHours: nextHours });
                          }}
                          className="rounded border border-[#D6D3CB] px-2 py-1 font-mono text-xs"
                        />
                      </div>

                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-[#78716C]">Break:</span>
                        <input
                          type="time"
                          value={day.breakStart ?? ''}
                          onChange={(e) => {
                            const nextHours = draft.businessHours.map((d) =>
                              d.dayOfWeek === day.dayOfWeek
                                ? { ...d, breakStart: e.target.value || null }
                                : d
                            );
                            setDraft({ ...draft, businessHours: nextHours });
                          }}
                          className="rounded border border-[#D6D3CB] px-1.5 py-1 font-mono text-[11px]"
                        />
                        <input
                          type="time"
                          value={day.breakEnd ?? ''}
                          onChange={(e) => {
                            const nextHours = draft.businessHours.map((d) =>
                              d.dayOfWeek === day.dayOfWeek
                                ? { ...d, breakEnd: e.target.value || null }
                                : d
                            );
                            setDraft({ ...draft, businessHours: nextHours });
                          }}
                          className="rounded border border-[#D6D3CB] px-1.5 py-1 font-mono text-[11px]"
                        />
                      </div>

                      <label className="flex items-center gap-1.5 text-[11px] text-[#57534E]">
                        <input
                          type="checkbox"
                          checked={day.isOvernight}
                          onChange={(e) => {
                            const nextHours = draft.businessHours.map((d) =>
                              d.dayOfWeek === day.dayOfWeek
                                ? { ...d, isOvernight: e.target.checked }
                                : d
                            );
                            setDraft({ ...draft, businessHours: nextHours });
                          }}
                          className="h-3.5 w-3.5 accent-[#14532D]"
                        />
                        Overnight
                      </label>
                    </div>
                  ) : (
                    <span className="text-xs font-medium text-[#B91C1C]">
                      Closed all day
                    </span>
                  )}
                </div>
              ))}
            </div>

            {/* Holidays & Special Closures */}
            <div className="border-t border-[#E6E3DC] pt-5">
              <h3 className="text-sm font-bold text-[#18181B]">Holidays &amp; Special Closures</h3>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-6">
                <input
                  type="date"
                  value={holDate}
                  onChange={(e) => setHolDate(e.target.value)}
                  className="rounded-lg border border-[#D6D3CB] px-2.5 py-1.5 text-xs"
                />
                <input
                  type="date"
                  value={holEndDate}
                  onChange={(e) => setHolEndDate(e.target.value)}
                  placeholder="Optional end"
                  className="rounded-lg border border-[#D6D3CB] px-2.5 py-1.5 text-xs"
                />
                <input
                  type="text"
                  value={holLabel}
                  onChange={(e) => setHolLabel(e.target.value)}
                  placeholder="Holiday label (e.g. Eid)"
                  className="rounded-lg border border-[#D6D3CB] px-2.5 py-1.5 text-xs sm:col-span-2"
                />
                <label className="flex items-center gap-1.5 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={holClosed}
                    onChange={(e) => setHolClosed(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#14532D]"
                  />
                  Closed all day
                </label>
                <button
                  type="button"
                  disabled={!holDate || !holLabel.trim()}
                  onClick={() => {
                    const nextHol: RestaurantHolidayDto = {
                      id: `hol_${crypto.randomUUID()}`,
                      dateIso: holDate,
                      endDateIso: holEndDate || null,
                      label: holLabel.trim(),
                      isClosed: holClosed,
                      openTime: holClosed ? null : holOpenTime,
                      closeTime: holClosed ? null : holCloseTime,
                    };
                    setDraft({ ...draft, holidays: [...draft.holidays, nextHol] });
                    setHolDate('');
                    setHolEndDate('');
                    setHolLabel('');
                  }}
                  className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#18181B] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-45"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </button>
              </div>
              {!holClosed && (
                <div className="mt-2 flex items-center gap-2 text-xs">
                  <span>Special hours:</span>
                  <input
                    type="time"
                    value={holOpenTime}
                    onChange={(e) => setHolOpenTime(e.target.value)}
                    className="rounded border border-[#D6D3CB] px-2 py-1 font-mono text-xs"
                  />
                  <span>to</span>
                  <input
                    type="time"
                    value={holCloseTime}
                    onChange={(e) => setHolCloseTime(e.target.value)}
                    className="rounded border border-[#D6D3CB] px-2 py-1 font-mono text-xs"
                  />
                </div>
              )}

              {draft.holidays.length > 0 && (
                <ul className="mt-3 divide-y divide-[#F0EDE6] rounded-lg border border-[#E6E3DC]">
                  {draft.holidays.map((hol) => (
                    <li
                      key={hol.id}
                      className="flex items-center justify-between px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-[#18181B]">{hol.label}</span>
                        <span className="ml-2 font-mono text-[#57534E]">
                          {hol.dateIso}
                          {hol.endDateIso ? ` → ${hol.endDateIso}` : ''}
                        </span>
                        <span className="ml-2 text-[#78716C]">
                          {hol.isClosed ? 'Closed' : `${hol.openTime} – ${hol.closeTime}`}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            holidays: draft.holidays.filter((h) => h.id !== hol.id),
                          })
                        }
                        className="text-[#B91C1C] hover:underline"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

        {/* SECTION: ORDERING & SERVICE RULES */}
        {section === 'ordering' && (
          <div className="space-y-6 rounded-xl border border-[#E6E3DC] bg-white p-6">
            <div>
              <p className="text-xs font-bold text-[#18181B]">Enabled Ordering Modes</p>
              <div className="mt-2 flex flex-wrap gap-3">
                {(['DINE_IN', 'TAKEAWAY', 'PICKUP'] as OrderingMode[]).map((mode) => {
                  const active = draft.ordering.enabledModes.includes(mode);
                  return (
                    <label
                      key={mode}
                      className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#E6E3DC] bg-[#F8F7F4] px-3.5 py-2 text-xs font-semibold"
                    >
                      <input
                        type="checkbox"
                        checked={active}
                        onChange={(e) => {
                          const nextModes = e.target.checked
                            ? [...draft.ordering.enabledModes, mode]
                            : draft.ordering.enabledModes.filter((m) => m !== mode);
                          if (nextModes.length === 0) return;
                          setDraft({
                            ...draft,
                            ordering: { ...draft.ordering, enabledModes: nextModes },
                          });
                        }}
                        className="h-3.5 w-3.5 accent-[#14532D]"
                      />
                      {ORDERING_MODE_LABELS[mode]}
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 border-t border-[#E6E3DC] pt-4 sm:grid-cols-2">
              {(
                [
                  ['autoConfirmOrders', 'Auto-confirm new orders (skip Incoming queue)'],
                  ['allowMultipleOrders', 'Allow multiple orders per guest session'],
                  ['allowCustomerNotes', 'Allow customer notes & barista requests'],
                  ['allowCustomerCancel', 'Allow guests to cancel PENDING orders'],
                  ['allowCustomerModify', 'Allow guests to modify PENDING order notes'],
                  ['hideOutOfStock', 'Hide out-of-stock products on guest menu'],
                  ['loyaltyEnabled', 'Enable Customer Loyalty points & rewards'],
                ] as const
              ).map(([field, label]) => (
                <label
                  key={field}
                  className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-[#E6E3DC] bg-[#F8F7F4] px-3.5 py-2.5 text-xs font-medium"
                >
                  <input
                    type="checkbox"
                    data-testid={`ordering-toggle-${field}`}
                    checked={draft.ordering[field]}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        ordering: { ...draft.ordering, [field]: e.target.checked },
                      })
                    }
                    className="h-4 w-4 accent-[#14532D]"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-4 border-t border-[#E6E3DC] pt-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold text-[#57534E]">
                  Minimum Order ({draft.regional.currency})
                </label>
                <input
                  type="number"
                  step={draft.regional.currencyDecimals === 3 ? '0.001' : '0.01'}
                  min="0"
                  data-testid="ordering-min-order"
                  value={minOrderInput}
                  onChange={(e) => {
                    setMinOrderInput(e.target.value);
                    const val = Number(e.target.value);
                    const div = getCurrencyDivisor(draft.regional.currency);
                    if (Number.isFinite(val) && val >= 0) {
                      setDraft({
                        ...draft,
                        ordering: {
                          ...draft.ordering,
                          minOrderCents: Math.round(val * div),
                        },
                      });
                    }
                  }}
                  className="mt-1 w-full rounded-lg border border-[#D6D3CB] px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#57534E]">
                  Default Prep Time (min)
                </label>
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={draft.ordering.defaultPrepMinutes}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      ordering: {
                        ...draft.ordering,
                        defaultPrepMinutes: Math.max(1, Math.min(180, Number(e.target.value) || 1)),
                      },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-[#D6D3CB] px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#57534E]">
                  When Closed Behavior
                </label>
                <select
                  value={draft.ordering.closedOrderingPolicy}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      ordering: {
                        ...draft.ordering,
                        closedOrderingPolicy: e.target.value as 'BLOCK_ORDERS' | 'BROWSE_ONLY',
                      },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-3 py-2 text-xs"
                >
                  <option value="BLOCK_ORDERS">Block Checkout &amp; Show Closed Banner</option>
                  <option value="BROWSE_ONLY">Browse Menu Only (Disable Checkout)</option>
                </select>
              </div>
            </div>

            {/* Required Customer Info per Ordering Mode */}
            <div className="border-t border-[#E6E3DC] pt-4">
              <p className="text-xs font-bold text-[#18181B]">
                Required Guest Contact Fields by Ordering Mode
              </p>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                {(['DINE_IN', 'TAKEAWAY', 'PICKUP'] as OrderingMode[]).map((mode) => (
                  <div
                    key={mode}
                    className="space-y-2 rounded-lg border border-[#E6E3DC] bg-[#F8F7F4] p-3"
                  >
                    <p className="text-xs font-bold text-[#18181B]">
                      {ORDERING_MODE_LABELS[mode]}
                    </p>
                    {(
                      [
                        ['requireName', 'Require Name'],
                        ['requirePhone', 'Require Phone'],
                        ['requirePickupTime', 'Require Pickup Time'],
                      ] as const
                    ).map(([reqField, label]) => (
                      <label key={reqField} className="flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={draft.ordering.customerInfoConfig[mode][reqField]}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              ordering: {
                                ...draft.ordering,
                                customerInfoConfig: {
                                  ...draft.ordering.customerInfoConfig,
                                  [mode]: {
                                    ...draft.ordering.customerInfoConfig[mode],
                                    [reqField]: e.target.checked,
                                  },
                                },
                              },
                            })
                          }
                          className="h-3.5 w-3.5 accent-[#14532D]"
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                ))}
              </div>
            </div>

            {/* Visible Statuses */}
            <div className="border-t border-[#E6E3DC] pt-4">
              <p className="text-xs font-bold text-[#18181B]">
                Order Statuses Shown to Guests
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {ALL_STATUSES.map((st) => {
                  const checked = draft.ordering.visibleStatuses.includes(st);
                  return (
                    <label
                      key={st}
                      className="flex cursor-pointer items-center gap-1.5 rounded border border-[#E6E3DC] bg-[#F8F7F4] px-2.5 py-1.5 text-xs font-semibold"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? [...draft.ordering.visibleStatuses, st]
                            : draft.ordering.visibleStatuses.filter((s) => s !== st);
                          if (next.length === 0) return;
                          setDraft({
                            ...draft,
                            ordering: { ...draft.ordering, visibleStatuses: next },
                          });
                        }}
                        className="h-3.5 w-3.5 accent-[#14532D]"
                      />
                      {st}
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* SECTION: CURRENCY & DISPLAY */}
        {section === 'currency' && (
          <div className="space-y-5 rounded-xl border border-[#E6E3DC] bg-white p-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-[#57534E]">
                  Active Display Currency
                </label>
                <select
                  data-testid="settings-currency-select"
                  value={draft.regional.currency}
                  onChange={(e) => {
                    const nextCur = e.target.value as 'TND' | 'EUR' | 'USD';
                    const defaultDec = getCurrencyDecimals(nextCur) === 3 ? 3 : 2;
                    setDraft({
                      ...draft,
                      regional: {
                        ...draft.regional,
                        currency: nextCur,
                        currencyDecimals: defaultDec,
                      },
                    });
                  }}
                  className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-3 py-2 text-sm"
                >
                  <option value="TND">Tunisian Dinar (TND / DT)</option>
                  <option value="EUR">Euro (EUR / €)</option>
                  <option value="USD">US Dollar (USD / $)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#57534E]">
                  Decimal Places
                </label>
                <select
                  value={draft.regional.currencyDecimals}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      regional: {
                        ...draft.regional,
                        currencyDecimals: Number(e.target.value) === 2 ? 2 : 3,
                      },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-3 py-2 text-sm"
                >
                  <option value={3}>3 decimals (e.g. 5.500 DT)</option>
                  <option value={2}>2 decimals (e.g. $5.50)</option>
                </select>
              </div>
            </div>

            <div className="rounded-lg border border-[#E6E3DC] bg-[#F8F7F4] p-4 text-xs text-[#57534E]">
              <p className="font-semibold text-[#18181B]">
                Live Format Preview:{' '}
                <span className="font-mono text-[#14532D]">
                  {formatCents(
                    draft.regional.currency === 'TND' ? 6500 : 650,
                    draft.regional.currency,
                    draft.regional.currencyDecimals
                  )}
                </span>
              </p>
              <p className="mt-1.5 leading-relaxed">
                Historical orders permanently retain their original{' '}
                <span className="font-mono">currency_snapshot</span> and line totals, so changing
                the active currency never corrupts past revenue records.
              </p>
            </div>
          </div>
        )}

        {section === 'tax' && (
          <div
            data-testid="settings-tax-panel"
            className="space-y-6 rounded-xl border border-[#E6E3DC] bg-white p-6"
          >
            <div>
              <h3 className="text-base font-bold text-[#18181B]">Tax & Fees Settings</h3>
              <p className="mt-1 text-xs text-[#57534E]">
                Configure standard VAT rate, service fees, café contact phone, and official tax identifier (matricule fiscal) printed on compliant customer receipts.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-[#57534E]">
                  VAT Rate (%)
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="100"
                  data-testid="settings-vat-rate"
                  value={draft.tax.vatRatePercent}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      tax: { ...draft.tax, vatRatePercent: parseFloat(e.target.value) || 0 },
                    })
                  }
                  className="mt-1.5 w-full rounded-lg border border-[#D6D3CB] bg-white px-3 py-2 text-sm text-[#18181B] focus:border-[#14532D] focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-[#57534E]">
                  Standard VAT percentage (default 19%). Applied to pre-tax order amount.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#57534E]">
                  Service Fee Rate (%)
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="100"
                  data-testid="settings-service-fee-rate"
                  value={draft.tax.serviceFeeRatePercent}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      tax: { ...draft.tax, serviceFeeRatePercent: parseFloat(e.target.value) || 0 },
                    })
                  }
                  className="mt-1.5 w-full rounded-lg border border-[#D6D3CB] bg-white px-3 py-2 text-sm text-[#18181B] focus:border-[#14532D] focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-[#57534E]">
                  Optional service fee percentage (default 0%). Hidden from receipts when set to 0%.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#57534E]">
                  Café Phone
                </label>
                <input
                  type="text"
                  data-testid="settings-cafe-phone"
                  value={draft.tax.phone}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      tax: { ...draft.tax, phone: e.target.value },
                    })
                  }
                  placeholder="+216 71 234 567"
                  className="mt-1.5 w-full rounded-lg border border-[#D6D3CB] bg-white px-3 py-2 text-sm text-[#18181B] focus:border-[#14532D] focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-[#57534E]">
                  Direct café contact phone printed on customer receipts.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#57534E]">
                  Tax / VAT Number (Matricule Fiscal)
                </label>
                <input
                  type="text"
                  data-testid="settings-tax-number"
                  value={draft.tax.taxNumber}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      tax: { ...draft.tax, taxNumber: e.target.value },
                    })
                  }
                  placeholder="1428570/M/A/M/000"
                  className="mt-1.5 w-full rounded-lg border border-[#D6D3CB] bg-white px-3 py-2 text-sm text-[#18181B] font-mono focus:border-[#14532D] focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-[#57534E]">
                  Official Tunisian fiscal registration identifier (Matricule Fiscal) required on receipts.
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-[#E6E3DC] bg-[#F8F7F4] p-4 text-xs text-[#57534E]">
              <p className="font-semibold text-[#18181B]">Pricing Mathematics Formula:</p>
              <p className="mt-1 leading-relaxed">
                Pre-tax amount = Subtotal + Modifiers.<br />
                VAT = Pre-tax × VAT rate ({draft.tax.vatRatePercent}%).<br />
                Service fee = Pre-tax × Service fee rate ({draft.tax.serviceFeeRatePercent}%).<br />
                Total = Pre-tax + VAT + Service fee (rounded to 2 decimals, currency DT).
              </p>
            </div>
          </div>
        )}

        {/* SECTION: PAYMENT SETTINGS */}
        {section === 'payment' && (
          <div
            data-testid="settings-payment-panel"
            className="space-y-5 rounded-xl border border-[#E6E3DC] bg-white p-6"
          >
            {/* Clear Warning Banner */}
            <div
              role="note"
              data-testid="payment-live-warning"
              className="flex items-start gap-3 rounded-lg border border-[#B45309]/35 bg-[#FEF3C7]/60 p-4 text-xs text-[#78350F]"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" />
              <div className="space-y-1">
                <p className="font-bold text-[#92400E]">
                  Test / Sandbox Mode Only — No Live Keys Entered Now
                </p>
                <p className="leading-relaxed">
                  <strong>Live mode</strong> requires the café owner&apos;s own Konnect or Stripe
                  merchant account and live API keys. Right now this café runs in{' '}
                  <strong>Test / Sandbox mode</strong> with safe placeholder/sandbox keys so no real
                  cards are charged.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-[#57534E]">
                  Card Payment Gateway
                </label>
                <select
                  data-testid="settings-payment-gateway"
                  value={draft.payment.gateway}
                  onChange={(e) => {
                    const nextGateway = e.target.value as PaymentGateway;
                    const currPub = draft.payment.publishableKey;
                    const isPlaceholderPub =
                      !currPub ||
                      currPub === 'KONNECT_WALLET_TEST_PLACEHOLDER' ||
                      currPub === 'STRIPE_TEST_PUBLISHABLE_KEY_PLACEHOLDER';
                    setDraft({
                      ...draft,
                      payment: {
                        ...draft.payment,
                        gateway: nextGateway,
                        publishableKey: isPlaceholderPub
                          ? nextGateway === 'KONNECT'
                            ? 'KONNECT_WALLET_TEST_PLACEHOLDER'
                            : 'STRIPE_TEST_PUBLISHABLE_KEY_PLACEHOLDER'
                          : currPub,
                      },
                    });
                  }}
                  className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-3 py-2 text-sm"
                >
                  <option value="KONNECT">Konnect (Tunisia · TND / Millimes · Primary)</option>
                  <option value="STRIPE">Stripe (Fallback · Card Checkout)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#57534E]">
                  Gateway Mode (Default: Test)
                </label>
                <select
                  data-testid="settings-payment-mode"
                  value={draft.payment.mode}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      payment: {
                        ...draft.payment,
                        mode: e.target.value as PaymentMode,
                      },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-3 py-2 text-sm"
                >
                  <option value="TEST">Test / Sandbox mode (No real charges)</option>
                  <option value="LIVE">Live mode (Requires café owner&apos;s live keys)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 border-t border-[#E6E3DC] pt-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-[#57534E]">
                  {draft.payment.gateway === 'KONNECT'
                    ? 'Konnect Receiver Wallet ID / Publishable Key'
                    : 'Stripe Publishable Key'}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  data-testid="settings-payment-publishable-key"
                  value={draft.payment.publishableKey}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      payment: {
                        ...draft.payment,
                        publishableKey: e.target.value,
                      },
                    })
                  }
                  placeholder={
                    draft.payment.gateway === 'KONNECT'
                      ? 'KONNECT_WALLET_TEST_PLACEHOLDER'
                      : 'STRIPE_TEST_PUBLISHABLE_KEY_PLACEHOLDER'
                  }
                  className="mt-1 w-full rounded-lg border border-[#D6D3CB] px-3 py-2 font-mono text-xs"
                />
              </div>

              <div>
                <label className="flex items-center justify-between text-xs font-semibold text-[#57534E]">
                  <span>
                    {draft.payment.gateway === 'KONNECT'
                      ? 'Konnect Secret API Key'
                      : 'Stripe Secret Key'}
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#78716C]">
                    <Lock className="h-3 w-3" />
                    {draft.payment.secretKeyMasked || 'Not set'}
                  </span>
                </label>
                <input
                  type="password"
                  dir="ltr"
                  autoComplete="new-password"
                  data-testid="settings-payment-secret-key"
                  value={paymentSecretInput}
                  onChange={(e) => setPaymentSecretInput(e.target.value)}
                  placeholder="Leave blank to keep saved secret key"
                  className="mt-1 w-full rounded-lg border border-[#D6D3CB] px-3 py-2 font-mono text-xs"
                />
                <p className="mt-1 text-[11px] text-[#78716C]">
                  {draft.payment.hasRealKeys
                    ? 'Custom API keys saved (server-side only, never sent to guests).'
                    : 'Using placeholder sandbox key — hosted sandbox simulator is active.'}
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-[#E6E3DC] bg-[#F8F7F4] p-4 text-xs text-[#57534E]">
              <p className="font-bold text-[#18181B]">
                Hosted Card Checkout &amp; Sandbox Test Cards
              </p>
              <p className="mt-1 leading-relaxed">
                Guests selecting <strong>Pay by card now</strong> are redirected to the gateway&apos;s
                hosted checkout page so card numbers never touch or persist inside this app.
              </p>
              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div className="rounded border border-[#E6E3DC] bg-white px-2.5 py-2">
                  <p className="font-semibold text-[#15803D]">Authorised / Paid</p>
                  <p dir="ltr" className="mt-0.5 font-mono text-[11px] text-[#18181B]">
                    4242 4242 4242 4242
                  </p>
                </div>
                <div className="rounded border border-[#E6E3DC] bg-white px-2.5 py-2">
                  <p className="font-semibold text-[#B91C1C]">Declined / Failed</p>
                  <p dir="ltr" className="mt-0.5 font-mono text-[11px] text-[#18181B]">
                    4000 0000 0000 0002
                  </p>
                </div>
                <div className="rounded border border-[#E6E3DC] bg-white px-2.5 py-2">
                  <p className="font-semibold text-[#B45309]">Pending Confirmation</p>
                  <p dir="ltr" className="mt-0.5 font-mono text-[11px] text-[#18181B]">
                    4000 0000 0000 0119
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SECTION: PERSISTENCE STATUS */}
        {section === 'persistence' && (
          <div
            data-testid="settings-persistence-panel"
            className="space-y-6 rounded-xl border border-[#E6E3DC] bg-white p-6"
          >
            <div>
              <h2 className="text-lg font-bold text-[#18181B]">Persistence Status & Storage Inspector</h2>
              <p className="text-sm text-[#57534E]">
                Monitor local browser storage synchronization, active keys, and state counts.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-lg bg-[#F8F7F4] p-4 border border-[#E6E3DC]">
                <p className="text-xs font-semibold text-[#57534E] uppercase tracking-wider">Storage Mode</p>
                <p className="mt-1 text-sm font-bold text-[#18181B]">Local Browser Storage (localStorage) + Server-State Sync</p>
              </div>
              <div className="rounded-lg bg-[#F8F7F4] p-4 border border-[#E6E3DC]">
                <p className="text-xs font-semibold text-[#57534E] uppercase tracking-wider">Storage Key</p>
                <p className="mt-1 text-sm font-mono font-bold text-[#18181B]">smartmenu_persistent_state_v1</p>
              </div>
            </div>

            <div className="rounded-lg border border-[#F59E0B]/35 bg-[#FEF3C7]/60 p-4 text-xs text-[#78350F] flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309]" />
              <div className="space-y-1">
                <p className="font-bold text-[#92400E]">Honest Warning:</p>
                <p className="leading-relaxed">
                  This application persists data locally in browser <code className="font-mono bg-white/60 px-1 py-0.5 rounded">localStorage</code> and SQLite file storage within this preview environment. It is not a hosted enterprise database backend for a real commercial café deployment. Clearing browser site data or cookies will reset local storage.
                </p>
              </div>
            </div>

            <div className="pt-4 border-t border-[#E6E3DC] flex items-center justify-between">
              <p className="text-xs text-[#57534E]">
                Staff Session Mechanism: 24-hour expiring token stored in secure <code className="font-mono">localStorage</code> with automatic revocation checks.
              </p>
              <button
                type="button"
                onClick={() => {
                  const raw = window.localStorage.getItem('smartmenu_persistent_state_v1');
                  if (!raw) {
                    alert('No state found in localStorage');
                    return;
                  }
                  const blob = new Blob([raw], { type: 'application/json' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'smartmenu_state_backup.json';
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="rounded-lg border border-[#D6D3CB] bg-white px-4 py-2 text-xs font-semibold text-[#18181B] hover:bg-[#F8F7F4]"
              >
                Export JSON Backup
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Confirmation Modal: Apply Business Type Preset */}
      {presetTarget && mergePlan && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-[#E6E3DC] bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold text-[#18181B]">
              Apply {BUSINESS_TYPE_LABELS[presetTarget]} Preset?
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-[#57534E]">
              Existing products, orders, and custom categories are preserved. Only missing starter
              categories will be appended.
            </p>

            <div className="mt-4 space-y-2 rounded-lg border border-[#E6E3DC] bg-[#F8F7F4] p-3 text-xs">
              <p className="font-semibold text-[#18181B]">
                Categories to add ({mergePlan.categoriesToAdd.length}):
              </p>
              {mergePlan.categoriesToAdd.length === 0 ? (
                <p className="text-[#57534E]">All preset categories already exist.</p>
              ) : (
                <p className="font-medium text-[#14532D]">{mergePlan.categoriesToAdd.join(', ')}</p>
              )}
            </div>

            <div className="mt-4 space-y-2 text-xs">
              <label className="flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={presetApplyCats}
                  onChange={(e) => setPresetApplyCats(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#14532D]"
                />
                Merge missing starter categories
              </label>
              <label className="flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={presetApplyPrep}
                  onChange={(e) => setPresetApplyPrep(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#14532D]"
                />
                Set default prep time to {mergePlan.defaultPrepMinutes} min
              </label>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPresetTarget(null)}
                className="rounded-lg border border-[#D6D3CB] px-4 py-2 text-xs font-semibold text-[#57534E]"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="confirm-apply-preset"
                disabled={saving}
                onClick={handleApplyPresetConfirmed}
                className="rounded-lg bg-[#14532D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F3F22]"
              >
                {saving ? 'Applying...' : 'Confirm & Apply'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unsaved Changes Confirmation Modal */}
      {pendingSection && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-sm rounded-xl border border-[#E6E3DC] bg-white p-6 shadow-xl">
            <div className="flex items-center gap-2 text-[#B45309]">
              <AlertTriangle className="h-5 w-5" />
              <h3 className="text-base font-bold text-[#18181B]">Unsaved Changes</h3>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[#57534E]">
              You have unsaved edits in this settings section. Discard them and switch sections?
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingSection(null)}
                className="rounded-lg border border-[#D6D3CB] px-3.5 py-2 text-xs font-semibold text-[#18181B]"
              >
                Stay Here
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = pendingSection;
                  handleDiscardSection();
                  setPendingSection(null);
                  setSection(target);
                }}
                className="rounded-lg bg-[#DC2626] px-3.5 py-2 text-xs font-semibold text-white"
              >
                Discard &amp; Switch
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
