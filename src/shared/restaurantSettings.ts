export type BusinessType =
  | 'coffee_shop'
  | 'restaurant'
  | 'fast_food'
  | 'ice_cream'
  | 'bakery'
  | 'custom';

export type RestaurantStatus = 'ACTIVE' | 'TEMPORARILY_CLOSED' | 'INACTIVE';

export type ThemeMode = 'light' | 'dark' | 'auto';

export type MenuLayoutMode = 'grid' | 'list';
export type CardStyle = 'elevated' | 'bordered' | 'minimal';
export type ImageStyle = 'rounded' | 'square' | 'compact';
export type CategoryNavStyle = 'tabs' | 'sidebar' | 'dropdown';
export type HeaderLayout = 'standard' | 'centered' | 'compact';
export type LogoPosition = 'left' | 'center' | 'hidden';
export type MenuDensity = 'comfortable' | 'compact';

export type OrderingMode = 'DINE_IN' | 'TAKEAWAY' | 'PICKUP' | 'DELIVERY';
export type ClosedOrderingPolicy = 'BLOCK_ORDERS' | 'BROWSE_ONLY';
export type ProductAvailabilityStatus =
  | 'AVAILABLE'
  | 'TEMPORARILY_UNAVAILABLE'
  | 'OUT_OF_STOCK';

export const ALLOWED_HEADING_FONTS = [
  'Plus Jakarta Sans',
  'Outfit',
  'Manrope',
  'Playfair Display',
  'Lora',
  'DM Sans',
] as const;

export const ALLOWED_BODY_FONTS = [
  'DM Sans',
  'Plus Jakarta Sans',
  'Manrope',
  'Outfit',
  'Lora',
] as const;

export type HeadingFontChoice = (typeof ALLOWED_HEADING_FONTS)[number];
export type BodyFontChoice = (typeof ALLOWED_BODY_FONTS)[number];

export interface SocialLinksDto {
  instagram?: string;
  facebook?: string;
  tiktok?: string;
}

export interface CustomerInfoModeRequirement {
  requireName: boolean;
  requirePhone: boolean;
  requirePickupTime: boolean;
}

export type CustomerInfoConfigDto = Record<OrderingMode, CustomerInfoModeRequirement>;

export interface BusinessDayScheduleDto {
  dayOfWeek: number; // 0 = Sunday .. 6 = Saturday
  isOpen: boolean;
  openTime: string; // HH:MM
  closeTime: string; // HH:MM
  breakStart: string | null;
  breakEnd: string | null;
  isOvernight: boolean;
}

export interface RestaurantHolidayDto {
  id: string;
  dateIso: string; // YYYY-MM-DD
  endDateIso: string | null;
  label: string;
  isClosed: boolean;
  openTime: string | null;
  closeTime: string | null;
}

export interface RestaurantProfileSettingsDto {
  name: string;
  tagline: string;
  businessType: BusinessType;
  status: RestaurantStatus;
  description: string;
  logoUrl: string | null;
  coverUrl: string | null;
  phone: string;
  email: string;
  address: string;
  website: string;
  socialLinks: SocialLinksDto;
  showName: boolean;
  showDescription: boolean;
  showAddress: boolean;
  showPhone: boolean;
  showSocialLinks: boolean;
  welcomeMessage: string;
  announcementMessage: string;
}

export interface RestaurantRegionalSettingsDto {
  timezone: string;
  defaultLanguage: 'en' | 'fr' | 'ar';
  enabledLanguages: Array<'en' | 'fr' | 'ar'>;
  currency: 'TND' | 'EUR' | 'USD';
  currencyDecimals: 2 | 3;
}

export interface RestaurantAppearanceSettingsDto {
  themeMode: ThemeMode;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  backgroundColor: string;
  textColor: string;
  headingFont: HeadingFontChoice;
  bodyFont: BodyFontChoice;
  cardStyle: CardStyle;
  layoutMode: MenuLayoutMode;
  imageStyle: ImageStyle;
  categoryNavStyle: CategoryNavStyle;
  headerLayout: HeaderLayout;
  logoPosition: LogoPosition;
  density: MenuDensity;
  showProductDescriptions: boolean;
  showPrepTime: boolean;
  showDietaryTags: boolean;
  showProductImages: boolean;
}

export interface RestaurantOrderingSettingsDto {
  enabledModes: OrderingMode[];
  allowCustomerNotes: boolean;
  allowMultipleOrders: boolean;
  autoConfirmOrders: boolean;
  minOrderCents: number;
  defaultPrepMinutes: number;
  allowCustomerCancel: boolean;
  allowCustomerModify: boolean;
  customerInfoConfig: CustomerInfoConfigDto;
  visibleStatuses: string[];
  closedOrderingPolicy: ClosedOrderingPolicy;
  hideOutOfStock: boolean;
  loyaltyEnabled: boolean;
  deliveryEnabled: boolean;
  deliveryFeeCents: number;
  deliveryEstimatedMinutes: number;
}

