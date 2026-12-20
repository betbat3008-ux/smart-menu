import type { DailyMetricsDto } from '../shared/dashboardMetrics';
import type { CategoryTranslations, ProductTranslations } from '../shared/i18n';
import type { LoyaltyAccountDto, LoyaltyTransactionDto } from '../shared/loyaltyRules';
import type {
  BusinessDayScheduleDto,
  BusinessType,
  CardStyle,
  CategoryNavStyle,
  ClosedOrderingPolicy,
  CustomerInfoConfigDto,
  FullRestaurantSettingsDto,
  HeaderLayout,
  ImageStyle,
  LogoPosition,
  MenuDensity,
  MenuLayoutMode,
  OrderingMode,
  PaymentGateway,
  PaymentMode,
  ProductAvailabilityStatus,
  PublicPaymentConfigDto,
  PublicRestaurantConfigDto,
  RestaurantAppearanceSettingsDto,
  RestaurantHolidayDto,
  RestaurantOrderingSettingsDto,
  RestaurantPaymentSettingsDto,
  RestaurantPaymentSettingsUpdateDto,
  RestaurantProfileSettingsDto,
  RestaurantRegionalSettingsDto,
  RestaurantStatus,
  RestaurantTaxSettingsDto,
  SocialLinksDto,
  ThemeMode,
} from '../shared/restaurantSettings';

export type {
  BusinessDayScheduleDto,
  BusinessType,
  CardStyle,
  CategoryNavStyle,
  ClosedOrderingPolicy,
  CustomerInfoConfigDto,
  FullRestaurantSettingsDto,
  HeaderLayout,
  ImageStyle,
  LogoPosition,
  LoyaltyAccountDto,
  LoyaltyTransactionDto,
  MenuDensity,
  MenuLayoutMode,
  OrderingMode,
  PaymentGateway,
  PaymentMode,
  ProductAvailabilityStatus,
  PublicPaymentConfigDto,
  PublicRestaurantConfigDto,
  RestaurantAppearanceSettingsDto,
  RestaurantHolidayDto,
  RestaurantOrderingSettingsDto,
  RestaurantPaymentSettingsDto,
  RestaurantPaymentSettingsUpdateDto,
  RestaurantProfileSettingsDto,
  RestaurantRegionalSettingsDto,
  RestaurantStatus,
  RestaurantTaxSettingsDto,
  SocialLinksDto,
  ThemeMode,
};

export type OrderStatus =
  | 'PENDING'
  | 'CONFIRMED'
  | 'PREPARING'
  | 'READY'
  | 'SERVED'
  | 'CANCELLED';

export type StaffRole = 'SUPER_ADMIN' | 'ADMIN' | 'MANAGER' | 'KITCHEN' | 'WAITER';

export interface StaffUser {
  id: string;
  email: string;
  name: string;
  role: StaffRole;
  restaurantId: string | null;
  restaurantName: string | null;
  currency?: string;
  currencyDecimals?: 2 | 3;
  totpEnabled?: boolean;
  mustChangePassword?: boolean;
}

export interface MenuSettingsDto {
  hideOutOfStock: boolean;
}

export type RestaurantDto = PublicRestaurantConfigDto;

export interface CategoryDto {
  id: string;
  name: string;
  description?: string;
  imageUrl?: string | null;
  sortOrder: number;
  isActive?: boolean;
  translations?: CategoryTranslations;
  createdAt?: string;
}

export interface ModifierOptionDto {
  id: string;
  name: string;
  priceDeltaCents: number;
  isDefault?: boolean;
}

export interface ModifierGroupDto {
  id: string;
  name: string;
  required: boolean;
  maxSelections: number;
  options: ModifierOptionDto[];
}

export interface ProductAllergenInfo {
  milk: boolean;
  gluten: boolean;
  nuts: boolean;
  egg: boolean;
  soy: boolean;
  other: string;
}

export interface ProductNutritionInfo {
  calories?: number;
  proteinG?: number;
  carbsG?: number;
  fatG?: number;
  notes?: string;
}

export interface ProductDto {
  id: string;
  categoryId: string;
  categoryName?: string;
  name: string;
  description: string;
  priceCents: number;
  imageUrl: string | null;
  dietaryTags: string;
  prepMinutes: number;
  isAvailable: boolean;
  availabilityStatus?: ProductAvailabilityStatus;
  isFeatured?: boolean;
  rewardPointsCost?: number | null;
  translations?: ProductTranslations;
  modifierGroups?: ModifierGroupDto[];
  allergens?: ProductAllergenInfo;
  nutrition?: ProductNutritionInfo;
}

export interface TableDto {
  id: string;
  label: string;
  seats: number;
  area?: string;
  isActive: boolean;
  qrTokenVersion: number;
  qrRotatedAt: string | null;
  activeSessionId?: string | null;
}

export interface QrProvisionDto {
  tableId?: string;
  label?: string;
  area?: string;
  seats?: number;
  qrTokenVersion?: number;
  qrToken: string;
  qrUrl: string;
  qrSvg: string;
}

export type PaymentMethod =
  | 'CASH_ON_DELIVERY'
  | 'CARD_ON_DELIVERY'
  | 'DEMO_CARD'
  | 'ONLINE_CARD';

export type PaymentStatus = 'UNPAID' | 'PENDING' | 'PAID' | 'FAILED';

export interface OrderPaymentSessionDto {
  sessionId: string;
  checkoutUrl: string;
  paymentReference: string;
  gateway: PaymentGateway;
  mode: PaymentMode;
  status: PaymentStatus;
}

