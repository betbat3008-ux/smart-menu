import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { computePresetMergePlan } from '../shared/businessPresets.ts';
import { getCurrencyDecimals } from '../shared/orderRules.ts';
import {
  ALLOWED_BODY_FONTS,
  ALLOWED_HEADING_FONTS,
  createDefaultAppearanceSettings,
  createDefaultBusinessHours,
  createDefaultCustomerInfoConfig,
  createDefaultOrderingSettings,
  createDefaultPaymentSettings,
  normalizeHexColor,
  toPublicRestaurantConfig,
  type BusinessDayScheduleDto,
  type BusinessType,
  type CustomerInfoConfigDto,
  type FullRestaurantSettingsDto,
  type OrderingMode,
  type PaymentGateway,
  type PaymentMode,
  type PublicRestaurantConfigDto,
  type RestaurantAppearanceSettingsDto,
  type RestaurantHolidayDto,
  type RestaurantOrderingSettingsDto,
  type RestaurantPaymentSettingsDto,
  type RestaurantPaymentSettingsUpdateDto,
  type RestaurantProfileSettingsDto,
  type RestaurantRegionalSettingsDto,
  type RestaurantStatus,
  type RestaurantTaxSettingsDto,
  type SocialLinksDto,
} from '../shared/restaurantSettings.ts';
import { AppError, notFoundError } from './errors.ts';

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function sanitizeAppearance(raw: Partial<RestaurantAppearanceSettingsDto>): RestaurantAppearanceSettingsDto {
  const defaults = createDefaultAppearanceSettings();
  const headingFont = (ALLOWED_HEADING_FONTS as readonly string[]).includes(raw.headingFont ?? '')
    ? (raw.headingFont as RestaurantAppearanceSettingsDto['headingFont'])
    : defaults.headingFont;
  const bodyFont = (ALLOWED_BODY_FONTS as readonly string[]).includes(raw.bodyFont ?? '')
    ? (raw.bodyFont as RestaurantAppearanceSettingsDto['bodyFont'])
    : defaults.bodyFont;

  return {
    themeMode: raw.themeMode === 'dark' || raw.themeMode === 'auto' ? raw.themeMode : 'light',
    primaryColor: normalizeHexColor(raw.primaryColor, defaults.primaryColor),
    secondaryColor: normalizeHexColor(raw.secondaryColor, defaults.secondaryColor),
    accentColor: normalizeHexColor(raw.accentColor, defaults.accentColor),
    backgroundColor: normalizeHexColor(raw.backgroundColor, defaults.backgroundColor),
    textColor: normalizeHexColor(raw.textColor, defaults.textColor),
    headingFont,
    bodyFont,
    cardStyle:
      raw.cardStyle === 'bordered' || raw.cardStyle === 'minimal' ? raw.cardStyle : 'elevated',
    layoutMode: raw.layoutMode === 'list' ? 'list' : 'grid',
    imageStyle:
      raw.imageStyle === 'square' || raw.imageStyle === 'compact' ? raw.imageStyle : 'rounded',
    categoryNavStyle:
      raw.categoryNavStyle === 'sidebar' || raw.categoryNavStyle === 'dropdown'
        ? raw.categoryNavStyle
        : 'tabs',
    headerLayout:
      raw.headerLayout === 'centered' || raw.headerLayout === 'compact'
        ? raw.headerLayout
        : 'standard',
    logoPosition:
      raw.logoPosition === 'center' || raw.logoPosition === 'hidden' ? raw.logoPosition : 'left',
    density: raw.density === 'compact' ? 'compact' : 'comfortable',
    showProductDescriptions:
      typeof raw.showProductDescriptions === 'boolean'
        ? raw.showProductDescriptions
        : defaults.showProductDescriptions,
    showPrepTime:
      typeof raw.showPrepTime === 'boolean' ? raw.showPrepTime : defaults.showPrepTime,
    showDietaryTags:
      typeof raw.showDietaryTags === 'boolean' ? raw.showDietaryTags : defaults.showDietaryTags,
    showProductImages:
      typeof raw.showProductImages === 'boolean'
        ? raw.showProductImages
        : defaults.showProductImages,
  };
}

function sanitizeCustomerInfoConfig(raw: Partial<CustomerInfoConfigDto>): CustomerInfoConfigDto {
  const defaults = createDefaultCustomerInfoConfig();
  const sanitizeMode = (mode: OrderingMode) => ({
    requireName: Boolean(raw[mode]?.requireName ?? defaults[mode].requireName),
    requirePhone: Boolean(raw[mode]?.requirePhone ?? defaults[mode].requirePhone),
    requirePickupTime: Boolean(raw[mode]?.requirePickupTime ?? defaults[mode].requirePickupTime),
  });
  return {
    DINE_IN: sanitizeMode('DINE_IN'),
    TAKEAWAY: sanitizeMode('TAKEAWAY'),
    PICKUP: sanitizeMode('PICKUP'),
    DELIVERY: sanitizeMode('DELIVERY'),
  };
}

interface StoredPaymentSettings {
  gateway: PaymentGateway;
  mode: PaymentMode;
  publishableKey: string;
  secretKey: string;
}

export interface InternalPaymentCredentials extends StoredPaymentSettings {
  hasRealKeys: boolean;
}