export type PaymentGateway = 'KONNECT' | 'STRIPE';
export type PaymentMode = 'TEST' | 'LIVE';

export interface RestaurantPaymentSettingsDto {
  gateway: PaymentGateway;
  mode: PaymentMode;
  publishableKey: string;
  secretKeySet: boolean;
  secretKeyMasked: string;
  hasRealKeys: boolean;
}

export interface RestaurantPaymentSettingsUpdateDto {
  gateway?: PaymentGateway;
  mode?: PaymentMode;
  publishableKey?: string;
  secretKey?: string;
}

export interface PublicPaymentConfigDto {
  onlineCardEnabled: boolean;
  gateway: PaymentGateway;
  mode: PaymentMode;
}

export interface RestaurantTaxSettingsDto {
  vatRatePercent: number; // default 19
  serviceFeeRatePercent: number; // default 0
  phone: string;
  taxNumber: string; // matricule fiscal
}

export interface FullRestaurantSettingsDto {
  restaurantId: string;
  slug: string;
  profile: RestaurantProfileSettingsDto;
  regional: RestaurantRegionalSettingsDto;
  appearance: RestaurantAppearanceSettingsDto;
  ordering: RestaurantOrderingSettingsDto;
  tax: RestaurantTaxSettingsDto;
  payment: RestaurantPaymentSettingsDto;
  businessHours: BusinessDayScheduleDto[];
  holidays: RestaurantHolidayDto[];
}

export interface PublicRestaurantConfigDto {
  id: string;
  name: string;
  slug: string;
  tagline: string;
  currency: string;
  currencyDecimals: 2 | 3;
  hideOutOfStock: boolean;
  businessType: BusinessType;
  status: RestaurantStatus;
  showName: boolean;
  description: string | null;
  logoUrl: string | null;
  coverUrl: string | null;
  address: string | null;
  phone: string | null;
  taxNumber?: string | null;
  tax?: RestaurantTaxSettingsDto;
  website: string | null;
  socialLinks: SocialLinksDto | null;
  welcomeMessage: string;
  announcementMessage: string;
  timezone: string;
  defaultLanguage: 'en' | 'fr' | 'ar';
  enabledLanguages: Array<'en' | 'fr' | 'ar'>;
  appearance: RestaurantAppearanceSettingsDto;
  ordering: {
    enabledModes: OrderingMode[];
    allowCustomerNotes: boolean;
    allowMultipleOrders: boolean;
    autoConfirmOrders: boolean;
    minOrderCents: number;
    defaultPrepMinutes: number;
    allowCustomerCancel: boolean;
    allowCustomerModify: boolean;
    customerInfoConfig: CustomerInfoConfigDto;
    visibleStatuses: string[];
    closedOrderingPolicy: ClosedOrderingPolicy;
    loyaltyEnabled: boolean;
  };
  payment?: PublicPaymentConfigDto;
  businessHours: BusinessDayScheduleDto[];
  holidays: RestaurantHolidayDto[];
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function normalizeHexColor(value: string | undefined | null, fallback: string): string {
  const trimmed = (value ?? '').trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed.toUpperCase() : fallback;
}

export function createDefaultBusinessHours(): BusinessDayScheduleDto[] {
  return [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
    dayOfWeek,
    isOpen: true,
    openTime: '00:00',
    closeTime: '23:59',
    breakStart: null,
    breakEnd: null,
    isOvernight: false,
  }));
}

export function createDefaultCustomerInfoConfig(): CustomerInfoConfigDto {
  return {
    DINE_IN: { requireName: false, requirePhone: false, requirePickupTime: false },
    TAKEAWAY: { requireName: true, requirePhone: false, requirePickupTime: false },
    PICKUP: { requireName: true, requirePhone: true, requirePickupTime: true },
    DELIVERY: { requireName: true, requirePhone: true, requirePickupTime: false },
  };
}

export function createDefaultAppearanceSettings(): RestaurantAppearanceSettingsDto {
  return {
    themeMode: 'light',
    primaryColor: '#14532D',
    secondaryColor: '#18181B',
    accentColor: '#B45309',
    backgroundColor: '#F8F7F4',
    textColor: '#18181B',
    headingFont: 'Plus Jakarta Sans',
    bodyFont: 'DM Sans',
    cardStyle: 'elevated',
    layoutMode: 'grid',
    imageStyle: 'rounded',
    categoryNavStyle: 'tabs',
    headerLayout: 'standard',
    logoPosition: 'left',
    density: 'comfortable',
    showProductDescriptions: true,
    showPrepTime: true,
    showDietaryTags: true,
    showProductImages: true,
  };
}

