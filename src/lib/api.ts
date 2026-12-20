import {
  resolveDateRangeSelection,
  type DateRangeSelection,
} from '../shared/dashboardMetrics';
import type {
  AccessibleCafeDto,
  AdminLoyaltyResponseDto,
  AuditLogDto,
  BusinessDayScheduleDto,
  BusinessType,
  CategoryDto,
  CreateCafePayload,
  CreateStaffUserPayload,
  FullRestaurantSettingsDto,
  LoyaltyAccountDto,
  LoyaltyTransactionDto,
  MenuSettingsDto,
  OrderDto,
  OrderPaymentSessionDto,
  OrderStatus,
  OrderingMode,
  PaymentMethod,
  PaymentStatus,
  PlatformCafeDto,
  ProductAvailabilityStatus,
  ProductDto,
  PublicCafeDto,
  QrProvisionDto,
  RestaurantAppearanceSettingsDto,
  RestaurantDto,
  RestaurantHolidayDto,
  RestaurantOrderingSettingsDto,
  RestaurantPaymentSettingsUpdateDto,
  RestaurantProfileSettingsDto,
  RestaurantRegionalSettingsDto,
  StaffMemberDto,
  StaffUser,
  StatsDto,
  TableDto,
  TableSessionInfo,
  UpdateCafePayload,
  UpdateStaffUserPayload,
} from './types';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function requestJson<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null,
  retriesLeft = 1
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetch(path, { ...options, headers });
  } catch {
    if (retriesLeft > 0) {
      return requestJson<T>(path, options, token, retriesLeft - 1);
    }
    throw new ApiError(0, 'NETWORK_ERROR', 'Network connection unavailable. Please try again.');
  }

  if (response.status >= 500 && retriesLeft > 0 && (!options.method || options.method === 'GET')) {
    return requestJson<T>(path, options, token, retriesLeft - 1);
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const errObj = data?.error;
    throw new ApiError(
      response.status,
      errObj?.code || 'REQUEST_FAILED',
      errObj?.message || `Request failed (${response.status})`
    );
  }
  return data as T;
}

async function readImageFileAsDataUrl(file: File): Promise<string> {
  const allowedTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
  if (!allowedTypes.has(file.type)) {
    throw new ApiError(400, 'INVALID_IMAGE_TYPE', 'Select a PNG, JPG, WEBP, or GIF image.');
  }
  if (file.size > 3 * 1024 * 1024) {
    throw new ApiError(400, 'IMAGE_TOO_LARGE', 'Image file must be under 3 MB.');
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new ApiError(400, 'READ_FAILED', 'Unable to read image file.'));
      }
    };
    reader.onerror = () => reject(new ApiError(400, 'READ_FAILED', 'Unable to read image file.'));
    reader.readAsDataURL(file);
  });
}

