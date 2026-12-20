import React, { useMemo, useState } from 'react';
import {
  Clock,
  Coffee,
  CreditCard,
  Gift,
  Globe,
  Instagram,
  MapPin,
  Megaphone,
  Minus,
  Pencil,
  Phone,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CategoryDto,
  LoyaltyAccountDto,
  LoyaltyTransactionDto,
  OrderDto,
  OrderingMode,
  PaymentMethod,
  ProductAllergenInfo,
  ProductNutritionInfo,
  ProductDto,
  RestaurantDto,
  TableSessionInfo,
} from '../lib/types';
import { evaluateBusinessAvailability } from '../shared/businessHours';
import {
  formatEnjoyFooter,
  getTextDir,
  GUEST_I18N,
  resolveLocalizedCategory,
  resolveLocalizedProduct,
  resolveLocalizedProductName,
  type GuestCopy,
  type LangCode,
} from '../shared/i18n';
import { computeEarnedLoyaltyPoints } from '../shared/loyaltyRules';
import {
  buildModifierKey,
  computeModifierExtraCents,
  formatSelectedModifiersText,
  getModifierGroupsForProduct,
  type SelectedModifiersState,
} from '../shared/modifiers';
import { computeOrderPrepProgress, type PrepUrgency } from '../shared/orderProgress';
import { formatCents } from '../shared/orderRules';
import { FONT_FAMILY_CSS } from '../shared/restaurantSettings';
import { CustomerLoyaltyPanel } from './CustomerLoyaltyPanel';
import { GuestReceiptCard } from './GuestReceiptCard';
import { ProductModifierModal } from './ProductModifierModal';

function formatGuestAllergens(allergens: ProductAllergenInfo | undefined, t: GuestCopy): string {
  if (!allergens) return t.notSpecified;
  const list: string[] = [];
  if (allergens.milk) list.push(t.milk);
  if (allergens.gluten) list.push(t.gluten);
  if (allergens.nuts) list.push(t.nuts);
  if (allergens.egg) list.push(t.egg);
  if (allergens.soy) list.push(t.soy);
  if (allergens.other && allergens.other.trim()) list.push(allergens.other.trim());
  if (list.length === 0) return t.notSpecified;
  return list.join(', ');
}

function formatGuestNutrition(nutrition: ProductNutritionInfo | undefined, t: GuestCopy): string {
  if (!nutrition) return t.notSpecified;
  const parts: string[] = [];
  if (nutrition.calories !== undefined && nutrition.calories !== null && nutrition.calories > 0) {
    parts.push(`${nutrition.calories} kcal`);
  }
  if (nutrition.proteinG !== undefined && nutrition.proteinG !== null && nutrition.proteinG > 0) {
    parts.push(`P: ${nutrition.proteinG}g`);
  }
  if (nutrition.carbsG !== undefined && nutrition.carbsG !== null && nutrition.carbsG > 0) {
    parts.push(`C: ${nutrition.carbsG}g`);
  }
  if (nutrition.fatG !== undefined && nutrition.fatG !== null && nutrition.fatG > 0) {
    parts.push(`F: ${nutrition.fatG}g`);
  }
  if (nutrition.notes && nutrition.notes.trim()) {
    parts.push(nutrition.notes.trim());
  }
  if (parts.length === 0) return t.notSpecified;
  return parts.join(' · ');
}

export interface CustomerCartEntry {
  product: ProductDto;
  quantity: number;
  notes: string;
  isReward: boolean;
  modifiers?: SelectedModifiersState;
}

export interface CustomerOrderSubmissionInput {
  orderingMode: OrderingMode;
  customerName: string;
  customerPhone: string;
  pickupInfo: string;
  paymentMethod: PaymentMethod;
}

interface CustomerMenuContentProps {
  restaurant: RestaurantDto;
  session: TableSessionInfo;
  tableToken: string | null;
  categories: CategoryDto[];
  products: ProductDto[];
  orders: OrderDto[];
  loadingMenu?: boolean;
  socketConnected?: boolean;
  nowMs?: number;
  error?: string | null;
  submitMessage?: string | null;
  cart: Record<string, CustomerCartEntry>;
  customerNotes: string;
  submitting?: boolean;
  activeTab: 'menu' | 'tracker';
  loyaltyAccount: LoyaltyAccountDto | null;
  loyaltyTransactions: LoyaltyTransactionDto[];
  reservedRewardPoints: number;
  pointsAvailableAfterCart: number;
  previewMode?: boolean;
  lang?: LangCode;
  onChangeLang?: (lang: LangCode) => void;
  onTabChange: (tab: 'menu' | 'tracker') => void;
  onRenewSession?: () => void;
  onRefreshOrders?: () => void;
  onUpdateCartQty: (
    product: ProductDto,
    delta: number,
    isReward?: boolean,
    modifiers?: SelectedModifiersState
  ) => void;
  onUpdateCartEntryQty?: (entryKey: string, delta: number) => void;
  onEditCartEntryModifiers?: (entryKey: string, nextModifiers: SelectedModifiersState) => void;
  onUpdateItemNotes: (entryKey: string, notes: string) => void;
  onChangeCustomerNotes: (notes: string) => void;
  onSubmitOrder: (info: CustomerOrderSubmissionInput) => void;
  onRetryCardPayment?: (orderId: string) => Promise<void>;
  onSwitchToCash?: (orderId: string) => Promise<void>;
  onCancelOrder?: (orderId: string) => Promise<void>;
  onModifyOrder?: (
    orderId: string,
    payload: { customerNotes?: string; pickupInfo?: string }
  ) => Promise<void>;
  onAccountLoaded?: (account: LoyaltyAccountDto, transactions: LoyaltyTransactionDto[]) => void;
  onSignOutMember?: () => void;
}

const TRACKER_BAR_COLOR: Record<PrepUrgency, string> = {
  on_track: 'bg-[#14532D]',
  due_soon: 'bg-[#D97706]',
  overdue: 'bg-[#DC2626]',
  ready: 'bg-[#15803D]',
};

export function makeCartItemKey(
  productId: string,
  isReward: boolean,
  modifiers?: SelectedModifiersState
): string {
  const modKey = modifiers ? buildModifierKey(modifiers) : '';
  return modKey
    ? `${productId}:${isReward ? 'reward' : 'paid'}:${modKey}`
    : `${productId}:${isReward ? 'reward' : 'paid'}`;
}