const PLACEHOLDER_KEYS: Record<PaymentGateway, { publishableKey: string; secretKey: string }> = {
  KONNECT: {
    publishableKey: 'KONNECT_WALLET_TEST_PLACEHOLDER',
    secretKey: 'KONNECT_TEST_API_KEY_PLACEHOLDER',
  },
  STRIPE: {
    publishableKey: 'STRIPE_TEST_PUBLISHABLE_KEY_PLACEHOLDER',
    secretKey: 'STRIPE_TEST_SECRET_KEY_PLACEHOLDER',
  },
};

export function isPlaceholderPaymentKey(value: string | undefined | null): boolean {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return true;
  const upper = trimmed.toUpperCase();
  return upper.includes('PLACEHOLDER') || trimmed.startsWith('••••');
}

export function maskSecretKey(secretKey: string): string {
  const trimmed = secretKey.trim();
  if (!trimmed) return '';
  if (trimmed.toUpperCase().includes('PLACEHOLDER')) return '••••••••HOLDER';
  if (trimmed.length <= 6) return '••••••';
  return `••••${trimmed.slice(-4)}`;
}

function parseStoredPaymentSettings(rawJson: string | null | undefined): StoredPaymentSettings {
  const parsed = safeJsonParse<Partial<StoredPaymentSettings>>(rawJson, {});
  const gateway: PaymentGateway = parsed.gateway === 'STRIPE' ? 'STRIPE' : 'KONNECT';
  const mode: PaymentMode = parsed.mode === 'LIVE' ? 'LIVE' : 'TEST';
  const defaults = PLACEHOLDER_KEYS[gateway];
  const envPub =
    gateway === 'KONNECT'
      ? (process.env.KONNECT_WALLET_ID ?? '').trim()
      : (process.env.STRIPE_PUBLISHABLE_KEY ?? '').trim();
  const envSec =
    gateway === 'KONNECT'
      ? (process.env.KONNECT_API_KEY ?? '').trim()
      : (process.env.STRIPE_SECRET_KEY ?? '').trim();

  const publishableKey = (parsed.publishableKey ?? '').trim() || envPub || defaults.publishableKey;
  const secretKey = (parsed.secretKey ?? '').trim() || envSec || defaults.secretKey;

  return {
    gateway,
    mode,
    publishableKey,
    secretKey,
  };
}

function toPublicAdminPaymentSettings(stored: StoredPaymentSettings): RestaurantPaymentSettingsDto {
  const hasRealKeys =
    !isPlaceholderPaymentKey(stored.publishableKey) &&
    !isPlaceholderPaymentKey(stored.secretKey);
  return {
    gateway: stored.gateway,
    mode: stored.mode,
    publishableKey: stored.publishableKey,
    secretKeySet: stored.secretKey.trim().length > 0,
    secretKeyMasked: maskSecretKey(stored.secretKey),
    hasRealKeys,
  };
}

export function getInternalPaymentCredentials(
  db: Database.Database,
  restaurantId: string
): InternalPaymentCredentials | null {
  const row = db
    .prepare(`SELECT payment_settings_json FROM restaurant_settings WHERE restaurant_id = ?`)
    .get(restaurantId) as { payment_settings_json?: string | null } | undefined;
  if (!row) return null;
  const stored = parseStoredPaymentSettings(row.payment_settings_json);
  const hasRealKeys =
    !isPlaceholderPaymentKey(stored.publishableKey) &&
    !isPlaceholderPaymentKey(stored.secretKey);
  return {
    ...stored,
    hasRealKeys,
  };
}