export function createDefaultOrderingSettings(
  hideOutOfStock = false
): RestaurantOrderingSettingsDto {
  return {
    enabledModes: ['DINE_IN', 'TAKEAWAY'],
    allowCustomerNotes: true,
    allowMultipleOrders: true,
    autoConfirmOrders: false,
    minOrderCents: 0,
    defaultPrepMinutes: 5,
    allowCustomerCancel: false,
    allowCustomerModify: false,
    customerInfoConfig: createDefaultCustomerInfoConfig(),
    visibleStatuses: ['PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'SERVED', 'CANCELLED'],
    closedOrderingPolicy: 'BLOCK_ORDERS',
    hideOutOfStock,
    loyaltyEnabled: true,
    deliveryEnabled: false,
    deliveryFeeCents: 0,
    deliveryEstimatedMinutes: 30,
  };
}

export function createDefaultPaymentSettings(): RestaurantPaymentSettingsDto {
  return {
    gateway: 'KONNECT',
    mode: 'TEST',
    publishableKey: 'KONNECT_WALLET_TEST_PLACEHOLDER',
    secretKeySet: true,
    secretKeyMasked: '••••••••HOLDER',
    hasRealKeys: false,
  };
}

export function toPublicRestaurantConfig(
  settings: FullRestaurantSettingsDto
): PublicRestaurantConfigDto {
  const { profile, regional, appearance, ordering, payment, businessHours, holidays } = settings;
  return {
    id: settings.restaurantId,
    name: profile.showName ? profile.name : '',
    slug: settings.slug,
    tagline: profile.tagline,
    currency: regional.currency,
    currencyDecimals: regional.currencyDecimals,
    hideOutOfStock: ordering.hideOutOfStock,
    businessType: profile.businessType,
    status: profile.status,
    showName: profile.showName,
    description: profile.showDescription && profile.description ? profile.description : null,
    logoUrl: profile.logoUrl,
    coverUrl: profile.coverUrl,
    address: profile.showAddress && profile.address ? profile.address : null,
    phone: profile.showPhone && (settings.tax?.phone || profile.phone) ? (settings.tax?.phone || profile.phone) : null,
    taxNumber: settings.tax?.taxNumber || null,
    tax: settings.tax ?? {
      vatRatePercent: 19,
      serviceFeeRatePercent: 0,
      phone: profile.phone || '',
      taxNumber: '',
    },
    website: profile.showSocialLinks && profile.website ? profile.website : null,
    socialLinks: profile.showSocialLinks ? profile.socialLinks : null,
    welcomeMessage: profile.welcomeMessage,
    announcementMessage: profile.announcementMessage,
    timezone: regional.timezone,
    defaultLanguage: regional.defaultLanguage,
    enabledLanguages: regional.enabledLanguages,
    appearance,
    ordering: {
      enabledModes: ordering.enabledModes,
      allowCustomerNotes: ordering.allowCustomerNotes,
      allowMultipleOrders: ordering.allowMultipleOrders,
      autoConfirmOrders: ordering.autoConfirmOrders,
      minOrderCents: ordering.minOrderCents,
      defaultPrepMinutes: ordering.defaultPrepMinutes,
      allowCustomerCancel: ordering.allowCustomerCancel,
      allowCustomerModify: ordering.allowCustomerModify,
      customerInfoConfig: ordering.customerInfoConfig,
      visibleStatuses: ordering.visibleStatuses,
      closedOrderingPolicy: ordering.closedOrderingPolicy,
      loyaltyEnabled: ordering.loyaltyEnabled,
    },
    payment: {
      onlineCardEnabled: true,
      gateway: payment?.gateway ?? 'KONNECT',
      mode: payment?.mode ?? 'TEST',
    },
    businessHours,
    holidays,
  };
}

export const ORDERING_MODE_LABELS: Record<OrderingMode, string> = {
  DINE_IN: 'Dine-In (Table)',
  TAKEAWAY: 'Takeaway',
  PICKUP: 'Counter Pickup',
  DELIVERY: 'Delivery',
};

export const BUSINESS_TYPE_LABELS: Record<BusinessType, string> = {
  coffee_shop: 'Coffee Shop',
  restaurant: 'Restaurant',
  fast_food: 'Fast Food',
  ice_cream: 'Ice Cream Shop',
  bakery: 'Bakery',
  custom: 'Custom',
};

export const DAY_OF_WEEK_LABELS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

export const FONT_FAMILY_CSS: Record<HeadingFontChoice | BodyFontChoice, string> = {
  'Plus Jakarta Sans': '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
  'DM Sans': '"DM Sans", ui-sans-serif, system-ui, sans-serif',
  Outfit: '"Outfit", ui-sans-serif, system-ui, sans-serif',
  Manrope: '"Manrope", ui-sans-serif, system-ui, sans-serif',
  'Playfair Display': '"Playfair Display", Georgia, serif',
  Lora: '"Lora", Georgia, serif',
};