export const CustomerMenuContent: React.FC<CustomerMenuContentProps> = ({
  restaurant,
  session,
  tableToken,
  categories,
  products,
  orders,
  loadingMenu = false,
  socketConnected = true,
  nowMs = Date.now(),
  error,
  submitMessage,
  cart,
  customerNotes,
  submitting = false,
  activeTab,
  loyaltyAccount,
  loyaltyTransactions,
  reservedRewardPoints,
  pointsAvailableAfterCart,
  previewMode = false,
  lang: controlledLang,
  onChangeLang,
  onTabChange,
  onRenewSession,
  onRefreshOrders,
  onUpdateCartQty,
  onUpdateCartEntryQty,
  onEditCartEntryModifiers,
  onUpdateItemNotes,
  onChangeCustomerNotes,
  onSubmitOrder,
  onRetryCardPayment,
  onSwitchToCash,
  onCancelOrder,
  onModifyOrder,
  onAccountLoaded,
  onSignOutMember,
}) => {
  const { appearance, ordering } = restaurant;
  const [fallbackLang, setFallbackLang] = useState<LangCode>(restaurant.defaultLanguage);
  const requestedLang = controlledLang ?? fallbackLang;
  const effectiveLang: LangCode = restaurant.enabledLanguages.includes(requestedLang)
    ? requestedLang
    : restaurant.defaultLanguage;
  const t = GUEST_I18N[effectiveLang] ?? GUEST_I18N.en;

  const handleSelectLang = (nextLang: LangCode) => {
    setFallbackLang(nextLang);
    onChangeLang?.(nextLang);
  };

  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [onlyFeatured, setOnlyFeatured] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Ordering mode & dynamic customer info fields
  const defaultMode: OrderingMode = ordering.enabledModes[0] ?? 'DINE_IN';
  const [selectedMode, setSelectedMode] = useState<OrderingMode>(defaultMode);
  const effectiveMode: OrderingMode = ordering.enabledModes.includes(selectedMode)
    ? selectedMode
    : defaultMode;
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [pickupInfo, setPickupInfo] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH_ON_DELIVERY');

  // Modifier customization modal state
  const [modifierModal, setModifierModal] = useState<{
    product: ProductDto;
    categoryName?: string;
    isReward: boolean;
    entryKey?: string;
    initialModifiers?: SelectedModifiersState;
  } | null>(null);

  // Expanded receipt in order tracker
  const [expandedReceiptOrderId, setExpandedReceiptOrderId] = useState<string | null>(null);

  // Pending order edit / cancel state
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [editOrderNotes, setEditOrderNotes] = useState('');
  const [editOrderPickup, setEditOrderPickup] = useState('');
  const [orderActionId, setOrderActionId] = useState<string | null>(null);

  const systemPrefersDark =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark =
    appearance.themeMode === 'dark' || (appearance.themeMode === 'auto' && systemPrefersDark);

  const availability = useMemo(
    () =>
      evaluateBusinessAvailability({
        timezone: restaurant.timezone,
        restaurantStatus: restaurant.status,
        schedule: restaurant.businessHours,
        holidays: restaurant.holidays,
        nowMs,
      }),
    [restaurant.timezone, restaurant.status, restaurant.businessHours, restaurant.holidays, nowMs]
  );

  const cartEntries = Object.entries(cart);
  const vatRate = restaurant.tax?.vatRatePercent ?? 19;
  const serviceFeeRate = restaurant.tax?.serviceFeeRatePercent ?? 0;
  const isTnd = (restaurant.currency || 'TND').toUpperCase() === 'TND';
  const { baseSubtotalCents, modifiersSubtotalCents, cartTotalCents, vatCartCents, serviceFeeCartCents, finalCartTotalCents } = useMemo(() => {
    let base = 0;
    let modExtra = 0;
    for (const [, entry] of cartEntries) {
      if (entry.isReward) continue;
      base += entry.product.priceCents * entry.quantity;
      modExtra += (entry.modifiers ? computeModifierExtraCents(entry.modifiers) : 0) * entry.quantity;
    }
    const preTax = base + modExtra;
    const vat = isTnd
      ? Math.round((preTax * (vatRate / 100)) / 10) * 10
      : Math.round(preTax * (vatRate / 100));
    const serviceFee = isTnd
      ? Math.round((preTax * (serviceFeeRate / 100)) / 10) * 10
      : Math.round(preTax * (serviceFeeRate / 100));
    const total = preTax + vat + serviceFee;
    return {
      baseSubtotalCents: base,
      modifiersSubtotalCents: modExtra,
      cartTotalCents: preTax,
      vatCartCents: vat,
      serviceFeeCartCents: serviceFee,
      finalCartTotalCents: total,
    };
  }, [cartEntries, vatRate, serviceFeeRate, isTnd]);

  const cartItemCount = useMemo(
    () => cartEntries.reduce((sum, [, entry]) => sum + entry.quantity, 0),
    [cartEntries]
  );

  const estimatedPointsEarned = useMemo(
    () =>
      loyaltyAccount && ordering.loyaltyEnabled
        ? computeEarnedLoyaltyPoints(cartTotalCents, restaurant.currency)
        : 0,
    [loyaltyAccount, ordering.loyaltyEnabled, cartTotalCents, restaurant.currency]
  );

  const productsById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );
  const categoriesById = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCategory !== 'ALL' && p.categoryId !== selectedCategory) return false;
      if (onlyFeatured && !p.isFeatured) return false;
      if (q) {
        const loc = resolveLocalizedProduct(p, effectiveLang);
        const matchesOriginal =
          p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q);
        const matchesLocalized =
          loc.name.toLowerCase().includes(q) || loc.description.toLowerCase().includes(q);
        if (!matchesOriginal && !matchesLocalized) {
          return false;
        }
      }
      return true;
    });
  }, [products, selectedCategory, onlyFeatured, searchQuery, effectiveLang]);

  const activeCategoryObj =
    selectedCategory !== 'ALL'
      ? categories.find((c) => c.id === selectedCategory) ?? null
      : null;
  const activeCategoryLocalized = activeCategoryObj
    ? resolveLocalizedCategory(activeCategoryObj, effectiveLang)
    : null;

  const hasFeaturedProducts = useMemo(() => products.some((p) => p.isFeatured), [products]);

  const modeRequirement = ordering.customerInfoConfig[effectiveMode];
  const minOrderRemaining = Math.max(0, ordering.minOrderCents - cartTotalCents);
  const hasActiveOrderBlock =
    !ordering.allowMultipleOrders && orders.some((o) => o.status !== 'CANCELLED');

  const canPlaceOrder =
    !previewMode &&
    availability.isOpen &&
    cartEntries.length > 0 &&
    minOrderRemaining === 0 &&
    !hasActiveOrderBlock &&
    (!modeRequirement.requireName || customerName.trim().length > 0) &&
    (!modeRequirement.requirePhone || customerPhone.trim().length > 0) &&
    (!modeRequirement.requirePickupTime || pickupInfo.trim().length > 0);

  // Dynamic CSS custom properties strictly scoped to the Guest Menu container
  const scopedCssVars = {
    '--guest-primary': appearance.primaryColor,
    '--guest-primary-text': isDark ? '#6EE7B7' : appearance.primaryColor,
    '--guest-open-text': isDark ? '#6EE7B7' : '#15803D',
    '--guest-secondary': appearance.secondaryColor,
    '--guest-accent': appearance.accentColor,
    '--guest-bg': isDark ? '#111114' : appearance.backgroundColor,
    '--guest-surface': isDark ? '#1B1B20' : '#FFFFFF',
    '--guest-surface-muted': isDark ? '#24242B' : '#EFECE6',
    '--guest-border': isDark ? '#2E2E38' : '#E6E3DC',
    '--guest-text': isDark ? '#F4F4F5' : appearance.textColor,
    '--guest-text-muted': isDark ? '#A1A1AA' : '#57534E',
    '--guest-heading-font': FONT_FAMILY_CSS[appearance.headingFont],
    '--guest-body-font': FONT_FAMILY_CSS[appearance.bodyFont],
  } as React.CSSProperties;

  const cardSurfaceClass =
    appearance.cardStyle === 'elevated'
      ? 'border border-[var(--guest-border)] bg-[var(--guest-surface)] shadow-sm'
      : appearance.cardStyle === 'bordered'
        ? 'border-2 border-[var(--guest-border)] bg-[var(--guest-surface)]'
        : 'border-b border-[var(--guest-border)] bg-[var(--guest-surface)]';

  const densityPadClass = appearance.density === 'compact' ? 'p-3' : 'p-4';
  const imageRadiusClass =
    appearance.imageStyle === 'square' ? 'rounded-none' : 'rounded-lg';

  const visibleStatusesSet = new Set(ordering.visibleStatuses);

  const renderCategoryNavigation = () => {
    if (appearance.categoryNavStyle === 'dropdown') {
      return (
        <select
          aria-label="Filter menu categories"
          value={selectedCategory}
          onChange={(e) => setSelectedCategory(e.target.value)}
          className="rounded-lg border border-[var(--guest-border)] bg-[var(--guest-surface)] px-3 py-2 text-xs font-semibold text-[var(--guest-text)] focus:outline-none"
        >
          <option value="ALL">{t.allItems}</option>
          {categories.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {resolveLocalizedCategory(cat, effectiveLang).name}
            </option>
          ))}
        </select>
      );
    }

    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setSelectedCategory('ALL')}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
            selectedCategory === 'ALL'
              ? 'bg-[var(--guest-primary)] text-white'
              : 'bg-[var(--guest-surface-muted)] text-[var(--guest-text-muted)] hover:text-[var(--guest-text)]'
          }`}
        >
          {t.allItems}
        </button>
        {categories.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setSelectedCategory(cat.id)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              selectedCategory === cat.id
                ? 'bg-[var(--guest-primary)] text-white'
                : 'bg-[var(--guest-surface-muted)] text-[var(--guest-text-muted)] hover:text-[var(--guest-text)]'
            }`}
          >
            {resolveLocalizedCategory(cat, effectiveLang).name}
          </button>
        ))}
        {hasFeaturedProducts && (
          <button
            type="button"
            onClick={() => setOnlyFeatured((prev) => !prev)}
            className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              onlyFeatured
                ? 'bg-[var(--guest-accent)] text-white'
                : 'border border-[var(--guest-border)] bg-[var(--guest-surface)] text-[var(--guest-text-muted)]'
            }`}
          >
            <Sparkles className="h-3 w-3" />
            {t.featured}
          </button>
        )}
      </div>
    );
  };

  return (
    <div
      dir={getTextDir(effectiveLang)}
      lang={effectiveLang}
      data-testid="customer-menu-root"
      data-theme-mode={isDark ? 'dark' : 'light'}
      style={scopedCssVars}
      className={`${isDark ? 'dark ' : ''}min-h-[480px] bg-[var(--guest-bg)] text-[var(--guest-text)] [font-family:var(--guest-body-font)] transition-colors`}
    >
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {/* Optional Cover Image */}
        {restaurant.coverUrl && appearance.headerLayout !== 'compact' && (
          <div className="mb-5 h-36 w-full overflow-hidden rounded-xl border border-[var(--guest-border)] sm:h-44">
            <img
              src={restaurant.coverUrl}
              alt={restaurant.name || 'Venue banner'}
              className="h-full w-full object-cover"
            />
          </div>
        )}

        {/* Venue Header obeying layout, logoPosition & visibility controls */}
        <header
          className={`flex flex-col gap-4 border-b border-[var(--guest-border)] pb-5 ${
            appearance.headerLayout === 'centered'
              ? 'items-center text-center'
              : 'justify-between md:flex-row md:items-end'
          }`}
        >
          <div
            className={`flex flex-col gap-3 ${
              appearance.headerLayout === 'centered' ? 'items-center' : 'sm:flex-row sm:items-center'
            }`}
          >
            {restaurant.logoUrl && appearance.logoPosition !== 'hidden' && (
              <div
                className={`h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-[var(--guest-border)] bg-[var(--guest-surface)] ${
                  appearance.logoPosition === 'center' && appearance.headerLayout !== 'centered'
                    ? 'sm:order-2'
                    : ''
                }`}
              >
                <img
                  src={restaurant.logoUrl}
                  alt={restaurant.name || 'Logo'}
                  className="h-full w-full object-cover"
                />
              </div>
            )}

            <div>
              <div
                className={`flex flex-wrap items-center gap-2 text-xs text-[var(--guest-text-muted)] ${
                  appearance.headerLayout === 'centered' ? 'justify-center' : ''
                }`}
              >
                <span className="font-semibold text-[var(--guest-primary-text)]">
                  {session.tableLabel}
                </span>
                <span aria-hidden="true">·</span>
                <span>{t.seatsLabel(session.seats)}</span>
                <span aria-hidden="true">·</span>
                <span
                  data-testid="guest-open-status-badge"
                  className={`font-semibold ${
                    availability.isOpen ? 'text-[var(--guest-open-text)]' : 'text-[#DC2626]'
                  }`}
                >
                  {availability.isOpen ? t.openNow : t.closedNow}
                </span>
                {!previewMode && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{socketConnected ? t.liveConnection : t.reconnecting}</span>
                  </>
                )}
              </div>

              {restaurant.showName && restaurant.name && (
                <h1 className="mt-1 text-2xl font-bold tracking-tight text-[var(--guest-text)] [font-family:var(--guest-heading-font)] sm:text-3xl">
                  {restaurant.name}
                </h1>
              )}
              {restaurant.tagline && (
                <p className="mt-0.5 text-sm text-[var(--guest-text-muted)]">
                  {restaurant.tagline}
                </p>
              )}
              {restaurant.description && appearance.headerLayout !== 'compact' && (
                <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[var(--guest-text-muted)]">
                  {restaurant.description}
                </p>
              )}

              {(restaurant.address || restaurant.phone || restaurant.website || restaurant.socialLinks) && (
                <div
                  className={`mt-2 flex flex-wrap items-center gap-3 text-xs text-[var(--guest-text-muted)] ${
                    appearance.headerLayout === 'centered' ? 'justify-center' : ''
                  }`}
                >
                  {restaurant.address && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 text-[var(--guest-primary-text)]" />
                      {restaurant.address}
                    </span>
                  )}
                  {restaurant.phone && (
                    <span dir="ltr" className="inline-flex items-center gap-1 font-mono">
                      <Phone className="h-3.5 w-3.5 text-[var(--guest-primary-text)]" />
                      {restaurant.phone}
                    </span>
                  )}
                  {restaurant.socialLinks?.instagram && (
                    <span dir="ltr" className="inline-flex items-center gap-1">
                      <Instagram className="h-3.5 w-3.5 text-[var(--guest-accent)]" />
                      {restaurant.socialLinks.instagram}
                    </span>
                  )}
                  {restaurant.website && (
                    <span dir="ltr" className="inline-flex items-center gap-1">
                      <Globe className="h-3.5 w-3.5 text-[var(--guest-primary-text)]" />
                      {restaurant.website}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {restaurant.enabledLanguages.length > 1 && (
              <div
                aria-label="Language switcher"
                className="inline-flex rounded-lg border border-[var(--guest-border)] bg-[var(--guest-surface)] p-0.5"
              >
                {restaurant.enabledLanguages.map((langCode) => (
                  <button
                    key={langCode}
                    type="button"
                    data-testid={`guest-lang-${langCode}`}
                    onClick={() => handleSelectLang(langCode)}
                    className={`rounded-md px-2 py-1 text-[11px] font-bold uppercase transition-colors ${
                      effectiveLang === langCode
                        ? 'bg-[var(--guest-primary)] text-white'
                        : 'text-[var(--guest-text-muted)] hover:text-[var(--guest-text)]'
                    }`}
                  >
                    {langCode}
                  </button>
                ))}
              </div>
            )}

            <div className="inline-flex rounded-lg bg-[var(--guest-surface-muted)] p-1">
              <button
                type="button"
                onClick={() => onTabChange('menu')}
                className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'menu'
                    ? 'bg-[var(--guest-surface)] text-[var(--guest-text)] shadow-sm'
                    : 'text-[var(--guest-text-muted)] hover:text-[var(--guest-text)]'
                }`}
              >
                {t.menu}
              </button>
              <button
                type="button"
                onClick={() => onTabChange('tracker')}
                className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'tracker'
                    ? 'bg-[var(--guest-surface)] text-[var(--guest-text)] shadow-sm'
                    : 'text-[var(--guest-text-muted)] hover:text-[var(--guest-text)]'
                }`}
              >
                {t.orders} ({orders.length})
              </button>
            </div>

            {onRenewSession && !previewMode && (
              <button
                type="button"
                onClick={onRenewSession}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--guest-border)] bg-[var(--guest-surface)] px-3 py-2 text-xs font-medium text-[var(--guest-text)] hover:opacity-90 whitespace-nowrap shrink-0"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {t.extendSession}
              </button>
            )}
          </div>
        </header>

        {/* Welcome & Announcement Banners */}
        {(restaurant.welcomeMessage || restaurant.announcementMessage || !availability.isOpen) && (
          <div className="mt-4 space-y-2.5">
            {!availability.isOpen && (
              <div
                role="status"
                data-testid="guest-closed-banner"
                className="flex flex-col justify-between gap-2 rounded-xl border border-[#DC2626]/30 bg-[#DC2626]/10 px-4 py-3 text-xs sm:flex-row sm:items-center"
              >
                <div>
                  <p className="font-bold text-[#DC2626]">
                    {t.closedNow} ·{' '}
                    {availability.reason === 'INACTIVE'
                      ? t.disabledCafeBanner
                      : availability.message}
                  </p>
                  <p className="mt-0.5 text-[var(--guest-text-muted)]">{t.browseOnlyClosed}</p>
                </div>
                {availability.todayHoursLabel && (
                  <span className="font-mono font-semibold text-[var(--guest-text)]">
                    {availability.todayHoursLabel}
                  </span>
                )}
              </div>
            )}

            {restaurant.announcementMessage && (
              <div className="flex items-center gap-2.5 rounded-xl border border-[var(--guest-accent)]/30 bg-[var(--guest-accent)]/10 px-4 py-2.5 text-xs font-medium text-[var(--guest-text)]">
                <Megaphone className="h-4 w-4 shrink-0 text-[var(--guest-accent)]" />
                <span>{restaurant.announcementMessage}</span>
              </div>
            )}

            {restaurant.welcomeMessage && (
              <p className="text-xs font-medium text-[var(--guest-text-muted)]">
                {restaurant.welcomeMessage}
              </p>
            )}
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mt-5 rounded-lg border border-[#DC2626]/30 bg-[#DC2626]/10 px-4 py-3 text-sm text-[#DC2626]"
          >
            {error}
          </div>
        )}

        {submitMessage && (
          <div
            role="status"
            className="mt-5 rounded-lg border border-[var(--guest-primary)]/30 bg-[var(--guest-primary)]/10 px-4 py-3 text-sm font-medium text-[var(--guest-primary-text)]"
          >
            {submitMessage}
          </div>
        )}

        {/* Customer Loyalty Section (gated by ordering.loyaltyEnabled) */}
        {ordering.loyaltyEnabled &&
          (previewMode ? (
            <div className="mt-5 rounded-xl border border-[var(--guest-border)] bg-[var(--guest-surface)] p-4 text-xs text-[var(--guest-text-muted)]">
              <span className="font-semibold text-[var(--guest-primary-text)]">
                {t.loyaltyEnabledPreview}
              </span>
            </div>
          ) : (
            tableToken &&
            onAccountLoaded &&
            onSignOutMember && (
              <CustomerLoyaltyPanel
                tableToken={tableToken}
                currency={restaurant.currency}
                lang={effectiveLang}
                account={loyaltyAccount}
                transactions={loyaltyTransactions}
                reservedRewardPoints={reservedRewardPoints}
                onAccountLoaded={onAccountLoaded}
                onSignOutMember={onSignOutMember}
              />
            )
          ))}

        {activeTab === 'menu' ? (
          <div className={`mt-6 grid grid-cols-1 gap-8 ${previewMode ? '' : 'lg:grid-cols-12'}`}>
            {/* Sidebar Navigation Layout Option */}
            {appearance.categoryNavStyle === 'sidebar' && (
              <aside className={previewMode ? '' : 'lg:col-span-3'}>
                <div className="sticky top-20 space-y-1 rounded-xl border border-[var(--guest-border)] bg-[var(--guest-surface)] p-3">
                  <button
                    type="button"
                    onClick={() => setSelectedCategory('ALL')}
                    className={`block w-full rounded-lg px-3 py-2 text-start text-xs font-semibold transition-colors ${
                      selectedCategory === 'ALL'
                        ? 'bg-[var(--guest-primary)] text-white'
                        : 'text-[var(--guest-text-muted)] hover:bg-[var(--guest-surface-muted)]'
                    }`}
                  >
                    {t.allItems}
                  </button>
                  {categories.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedCategory(cat.id)}
                      className={`block w-full rounded-lg px-3 py-2 text-start text-xs font-semibold transition-colors ${
                        selectedCategory === cat.id
                          ? 'bg-[var(--guest-primary)] text-white'
                          : 'text-[var(--guest-text-muted)] hover:bg-[var(--guest-surface-muted)]'
                      }`}
                    >
                      {resolveLocalizedCategory(cat, effectiveLang).name}
                    </button>
                  ))}
                </div>
              </aside>
            )}

            <div
              className={
                previewMode
                  ? ''
                  : appearance.categoryNavStyle === 'sidebar'
                    ? 'lg:col-span-5'
                    : 'lg:col-span-8'
              }
            >
              <div className={`flex flex-col gap-3 ${previewMode ? '' : 'md:flex-row md:items-start md:justify-between'}`}>
                {appearance.categoryNavStyle !== 'sidebar' ? renderCategoryNavigation() : <div />}

                <div className={`relative w-full shrink-0 ${previewMode ? '' : 'md:w-64'}`}>
                  <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--guest-text-muted)]" />
                  <input
                    type="search"
                    aria-label={t.searchPlaceholder}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={t.searchPlaceholder}
                    className="w-full rounded-lg border border-[var(--guest-border)] bg-[var(--guest-surface)] py-2 ps-9 pe-3 text-sm text-[var(--guest-text)] focus:border-[var(--guest-primary)] focus:outline-none"
                  />
                </div>
              </div>

              {activeCategoryObj &&
                activeCategoryLocalized &&
                (activeCategoryLocalized.description || activeCategoryObj.imageUrl) && (
                <div className="mt-4 flex items-center gap-3 rounded-xl border border-[var(--guest-border)] bg-[var(--guest-surface)] p-3">
                  {activeCategoryObj.imageUrl && (
                    <img
                      src={activeCategoryObj.imageUrl}
                      alt={activeCategoryLocalized.name}
                      className="h-12 w-12 rounded-lg object-cover"
                    />
                  )}
                  <div>
                    <p className="text-sm font-bold [font-family:var(--guest-heading-font)]">
                      {activeCategoryLocalized.name}
                    </p>
                    {activeCategoryLocalized.description && (
                      <p className="text-xs text-[var(--guest-text-muted)]">
                        {activeCategoryLocalized.description}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {loadingMenu ? (
                <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2">
                  {[1, 2, 3, 4].map((n) => (
                    <div
                      key={n}
                      className="h-64 animate-pulse rounded-xl border border-[var(--guest-border)] bg-[var(--guest-surface)]"
                    />
                  ))}
                </div>
              ) : filteredProducts.length === 0 ? (
                <div className="mt-6 rounded-xl border border-[var(--guest-border)] bg-[var(--guest-surface)] p-8 text-center text-sm text-[var(--guest-text-muted)]">
                  {t.noMatchingItems}
                </div>
              ) : (
                <div
                  className={
                    appearance.layoutMode === 'list'
                      ? 'mt-5 space-y-3'
                      : `mt-5 grid grid-cols-1 ${
                          appearance.density === 'compact' ? 'gap-4' : 'gap-6'
                        } ${previewMode ? '' : 'sm:grid-cols-2'}`
                  }
                >
                  {filteredProducts.map((product) => {
                    const locProduct = resolveLocalizedProduct(product, effectiveLang);
                    const categoryName =
                      categoriesById.get(product.categoryId)?.name || product.categoryName || '';
                    const hasModifiers =
                      getModifierGroupsForProduct(product.id, product.name, categoryName).length > 0;
                    const paidEntries = cartEntries.filter(
                      ([, e]) => e.product.id === product.id && !e.isReward
                    );
                    const rewardEntries = cartEntries.filter(
                      ([, e]) => e.product.id === product.id && e.isReward
                    );
                    const paidInCart = paidEntries[0]?.[1];
                    const paidInCartKey = paidEntries[0]?.[0];
                    const paidQtyTotal = paidEntries.reduce((s, [, e]) => s + e.quantity, 0);
                    const paidTotalCents = paidEntries.reduce(
                      (s, [, e]) =>
                        s +
                        (e.product.priceCents +
                          (e.modifiers ? computeModifierExtraCents(e.modifiers) : 0)) *
                          e.quantity,
                      0
                    );
                    const rewardInCart = rewardEntries[0]?.[1];
                    const rewardInCartKey = rewardEntries[0]?.[0];
                    const rewardQtyTotal = rewardEntries.reduce((s, [, e]) => s + e.quantity, 0);

                    const rewardCost = product.rewardPointsCost ?? 0;
                    const hasRewardOption = ordering.loyaltyEnabled && rewardCost > 0;
                    const canRedeemOneMore =
                      Boolean(loyaltyAccount) &&
                      hasRewardOption &&
                      pointsAvailableAfterCart >= rewardCost;

                    const availabilityState =
                      product.availabilityStatus ??
                      (product.isAvailable ? 'AVAILABLE' : 'OUT_OF_STOCK');
                    const isOrderable =
                      availabilityState === 'AVAILABLE' &&
                      product.isAvailable &&
                      availability.isOpen &&
                      !previewMode;

                    const isListOrCompactImg =
                      appearance.layoutMode === 'list' || appearance.imageStyle === 'compact';

                    return (
                      <article
                        key={product.id}
                        data-testid={`customer-dish-card-${product.id}`}
                        className={`flex overflow-hidden rounded-xl transition-transform duration-150 ${cardSurfaceClass} ${
                          isListOrCompactImg ? 'flex-row items-stretch' : 'flex-col'
                        }`}
                      >
                        {appearance.showProductImages && (
                          <div
                            className={`overflow-hidden bg-[var(--guest-surface-muted)] shrink-0 ${
                              isListOrCompactImg
                                ? `w-28 sm:w-32 ${imageRadiusClass} m-2.5`
                                : `aspect-[4/3] w-full ${
                                    appearance.imageStyle === 'square' ? '' : ''
                                  }`
                            }`}
                          >
                            {product.imageUrl ? (
                              <img
                                src={product.imageUrl}
                                alt={locProduct.name}
                                referrerPolicy="no-referrer"
                                className={`h-full w-full object-cover ${
                                  isListOrCompactImg ? imageRadiusClass : ''
                                }`}
                              />
                            ) : (
                              <div className="flex h-full w-full flex-col items-center justify-center p-3 text-center">
                                <Coffee className="h-5 w-5 text-[var(--guest-text-muted)]" />
                              </div>
                            )}
                          </div>
                        )}

                        <div className={`flex flex-1 flex-col justify-between ${densityPadClass}`}>
                          <div>
                            <div className="flex items-start justify-between gap-3">
                              <div>
                                {product.isFeatured && (
                                  <span className="mb-1 inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[var(--guest-accent)]">
                                    <Sparkles className="h-3 w-3" />
                                    {t.featured}
                                  </span>
                                )}
                                <h2 className="text-base font-semibold text-[var(--guest-text)] [font-family:var(--guest-heading-font)]">
                                  {locProduct.name}
                                </h2>
                              </div>
                              <span
                                dir="ltr"
                                className="font-mono text-sm font-semibold text-[var(--guest-text)] tabular-nums shrink-0"
                              >
                                {formatCents(
                                  product.priceCents,
                                  restaurant.currency,
                                  restaurant.currencyDecimals
                                )}
                              </span>
                            </div>

                            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--guest-text-muted)]">
                              {appearance.showPrepTime && (
                                <span>
                                  {product.prepMinutes} {t.minUnit}
                                </span>
                              )}
                              {appearance.showDietaryTags && locProduct.dietaryTags && (
                                <>
                                  {appearance.showPrepTime && <span aria-hidden="true">·</span>}
                                  <span>{locProduct.dietaryTags}</span>
                                </>
                              )}
                              {hasRewardOption && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono font-semibold text-[var(--guest-primary-text)]">
                                    {rewardCost} {t.ptsUnit}
                                  </span>
                                </>
                              )}
                              {availabilityState !== 'AVAILABLE' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-semibold text-[#DC2626]">
                                    {availabilityState === 'TEMPORARILY_UNAVAILABLE'
                                      ? t.tempUnavailable
                                      : t.outOfStock}
                                  </span>
                                </>
                              )}
                            </div>

                            {appearance.showProductDescriptions && locProduct.description && (
                              <p className="mt-1.5 text-sm leading-relaxed text-[var(--guest-text-muted)]">
                                {locProduct.description}
                              </p>
                            )}

                            {/* Allergens & Nutrition info */}
                            <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[var(--guest-border)]/40 pt-2 text-[11px] text-[var(--guest-text-muted)]">
                              <span>
                                <strong className="text-[var(--guest-text)]">{t.allergens}:</strong>{' '}
                                {formatGuestAllergens(product.allergens, t)}
                              </span>
                              <span>
                                <strong className="text-[var(--guest-text)]">{t.nutrition}:</strong>{' '}
                                {formatGuestNutrition(product.nutrition, t)}
                              </span>
                            </div>
                          </div>

                          <div className="mt-3 space-y-2 border-t border-[var(--guest-border)] pt-2.5">
                            {availabilityState !== 'AVAILABLE' ? (
                              <span className="block text-xs font-medium text-[var(--guest-text-muted)]">
                                {availabilityState === 'TEMPORARILY_UNAVAILABLE'
                                  ? t.tempUnavailable
                                  : t.outOfStock}
                              </span>
                            ) : (
                              <>
                                {paidQtyTotal > 0 ? (
                                  <div className="space-y-2">
                                    <div className="flex w-full items-center justify-between">
                                      {paidEntries.length === 1 && paidInCart && paidInCartKey ? (
                                        <div className="flex items-center gap-2">
                                          <button
                                            type="button"
                                            aria-label={`Remove one ${locProduct.name}`}
                                            onClick={() =>
                                              onUpdateCartEntryQty
                                                ? onUpdateCartEntryQty(paidInCartKey, -1)
                                                : onUpdateCartQty(
                                                    product,
                                                    -1,
                                                    false,
                                                    paidInCart.modifiers
                                                  )
                                            }
                                            className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--guest-border)] text-[var(--guest-text)]"
                                          >
                                            <Minus className="h-3.5 w-3.5" />
                                          </button>
                                          <span className="w-6 text-center font-mono text-sm font-semibold tabular-nums">
                                            {paidQtyTotal}
                                          </span>
                                          <button
                                            type="button"
                                            aria-label={`Add one ${locProduct.name}`}
                                            disabled={!isOrderable}
                                            onClick={() =>
                                              onUpdateCartEntryQty
                                                ? onUpdateCartEntryQty(paidInCartKey, 1)
                                                : onUpdateCartQty(
                                                    product,
                                                    1,
                                                    false,
                                                    paidInCart.modifiers
                                                  )
                                            }
                                            className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--guest-border)] text-[var(--guest-text)] disabled:opacity-40"
                                          >
                                            <Plus className="h-3.5 w-3.5" />
                                          </button>
                                        </div>
                                      ) : (
                                        <span className="font-mono text-xs font-semibold text-[var(--guest-text)] tabular-nums">
                                          {t.itemCountLabel(paidQtyTotal)}
                                        </span>
                                      )}
                                      <span
                                        dir="ltr"
                                        className="font-mono text-xs font-semibold text-[var(--guest-primary)] tabular-nums"
                                      >
                                        {formatCents(
                                          paidTotalCents,
                                          restaurant.currency,
                                          restaurant.currencyDecimals
                                        )}
                                      </span>
                                    </div>
                                    {hasModifiers && !previewMode && (
                                      <button
                                        type="button"
                                        disabled={!isOrderable}
                                        onClick={() =>
                                          setModifierModal({
                                            product,
                                            categoryName,
                                            isReward: false,
                                          })
                                        }
                                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--guest-border)] bg-[var(--guest-bg)] px-3 py-1.5 text-[11px] font-semibold text-[var(--guest-text)] hover:border-[var(--guest-primary)]/40 disabled:opacity-40"
                                      >
                                        <SlidersHorizontal className="h-3 w-3" />
                                        {t.customizeDrink}
                                      </button>
                                    )}
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    data-testid={`add-to-order-${product.id}`}
                                    disabled={!availability.isOpen && !previewMode}
                                    onClick={() => {
                                      if (hasModifiers && !previewMode) {
                                        setModifierModal({
                                          product,
                                          categoryName,
                                          isReward: false,
                                        });
                                      } else {
                                        onUpdateCartQty(product, 1, false);
                                      }
                                    }}
                                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--guest-primary)] px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-45"
                                  >
                                    {hasModifiers && <SlidersHorizontal className="h-3.5 w-3.5" />}
                                    {t.addToOrder}
                                  </button>
                                )}

                                {loyaltyAccount && hasRewardOption && (
                                  rewardQtyTotal > 0 && rewardInCart && rewardInCartKey ? (
                                    <div className="flex w-full items-center justify-between rounded-lg border border-[var(--guest-primary)]/40 bg-[var(--guest-primary)]/10 px-2.5 py-1.5">
                                      <div className="flex items-center gap-1.5">
                                        <button
                                          type="button"
                                          aria-label={`Remove one free ${locProduct.name}`}
                                          onClick={() =>
                                            onUpdateCartEntryQty
                                              ? onUpdateCartEntryQty(rewardInCartKey, -1)
                                              : onUpdateCartQty(
                                                  product,
                                                  -1,
                                                  true,
                                                  rewardInCart.modifiers
                                                )
                                          }
                                          className="flex h-6 w-6 items-center justify-center rounded border border-[var(--guest-primary)]/30 bg-[var(--guest-surface)] text-[var(--guest-primary)]"
                                        >
                                          <Minus className="h-3 w-3" />
                                        </button>
                                        <span className="w-5 text-center font-mono text-xs font-semibold text-[var(--guest-primary)] tabular-nums">
                                          {rewardQtyTotal}
                                        </span>
                                        <button
                                          type="button"
                                          aria-label={`Redeem another free ${locProduct.name}`}
                                          disabled={!canRedeemOneMore}
                                          onClick={() =>
                                            onUpdateCartEntryQty
                                              ? onUpdateCartEntryQty(rewardInCartKey, 1)
                                              : onUpdateCartQty(
                                                  product,
                                                  1,
                                                  true,
                                                  rewardInCart.modifiers
                                                )
                                          }
                                          className="flex h-6 w-6 items-center justify-center rounded border border-[var(--guest-primary)]/30 bg-[var(--guest-surface)] text-[var(--guest-primary)] disabled:opacity-40"
                                        >
                                          <Plus className="h-3 w-3" />
                                        </button>
                                      </div>
                                      <span className="font-mono text-[11px] font-semibold text-[var(--guest-primary)] tabular-nums">
                                        {t.freeTag} · -{rewardQtyTotal * rewardCost} {t.ptsUnit}
                                      </span>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      data-testid={`redeem-reward-${product.id}`}
                                      disabled={!canRedeemOneMore || !availability.isOpen}
                                      onClick={() => {
                                        if (hasModifiers && !previewMode) {
                                          setModifierModal({
                                            product,
                                            categoryName,
                                            isReward: true,
                                          });
                                        } else {
                                          onUpdateCartQty(product, 1, true);
                                        }
                                      }}
                                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--guest-primary)]/40 bg-[var(--guest-surface-muted)] px-3 py-1.5 text-xs font-semibold text-[var(--guest-primary)] disabled:opacity-45"
                                    >
                                      <Gift className="h-3.5 w-3.5" aria-hidden="true" />
                                      {canRedeemOneMore
                                        ? t.redeemFree(rewardCost)
                                        : t.needPoints(rewardCost)}
                                    </button>
                                  )
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Order Tray & Dynamic Checkout Fields */}
            <aside className={previewMode ? '' : 'lg:col-span-4'}>
              <div
                aria-label={t.orderTrayLabel}
                className="sticky top-24 rounded-xl border border-[var(--guest-border)] bg-[var(--guest-surface)] p-5"
              >
                <div className="flex items-center justify-between border-b border-[var(--guest-border)] pb-3">
                  <div className="flex items-center gap-2">
                    <ShoppingBag className="h-4 w-4 text-[var(--guest-primary-text)]" />
                    <h2 className="text-base font-bold text-[var(--guest-text)] [font-family:var(--guest-heading-font)]">
                      {t.trayTitle}
                    </h2>
                  </div>
                  <span className="font-mono text-xs text-[var(--guest-text-muted)] tabular-nums">
                    {t.itemCountLabel(cartItemCount)}
                  </span>
                </div>

                {/* Ordering Mode Selector */}
                {ordering.enabledModes.length > 1 && (
                  <div className="mt-3 grid grid-cols-3 gap-1 rounded-lg bg-[var(--guest-surface-muted)] p-1">
                    {ordering.enabledModes.map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        data-testid={`ordering-mode-${mode}`}
                        onClick={() => setSelectedMode(mode)}
                        className={`rounded-md px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                          effectiveMode === mode
                            ? 'bg-[var(--guest-surface)] text-[var(--guest-text)] shadow-sm'
                            : 'text-[var(--guest-text-muted)]'
                        }`}
                      >
                        {mode === 'DINE_IN'
                          ? t.modeDineIn
                          : mode === 'TAKEAWAY'
                            ? t.modeTakeaway
                            : t.modePickup}
                      </button>
                    ))}
                  </div>
                )}

                {cartEntries.length === 0 ? (
                  <p className="py-8 text-center text-sm text-[var(--guest-text-muted)]">
                    {t.emptyTray}
                  </p>
                ) : (
                  <div className="mt-4 space-y-4">
                    {cartEntries.map(([entryKey, entry]) => {
                      const entryLocName = resolveLocalizedProduct(
                        entry.product,
                        effectiveLang
                      ).name;
                      const entryCategoryName =
                        categoriesById.get(entry.product.categoryId)?.name ||
                        entry.product.categoryName ||
                        '';
                      const entryHasModifiers =
                        getModifierGroupsForProduct(
                          entry.product.id,
                          entry.product.name,
                          entryCategoryName
                        ).length > 0;
                      const modText = entry.modifiers
                        ? formatSelectedModifiersText(entry.modifiers, effectiveLang).join(' · ')
                        : '';
                      const modExtraCents = entry.modifiers
                        ? computeModifierExtraCents(entry.modifiers)
                        : 0;
                      const entryLineTotalCents = entry.isReward
                        ? 0
                        : entry.quantity * (entry.product.priceCents + modExtraCents);

                      return (
                        <div key={entryKey} className="border-b border-[var(--guest-border)] pb-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-semibold text-[var(--guest-text)]">
                                {entry.quantity}× {entryLocName}
                              </p>
                              {modText && (
                                <p className="mt-0.5 text-[11px] font-medium text-[var(--guest-text-muted)]">
                                  {modText}
                                </p>
                              )}
                              {entry.isReward && (
                                <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--guest-primary)]">
                                  <Gift className="h-3 w-3" aria-hidden="true" />
                                  {t.loyaltyRewardLabel} (-
                                  {(entry.product.rewardPointsCost ?? 0) * entry.quantity}{' '}
                                  {t.ptsUnit})
                                </p>
                              )}
                            </div>
                            <span
                              dir="ltr"
                              className="font-mono text-sm font-medium text-[var(--guest-text)] tabular-nums shrink-0"
                            >
                              {entry.isReward
                                ? `${t.freeTag} (${formatCents(0, restaurant.currency, restaurant.currencyDecimals)})`
                                : formatCents(
                                    entryLineTotalCents,
                                    restaurant.currency,
                                    restaurant.currencyDecimals
                                  )}
                            </span>
                          </div>

                          <div className="mt-2 flex items-center justify-between gap-2">
                            {onUpdateCartEntryQty && !previewMode && (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  aria-label={`Decrease quantity for ${entryLocName}`}
                                  onClick={() => onUpdateCartEntryQty(entryKey, -1)}
                                  className="flex h-6 w-6 items-center justify-center rounded border border-[var(--guest-border)] text-[var(--guest-text)] hover:bg-[var(--guest-surface-muted)]"
                                >
                                  <Minus className="h-3 w-3" />
                                </button>
                                <span className="w-5 text-center font-mono text-xs font-semibold tabular-nums">
                                  {entry.quantity}
                                </span>
                                <button
                                  type="button"
                                  aria-label={`Increase quantity for ${entryLocName}`}
                                  onClick={() => onUpdateCartEntryQty(entryKey, 1)}
                                  className="flex h-6 w-6 items-center justify-center rounded border border-[var(--guest-border)] text-[var(--guest-text)] hover:bg-[var(--guest-surface-muted)]"
                                >
                                  <Plus className="h-3 w-3" />
                                </button>
                              </div>
                            )}

                            {entryHasModifiers && onEditCartEntryModifiers && !previewMode && (
                              <button
                                type="button"
                                onClick={() =>
                                  setModifierModal({
                                    product: entry.product,
                                    categoryName: entryCategoryName,
                                    isReward: entry.isReward,
                                    entryKey,
                                    initialModifiers: entry.modifiers,
                                  })
                                }
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--guest-primary-text)] hover:underline"
                              >
                                <SlidersHorizontal className="h-3 w-3" />
                                {t.editOptions}
                              </button>
                            )}
                          </div>

                          {ordering.allowCustomerNotes && (
                            <input
                              type="text"
                              aria-label={`${t.notePrefix} ${entryLocName}`}
                              value={entry.notes}
                              onChange={(e) => onUpdateItemNotes(entryKey, e.target.value)}
                              placeholder={t.itemNotePlaceholder}
                              className="mt-2 w-full rounded-md border border-[var(--guest-border)] bg-[var(--guest-bg)] px-2.5 py-1.5 text-xs text-[var(--guest-text)] focus:border-[var(--guest-primary)] focus:outline-none"
                            />
                          )}
                        </div>
                      );
                    })}

                    {/* Dynamic Required Customer Info Fields */}
                    {(modeRequirement.requireName ||
                      modeRequirement.requirePhone ||
                      modeRequirement.requirePickupTime) && (
                      <div className="space-y-2 rounded-lg border border-[var(--guest-border)] bg-[var(--guest-bg)] p-3">
                        {modeRequirement.requireName && (
                          <div>
                            <label className="block text-[11px] font-semibold text-[var(--guest-text-muted)]">
                              {t.customerName} *
                            </label>
                            <input
                              type="text"
                              data-testid="guest-customer-name"
                              required
                              value={customerName}
                              onChange={(e) => setCustomerName(e.target.value)}
                              className="mt-1 w-full rounded-md border border-[var(--guest-border)] bg-[var(--guest-surface)] px-2.5 py-1.5 text-xs text-[var(--guest-text)]"
                            />
                          </div>
                        )}
                        {modeRequirement.requirePhone && (
                          <div>
                            <label className="block text-[11px] font-semibold text-[var(--guest-text-muted)]">
                              {t.customerPhone} *
                            </label>
                            <input
                              type="tel"
                              data-testid="guest-customer-phone"
                              required
                              value={customerPhone}
                              onChange={(e) => setCustomerPhone(e.target.value)}
                              className="mt-1 w-full rounded-md border border-[var(--guest-border)] bg-[var(--guest-surface)] px-2.5 py-1.5 text-xs text-[var(--guest-text)]"
                            />
                          </div>
                        )}
                        {modeRequirement.requirePickupTime && (
                          <div>
                            <label className="block text-[11px] font-semibold text-[var(--guest-text-muted)]">
                              {t.pickupInfo} *
                            </label>
                            <input
                              type="text"
                              data-testid="guest-pickup-info"
                              required
                              value={pickupInfo}
                              onChange={(e) => setPickupInfo(e.target.value)}
                              placeholder={t.pickupPlaceholder}
                              className="mt-1 w-full rounded-md border border-[var(--guest-border)] bg-[var(--guest-surface)] px-2.5 py-1.5 text-xs text-[var(--guest-text)]"
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {ordering.allowCustomerNotes && (
                      <div>
                        <label
                          htmlFor="table-order-notes"
                          className="block text-xs font-semibold text-[var(--guest-text-muted)]"
                        >
                          {t.tableNotes}
                        </label>
                        <textarea
                          id="table-order-notes"
                          rows={2}
                          value={customerNotes}
                          onChange={(e) => onChangeCustomerNotes(e.target.value)}
                          placeholder={t.tableNotesPlaceholder}
                          className="mt-1.5 w-full rounded-lg border border-[var(--guest-border)] bg-[var(--guest-bg)] px-3 py-2 text-xs text-[var(--guest-text)] focus:border-[var(--guest-primary)] focus:outline-none"
                        />
                      </div>
                    )}

                    {loyaltyAccount && ordering.loyaltyEnabled && (
                      <div className="space-y-1 rounded-lg border border-[var(--guest-border)] bg-[var(--guest-bg)] px-3 py-2 text-xs">
                        {reservedRewardPoints > 0 && (
                          <div className="flex items-center justify-between text-[var(--guest-accent)]">
                            <span>{t.pointsToRedeem}</span>
                            <span dir="ltr" className="font-mono font-semibold tabular-nums">
                              -{reservedRewardPoints} {t.ptsUnit}
                            </span>
                          </div>
                        )}
                        <div className="flex items-center justify-between text-[var(--guest-primary-text)]">
                          <span>{t.estimatedPointsEarned}</span>
                          <span dir="ltr" className="font-mono font-semibold tabular-nums">
                            +{estimatedPointsEarned} {t.ptsUnit}
                          </span>
                        </div>
                      </div>
                    )}

                    {minOrderRemaining > 0 && (
                      <p className="rounded-md bg-[#B45309]/10 px-3 py-2 text-xs font-semibold text-[#B45309]">
                        {t.minOrderNotice}{' '}
                        <span dir="ltr" className="inline-block">
                          {formatCents(
                            ordering.minOrderCents,
                            restaurant.currency,
                            restaurant.currencyDecimals
                          )}
                        </span>{' '}
                        {t.minOrderAddMore(
                          formatCents(
                            minOrderRemaining,
                            restaurant.currency,
                            restaurant.currencyDecimals
                          )
                        )}
                      </p>
                    )}

                    {hasActiveOrderBlock && (
                      <p className="rounded-md bg-[#DC2626]/10 px-3 py-2 text-xs font-semibold text-[#DC2626]">
                        {t.multipleDisabledNotice}
                      </p>
                    )}

                    {/* Payment Method Selector (Cash / Pay at counter) */}
                    <div className="space-y-2 border-t border-[var(--guest-border)] pt-3">
                      <p className="flex items-center gap-1.5 text-xs font-bold text-[var(--guest-text)]">
                        <CreditCard className="h-3.5 w-3.5 text-[var(--guest-primary-text)]" />
                        {t.paymentMethodLabel}
                      </p>
                      <div className="rounded-lg border border-[var(--guest-primary)] bg-[var(--guest-primary)]/10 p-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-[var(--guest-text)]">
                            {t.payAtCounter}
                          </span>
                          <span className="h-3.5 w-3.5 rounded-full border-2 border-[var(--guest-primary)] bg-[var(--guest-primary)]" />
                        </div>
                      </div>
                    </div>

                    {/* Order Summary Breakdown (Subtotal + Modifiers + VAT + Service Fee) */}
                    <div className="space-y-1.5 border-t border-[var(--guest-border)] pt-3 text-xs">
                      <div className="flex items-center justify-between text-[var(--guest-text-muted)]">
                        <span>{t.subtotalLabel}</span>
                        <span dir="ltr" className="font-mono tabular-nums">
                          {formatCents(
                            baseSubtotalCents,
                            restaurant.currency,
                            restaurant.currencyDecimals
                          )}
                        </span>
                      </div>
                      {modifiersSubtotalCents > 0 && (
                        <div className="flex items-center justify-between text-[var(--guest-text-muted)]">
                          <span>{t.modifiersAmountLabel}</span>
                          <span dir="ltr" className="font-mono tabular-nums">
                            +{formatCents(
                              modifiersSubtotalCents,
                              restaurant.currency,
                              restaurant.currencyDecimals
                            )}
                          </span>
                        </div>
                      )}
                      <div className="flex items-center justify-between font-medium text-[var(--guest-text)] pt-1">
                        <span>{t.preTaxAmount}</span>
                        <span dir="ltr" className="font-mono tabular-nums">
                          {formatCents(
                            cartTotalCents,
                            restaurant.currency,
                            restaurant.currencyDecimals
                          )}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[var(--guest-text-muted)]">
                        <span>{t.vatRateLabel(vatRate)}</span>
                        <span dir="ltr" className="font-mono tabular-nums">
                          +{formatCents(
                            vatCartCents,
                            restaurant.currency,
                            restaurant.currencyDecimals
                          )}
                        </span>
                      </div>
                      {serviceFeeRate > 0 && (
                        <div className="flex items-center justify-between text-[var(--guest-text-muted)]">
                          <span>{t.serviceFeeRateLabel(serviceFeeRate)}</span>
                          <span dir="ltr" className="font-mono tabular-nums">
                            +{formatCents(
                              serviceFeeCartCents,
                              restaurant.currency,
                              restaurant.currencyDecimals
                            )}
                          </span>
                        </div>
                      )}
                      <div className="flex items-center justify-between pt-1.5 text-sm font-bold text-[var(--guest-text)] border-t border-[var(--guest-border)]/60">
                        <span>{t.finalTotalLabel}</span>
                        <span dir="ltr" className="font-mono tabular-nums text-base text-[var(--guest-primary)]">
                          {formatCents(
                            finalCartTotalCents,
                            restaurant.currency,
                            restaurant.currencyDecimals
                          )}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      data-testid="place-order-button"
                      disabled={submitting || !canPlaceOrder}
                      onClick={() =>
                        onSubmitOrder({
                          orderingMode: effectiveMode,
                          customerName: customerName.trim(),
                          customerPhone: customerPhone.trim(),
                          pickupInfo: pickupInfo.trim(),
                          paymentMethod,
                        })
                      }
                      className="w-full rounded-lg bg-[var(--guest-primary)] px-4 py-3 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                    >
                      {submitting
                        ? paymentMethod === 'ONLINE_CARD'
                          ? t.redirectingToGateway
                          : t.sending
                        : paymentMethod === 'ONLINE_CARD'
                          ? t.placeAndPayCard
                          : t.placeOrder}
                    </button>
                  </div>
                )}
              </div>
            </aside>
          </div>
        ) : (
          <section className="mt-8 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-[var(--guest-text)] [font-family:var(--guest-heading-font)]">
                  {t.liveOrderStatus}
                </h2>
                <p className="text-xs text-[var(--guest-text-muted)]">{t.liveDrinkTracking}</p>
              </div>
              {onRefreshOrders && !previewMode && (
                <button
                  type="button"
                  onClick={onRefreshOrders}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--guest-primary-text)] hover:underline"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {t.refresh}
                </button>
              )}
            </div>

            {orders.length === 0 ? (
              <div className="rounded-xl border border-[var(--guest-border)] bg-[var(--guest-surface)] p-8 text-center text-sm text-[var(--guest-text-muted)]">
                {t.noOrders}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {orders.map((order) => {
                  const progress = computeOrderPrepProgress(order, nowMs, effectiveLang);
                  const isStatusVisible = visibleStatusesSet.has(order.status);
                  const canCustomerCancel =
                    !previewMode &&
                    ordering.allowCustomerCancel &&
                    order.status === 'PENDING' &&
                    Boolean(onCancelOrder);
                  const canCustomerModify =
                    !previewMode &&
                    ordering.allowCustomerModify &&
                    order.status === 'PENDING' &&
                    Boolean(onModifyOrder);
                  const isEditingThis = editingOrderId === order.id;

                  const stepKeys: Array<{ key: OrderDto['status']; label: string }> = [
                    { key: 'PENDING', label: t.stepOrderReceived },
                    { key: 'CONFIRMED', label: t.stepOrderConfirmed },
                    { key: 'PREPARING', label: t.stepPreparingDrinks },
                    { key: 'READY', label: t.stepOrderReady },
                    { key: 'SERVED', label: t.stepOrderDelivered },
                  ];
                  const activeStepIdx = stepKeys.findIndex((s) => s.key === order.status);

                  return (
                    <div
                      key={order.id}
                      data-testid={`guest-order-card-${order.orderNumber}`}
                      className="rounded-xl border border-[var(--guest-border)] bg-[var(--guest-surface)] p-5"
                    >
                      <div className="flex items-center justify-between border-b border-[var(--guest-border)] pb-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-base font-bold text-[var(--guest-text)] tabular-nums">
                            {t.orderNumberLabel(order.orderNumber)}
                          </span>
                          <span className="text-xs text-[var(--guest-text-muted)]">
                            {new Date(order.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                          <span className="rounded bg-[var(--guest-surface-muted)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--guest-text)]">
                            {order.paymentMethod === 'ONLINE_CARD'
                              ? t.payOnlineCard
                              : order.paymentMethod === 'DEMO_CARD'
                                ? t.payDemoCard
                                : order.paymentMethod === 'CARD_ON_DELIVERY'
                                  ? t.payCard
                                  : t.payCash}
                          </span>
                          {(order.paymentMethod === 'ONLINE_CARD' || order.paymentReference) &&
                            order.paymentStatus && (
                              <span
                                data-testid={`guest-payment-status-${order.orderNumber}`}
                                className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                  order.paymentStatus === 'PAID'
                                    ? 'bg-[#15803D]/15 text-[#15803D]'
                                    : order.paymentStatus === 'FAILED'
                                      ? 'bg-[#DC2626]/15 text-[#DC2626]'
                                      : order.paymentStatus === 'PENDING'
                                        ? 'bg-[#B45309]/15 text-[#B45309]'
                                        : 'bg-[var(--guest-surface-muted)] text-[var(--guest-text-muted)]'
                                }`}
                              >
                                {order.paymentStatus === 'PAID'
                                  ? t.paymentStatusPaid
                                  : order.paymentStatus === 'FAILED'
                                    ? t.paymentStatusFailed
                                    : order.paymentStatus === 'PENDING'
                                      ? t.paymentStatusPending
                                      : t.paymentStatusUnpaid}
                                {order.paymentGateway ? ` · ${order.paymentGateway}` : ''}
                              </span>
                            )}
                        </div>
                        {isStatusVisible && (
                          <span
                            className={`text-xs font-bold ${
                              order.status === 'READY' || order.status === 'SERVED'
                                ? 'text-[#15803D]'
                                : order.status === 'CANCELLED'
                                  ? 'text-[#DC2626]'
                                  : 'text-[var(--guest-accent)]'
                            }`}
                          >
                            {t.statuses[order.status] || order.status}
                          </span>
                        )}
                      </div>

                      {order.paymentReference && (
                        <p dir="ltr" className="mt-1.5 font-mono text-[10px] text-[var(--guest-text-muted)]">
                          {t.gatewayRefLabel}: {order.paymentReference}
                        </p>
                      )}

                      {!previewMode &&
                        order.paymentMethod === 'ONLINE_CARD' &&
                        order.status !== 'CANCELLED' &&
                        (order.paymentStatus === 'FAILED' || order.paymentStatus === 'PENDING') && (
                          <div className="mt-3 space-y-2 rounded-lg border border-[#B45309]/30 bg-[#B45309]/10 p-3 text-xs">
                            <p
                              className={`font-semibold ${
                                order.paymentStatus === 'FAILED' ? 'text-[#DC2626]' : 'text-[#B45309]'
                              }`}
                            >
                              {order.paymentStatus === 'FAILED'
                                ? t.paymentFailedNotice
                                : t.paymentPendingNotice}
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {onRetryCardPayment && (
                                <button
                                  type="button"
                                  data-testid={`retry-card-payment-${order.orderNumber}`}
                                  disabled={orderActionId === order.id}
                                  onClick={async () => {
                                    setOrderActionId(order.id);
                                    try {
                                      await onRetryCardPayment(order.id);
                                    } finally {
                                      setOrderActionId(null);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1.5 rounded-md bg-[var(--guest-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                                >
                                  <CreditCard className="h-3.5 w-3.5" />
                                  {t.retryCardPayment}
                                </button>
                              )}
                              {onSwitchToCash && (
                                <button
                                  type="button"
                                  data-testid={`switch-to-cash-${order.orderNumber}`}
                                  disabled={orderActionId === order.id}
                                  onClick={async () => {
                                    setOrderActionId(order.id);
                                    try {
                                      await onSwitchToCash(order.id);
                                    } finally {
                                      setOrderActionId(null);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--guest-border)] bg-[var(--guest-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--guest-text)] hover:opacity-90 disabled:opacity-50"
                                >
                                  {t.switchToCash}
                                </button>
                              )}
                            </div>
                          </div>
                        )}

                      {order.status !== 'CANCELLED' && isStatusVisible && (
                        <div className="mt-3 space-y-2.5 rounded-lg bg-[var(--guest-bg)] p-2.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="inline-flex items-center gap-1 font-mono text-[var(--guest-text-muted)] tabular-nums">
                              <Clock className="h-3 w-3" />
                              {t.estPrepLabel(progress.estimatedPrepMinutes)}
                            </span>
                            <span className="font-mono font-semibold text-[var(--guest-text)] tabular-nums">
                              {progress.statusLabel}
                            </span>
                          </div>
                          <div
                            role="progressbar"
                            aria-label={`${t.orderNumberLabel(order.orderNumber)}`}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={progress.percent}
                            className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--guest-border)]"
                          >
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${TRACKER_BAR_COLOR[progress.urgency]}`}
                              style={{ width: `${progress.percent}%` }}
                            />
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-1 text-[10px]">
                            {stepKeys.map((step, idx) => {
                              const isReached = activeStepIdx >= idx;
                              const isCurrent = activeStepIdx === idx;
                              return (
                                <span
                                  key={step.key}
                                  className={
                                    isCurrent
                                      ? 'font-bold text-[var(--guest-primary-text)]'
                                      : isReached
                                        ? 'font-medium text-[var(--guest-text)]'
                                        : 'text-[var(--guest-text-muted)] opacity-70'
                                  }
                                >
                                  {step.label}
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <ul className="mt-3 space-y-2 text-sm">
                        {order.items.map((item) => (
                          <li key={item.id} className="flex justify-between gap-2">
                            <div className="text-[var(--guest-text)]">
                              <span>
                                {item.quantity}×{' '}
                                {resolveLocalizedProductName(
                                  item.productId,
                                  item.productName,
                                  effectiveLang,
                                  productsById
                                )}
                                {item.isLoyaltyReward && (
                                  <span className="ms-1.5 rounded bg-[var(--guest-primary)]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--guest-primary)]">
                                    {t.freeTag}
                                  </span>
                                )}
                              </span>
                              {item.modifiers && item.modifiers.length > 0 && (
                                <p className="text-xs font-medium text-[var(--guest-primary-text)]">
                                  {item.modifiers.map((m) => m.name).join(' · ')}
                                </p>
                              )}
                              {item.notes && !item.modifiers?.length && (
                                <p className="text-xs text-[var(--guest-text-muted)]">
                                  ({item.notes})
                                </p>
                              )}
                            </div>
                            <span
                              dir="ltr"
                              className="font-mono text-xs text-[var(--guest-text-muted)] tabular-nums shrink-0"
                            >
                              {formatCents(
                                item.lineTotalCents,
                                order.currencySnapshot || restaurant.currency,
                                restaurant.currencyDecimals
                              )}
                            </span>
                          </li>
                        ))}
                      </ul>

                      {order.customerNotes && !isEditingThis && (
                        <p className="mt-2.5 rounded-md bg-[var(--guest-bg)] px-2.5 py-1.5 text-xs text-[var(--guest-text-muted)]">
                          {t.notePrefix}: {order.customerNotes}
                        </p>
                      )}

                      {isEditingThis && (
                        <div className="mt-3 space-y-2 rounded-lg border border-[var(--guest-border)] bg-[var(--guest-bg)] p-3">
                          {ordering.allowCustomerNotes && (
                            <input
                              type="text"
                              value={editOrderNotes}
                              onChange={(e) => setEditOrderNotes(e.target.value)}
                              placeholder={t.tableNotesPlaceholder}
                              className="w-full rounded-md border border-[var(--guest-border)] bg-[var(--guest-surface)] px-2.5 py-1.5 text-xs"
                            />
                          )}
                          <input
                            type="text"
                            value={editOrderPickup}
                            onChange={(e) => setEditOrderPickup(e.target.value)}
                            placeholder={t.pickupInfo}
                            className="w-full rounded-md border border-[var(--guest-border)] bg-[var(--guest-surface)] px-2.5 py-1.5 text-xs"
                          />
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={orderActionId === order.id}
                              onClick={async () => {
                                if (!onModifyOrder) return;
                                setOrderActionId(order.id);
                                try {
                                  await onModifyOrder(order.id, {
                                    customerNotes: editOrderNotes,
                                    pickupInfo: editOrderPickup,
                                  });
                                  setEditingOrderId(null);
                                } finally {
                                  setOrderActionId(null);
                                }
                              }}
                              className="rounded-md bg-[var(--guest-primary)] px-3 py-1.5 text-xs font-semibold text-white"
                            >
                              {t.saveChanges}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingOrderId(null)}
                              className="inline-flex items-center gap-1 rounded-md border border-[var(--guest-border)] px-2.5 py-1.5 text-xs"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="mt-4 space-y-2 border-t border-[var(--guest-border)] pt-3">
                        <div className="flex items-center justify-between text-sm font-semibold">
                          <span>{t.estimatedTotal}</span>
                          <span dir="ltr" className="font-mono tabular-nums">
                            {formatCents(
                              order.totalCents,
                              order.currencySnapshot || restaurant.currency,
                              restaurant.currencyDecimals
                            )}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            data-testid={`toggle-receipt-${order.orderNumber}`}
                            onClick={() =>
                              setExpandedReceiptOrderId((prev) =>
                                prev === order.id ? null : order.id
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-[var(--guest-primary)]/30 bg-[var(--guest-primary)]/5 px-2.5 py-1 text-xs font-semibold text-[var(--guest-primary-text)] hover:bg-[var(--guest-primary)]/10"
                          >
                            <Receipt className="h-3 w-3" />
                            {expandedReceiptOrderId === order.id ? t.hideReceipt : t.viewReceipt}
                          </button>

                          {(canCustomerModify || canCustomerCancel) && !isEditingThis && (
                            <>
                              {canCustomerModify && (
                                <button
                                  type="button"
                                  data-testid={`modify-order-${order.id}`}
                                  onClick={() => {
                                    setEditingOrderId(order.id);
                                    setEditOrderNotes(order.customerNotes);
                                    setEditOrderPickup(order.pickupInfo ?? '');
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md border border-[var(--guest-border)] px-2.5 py-1 text-xs font-semibold text-[var(--guest-text)] hover:opacity-80"
                                >
                                  <Pencil className="h-3 w-3" />
                                  {t.editNote}
                                </button>
                              )}
                              {canCustomerCancel && (
                                <button
                                  type="button"
                                  data-testid={`cancel-order-${order.id}`}
                                  disabled={orderActionId === order.id}
                                  onClick={async () => {
                                    if (!onCancelOrder) return;
                                    setOrderActionId(order.id);
                                    try {
                                      await onCancelOrder(order.id);
                                    } finally {
                                      setOrderActionId(null);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md border border-[#DC2626]/30 px-2.5 py-1 text-xs font-semibold text-[#DC2626] hover:bg-[#DC2626]/10"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  {t.cancelOrder}
                                </button>
                              )}
                            </>
                          )}
                        </div>

                        {expandedReceiptOrderId === order.id && (
                          <div className="mt-3">
                            <GuestReceiptCard
                              order={order}
                              restaurant={restaurant}
                              productsById={productsById}
                              lang={effectiveLang}
                              onClose={() => setExpandedReceiptOrderId(null)}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        <p className="mt-10 border-t border-[var(--guest-border)] pt-4 text-center text-xs text-[var(--guest-text-muted)]">
          {formatEnjoyFooter(restaurant.name, effectiveLang)}
        </p>
      </main>

      {modifierModal && (
        <ProductModifierModal
          isOpen
          onClose={() => setModifierModal(null)}
          product={modifierModal.product}
          categoryName={modifierModal.categoryName}
          restaurant={restaurant}
          lang={effectiveLang}
          initialModifiers={modifierModal.initialModifiers}
          isReward={modifierModal.isReward}
          isEditing={Boolean(modifierModal.entryKey)}
          onConfirm={(selectedModifiers) => {
            if (modifierModal.entryKey && onEditCartEntryModifiers) {
              onEditCartEntryModifiers(modifierModal.entryKey, selectedModifiers);
            } else {
              onUpdateCartQty(
                modifierModal.product,
                1,
                modifierModal.isReward,
                selectedModifiers
              );
            }
          }}
        />
      )}
    </div>
  );
};