export function ensureRestaurantSettings(db: Database.Database, restaurantId: string): void {
  const rest = db
    .prepare(`SELECT id, name, slug, currency FROM restaurants WHERE id = ?`)
    .get(restaurantId) as { id: string; name: string; slug: string; currency: string } | undefined;
  if (!rest) return;

  const existing = db
    .prepare(`SELECT restaurant_id FROM restaurant_settings WHERE restaurant_id = ?`)
    .get(restaurantId) as { restaurant_id: string } | undefined;

  const nowIso = new Date().toISOString();
  if (!existing) {
    const defaultAppearance = createDefaultAppearanceSettings();
    const defaultCustomerInfo = createDefaultCustomerInfoConfig();
    const defaultDecimals = getCurrencyDecimals(rest.currency) === 3 ? 3 : 2;
    const isKawa = restaurantId === 'rest_kawa' || rest.slug === 'maison-kawa';

    if (isKawa) {
      defaultAppearance.primaryColor = '#7C2D12';
      defaultAppearance.accentColor = '#B45309';
    }

    db.prepare(
      `INSERT INTO restaurant_settings (
        restaurant_id, business_type, status, description, phone, email, address, website,
        social_links_json, show_name, show_description, show_address, show_phone, show_social_links,
        welcome_message, announcement_message, timezone, default_language, enabled_languages_json,
        currency_decimals, appearance_json, enabled_modes_json, allow_customer_notes,
        allow_multiple_orders, auto_confirm_orders, min_order_cents, default_prep_minutes,
        allow_customer_cancel, allow_customer_modify, customer_info_config_json,
        visible_statuses_json, closed_ordering_policy, loyalty_enabled, updated_at
      ) VALUES (?, ?, 'ACTIVE', ?, ?, ?, ?, ?, '{}', 1, 1, 1, 1, 1, ?, '', 'Africa/Tunis', 'en', '["en","fr","ar"]', ?, ?, '["DINE_IN","TAKEAWAY"]', 1, 1, 0, 0, 4, 0, 0, ?, '["PENDING","CONFIRMED","PREPARING","READY","SERVED","CANCELLED"]', 'BLOCK_ORDERS', 1, ?)`
    ).run(
      restaurantId,
      'coffee_shop',
      isKawa
        ? 'Artisanal Tunisian coffee roastery & neroli patisserie bar.'
        : 'Specialty espresso bar roasting single-origin lots with house-baked croissants.',
      isKawa ? '+216 71 440 220' : '+216 71 234 567',
      isKawa ? 'contact@maison-kawa.local' : 'bonjour@cafe-lumiere.local',
      isKawa ? '18 Avenue Habib Bourguiba, Tunis' : '42 Rue du Lac, Les Berges du Lac, Tunis',
      '',
      isKawa ? 'Welcome to Maison Kawa.' : 'Welcome to Café Lumière · Order straight from your table.',
      defaultDecimals,
      JSON.stringify(defaultAppearance),
      JSON.stringify(defaultCustomerInfo),
      nowIso
    );
  }

  const hoursCount = db
    .prepare(`SELECT COUNT(*) AS count FROM business_hours WHERE restaurant_id = ?`)
    .get(restaurantId) as { count: number };

  if (hoursCount.count < 7) {
    const defaults = createDefaultBusinessHours();
    const insertHour = db.prepare(
      `INSERT OR IGNORE INTO business_hours (
        id, restaurant_id, day_of_week, is_open, open_time, close_time, break_start, break_end, is_overnight
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const day of defaults) {
      insertHour.run(
        `bh_${restaurantId}_${day.dayOfWeek}`,
        restaurantId,
        day.dayOfWeek,
        day.isOpen ? 1 : 0,
        day.openTime,
        day.closeTime,
        day.breakStart,
        day.breakEnd,
        day.isOvernight ? 1 : 0
      );
    }
  }
}

export function ensureAllRestaurantsHaveSettings(db: Database.Database): void {
  const rows = db.prepare(`SELECT id FROM restaurants`).all() as Array<{ id: string }>;
  for (const r of rows) {
    ensureRestaurantSettings(db, r.id);
  }
}

export interface OrderExecutionSettings {
  restaurantId: string;
  isActive: boolean;
  currency: 'TND' | 'EUR' | 'USD';
  currencyDecimals: 2 | 3;
  timezone: string;
  status: RestaurantStatus;
  enabledModes: OrderingMode[];
  allowCustomerNotes: boolean;
  allowMultipleOrders: boolean;
  autoConfirmOrders: boolean;
  minOrderCents: number;
  defaultPrepMinutes: number;
  allowCustomerCancel: boolean;
  allowCustomerModify: boolean;
  customerInfoConfig: CustomerInfoConfigDto;
  loyaltyEnabled: boolean;
  vatRatePercent: number;
  serviceFeeRatePercent: number;
  taxNumber: string;
  phone: string;
  businessHours: BusinessDayScheduleDto[];
  holidays: RestaurantHolidayDto[];
}

export function getOrderExecutionSettings(
  db: Database.Database,
  restaurantId: string
): OrderExecutionSettings | null {
  let row = db
    .prepare(
      `SELECT r.id, r.currency, r.is_active, rs.status, rs.timezone, rs.currency_decimals,
              rs.enabled_modes_json, rs.allow_customer_notes, rs.allow_multiple_orders,
              rs.auto_confirm_orders, rs.min_order_cents, rs.default_prep_minutes,
              rs.allow_customer_cancel, rs.allow_customer_modify,
              rs.customer_info_config_json, rs.loyalty_enabled,
              rs.vat_rate_percent, rs.service_fee_rate_percent, rs.tax_number, rs.phone
       FROM restaurants r
       LEFT JOIN restaurant_settings rs ON rs.restaurant_id = r.id
       WHERE r.id = ?`
    )
    .get(restaurantId) as
    | {
        id: string;
        currency: string;
        is_active: number;
        status: RestaurantStatus | null;
        timezone: string | null;
        currency_decimals: number | null;
        enabled_modes_json: string | null;
        allow_customer_notes: number | null;
        allow_multiple_orders: number | null;
        auto_confirm_orders: number | null;
        min_order_cents: number | null;
        default_prep_minutes: number | null;
        allow_customer_cancel: number | null;
        allow_customer_modify: number | null;
        customer_info_config_json: string | null;
        loyalty_enabled: number | null;
        vat_rate_percent: number | null;
        service_fee_rate_percent: number | null;
        tax_number: string | null;
        phone: string | null;
      }
    | undefined;

  if (!row) return null;

  if (row.status === null) {
    ensureRestaurantSettings(db, restaurantId);
    row = db
      .prepare(
        `SELECT r.id, r.currency, r.is_active, rs.status, rs.timezone, rs.currency_decimals,
                rs.enabled_modes_json, rs.allow_customer_notes, rs.allow_multiple_orders,
                rs.auto_confirm_orders, rs.min_order_cents, rs.default_prep_minutes,
                rs.allow_customer_cancel, rs.allow_customer_modify,
                rs.customer_info_config_json, rs.loyalty_enabled,
                rs.vat_rate_percent, rs.service_fee_rate_percent, rs.tax_number, rs.phone
         FROM restaurants r
         JOIN restaurant_settings rs ON rs.restaurant_id = r.id
         WHERE r.id = ?`
      )
      .get(restaurantId) as NonNullable<typeof row>;
  }

  const hourRows = db
    .prepare(
      `SELECT day_of_week, is_open, open_time, close_time, break_start, break_end, is_overnight
       FROM business_hours WHERE restaurant_id = ? ORDER BY day_of_week ASC`
    )
    .all(restaurantId) as Array<{
    day_of_week: number;
    is_open: number;
    open_time: string;
    close_time: string;
    break_start: string | null;
    break_end: string | null;
    is_overnight: number;
  }>;

  const holidayRows = db
    .prepare(
      `SELECT id, date_iso, end_date_iso, label, is_closed, open_time, close_time
       FROM restaurant_holidays WHERE restaurant_id = ? ORDER BY date_iso ASC`
    )
    .all(restaurantId) as Array<{
    id: string;
    date_iso: string;
    end_date_iso: string | null;
    label: string;
    is_closed: number;
    open_time: string | null;
    close_time: string | null;
  }>;

  const currencyUpper = (row.currency || 'TND').toUpperCase();
  const normalizedCurrency: 'TND' | 'EUR' | 'USD' =
    currencyUpper === 'EUR' || currencyUpper === 'USD' ? currencyUpper : 'TND';
  const currencyDecimalsRaw = Number(row.currency_decimals);
  const currencyDecimals: 2 | 3 =
    currencyDecimalsRaw === 2 || currencyDecimalsRaw === 3
      ? currencyDecimalsRaw
      : getCurrencyDecimals(normalizedCurrency) === 3
        ? 3
        : 2;

  const enabledModes = safeJsonParse<OrderingMode[]>(
    String(row.enabled_modes_json ?? ''),
    ['DINE_IN', 'TAKEAWAY']
  ).filter((m) => m === 'DINE_IN' || m === 'TAKEAWAY' || m === 'PICKUP');

  return {
    restaurantId: row.id,
    isActive: Number(row.is_active ?? 1) === 1,
    currency: normalizedCurrency,
    currencyDecimals,
    timezone: String(row.timezone ?? 'Africa/Tunis'),
    status: (Number(row.is_active ?? 1) !== 1
      ? 'INACTIVE'
      : row.status ?? 'ACTIVE') as RestaurantStatus,
    enabledModes: enabledModes.length > 0 ? enabledModes : ['DINE_IN'],
    allowCustomerNotes: Number(row.allow_customer_notes ?? 1) === 1,
    allowMultipleOrders: Number(row.allow_multiple_orders ?? 1) === 1,
    autoConfirmOrders: Number(row.auto_confirm_orders ?? 0) === 1,
    minOrderCents: Number(row.min_order_cents ?? 0),
    defaultPrepMinutes: Number(row.default_prep_minutes ?? 4),
    allowCustomerCancel: Number(row.allow_customer_cancel ?? 0) === 1,
    allowCustomerModify: Number(row.allow_customer_modify ?? 0) === 1,
    customerInfoConfig: sanitizeCustomerInfoConfig(
      safeJsonParse<Partial<CustomerInfoConfigDto>>(String(row.customer_info_config_json ?? '{}'), {})
    ),
    loyaltyEnabled: Number(row.loyalty_enabled ?? 1) === 1,
    vatRatePercent: Number(row.vat_rate_percent ?? 19.0),
    serviceFeeRatePercent: Number(row.service_fee_rate_percent ?? 0.0),
    taxNumber: String(row.tax_number ?? ''),
    phone: String(row.phone ?? ''),
    businessHours: hourRows.map((h) => ({
      dayOfWeek: h.day_of_week,
      isOpen: h.is_open === 1,
      openTime: h.open_time,
      closeTime: h.close_time,
      breakStart: h.break_start,
      breakEnd: h.break_end,
      isOvernight: h.is_overnight === 1,
    })),
    holidays: holidayRows.map((hol) => ({
      id: hol.id,
      dateIso: hol.date_iso,
      endDateIso: hol.end_date_iso,
      label: hol.label,
      isClosed: hol.is_closed === 1,
      openTime: hol.open_time,
      closeTime: hol.close_time,
    })),
  };
}

export function getFullRestaurantSettings(
  db: Database.Database,
  restaurantId: string
): FullRestaurantSettingsDto | null {
  const rest = db
    .prepare(
      `SELECT id, slug, name, tagline, currency, hide_out_of_stock, is_active FROM restaurants WHERE id = ?`
    )
    .get(restaurantId) as
    | {
        id: string;
        slug: string;
        name: string;
        tagline: string;
        currency: string;
        hide_out_of_stock: number;
        is_active: number;
      }
    | undefined;
  if (!rest) return null;

  let row = db
    .prepare(`SELECT * FROM restaurant_settings WHERE restaurant_id = ?`)
    .get(restaurantId) as Record<string, unknown> | undefined;

  if (!row) {
    ensureRestaurantSettings(db, restaurantId);
    row = db
      .prepare(`SELECT * FROM restaurant_settings WHERE restaurant_id = ?`)
      .get(restaurantId) as Record<string, unknown>;
  }

  const hourRows = db
    .prepare(
      `SELECT day_of_week, is_open, open_time, close_time, break_start, break_end, is_overnight
       FROM business_hours WHERE restaurant_id = ? ORDER BY day_of_week ASC`
    )
    .all(restaurantId) as Array<{
    day_of_week: number;
    is_open: number;
    open_time: string;
    close_time: string;
    break_start: string | null;
    break_end: string | null;
    is_overnight: number;
  }>;

  const holidayRows = db
    .prepare(
      `SELECT id, date_iso, end_date_iso, label, is_closed, open_time, close_time
       FROM restaurant_holidays WHERE restaurant_id = ? ORDER BY date_iso ASC`
    )
    .all(restaurantId) as Array<{
    id: string;
    date_iso: string;
    end_date_iso: string | null;
    label: string;
    is_closed: number;
    open_time: string | null;
    close_time: string | null;
  }>;

  const currencyUpper = (rest.currency || 'TND').toUpperCase();
  const normalizedCurrency: 'TND' | 'EUR' | 'USD' =
    currencyUpper === 'EUR' || currencyUpper === 'USD' ? currencyUpper : 'TND';
  const currencyDecimalsRaw = Number(row.currency_decimals);
  const currencyDecimals: 2 | 3 =
    currencyDecimalsRaw === 2 || currencyDecimalsRaw === 3
      ? currencyDecimalsRaw
      : getCurrencyDecimals(normalizedCurrency) === 3
        ? 3
        : 2;

  const enabledLanguages = safeJsonParse<Array<'en' | 'fr' | 'ar'>>(
    String(row.enabled_languages_json ?? ''),
    ['en', 'fr', 'ar']
  ).filter((l) => l === 'en' || l === 'fr' || l === 'ar');

  const enabledModes = safeJsonParse<OrderingMode[]>(
    String(row.enabled_modes_json ?? ''),
    ['DINE_IN', 'TAKEAWAY']
  ).filter((m) => m === 'DINE_IN' || m === 'TAKEAWAY' || m === 'PICKUP');

  const defaultLang = String(row.default_language ?? 'en');
  const defaultLanguage: 'en' | 'fr' | 'ar' =
    defaultLang === 'fr' || defaultLang === 'ar' ? defaultLang : 'en';

  const profile: RestaurantProfileSettingsDto = {
    name: rest.name,
    tagline: rest.tagline,
    businessType: String(row.business_type ?? 'coffee_shop') as BusinessType,
    status: String(row.status ?? 'ACTIVE') as RestaurantStatus,
    description: String(row.description ?? ''),
    logoUrl: (row.logo_url as string | null) ?? null,
    coverUrl: (row.cover_url as string | null) ?? null,
    phone: String(row.phone ?? ''),
    email: String(row.email ?? ''),
    address: String(row.address ?? ''),
    website: String(row.website ?? ''),
    socialLinks: safeJsonParse<SocialLinksDto>(String(row.social_links_json ?? '{}'), {}),
    showName: Number(row.show_name ?? 1) === 1,
    showDescription: Number(row.show_description ?? 1) === 1,
    showAddress: Number(row.show_address ?? 1) === 1,
    showPhone: Number(row.show_phone ?? 1) === 1,
    showSocialLinks: Number(row.show_social_links ?? 1) === 1,
    welcomeMessage: String(row.welcome_message ?? ''),
    announcementMessage: String(row.announcement_message ?? ''),
  };

  const regional: RestaurantRegionalSettingsDto = {
    timezone: String(row.timezone ?? 'Africa/Tunis'),
    defaultLanguage,
    enabledLanguages: enabledLanguages.length > 0 ? enabledLanguages : [defaultLanguage],
    currency: normalizedCurrency,
    currencyDecimals,
  };

  const appearance = sanitizeAppearance(
    safeJsonParse<Partial<RestaurantAppearanceSettingsDto>>(String(row.appearance_json ?? '{}'), {})
  );

  const defaultOrdering = createDefaultOrderingSettings(rest.hide_out_of_stock === 1);
  const ordering: RestaurantOrderingSettingsDto = {
    enabledModes: enabledModes.length > 0 ? enabledModes : ['DINE_IN'],
    allowCustomerNotes: Number(row.allow_customer_notes ?? 1) === 1,
    allowMultipleOrders: Number(row.allow_multiple_orders ?? 1) === 1,
    autoConfirmOrders: Number(row.auto_confirm_orders ?? 0) === 1,
    minOrderCents: Number(row.min_order_cents ?? 0),
    defaultPrepMinutes: Number(row.default_prep_minutes ?? 4),
    allowCustomerCancel: Number(row.allow_customer_cancel ?? 0) === 1,
    allowCustomerModify: Number(row.allow_customer_modify ?? 0) === 1,
    customerInfoConfig: sanitizeCustomerInfoConfig(
      safeJsonParse<Partial<CustomerInfoConfigDto>>(
        String(row.customer_info_config_json ?? '{}'),
        {}
      )
    ),
    visibleStatuses: safeJsonParse<string[]>(
      String(row.visible_statuses_json ?? ''),
      defaultOrdering.visibleStatuses
    ),
    closedOrderingPolicy:
      String(row.closed_ordering_policy ?? 'BLOCK_ORDERS') === 'BROWSE_ONLY'
        ? 'BROWSE_ONLY'
        : 'BLOCK_ORDERS',
    hideOutOfStock: rest.hide_out_of_stock === 1,
    loyaltyEnabled: Number(row.loyalty_enabled ?? 1) === 1,
    deliveryEnabled: Number(row.delivery_enabled ?? 0) === 1,
    deliveryFeeCents: Number(row.delivery_fee_cents ?? 0),
    deliveryEstimatedMinutes: Number(row.delivery_estimated_minutes ?? 30),
  };

  const businessHours: BusinessDayScheduleDto[] = hourRows.map((h) => ({
    dayOfWeek: h.day_of_week,
    isOpen: h.is_open === 1,
    openTime: h.open_time,
    closeTime: h.close_time,
    breakStart: h.break_start,
    breakEnd: h.break_end,
    isOvernight: h.is_overnight === 1,
  }));

  const holidays: RestaurantHolidayDto[] = holidayRows.map((hol) => ({
    id: hol.id,
    dateIso: hol.date_iso,
    endDateIso: hol.end_date_iso,
    label: hol.label,
    isClosed: hol.is_closed === 1,
    openTime: hol.open_time,
    closeTime: hol.close_time,
  }));

  const paymentStored = parseStoredPaymentSettings(
    (row.payment_settings_json as string | null | undefined) ?? '{}'
  );
  const payment = toPublicAdminPaymentSettings(paymentStored) ?? createDefaultPaymentSettings();

  const tax: RestaurantTaxSettingsDto = {
    vatRatePercent: Number(row.vat_rate_percent ?? 19.0),
    serviceFeeRatePercent: Number(row.service_fee_rate_percent ?? 0.0),
    phone: String(row.phone ?? ''),
    taxNumber: String(row.tax_number ?? ''),
  };

  return {
    restaurantId: rest.id,
    slug: rest.slug,
    profile,
    regional,
    appearance,
    ordering,
    tax,
    payment,
    businessHours,
    holidays,
  };
}

export function getPublicRestaurantConfig(
  db: Database.Database,
  restaurantId: string
): PublicRestaurantConfigDto | null {
  const full = getFullRestaurantSettings(db, restaurantId);
  if (!full) return null;
  const row = db
    .prepare(`SELECT is_active FROM restaurants WHERE id = ?`)
    .get(restaurantId) as { is_active: number } | undefined;
  const pub = toPublicRestaurantConfig(full);
  if (row && row.is_active !== 1) {
    pub.status = 'INACTIVE';
  }
  return pub;
}

export function updateRestaurantProfileSettings(
  db: Database.Database,
  restaurantId: string,
  patch: Partial<RestaurantProfileSettingsDto>
): FullRestaurantSettingsDto {
  const current = getFullRestaurantSettings(db, restaurantId);
  if (!current) throw notFoundError();
  const next: RestaurantProfileSettingsDto = {
    ...current.profile,
    ...patch,
    socialLinks: patch.socialLinks
      ? { ...current.profile.socialLinks, ...patch.socialLinks }
      : current.profile.socialLinks,
  };
  const nowIso = new Date().toISOString();

  db.transaction(() => {
    db.prepare(`UPDATE restaurants SET name = ?, tagline = ? WHERE id = ?`).run(
      next.name,
      next.tagline,
      restaurantId
    );
    db.prepare(
      `UPDATE restaurant_settings
       SET business_type = ?, status = ?, description = ?, logo_url = ?, cover_url = ?,
           phone = ?, email = ?, address = ?, website = ?, social_links_json = ?,
           show_name = ?, show_description = ?, show_address = ?, show_phone = ?, show_social_links = ?,
           welcome_message = ?, announcement_message = ?, updated_at = ?
       WHERE restaurant_id = ?`
    ).run(
      next.businessType,
      next.status,
      next.description,
      next.logoUrl ?? null,
      next.coverUrl ?? null,
      next.phone,
      next.email,
      next.address,
      next.website,
      JSON.stringify(next.socialLinks ?? {}),
      next.showName ? 1 : 0,
      next.showDescription ? 1 : 0,
      next.showAddress ? 1 : 0,
      next.showPhone ? 1 : 0,
      next.showSocialLinks ? 1 : 0,
      next.welcomeMessage,
      next.announcementMessage,
      nowIso,
      restaurantId
    );
  }).immediate();

  return getFullRestaurantSettings(db, restaurantId)!;
}

export function updateRestaurantRegionalSettings(
  db: Database.Database,
  restaurantId: string,
  patch: Partial<RestaurantRegionalSettingsDto>
): FullRestaurantSettingsDto {
  const current = getFullRestaurantSettings(db, restaurantId);
  if (!current) throw notFoundError();
  const next: RestaurantRegionalSettingsDto = {
    ...current.regional,
    ...patch,
  };
  if (!next.enabledLanguages.includes(next.defaultLanguage)) {
    next.enabledLanguages = [next.defaultLanguage, ...next.enabledLanguages];
  }
  const nowIso = new Date().toISOString();

  db.transaction(() => {
    db.prepare(`UPDATE restaurants SET currency = ? WHERE id = ?`).run(
      next.currency,
      restaurantId
    );
    db.prepare(
      `UPDATE restaurant_settings
       SET timezone = ?, default_language = ?, enabled_languages_json = ?, currency_decimals = ?, updated_at = ?
       WHERE restaurant_id = ?`
    ).run(
      next.timezone,
      next.defaultLanguage,
      JSON.stringify(next.enabledLanguages),
      next.currencyDecimals,
      nowIso,
      restaurantId
    );
  }).immediate();

  return getFullRestaurantSettings(db, restaurantId)!;
}

export function updateRestaurantAppearanceSettings(
  db: Database.Database,
  restaurantId: string,
  patch: Partial<RestaurantAppearanceSettingsDto>
): FullRestaurantSettingsDto {
  const current = getFullRestaurantSettings(db, restaurantId);
  if (!current) throw notFoundError();
  const next = sanitizeAppearance({ ...current.appearance, ...patch });
  const nowIso = new Date().toISOString();

  db.prepare(
    `UPDATE restaurant_settings SET appearance_json = ?, updated_at = ? WHERE restaurant_id = ?`
  ).run(JSON.stringify(next), nowIso, restaurantId);

  return getFullRestaurantSettings(db, restaurantId)!;
}

export function updateRestaurantOrderingSettings(
  db: Database.Database,
  restaurantId: string,
  patch: Partial<RestaurantOrderingSettingsDto>
): FullRestaurantSettingsDto {
  const current = getFullRestaurantSettings(db, restaurantId);
  if (!current) throw notFoundError();
  const next: RestaurantOrderingSettingsDto = {
    ...current.ordering,
    ...patch,
    customerInfoConfig: patch.customerInfoConfig
      ? sanitizeCustomerInfoConfig({ ...current.ordering.customerInfoConfig, ...patch.customerInfoConfig })
      : current.ordering.customerInfoConfig,
  };
  const nowIso = new Date().toISOString();

  db.transaction(() => {
    db.prepare(`UPDATE restaurants SET hide_out_of_stock = ? WHERE id = ?`).run(
      next.hideOutOfStock ? 1 : 0,
      restaurantId
    );
    db.prepare(
      `UPDATE restaurant_settings
       SET enabled_modes_json = ?, allow_customer_notes = ?, allow_multiple_orders = ?,
           auto_confirm_orders = ?, min_order_cents = ?, default_prep_minutes = ?,
           allow_customer_cancel = ?, allow_customer_modify = ?, customer_info_config_json = ?,
           visible_statuses_json = ?, closed_ordering_policy = ?, loyalty_enabled = ?, updated_at = ?
       WHERE restaurant_id = ?`
    ).run(
      JSON.stringify(next.enabledModes.length > 0 ? next.enabledModes : ['DINE_IN']),
      next.allowCustomerNotes ? 1 : 0,
      next.allowMultipleOrders ? 1 : 0,
      next.autoConfirmOrders ? 1 : 0,
      next.minOrderCents,
      next.defaultPrepMinutes,
      next.allowCustomerCancel ? 1 : 0,
      next.allowCustomerModify ? 1 : 0,
      JSON.stringify(next.customerInfoConfig),
      JSON.stringify(next.visibleStatuses),
      next.closedOrderingPolicy,
      next.loyaltyEnabled ? 1 : 0,
      nowIso,
      restaurantId
    );
  }).immediate();

  return getFullRestaurantSettings(db, restaurantId)!;
}

export function updateRestaurantHoursSettings(
  db: Database.Database,
  restaurantId: string,
  params: {
    businessHours?: BusinessDayScheduleDto[];
    holidays?: Array<Omit<RestaurantHolidayDto, 'id'> & { id?: string }>;
  }
): FullRestaurantSettingsDto {
  const current = getFullRestaurantSettings(db, restaurantId);
  if (!current) throw notFoundError();
  const nowIso = new Date().toISOString();

  db.transaction(() => {
    if (params.businessHours) {
      const upsert = db.prepare(
        `INSERT INTO business_hours (
          id, restaurant_id, day_of_week, is_open, open_time, close_time, break_start, break_end, is_overnight
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(restaurant_id, day_of_week) DO UPDATE SET
          is_open = excluded.is_open,
          open_time = excluded.open_time,
          close_time = excluded.close_time,
          break_start = excluded.break_start,
          break_end = excluded.break_end,
          is_overnight = excluded.is_overnight`
      );
      for (const day of params.businessHours) {
        upsert.run(
          `bh_${restaurantId}_${day.dayOfWeek}`,
          restaurantId,
          day.dayOfWeek,
          day.isOpen ? 1 : 0,
          day.openTime,
          day.closeTime,
          day.breakStart || null,
          day.breakEnd || null,
          day.isOvernight ? 1 : 0
        );
      }
    }

    if (params.holidays) {
      db.prepare(`DELETE FROM restaurant_holidays WHERE restaurant_id = ?`).run(restaurantId);
      const insertHol = db.prepare(
        `INSERT INTO restaurant_holidays (
          id, restaurant_id, date_iso, end_date_iso, label, is_closed, open_time, close_time, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const hol of params.holidays) {
        insertHol.run(
          hol.id && hol.id.trim() ? hol.id : `hol_${crypto.randomUUID()}`,
          restaurantId,
          hol.dateIso,
          hol.endDateIso || null,
          hol.label.trim(),
          hol.isClosed ? 1 : 0,
          hol.isClosed ? null : hol.openTime || '09:00',
          hol.isClosed ? null : hol.closeTime || '18:00',
          nowIso
        );
      }
    }

    db.prepare(`UPDATE restaurant_settings SET updated_at = ? WHERE restaurant_id = ?`).run(
      nowIso,
      restaurantId
    );
  }).immediate();

  return getFullRestaurantSettings(db, restaurantId)!;
}