export const api = {
  // Auth
  login(email: string, password: string) {
    return requestJson<{
      requiresTwoFactor: boolean;
      pendingToken?: string;
      accessToken?: string;
      refreshToken?: string;
      user?: StaffUser;
      accessibleCafes?: AccessibleCafeDto[];
    }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },
  verifyTwoFactor(pendingToken: string, code: string) {
    return requestJson<{
      requiresTwoFactor: boolean;
      accessToken: string;
      refreshToken: string;
      user: StaffUser;
      accessibleCafes?: AccessibleCafeDto[];
    }>('/api/auth/2fa/verify', {
      method: 'POST',
      body: JSON.stringify({ pendingToken, code }),
    });
  },
  refreshSession(refreshToken: string) {
    return requestJson<{ accessToken: string; refreshToken: string }>('/api/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    });
  },
  logout(staffToken: string) {
    return requestJson<{ loggedOut: boolean }>(
      '/api/auth/logout',
      { method: 'POST' },
      staffToken
    );
  },
  getAccessibleCafes(staffToken: string) {
    return requestJson<{ cafes: AccessibleCafeDto[] }>(
      '/api/auth/cafes',
      { method: 'GET' },
      staffToken
    );
  },
  switchStaffCafe(staffToken: string, restaurantId: string) {
    return requestJson<{
      accessToken: string;
      refreshToken: string;
      user: StaffUser;
      accessibleCafes: AccessibleCafeDto[];
    }>(
      '/api/auth/switch-cafe',
      { method: 'POST', body: JSON.stringify({ restaurantId }) },
      staffToken
    );
  },
  setupTwoFactor(staffToken: string) {
    return requestJson<{ secret: string; otpauthUri: string }>(
      '/api/auth/2fa/setup',
      { method: 'POST' },
      staffToken
    );
  },
  enableTwoFactor(staffToken: string, code: string) {
    return requestJson<{ totpEnabled: boolean }>(
      '/api/auth/2fa/enable',
      { method: 'POST', body: JSON.stringify({ code }) },
      staffToken
    );
  },
  changeOwnPassword(staffToken: string, currentPassword: string, newPassword: string) {
    return requestJson<{
      accessToken: string;
      refreshToken: string;
      user: StaffUser;
      accessibleCafes: AccessibleCafeDto[];
    }>(
      '/api/auth/change-password',
      { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) },
      staffToken
    ).then(async (res) => {
      await syncStateToLocalStorage();
      return res;
    });
  },
  setInitialPassword(staffToken: string, newPassword: string) {
    return requestJson<{
      accessToken: string;
      refreshToken: string;
      user: StaffUser;
      accessibleCafes: AccessibleCafeDto[];
    }>(
      '/api/auth/set-initial-password',
      { method: 'POST', body: JSON.stringify({ newPassword }) },
      staffToken
    ).then(async (res) => {
      await syncStateToLocalStorage();
      return res;
    });
  },
  getMe(staffToken: string) {
    return requestJson<{
      user: StaffUser;
      accessibleCafes: AccessibleCafeDto[];
    }>('/api/auth/me', { method: 'GET' }, staffToken);
  },

  // Customer QR & Table Session
  exchangeQrToken(qrToken: string) {
    return requestJson<{
      sessionToken: string;
      session: TableSessionInfo;
      restaurant: RestaurantDto;
    }>('/api/qr/exchange', {
      method: 'POST',
      body: JSON.stringify({ qrToken }),
    });
  },
  getPublicCafes() {
    return requestJson<{ cafes: PublicCafeDto[] }>('/api/cafes', { method: 'GET' });
  },
  openCafeGuestSession(restaurantId: string, tableId?: string) {
    return requestJson<{
      sessionToken: string;
      session: TableSessionInfo;
      restaurant: RestaurantDto;
    }>(`/api/cafes/${encodeURIComponent(restaurantId)}/guest-session`, {
      method: 'POST',
      body: JSON.stringify(tableId ? { tableId } : {}),
    });
  },
  openDemoShowcaseSession() {
    return requestJson<{
      sessionToken: string;
      session: TableSessionInfo;
      restaurant: RestaurantDto;
    }>('/api/demo/showcase-session', { method: 'POST' });
  },
  renewTableSession(tableToken: string) {
    return requestJson<{ sessionToken: string; expiresAt: string }>(
      '/api/table/session/renew',
      { method: 'POST' },
      tableToken
    );
  },
  getCustomerMenu(tableToken: string) {
    return requestJson<{
      restaurant: RestaurantDto;
      table: { id: string; label: string; sessionId: string };
      categories: CategoryDto[];
      products: ProductDto[];
    }>('/api/table/menu', { method: 'GET' }, tableToken);
  },
  checkInLoyalty(
    tableToken: string,
    payload: { identifier: string; customerName?: string }
  ) {
    return requestJson<{
      found: boolean;
      created: boolean;
      earnRateLabel: string;
      account: LoyaltyAccountDto | null;
      transactions: LoyaltyTransactionDto[];
    }>(
      '/api/table/loyalty/check-in',
      { method: 'POST', body: JSON.stringify(payload) },
      tableToken
    );
  },
  getCustomerLoyalty(tableToken: string, accountId: string) {
    return requestJson<{
      account: LoyaltyAccountDto;
      transactions: LoyaltyTransactionDto[];
    }>(`/api/table/loyalty/${encodeURIComponent(accountId)}`, { method: 'GET' }, tableToken);
  },
  getCustomerOrders(tableToken: string) {
    return requestJson<{ orders: OrderDto[] }>('/api/table/orders', { method: 'GET' }, tableToken);
  },
  submitCustomerOrder(
    tableToken: string,
    idempotencyKey: string,
    payload: {
      items: Array<{
        productId: string;
        quantity: number;
        notes?: string;
        isReward?: boolean;
        modifiers?: Record<string, unknown>;
      }>;
      customerNotes?: string;
      orderingMode?: OrderingMode;
      customerName?: string;
      customerPhone?: string;
      pickupInfo?: string;
      paymentMethod?: PaymentMethod;
      loyaltyAccountId?: string;
    }
  ) {
    return requestJson<{
      order: OrderDto;
      loyaltyAccount: LoyaltyAccountDto | null;
      replayed: boolean;
      paymentSession?: OrderPaymentSessionDto | null;
    }>(
      '/api/table/orders',
      {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify(payload),
      },
      tableToken
    ).then(async (res) => {
      await syncStateToLocalStorage();
      return res;
    });
  },
  initOrderPayment(tableToken: string, orderId: string) {
    return requestJson<{
      order: OrderDto | null;
      paymentSession: OrderPaymentSessionDto;
    }>(
      `/api/table/orders/${encodeURIComponent(orderId)}/payment/init`,
      { method: 'POST' },
      tableToken
    );
  },
  verifyOrderPayment(tableToken: string, orderId: string, paymentReference?: string) {
    return requestJson<{
      order: OrderDto;
      paymentStatus: PaymentStatus;
      paymentReference: string | null;
    }>(
      `/api/table/orders/${encodeURIComponent(orderId)}/payment/verify`,
      {
        method: 'POST',
        body: JSON.stringify(paymentReference ? { paymentReference } : {}),
      },
      tableToken
    );
  },
  switchOrderToCash(tableToken: string, orderId: string) {
    return requestJson<{ order: OrderDto }>(
      `/api/table/orders/${encodeURIComponent(orderId)}/payment/switch-cash`,
      { method: 'POST' },
      tableToken
    );
  },
  cancelCustomerOrder(tableToken: string, orderId: string) {
    return requestJson<{ order: OrderDto }>(
      `/api/table/orders/${encodeURIComponent(orderId)}/cancel`,
      { method: 'POST' },
      tableToken
    );
  },
  modifyCustomerOrder(
    tableToken: string,
    orderId: string,
    payload: { customerNotes?: string; pickupInfo?: string }
  ) {
    return requestJson<{ order: OrderDto }>(
      `/api/table/orders/${encodeURIComponent(orderId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      tableToken
    );
  },

  // Staff / Kitchen / Waiter / Admin
  getCategories(staffToken: string) {
    return requestJson<{ categories: CategoryDto[] }>(
      '/api/admin/categories',
      { method: 'GET' },
      staffToken
    );
  },
  createCategory(
    staffToken: string,
    data: {
      name: string;
      description?: string;
      imageUrl?: string | null;
      sortOrder: number;
      isActive?: boolean;
    }
  ) {
    return requestJson<{ category: CategoryDto }>(
      '/api/admin/categories',
      { method: 'POST', body: JSON.stringify(data) },
      staffToken
    );
  },
  updateCategory(
    staffToken: string,
    id: string,
    data: Partial<{
      name: string;
      description: string;
      imageUrl: string | null;
      sortOrder: number;
      isActive: boolean;
    }>
  ) {
    return requestJson<{ category: CategoryDto }>(
      `/api/admin/categories/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(data) },
      staffToken
    );
  },
  reorderCategories(staffToken: string, orderedIds: string[]) {
    return requestJson<{ categories: CategoryDto[] }>(
      '/api/admin/categories/reorder',
      { method: 'PATCH', body: JSON.stringify({ orderedIds }) },
      staffToken
    );
  },
  deleteCategory(staffToken: string, id: string) {
    return requestJson<{ deleted: boolean }>(
      `/api/admin/categories/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      staffToken
    );
  },
  getProducts(staffToken: string, query?: string) {
    const qs = query ? `?q=${encodeURIComponent(query)}` : '';
    return requestJson<{ products: ProductDto[]; menuSettings?: MenuSettingsDto }>(
      `/api/admin/products${qs}`,
      { method: 'GET' },
      staffToken
    );
  },
  updateMenuSettings(staffToken: string, hideOutOfStock: boolean) {
    return requestJson<{ menuSettings: MenuSettingsDto }>(
      '/api/admin/menu-settings',
      { method: 'PATCH', body: JSON.stringify({ hideOutOfStock }) },
      staffToken
    );
  },
  async uploadProductImage(staffToken: string, file: File): Promise<{ imageUrl: string }> {
    const dataUrl = await readImageFileAsDataUrl(file);
    return requestJson<{ imageUrl: string }>(
      '/api/admin/products/upload-image',
      { method: 'POST', body: JSON.stringify({ dataUrl, filename: file.name }) },
      staffToken
    );
  },
  async uploadSettingsMedia(staffToken: string, file: File): Promise<{ imageUrl: string }> {
    const dataUrl = await readImageFileAsDataUrl(file);
    return requestJson<{ imageUrl: string }>(
      '/api/admin/media/upload',
      { method: 'POST', body: JSON.stringify({ dataUrl, filename: file.name }) },
      staffToken
    );
  },
  createProduct(
    staffToken: string,
    data: {
      categoryId: string;
      name: string;
      description: string;
      priceCents: number;
      imageUrl?: string | null;
      dietaryTags?: string;
      prepMinutes?: number;
      isAvailable?: boolean;
      availabilityStatus?: ProductAvailabilityStatus;
      isFeatured?: boolean;
      rewardPointsCost?: number | null;
    }
  ) {
    return requestJson<{ product: ProductDto }>(
      '/api/admin/products',
      { method: 'POST', body: JSON.stringify(data) },
      staffToken
    );
  },
  updateProduct(
    staffToken: string,
    id: string,
    data: Partial<{
      categoryId: string;
      name: string;
      description: string;
      priceCents: number;
      imageUrl: string | null;
      dietaryTags: string;
      prepMinutes: number;
      isAvailable: boolean;
      availabilityStatus: ProductAvailabilityStatus;
      isFeatured: boolean;
      rewardPointsCost: number | null;
    }>
  ) {
    return requestJson<{ product: ProductDto }>(
      `/api/admin/products/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(data) },
      staffToken
    );
  },
  deleteProduct(staffToken: string, id: string) {
    return requestJson<{ deleted: boolean }>(
      `/api/admin/products/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      staffToken
    );
  },
  getTables(staffToken: string) {
    return requestJson<{ tables: TableDto[] }>(
      '/api/admin/tables',
      { method: 'GET' },
      staffToken
    );
  },
  createTable(staffToken: string, data: { label: string; seats: number; area?: string }) {
    return requestJson<{ table: TableDto; qrProvision: QrProvisionDto }>(
      '/api/admin/tables',
      { method: 'POST', body: JSON.stringify(data) },
      staffToken
    );
  },
  updateTable(
    staffToken: string,
    id: string,
    data: Partial<{ label: string; seats: number; area: string; isActive: boolean }>
  ) {
    return requestJson<{ table: TableDto }>(
      `/api/admin/tables/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(data) },
      staffToken
    );
  },
  toggleTableActive(staffToken: string, id: string, isActive: boolean) {
    return requestJson<{ table: TableDto }>(
      `/api/admin/tables/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify({ isActive }) },
      staffToken
    );
  },
  rotateTableQr(staffToken: string, id: string) {
    return requestJson<QrProvisionDto>(
      `/api/admin/tables/${encodeURIComponent(id)}/qr/rotate`,
      { method: 'POST' },
      staffToken
    );
  },
  getTableQrSheet(staffToken: string, tableIds?: string[]) {
    const query =
      tableIds && tableIds.length > 0
        ? `?tableIds=${encodeURIComponent(tableIds.join(','))}`
        : '';
    return requestJson<{ items: QrProvisionDto[] }>(
      `/api/admin/tables/qr-sheet${query}`,
      { method: 'GET' },
      staffToken
    );
  },
  bulkProvisionTableQrs(staffToken: string, tableIds?: string[]) {
    return requestJson<{ items: QrProvisionDto[] }>(
      '/api/admin/tables/bulk-qr',
      { method: 'POST', body: JSON.stringify(tableIds ? { tableIds } : {}) },
      staffToken
    );
  },
  revokeTableQr(staffToken: string, id: string) {
    return requestJson<{ revoked: boolean; terminatedSessions: number }>(
      `/api/admin/tables/${encodeURIComponent(id)}/qr/revoke`,
      { method: 'POST' },
      staffToken
    );
  },
  releaseTableSession(staffToken: string, sessionId: string, reason: 'PAID' | 'RELEASED' = 'PAID') {
    return requestJson<{ released: boolean }>(
      `/api/admin/sessions/${encodeURIComponent(sessionId)}/release`,
      { method: 'POST', body: JSON.stringify({ reason }) },
      staffToken
    );
  },
  getOrders(staffToken: string) {
    return requestJson<{ orders: OrderDto[] }>(
      '/api/admin/orders',
      { method: 'GET' },
      staffToken
    );
  },
  updateOrderStatus(staffToken: string, orderId: string, status: OrderStatus) {
    return requestJson<{ order: OrderDto }>(
      `/api/admin/orders/${encodeURIComponent(orderId)}/status`,
      { method: 'PATCH', body: JSON.stringify({ status }) },
      staffToken
    ).then(async (res) => {
      await syncStateToLocalStorage();
      return res;
    });
  },
  getStats(staffToken: string, range?: DateRangeSelection) {
    const activeRange = range ?? resolveDateRangeSelection('today');
    const qs = new URLSearchParams({
      dayStart: activeRange.dayStartIso,
      dayEnd: activeRange.dayEndIso,
      tzOffsetMinutes: String(activeRange.tzOffsetMinutes),
      rangeLabel: activeRange.label,
    }).toString();
    return requestJson<{ stats: StatsDto }>(
      `/api/admin/stats?${qs}`,
      { method: 'GET' },
      staffToken
    );
  },
  getAuditLogs(staffToken: string, cursor?: string) {
    const qs = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
    return requestJson<{ logs: AuditLogDto[]; nextCursor: string | null }>(
      `/api/admin/audit-logs${qs}`,
      { method: 'GET' },
      staffToken
    );
  },
  getAdminLoyalty(staffToken: string) {
    return requestJson<AdminLoyaltyResponseDto>(
      '/api/admin/loyalty',
      { method: 'GET' },
      staffToken
    );
  },
  adjustLoyaltyPoints(
    staffToken: string,
    accountId: string,
    payload: { pointsDelta: number; reason: string }
  ) {
    return requestJson<{ member: LoyaltyAccountDto }>(
      `/api/admin/loyalty/${encodeURIComponent(accountId)}/adjust`,
      { method: 'POST', body: JSON.stringify(payload) },
      staffToken
    );
  },

  // Restaurant Settings & Customization (Phase 1)
  getSettings(staffToken: string) {
    return requestJson<{ settings: FullRestaurantSettingsDto }>(
      '/api/admin/settings',
      { method: 'GET' },
      staffToken
    );
  },
  updateProfileSettings(
    staffToken: string,
    patch: Partial<RestaurantProfileSettingsDto>
  ) {
    return requestJson<{ settings: FullRestaurantSettingsDto }>(
      '/api/admin/settings/profile',
      { method: 'PATCH', body: JSON.stringify(patch) },
      staffToken
    );
  },
  updateRegionalSettings(
    staffToken: string,
    patch: Partial<RestaurantRegionalSettingsDto>
  ) {
    return requestJson<{ settings: FullRestaurantSettingsDto }>(
      '/api/admin/settings/regional',
      { method: 'PATCH', body: JSON.stringify(patch) },
      staffToken
    );
  },
  updateAppearanceSettings(
    staffToken: string,
    patch: Partial<RestaurantAppearanceSettingsDto>
  ) {
    return requestJson<{ settings: FullRestaurantSettingsDto }>(
      '/api/admin/settings/appearance',
      { method: 'PATCH', body: JSON.stringify(patch) },
      staffToken
    );
  },
  updateOrderingSettings(
    staffToken: string,
    patch: Partial<RestaurantOrderingSettingsDto>
  ) {
    return requestJson<{ settings: FullRestaurantSettingsDto }>(
      '/api/admin/settings/ordering',
      { method: 'PATCH', body: JSON.stringify(patch) },
      staffToken
    );
  },
  updateHoursSettings(
    staffToken: string,
    payload: {
      businessHours?: BusinessDayScheduleDto[];
      holidays?: RestaurantHolidayDto[];
    }
  ) {
    return requestJson<{ settings: FullRestaurantSettingsDto }>(
      '/api/admin/settings/hours',
      { method: 'PATCH', body: JSON.stringify(payload) },
      staffToken
    );
  },
  applyBusinessPreset(
    staffToken: string,
    payload: {
      businessType: BusinessType;
      applyCategories: boolean;
      applyDefaultPrepMinutes: boolean;
    }
  ) {
    return requestJson<{
      settings: FullRestaurantSettingsDto;
      addedCategories: string[];
    }>(
      '/api/admin/settings/apply-preset',
      { method: 'POST', body: JSON.stringify(payload) },
      staffToken
    );
  },
  updatePaymentSettings(staffToken: string, patch: RestaurantPaymentSettingsUpdateDto) {
    return requestJson<{ settings: FullRestaurantSettingsDto }>(
      '/api/admin/settings/payment',
      { method: 'PATCH', body: JSON.stringify(patch) },
      staffToken
    );
  },
  updateTaxSettings(
    staffToken: string,
    patch: {
      vatRatePercent?: number;
      serviceFeeRatePercent?: number;
      phone?: string;
      taxNumber?: string;
    }
  ) {
    return requestJson<{ settings: FullRestaurantSettingsDto }>(
      '/api/admin/settings/tax',
      { method: 'PATCH', body: JSON.stringify(patch) },
      staffToken
    );
  },

  // Platform Owner Multi-Tenant Café Onboarding & Management
  getPlatformCafes(staffToken: string) {
    return requestJson<{ cafes: PlatformCafeDto[] }>(
      '/api/admin/cafes',
      { method: 'GET' },
      staffToken
    );
  },
  createPlatformCafe(staffToken: string, payload: CreateCafePayload) {
    return requestJson<{
      cafe: PlatformCafeDto;
      createdStaffEmail: string | null;
      createdStaffName?: string | null;
      temporaryAdminPassword?: string | null;
    }>(
      '/api/admin/cafes',
      { method: 'POST', body: JSON.stringify(payload) },
      staffToken
    ).then(async (res) => {
      await syncStateToLocalStorage();
      return res;
    });
  },
  updatePlatformCafe(staffToken: string, cafeId: string, payload: UpdateCafePayload) {
    return requestJson<{ cafe: PlatformCafeDto }>(
      `/api/admin/cafes/${encodeURIComponent(cafeId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      staffToken
    ).then(async (res) => {
      await syncStateToLocalStorage();
      return res;
    });
  },
  resetCafeAdminPassword(staffToken: string, cafeId: string) {
    return requestJson<{
      cafe: PlatformCafeDto;
      adminEmail: string;
      adminName: string;
      temporaryPassword: string;
    }>(
      `/api/admin/cafes/${encodeURIComponent(cafeId)}/reset-admin-password`,
      { method: 'POST' },
      staffToken
    ).then(async (res) => {
      await syncStateToLocalStorage();
      return res;
    });
  },

  // Staff / Users Management
  getStaffUsers(staffToken: string, restaurantId?: string) {
    const qs = restaurantId ? `?restaurantId=${encodeURIComponent(restaurantId)}` : '';
    return requestJson<{ staff: StaffMemberDto[] }>(
      `/api/admin/staff${qs}`,
      { method: 'GET' },
      staffToken
    );
  },
  createStaffUser(staffToken: string, payload: CreateStaffUserPayload) {
    return requestJson<{ staff: StaffMemberDto }>(
      '/api/admin/staff',
      { method: 'POST', body: JSON.stringify(payload) },
      staffToken
    ).then(async (res) => {
      await syncStateToLocalStorage();
      return res;
    });
  },
  updateStaffUser(staffToken: string, userId: string, payload: UpdateStaffUserPayload) {
    return requestJson<{ staff: StaffMemberDto }>(
      `/api/admin/staff/${encodeURIComponent(userId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      staffToken
    ).then(async (res) => {
      await syncStateToLocalStorage();
      return res;
    });
  },
  exportState() {
    return requestJson<{
      state: any;
      counts: { orders: number; cafes: number; products: number; staff: number };
      lastSavedAt: string;
    }>('/api/persistence/export', { method: 'GET' });
  },
  restoreState(state: any) {
    return requestJson<{ restored: boolean }>('/api/persistence/restore', {
      method: 'POST',
      body: JSON.stringify({ state }),
    });
  },
};

export async function syncStateToLocalStorage() {
  if (typeof window === 'undefined') return;
  try {
    const res = await api.exportState();
    window.localStorage.setItem(
      'smartmenu_persistent_state_v1',
      JSON.stringify({
        state: res.state,
        lastSavedAt: res.lastSavedAt,
        counts: res.counts,
      })
    );
  } catch {
    // Ignore
  }
}