export interface OrderItemModifierDto {
  group: 'size' | 'milk' | 'temperature' | 'extraShot' | 'extraSyrup';
  optionId: string;
  name: string;
  priceCents: number;
}

export interface OrderItemDto {
  id: string;
  productId: string;
  productName: string;
  unitPriceCents: number;
  quantity: number;
  notes: string;
  lineTotalCents: number;
  prepMinutes?: number;
  isLoyaltyReward?: boolean;
  modifiers?: OrderItemModifierDto[];
}

export interface OrderDto {
  id: string;
  restaurantId: string;
  tableId: string;
  tableLabel: string;
  tableSessionId: string;
  orderNumber: number;
  status: OrderStatus;
  paymentMethod?: PaymentMethod;
  paymentStatus?: PaymentStatus;
  paymentGateway?: PaymentGateway | null;
  paymentReference?: string | null;
  paymentUpdatedAt?: string | null;
  totalCents: number;
  customerNotes: string;
  orderingMode?: OrderingMode;
  customerName?: string;
  customerPhone?: string;
  pickupInfo?: string;
  currencySnapshot?: string;
  vatRatePercent?: number;
  serviceFeeRatePercent?: number;
  taxCents?: number;
  serviceFeeCents?: number;
  preTaxCents?: number;
  estimatedPrepMinutes?: number;
  loyaltyAccountId?: string | null;
  loyaltyPointsEarned?: number;
  loyaltyPointsRedeemed?: number;
  createdAt: string;
  updatedAt: string;
  readyAt?: string | null;
  items: OrderItemDto[];
}

export interface AdminLoyaltyResponseDto {
  summary: {
    totalMembers: number;
    totalPointsOutstanding: number;
    totalPointsEarned: number;
    totalPointsRedeemed: number;
    redeemableItemsCount: number;
  };
  members: LoyaltyAccountDto[];
  transactions: Array<LoyaltyTransactionDto & { customerName: string }>;
}

export interface TableSessionInfo {
  id: string;
  restaurantId: string;
  tableId: string;
  tableLabel: string;
  seats: number;
  expiresAt: string;
}

export interface TopProductStatDto {
  productId: string;
  name: string;
  unitsSold: number;
  revenueCents: number;
  imageUrl?: string | null;
}

export interface StatsDto {
  currency?: string;
  currencyDecimals?: 2 | 3;
  totalOrders: number;
  revenueCents: number;
  activeOrders: number;
  servedOrders: number;
  topDishes: TopProductStatDto[];
  dailyMetrics: DailyMetricsDto;
}

export interface AuditLogDto {
  id: string;
  actorType: string;
  actorId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  ipAddress: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export type StarterMenuOption = 'empty' | 'starter';

export interface AccessibleCafeDto {
  id: string;
  slug: string;
  name: string;
  currency: string;
  currencyDecimals: 2 | 3;
  isActive: boolean;
  role: StaffRole;
}

export interface PublicCafeTableDto {
  id: string;
  label: string;
  area: string;
  seats: number;
}

export interface PublicCafeDto {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  currency: string;
  currencyDecimals: 2 | 3;
  defaultLanguage: 'en' | 'fr' | 'ar';
  tables: PublicCafeTableDto[];
}

export interface PlatformCafeAdminSummary {
  id: string;
  name: string;
  email: string;
  isActive: boolean;
  mustChangePassword: boolean;
}

export interface HandoverCredentials {
  cafeName: string;
  adminName: string | null;
  adminEmail: string;
  temporaryPassword: string;
}

export interface PlatformCafeDto {
  id: string;
  slug: string;
  name: string;
  address: string;
  phone: string;
  tagline: string;
  currency: 'TND' | 'EUR' | 'USD';
  currencyDecimals: 2 | 3;
  defaultLanguage: 'en' | 'fr' | 'ar';
  isActive: boolean;
  status: RestaurantStatus;
  createdAt: string;
  tableCount: number;
  categoryCount: number;
  productCount: number;
  orderCount: number;
  adminUser?: PlatformCafeAdminSummary | null;
}

export interface CreateCafePayload {
  name: string;
  address?: string;
  phone?: string;
  currency: 'TND' | 'EUR' | 'USD';
  defaultLanguage: 'en' | 'fr' | 'ar';
  starterMenu: StarterMenuOption;
  adminEmail?: string;
  adminName?: string;
  adminPassword?: string;
}

export interface UpdateCafePayload {
  name?: string;
  address?: string;
  phone?: string;
  currency?: 'TND' | 'EUR' | 'USD';
  defaultLanguage?: 'en' | 'fr' | 'ar';
  isActive?: boolean;
}

export type AssignableStaffRole = 'ADMIN' | 'KITCHEN' | 'WAITER';

export interface StaffMemberDto {
  id: string;
  restaurantId: string | null;
  restaurantName: string | null;
  email: string;
  name: string;
  role: StaffRole;
  isActive: boolean;
  totpEnabled: boolean;
  mustChangePassword?: boolean;
  createdAt: string;
}

export interface CreateStaffUserPayload {
  name: string;
  email: string;
  password: string;
  role: AssignableStaffRole;
  restaurantId?: string;
}

export interface UpdateStaffUserPayload {
  name?: string;
  email?: string;
  role?: AssignableStaffRole;
  restaurantId?: string;
  isActive?: boolean;
  newPassword?: string;
}