export function applyRestaurantBusinessPreset(
  db: Database.Database,
  restaurantId: string,
  params: {
    businessType: BusinessType;
    applyCategories: boolean;
    applyDefaultPrepMinutes: boolean;
  }
): { settings: FullRestaurantSettingsDto; addedCategories: string[] } {
  const current = getFullRestaurantSettings(db, restaurantId);
  if (!current) throw notFoundError();
  const nowIso = new Date().toISOString();

  const addedCategories: string[] = [];
  db.transaction(() => {
    const existingCats = db
      .prepare(`SELECT name, sort_order FROM categories WHERE restaurant_id = ? ORDER BY sort_order ASC`)
      .all(restaurantId) as Array<{ name: string; sort_order: number }>;

    const plan = computePresetMergePlan(
      existingCats.map((c) => c.name),
      params.businessType
    );

    if (params.applyCategories && plan.categoriesToAdd.length > 0) {
      let nextOrder =
        existingCats.reduce((max, c) => Math.max(max, c.sort_order), 0) + 1;
      const insertCat = db.prepare(
        `INSERT OR IGNORE INTO categories (id, restaurant_id, name, description, sort_order, is_active, created_at)
         VALUES (?, ?, ?, '', ?, 1, ?)`
      );
      for (const name of plan.categoriesToAdd) {
        insertCat.run(`cat_${crypto.randomUUID()}`, restaurantId, name, nextOrder, nowIso);
        addedCategories.push(name);
        nextOrder += 1;
      }
    }

    db.prepare(
      `UPDATE restaurant_settings
       SET business_type = ?,
           default_prep_minutes = CASE WHEN ? = 1 THEN ? ELSE default_prep_minutes END,
           updated_at = ?
       WHERE restaurant_id = ?`
    ).run(
      params.businessType,
      params.applyDefaultPrepMinutes ? 1 : 0,
      plan.defaultPrepMinutes,
      nowIso,
      restaurantId
    );
  }).immediate();

  return {
    settings: getFullRestaurantSettings(db, restaurantId)!,
    addedCategories,
  };
}

export function updateRestaurantPaymentSettings(
  db: Database.Database,
  restaurantId: string,
  patch: RestaurantPaymentSettingsUpdateDto
): FullRestaurantSettingsDto {
  const row = db
    .prepare(`SELECT payment_settings_json FROM restaurant_settings WHERE restaurant_id = ?`)
    .get(restaurantId) as { payment_settings_json?: string | null } | undefined;
  if (!row) {
    ensureRestaurantSettings(db, restaurantId);
  }
  const latestRow = db
    .prepare(`SELECT payment_settings_json FROM restaurant_settings WHERE restaurant_id = ?`)
    .get(restaurantId) as { payment_settings_json?: string | null } | undefined;
  if (!latestRow) throw notFoundError();

  const current = parseStoredPaymentSettings(latestRow.payment_settings_json);
  const nextGateway: PaymentGateway = patch.gateway ?? current.gateway;
  const nextMode: PaymentMode = patch.mode ?? current.mode;

  const gatewayChanged = nextGateway !== current.gateway;
  const nextDefaults = PLACEHOLDER_KEYS[nextGateway];

  let nextPublishableKey =
    patch.publishableKey !== undefined ? patch.publishableKey.trim() : current.publishableKey;
  if (!nextPublishableKey || (gatewayChanged && isPlaceholderPaymentKey(current.publishableKey) && patch.publishableKey === undefined)) {
    nextPublishableKey = nextDefaults.publishableKey;
  } else if (
    gatewayChanged &&
    patch.publishableKey !== undefined &&
    isPlaceholderPaymentKey(patch.publishableKey)
  ) {
    nextPublishableKey = nextDefaults.publishableKey;
  }

  let nextSecretKey = current.secretKey;
  if (patch.secretKey !== undefined) {
    const trimmedSecret = patch.secretKey.trim();
    if (trimmedSecret && !trimmedSecret.startsWith('••••')) {
      nextSecretKey = trimmedSecret;
    } else if (gatewayChanged && isPlaceholderPaymentKey(current.secretKey)) {
      nextSecretKey = nextDefaults.secretKey;
    }
  } else if (gatewayChanged && isPlaceholderPaymentKey(current.secretKey)) {
    nextSecretKey = nextDefaults.secretKey;
  }

  if (nextMode === 'LIVE') {
    const hasNonPlaceholderPub = !isPlaceholderPaymentKey(nextPublishableKey);
    const hasNonPlaceholderSec = !isPlaceholderPaymentKey(nextSecretKey);
    const hasTestPrefix =
      nextPublishableKey.startsWith('pk_test_') || nextSecretKey.startsWith('sk_test_');
    if (!hasNonPlaceholderPub || !hasNonPlaceholderSec || hasTestPrefix) {
      throw new AppError(
        400,
        'LIVE_KEYS_REQUIRED',
        'Live mode requires your own merchant publishable key and secret key. Test or placeholder keys cannot be used in Live mode.'
      );
    }
  }

  const nextStored: StoredPaymentSettings = {
    gateway: nextGateway,
    mode: nextMode,
    publishableKey: nextPublishableKey,
    secretKey: nextSecretKey,
  };
  const nowIso = new Date().toISOString();

  db.prepare(
    `UPDATE restaurant_settings SET payment_settings_json = ?, updated_at = ? WHERE restaurant_id = ?`
  ).run(JSON.stringify(nextStored), nowIso, restaurantId);

  return getFullRestaurantSettings(db, restaurantId)!;
}

export function updateRestaurantTaxSettings(
  db: Database.Database,
  restaurantId: string,
  patch: {
    vatRatePercent?: number;
    serviceFeeRatePercent?: number;
    phone?: string;
    taxNumber?: string;
  }
): FullRestaurantSettingsDto {
  ensureRestaurantSettings(db, restaurantId);
  const sets: string[] = ['updated_at = ?'];
  const values: unknown[] = [new Date().toISOString()];

  if (patch.vatRatePercent !== undefined) {
    sets.push('vat_rate_percent = ?');
    values.push(Math.max(0, patch.vatRatePercent));
  }
  if (patch.serviceFeeRatePercent !== undefined) {
    sets.push('service_fee_rate_percent = ?');
    values.push(Math.max(0, patch.serviceFeeRatePercent));
  }
  if (patch.phone !== undefined) {
    sets.push('phone = ?');
    values.push(patch.phone.trim());
  }
  if (patch.taxNumber !== undefined) {
    sets.push('tax_number = ?');
    values.push(patch.taxNumber.trim());
  }

  values.push(restaurantId);
  db.prepare(
    `UPDATE restaurant_settings SET ${sets.join(', ')} WHERE restaurant_id = ?`
  ).run(...values);

  const full = getFullRestaurantSettings(db, restaurantId);
  if (!full) throw notFoundError();
  return full;
}


