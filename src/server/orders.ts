import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { evaluateBusinessAvailability } from '../shared/businessHours.ts';
import {
  computeEarnedLoyaltyPoints,
  validateRewardRedemptionRequest,
  type LoyaltyAccountDto,
} from '../shared/loyaltyRules.ts';
import { computeEstimatedOrderPrepMinutes } from '../shared/orderProgress.ts';
import {
  canonicalizeOrderPayload,
  computeLineTotalCents,
  computeOrderTotalCents,
  formatCents,
  validateTransition,
  type OrderItemInput,
  type OrderStatus,
  type StaffRole,
} from '../shared/orderRules.ts';
import type { OrderingMode } from '../shared/restaurantSettings.ts';
import { writeAuditLog } from './db.ts';
import { AppError, notFoundError } from './errors.ts';
import { getOrderExecutionSettings } from './restaurantConfig.ts';
import {
  buildModifierDtoList,
  formatSelectedModifiersText,
  validateAndPriceModifiers,
  type OrderItemModifierDto,
  type PaymentMethod,
} from '../shared/modifiers.ts';
import type { OrderBroadcastDto, RealtimeHub } from './socket.ts';

const IDEMPOTENCY_CLEANUP_INTERVAL_MS = 60_000;
const lastIdempotencyCleanupByDb = new WeakMap<Database.Database, Map<string, number>>();

function shouldRunIdempotencyCleanup(db: Database.Database, restaurantId: string, nowMs: number): boolean {
  let byRest = lastIdempotencyCleanupByDb.get(db);
  if (!byRest) {
    byRest = new Map<string, number>();
    lastIdempotencyCleanupByDb.set(db, byRest);
  }
  const last = byRest.get(restaurantId) ?? 0;
  if (nowMs - last < IDEMPOTENCY_CLEANUP_INTERVAL_MS) {
    return false;
  }
  byRest.set(restaurantId, nowMs);
  return true;
}


export function getOrderWithItems(
  db: Database.Database,
  restaurantId: string,
  orderId: string
): OrderBroadcastDto | null {
  const row = db
    .prepare(
      `SELECT o.id, o.restaurant_id, o.table_id, t.label AS table_label, o.table_session_id,
              o.order_number, o.status, o.total_cents, o.customer_notes,
              o.ordering_mode, o.customer_name, o.customer_phone, o.pickup_info, o.currency_snapshot,
              o.payment_method, o.payment_status, o.payment_gateway, o.payment_reference, o.payment_updated_at,
              o.vat_rate_percent, o.service_fee_rate_percent, o.tax_cents, o.service_fee_cents, o.pre_tax_cents,
              o.loyalty_account_id, o.loyalty_points_earned, o.loyalty_points_redeemed,
              o.created_at, o.updated_at, o.ready_at
       FROM orders o
       JOIN tables t ON t.id = o.table_id AND t.restaurant_id = o.restaurant_id
       WHERE o.id = ? AND o.restaurant_id = ?`
    )
    .get(orderId, restaurantId) as
    | {
        id: string;
        restaurant_id: string;
        table_id: string;
        table_label: string;
        table_session_id: string;
        order_number: number;
        status: string;
        payment_method?: PaymentMethod;
        payment_status?: 'UNPAID' | 'PENDING' | 'PAID' | 'FAILED';
        payment_gateway?: 'KONNECT' | 'STRIPE' | null;
        payment_reference?: string | null;
        payment_updated_at?: string | null;
        total_cents: number;
        customer_notes: string;
        ordering_mode: OrderingMode;
        customer_name: string;
        customer_phone: string;
        pickup_info: string;
        currency_snapshot: string;
        vat_rate_percent?: number | null;
        service_fee_rate_percent?: number | null;
        tax_cents?: number | null;
        service_fee_cents?: number | null;
        pre_tax_cents?: number | null;
        loyalty_account_id: string | null;
        loyalty_points_earned: number;
        loyalty_points_redeemed: number;
        created_at: string;
        updated_at: string;
        ready_at: string | null;
      }
    | undefined;

  if (!row) return null;

  const items = db
    .prepare(
      `SELECT oi.id, oi.product_id, oi.product_name_snapshot, oi.unit_price_cents, oi.quantity,
              oi.notes, oi.modifiers_json, oi.line_total_cents, oi.is_loyalty_reward,
              COALESCE(p.prep_minutes, rs.default_prep_minutes, 4) AS prep_minutes
       FROM order_items oi
       LEFT JOIN products p ON p.id = oi.product_id AND p.restaurant_id = oi.restaurant_id
       LEFT JOIN restaurant_settings rs ON rs.restaurant_id = oi.restaurant_id
       WHERE oi.order_id = ? AND oi.restaurant_id = ?`
    )
    .all(orderId, restaurantId) as Array<{
    id: string;
    product_id: string;
    product_name_snapshot: string;
    unit_price_cents: number;
    quantity: number;
    notes: string;
    modifiers_json: string;
    line_total_cents: number;
    is_loyalty_reward: number;
    prep_minutes: number;
  }>;

  const mappedItems = items.map((item) => {
    let parsedModifiers: OrderItemModifierDto[] = [];
    if (item.modifiers_json) {
      try {
        parsedModifiers = JSON.parse(item.modifiers_json);
      } catch {
        parsedModifiers = [];
      }
    }
    return {
      id: item.id,
      productId: item.product_id,
      productName: item.product_name_snapshot,
      unitPriceCents: item.unit_price_cents,
      quantity: item.quantity,
      notes: item.notes,
      modifiers: parsedModifiers,
      lineTotalCents: item.line_total_cents,
      prepMinutes: item.prep_minutes,
      isLoyaltyReward: item.is_loyalty_reward === 1,
    };
  });

  return {
    id: row.id,
    restaurantId: row.restaurant_id,
    tableId: row.table_id,
    tableLabel: row.table_label,
    tableSessionId: row.table_session_id,
    orderNumber: row.order_number,
    status: row.status,
    paymentMethod: row.payment_method ?? 'CASH_ON_DELIVERY',
    paymentStatus: row.payment_status ?? 'UNPAID',
    paymentGateway: row.payment_gateway ?? null,
    paymentReference: row.payment_reference ?? null,
    paymentUpdatedAt: row.payment_updated_at ?? null,
    totalCents: row.total_cents,
    customerNotes: row.customer_notes,
    orderingMode: row.ordering_mode ?? 'DINE_IN',
    customerName: row.customer_name ?? '',
    customerPhone: row.customer_phone ?? '',
    pickupInfo: row.pickup_info ?? '',
    currencySnapshot: row.currency_snapshot ?? 'TND',
    vatRatePercent: row.vat_rate_percent ?? undefined,
    serviceFeeRatePercent: row.service_fee_rate_percent ?? undefined,
    taxCents: row.tax_cents ?? undefined,
    serviceFeeCents: row.service_fee_cents ?? undefined,
    preTaxCents: row.pre_tax_cents ?? undefined,
    estimatedPrepMinutes: computeEstimatedOrderPrepMinutes(mappedItems),
    loyaltyAccountId: row.loyalty_account_id ?? null,
    loyaltyPointsEarned: row.loyalty_points_earned ?? 0,
    loyaltyPointsRedeemed: row.loyalty_points_redeemed ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    readyAt: row.ready_at ?? null,
    items: mappedItems,
  };
}

export function getOrdersWithItemsBatch(
  db: Database.Database,
  restaurantId: string,
  orderIds: readonly string[]
): OrderBroadcastDto[] {
  if (orderIds.length === 0) return [];

  const placeholders = orderIds.map(() => '?').join(', ');
  const orderRows = db
    .prepare(
      `SELECT o.id, o.restaurant_id, o.table_id, t.label AS table_label, o.table_session_id,
              o.order_number, o.status, o.total_cents, o.customer_notes,
              o.ordering_mode, o.customer_name, o.customer_phone, o.pickup_info, o.currency_snapshot,
              o.payment_method, o.payment_status, o.payment_gateway, o.payment_reference, o.payment_updated_at,
              o.loyalty_account_id, o.loyalty_points_earned, o.loyalty_points_redeemed,
              o.created_at, o.updated_at, o.ready_at
       FROM orders o
       JOIN tables t ON t.id = o.table_id AND t.restaurant_id = o.restaurant_id
       WHERE o.restaurant_id = ? AND o.id IN (${placeholders})`
    )
    .all(restaurantId, ...orderIds) as Array<{
    id: string;
    restaurant_id: string;
    table_id: string;
    table_label: string;
    table_session_id: string;
    order_number: number;
    status: string;
    payment_method?: PaymentMethod;
    payment_status?: 'UNPAID' | 'PENDING' | 'PAID' | 'FAILED';
    payment_gateway?: 'KONNECT' | 'STRIPE' | null;
    payment_reference?: string | null;
    payment_updated_at?: string | null;
    total_cents: number;
    customer_notes: string;
    ordering_mode: OrderingMode;
    customer_name: string;
    customer_phone: string;
    pickup_info: string;
    currency_snapshot: string;
    loyalty_account_id: string | null;
    loyalty_points_earned: number;
    loyalty_points_redeemed: number;
    created_at: string;
    updated_at: string;
    ready_at: string | null;
  }>;

  if (orderRows.length === 0) return [];

  const itemRows = db
    .prepare(
      `SELECT oi.id, oi.order_id, oi.product_id, oi.product_name_snapshot, oi.unit_price_cents,
              oi.quantity, oi.notes, oi.modifiers_json, oi.line_total_cents, oi.is_loyalty_reward,
              COALESCE(p.prep_minutes, rs.default_prep_minutes, 4) AS prep_minutes
       FROM order_items oi
       LEFT JOIN products p ON p.id = oi.product_id AND p.restaurant_id = oi.restaurant_id
       LEFT JOIN restaurant_settings rs ON rs.restaurant_id = oi.restaurant_id
       WHERE oi.restaurant_id = ? AND oi.order_id IN (${placeholders})`
    )
    .all(restaurantId, ...orderIds) as Array<{
    id: string;
    order_id: string;
    product_id: string;
    product_name_snapshot: string;
    unit_price_cents: number;
    quantity: number;
    notes: string;
    modifiers_json: string;
    line_total_cents: number;
    is_loyalty_reward: number;
    prep_minutes: number;
  }>;

  const itemsByOrder = new Map<string, OrderBroadcastDto['items']>();
  for (const item of itemRows) {
    let list = itemsByOrder.get(item.order_id);
    if (!list) {
      list = [];
      itemsByOrder.set(item.order_id, list);
    }
    let parsedModifiers: OrderItemModifierDto[] = [];
    if (item.modifiers_json) {
      try {
        parsedModifiers = JSON.parse(item.modifiers_json);
      } catch {
        parsedModifiers = [];
      }
    }
    list.push({
      id: item.id,
      productId: item.product_id,
      productName: item.product_name_snapshot,
      unitPriceCents: item.unit_price_cents,
      quantity: item.quantity,
      notes: item.notes,
      modifiers: parsedModifiers,
      lineTotalCents: item.line_total_cents,
      prepMinutes: item.prep_minutes,
      isLoyaltyReward: item.is_loyalty_reward === 1,
    });
  }

  const orderById = new Map<string, OrderBroadcastDto>();
  for (const row of orderRows) {
    const mappedItems = itemsByOrder.get(row.id) ?? [];
    orderById.set(row.id, {
      id: row.id,
      restaurantId: row.restaurant_id,
      tableId: row.table_id,
      tableLabel: row.table_label,
      tableSessionId: row.table_session_id,
      orderNumber: row.order_number,
      status: row.status,
      paymentMethod: row.payment_method ?? 'CASH_ON_DELIVERY',
      paymentStatus: row.payment_status ?? 'UNPAID',
      paymentGateway: row.payment_gateway ?? null,
      paymentReference: row.payment_reference ?? null,
      paymentUpdatedAt: row.payment_updated_at ?? null,
      totalCents: row.total_cents,
      customerNotes: row.customer_notes,
      orderingMode: row.ordering_mode ?? 'DINE_IN',
      customerName: row.customer_name ?? '',
      customerPhone: row.customer_phone ?? '',
      pickupInfo: row.pickup_info ?? '',
      currencySnapshot: row.currency_snapshot ?? 'TND',
      estimatedPrepMinutes: computeEstimatedOrderPrepMinutes(mappedItems),
      loyaltyAccountId: row.loyalty_account_id ?? null,
      loyaltyPointsEarned: row.loyalty_points_earned ?? 0,
      loyaltyPointsRedeemed: row.loyalty_points_redeemed ?? 0,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      readyAt: row.ready_at ?? null,
      items: mappedItems,
    });
  }

  const ordered: OrderBroadcastDto[] = [];
  for (const id of orderIds) {
    const match = orderById.get(id);
    if (match) ordered.push(match);
  }
  return ordered;
}

export interface CreateOrderParams {
  restaurantId: string;
  tableId: string;
  tableSessionId: string;
  idempotencyKey: string;
  items: OrderItemInput[];
  customerNotes: string;
  orderingMode?: OrderingMode;
  customerName?: string;
  customerPhone?: string;
  pickupInfo?: string;
  paymentMethod?: PaymentMethod;
  loyaltyAccountId?: string | null;
  ipAddress?: string;
}

export function createOrderTransactional(
  db: Database.Database,
  hub: RealtimeHub | null,
  params: CreateOrderParams
): {
  statusCode: number;
  order: OrderBroadcastDto;
  loyaltyAccount: LoyaltyAccountDto | null;
  replayed: boolean;
} {
  const loyaltyId = params.loyaltyAccountId?.trim() || null;
  const orderingMode: OrderingMode = params.orderingMode ?? 'DINE_IN';
  const customerName = (params.customerName ?? '').trim();
  const customerPhone = (params.customerPhone ?? '').trim();
  const pickupInfo = (params.pickupInfo ?? '').trim();
  const paymentMethod: PaymentMethod = params.paymentMethod ?? 'CASH_ON_DELIVERY';

  const requestHash = canonicalizeOrderPayload(
    params.items,
    params.customerNotes,
    loyaltyId,
    { orderingMode, customerName, customerPhone, pickupInfo, paymentMethod }
  );
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const expiresAtIso = new Date(nowMs + 24 * 60 * 60 * 1000).toISOString();
  const idempId = `idemp_${crypto.randomUUID()}`;

  const runImmediateTx = db.transaction(() => {
    // 1. Validate session inside transaction (also fetch table label for DTO construction)
    const session = db
      .prepare(
        `SELECT ts.id, ts.ended_at, ts.expires_at, t.is_active AS table_active, t.label AS table_label,
                r.currency AS restaurant_currency, r.is_active AS restaurant_active
         FROM table_sessions ts
         JOIN tables t ON t.id = ts.table_id AND t.restaurant_id = ts.restaurant_id
         JOIN restaurants r ON r.id = ts.restaurant_id
         WHERE ts.id = ? AND ts.restaurant_id = ? AND ts.table_id = ?`
      )
      .get(params.tableSessionId, params.restaurantId, params.tableId) as
      | {
          id: string;
          ended_at: string | null;
          expires_at: string;
          table_active: number;
          table_label: string;
          restaurant_currency: string;
          restaurant_active: number;
        }
      | undefined;

    if (!session) {
      throw new AppError(401, 'INVALID_SESSION', 'Table session not found');
    }
    if (session.restaurant_active !== 1) {
      throw new AppError(
        409,
        'CAFE_DISABLED',
        'This café is currently disabled and not accepting new orders'
      );
    }
    if (session.ended_at !== null) {
      throw new AppError(409, 'SESSION_CLOSED', 'Table session is closed');
    }
    if (new Date(session.expires_at).getTime() <= nowMs) {
      throw new AppError(401, 'SESSION_EXPIRED', 'Table session expired');
    }
    if (session.table_active !== 1) {
      throw new AppError(409, 'TABLE_INACTIVE', 'Table is inactive');
    }

    // 2. Periodically clean up EXPIRED completed idempotency keys (throttled so hot orders skip unnecessary deletes)
    if (shouldRunIdempotencyCleanup(db, params.restaurantId, nowMs)) {
      db.prepare(
        `DELETE FROM idempotency_keys
         WHERE restaurant_id = ? AND status = 'COMPLETED' AND expires_at < ?`
      ).run(params.restaurantId, nowIso);
    }

    // 3. Insert IN_PROGRESS idempotency lock (unique constraint enforces concurrency safety)
    db.prepare(
      `INSERT INTO idempotency_keys (
        id, restaurant_id, table_session_id, idempotency_key, request_hash, status, created_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, 'IN_PROGRESS', ?, ?)`
    ).run(
      idempId,
      params.restaurantId,
      params.tableSessionId,
      params.idempotencyKey,
      requestHash,
      nowIso,
      expiresAtIso
    );

    // 4. Enforce restaurant operational settings via lightweight operational projection
    const settings = getOrderExecutionSettings(db, params.restaurantId);
    if (!settings) {
      throw notFoundError();
    }

    const availability = evaluateBusinessAvailability({
      timezone: settings.timezone,
      restaurantStatus: settings.status,
      schedule: settings.businessHours,
      holidays: settings.holidays,
      nowMs,
    });
    if (!availability.isOpen) {
      throw new AppError(409, 'RESTAURANT_CLOSED', availability.message);
    }

    if (!settings.enabledModes.includes(orderingMode)) {
      throw new AppError(
        409,
        'ORDERING_MODE_DISABLED',
        `${orderingMode} ordering is not enabled for this venue`
      );
    }

    const modeReq = settings.customerInfoConfig[orderingMode];
    if (modeReq.requireName && !customerName) {
      throw new AppError(
        400,
        'CUSTOMER_NAME_REQUIRED',
        'Customer name is required for this ordering mode'
      );
    }
    if (modeReq.requirePhone && !customerPhone) {
      throw new AppError(
        400,
        'CUSTOMER_PHONE_REQUIRED',
        'Phone number is required for this ordering mode'
      );
    }
    if (modeReq.requirePickupTime && !pickupInfo) {
      throw new AppError(
        400,
        'PICKUP_TIME_REQUIRED',
        'Pickup time or instruction is required for pickup orders'
      );
    }

    if (!settings.allowMultipleOrders) {
      const existingActive = db
        .prepare(
          `SELECT 1 AS has_active
           FROM orders
           WHERE restaurant_id = ? AND table_session_id = ? AND status != 'CANCELLED'
           LIMIT 1`
        )
        .get(params.restaurantId, params.tableSessionId) as { has_active: number } | undefined;
      if (existingActive) {
        throw new AppError(
          409,
          'MULTIPLE_ORDERS_DISABLED',
          'Only one order per table session is permitted for this venue'
        );
      }
    }

    const hasNotes =
      params.customerNotes.trim().length > 0 ||
      params.items.some((i) => (i.notes ?? '').trim().length > 0);
    if (!settings.allowCustomerNotes && hasNotes) {
      throw new AppError(
        400,
        'CUSTOMER_NOTES_DISABLED',
        'Custom customer notes are currently disabled by this venue'
      );
    }

    const hasRewardItem = params.items.some((i) => Boolean(i.isReward));
    if (!settings.loyaltyEnabled && (loyaltyId || hasRewardItem)) {
      throw new AppError(
        409,
        'LOYALTY_DISABLED',
        'Customer loyalty points and reward redemptions are disabled for this venue'
      );
    }

    // 5. Validate Loyalty account (strictly tenant-scoped) if provided or required by reward item
    if (hasRewardItem && !loyaltyId) {
      throw new AppError(
        400,
        'LOYALTY_ACCOUNT_REQUIRED',
        'Check in to Customer Loyalty before redeeming free reward items'
      );
    }

    let loyaltyRow:
      | {
          id: string;
          restaurant_id: string;
          identifier_display: string;
          customer_name: string;
          points_balance: number;
          lifetime_points_earned: number;
          lifetime_points_redeemed: number;
          visits_count: number;
          created_at: string;
          updated_at: string;
        }
      | undefined;

    if (loyaltyId) {
      loyaltyRow = db
        .prepare(
          `SELECT id, restaurant_id, identifier_display, customer_name, points_balance,
                  lifetime_points_earned, lifetime_points_redeemed, visits_count, created_at, updated_at
           FROM loyalty_accounts
           WHERE id = ? AND restaurant_id = ?`
        )
        .get(loyaltyId, params.restaurantId) as typeof loyaltyRow;

      if (!loyaltyRow) {
        throw notFoundError();
      }
    }

    // 6. Batch-load & validate all products + active categories strictly scoped to this restaurant
    const uniqueProductIds = Array.from(new Set(params.items.map((i) => i.productId)));
    const prodPlaceholders = uniqueProductIds.map(() => '?').join(', ');
    const productRows = db
      .prepare(
        `SELECT p.id, p.name, p.price_cents, p.prep_minutes, p.is_available, p.availability_status,
                p.reward_points_cost, c.name AS category_name, c.is_active AS category_active
         FROM products p
         JOIN categories c ON c.id = p.category_id AND c.restaurant_id = p.restaurant_id
         WHERE p.restaurant_id = ? AND p.id IN (${prodPlaceholders})`
      )
      .all(params.restaurantId, ...uniqueProductIds) as Array<{
      id: string;
      name: string;
      price_cents: number;
      prep_minutes: number;
      is_available: number;
      availability_status: string;
      reward_points_cost: number | null;
      category_name: string;
      category_active: number;
    }>;
    const productById = new Map(productRows.map((p) => [p.id, p]));

    const validationItems: Array<{
      productName: string;
      quantity: number;
      isAvailable: boolean;
      rewardPointsCost: number | null;
      isReward: boolean;
    }> = [];

    const preparedItems: Array<{
      id: string;
      productId: string;
      productName: string;
      unitPriceCents: number;
      quantity: number;
      notes: string;
      modifiers: OrderItemModifierDto[];
      modifiersJson: string;
      lineTotalCents: number;
      prepMinutes: number;
      isLoyaltyReward: boolean;
      pointsRedeemed: number;
    }> = [];

    for (const inputItem of params.items) {
      const product = productById.get(inputItem.productId);
      if (!product) {
        throw notFoundError();
      }
      if (product.category_active !== 1) {
        throw new AppError(
          409,
          'CATEGORY_INACTIVE',
          `${product.name} belongs to a category that is currently hidden`
        );
      }

      const isProductAvailable =
        product.is_available === 1 && product.availability_status === 'AVAILABLE';
      const isReward = Boolean(inputItem.isReward);

      validationItems.push({
        productName: product.name,
        quantity: inputItem.quantity,
        isAvailable: isProductAvailable,
        rewardPointsCost: product.reward_points_cost,
        isReward,
      });

      const { extraCents, selected, summaryText } = validateAndPriceModifiers(
        product.id,
        product.name,
        product.category_name,
        inputItem.modifiers
      );
      const modifierDtoList = buildModifierDtoList(selected);
      const unitPriceCents = isReward ? 0 : product.price_cents + extraCents;
      const lineTotalCents = computeLineTotalCents(unitPriceCents, inputItem.quantity);
      const pointsRedeemed =
        isReward && product.reward_points_cost ? product.reward_points_cost * inputItem.quantity : 0;

      const rawUserNotes = (inputItem.notes ?? '').trim();
      const finalItemNotes =
        summaryText && rawUserNotes
          ? `${summaryText} · ${rawUserNotes}`
          : summaryText || rawUserNotes;

      preparedItems.push({
        id: `oi_${crypto.randomUUID()}`,
        productId: product.id,
        productName: isReward ? `${product.name} (Loyalty Reward)` : product.name,
        unitPriceCents,
        quantity: inputItem.quantity,
        notes: finalItemNotes,
        modifiers: modifierDtoList,
        modifiersJson: JSON.stringify(modifierDtoList),
        lineTotalCents,
        prepMinutes: product.prep_minutes ?? settings.defaultPrepMinutes ?? 4,
        isLoyaltyReward: isReward,
        pointsRedeemed,
      });
    }

    const rewardCheck = validateRewardRedemptionRequest({
      pointsBalance: loyaltyRow?.points_balance ?? 0,
      items: validationItems,
    });
    if (!rewardCheck.ok) {
      throw new AppError(409, rewardCheck.code, rewardCheck.message);
    }

    const preTaxCents = computeOrderTotalCents(preparedItems.map((i) => i.lineTotalCents));
    const vatRate = settings.vatRatePercent ?? 19;
    const serviceFeeRate = settings.serviceFeeRatePercent ?? 0;
    const isTnd = (settings.currency || 'TND').toUpperCase() === 'TND';
    const taxCents = isTnd
      ? Math.round((preTaxCents * (vatRate / 100)) / 10) * 10
      : Math.round(preTaxCents * (vatRate / 100));
    const serviceFeeCents = isTnd
      ? Math.round((preTaxCents * (serviceFeeRate / 100)) / 10) * 10
      : Math.round(preTaxCents * (serviceFeeRate / 100));
    const totalCents = preTaxCents + taxCents + serviceFeeCents;

    if (settings.minOrderCents > 0 && totalCents < settings.minOrderCents) {
      throw new AppError(
        409,
        'MIN_ORDER_NOT_MET',
        `Minimum order amount is ${formatCents(
          settings.minOrderCents,
          settings.currency,
          settings.currencyDecimals
        )}`
      );
    }

    const pointsRedeemed = rewardCheck.totalPointsToRedeem;
    const pointsEarned = loyaltyRow
      ? computeEarnedLoyaltyPoints(totalCents, session.restaurant_currency)
      : 0;

    // 7. Atomic per-restaurant order sequence counter (never MAX()+1)
    const seqRow = db
      .prepare(
        `UPDATE restaurants
         SET order_sequence = order_sequence + 1
         WHERE id = ?
         RETURNING order_sequence`
      )
      .get(params.restaurantId) as { order_sequence: number } | undefined;

    if (!seqRow) {
      throw notFoundError();
    }

    const initialStatus: OrderStatus = settings.autoConfirmOrders ? 'CONFIRMED' : 'PENDING';
    const initialPaymentStatus = paymentMethod === 'ONLINE_CARD' ? 'PENDING' : 'UNPAID';
    const trimmedCustomerNotes = params.customerNotes.trim();
    const orderId = `ord_${crypto.randomUUID()}`;

    db.prepare(
      `INSERT INTO orders (
        id, restaurant_id, table_id, table_session_id, order_number, status, total_cents, customer_notes,
        ordering_mode, customer_name, customer_phone, pickup_info, currency_snapshot, payment_method,
        payment_status, payment_gateway, payment_reference, payment_updated_at,
        vat_rate_percent, service_fee_rate_percent, tax_cents, service_fee_cents, pre_tax_cents,
        loyalty_account_id, loyalty_points_earned, loyalty_points_redeemed, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      orderId,
      params.restaurantId,
      params.tableId,
      params.tableSessionId,
      seqRow.order_sequence,
      initialStatus,
      totalCents,
      trimmedCustomerNotes,
      orderingMode,
      customerName,
      customerPhone,
      pickupInfo,
      settings.currency,
      paymentMethod,
      initialPaymentStatus,
      vatRate,
      serviceFeeRate,
      taxCents,
      serviceFeeCents,
      preTaxCents,
      loyaltyRow?.id ?? null,
      pointsEarned,
      pointsRedeemed,
      nowIso,
      nowIso
    );

    const insertOrderItem = db.prepare(
      `INSERT INTO order_items (
        id, order_id, restaurant_id, product_id, product_name_snapshot, unit_price_cents, quantity, notes, modifiers_json, line_total_cents, is_loyalty_reward
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const item of preparedItems) {
      insertOrderItem.run(
        item.id,
        orderId,
        params.restaurantId,
        item.productId,
        item.productName,
        item.unitPriceCents,
        item.quantity,
        item.notes,
        item.modifiersJson,
        item.lineTotalCents,
        item.isLoyaltyReward ? 1 : 0
      );
    }

    // 8. Atomically apply loyalty point deduction and earning inside the same transaction
    let updatedLoyaltyAccount: LoyaltyAccountDto | null = null;
    if (loyaltyRow) {
      const loyaltyUpdate = db
        .prepare(
          `UPDATE loyalty_accounts
           SET points_balance = points_balance - ? + ?,
               lifetime_points_earned = lifetime_points_earned + ?,
               lifetime_points_redeemed = lifetime_points_redeemed + ?,
               visits_count = visits_count + 1,
               updated_at = ?
           WHERE id = ? AND restaurant_id = ? AND points_balance >= ?`
        )
        .run(
          pointsRedeemed,
          pointsEarned,
          pointsEarned,
          pointsRedeemed,
          nowIso,
          loyaltyRow.id,
          params.restaurantId,
          pointsRedeemed
        );

      if (loyaltyUpdate.changes !== 1) {
        throw new AppError(
          409,
          'INSUFFICIENT_LOYALTY_POINTS',
          'Insufficient loyalty points to redeem selected free item(s)'
        );
      }

      const insertLoyaltyTx = db.prepare(
        `INSERT INTO loyalty_transactions (
          id, restaurant_id, loyalty_account_id, order_id, type, points_delta, balance_after, description, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      let runningBalance = loyaltyRow.points_balance;
      if (pointsRedeemed > 0) {
        runningBalance -= pointsRedeemed;
        const rewardNames = preparedItems
          .filter((i) => i.isLoyaltyReward)
          .map((i) => `${i.quantity}× ${i.productName.replace(/ \(Loyalty Reward\)$/, '')}`)
          .join(', ');
        insertLoyaltyTx.run(
          `ltx_${crypto.randomUUID()}`,
          params.restaurantId,
          loyaltyRow.id,
          orderId,
          'REDEEM',
          -pointsRedeemed,
          runningBalance,
          `Redeemed free item(s) on Order #${seqRow.order_sequence}: ${rewardNames}`,
          nowIso
        );
      }

      if (pointsEarned > 0) {
        runningBalance += pointsEarned;
        insertLoyaltyTx.run(
          `ltx_${crypto.randomUUID()}`,
          params.restaurantId,
          loyaltyRow.id,
          orderId,
          'EARN',
          pointsEarned,
          runningBalance,
          `Earned on Order #${seqRow.order_sequence}`,
          nowIso
        );
      }

      updatedLoyaltyAccount = {
        id: loyaltyRow.id,
        restaurantId: loyaltyRow.restaurant_id,
        identifierDisplay: loyaltyRow.identifier_display,
        customerName: loyaltyRow.customer_name,
        pointsBalance: runningBalance,
        lifetimePointsEarned: loyaltyRow.lifetime_points_earned + pointsEarned,
        lifetimePointsRedeemed: loyaltyRow.lifetime_points_redeemed + pointsRedeemed,
        visitsCount: loyaltyRow.visits_count + 1,
        createdAt: loyaltyRow.created_at,
        updatedAt: nowIso,
      };
    }

    const dtoItems = preparedItems.map((item) => ({
      id: item.id,
      productId: item.productId,
      productName: item.productName,
      unitPriceCents: item.unitPriceCents,
      quantity: item.quantity,
      notes: item.notes,
      modifiers: item.modifiers,
      lineTotalCents: item.lineTotalCents,
      prepMinutes: item.prepMinutes,
      isLoyaltyReward: item.isLoyaltyReward,
    }));

    const createdOrder: OrderBroadcastDto = {
      id: orderId,
      restaurantId: params.restaurantId,
      tableId: params.tableId,
      tableLabel: session.table_label,
      tableSessionId: params.tableSessionId,
      orderNumber: seqRow.order_sequence,
      status: initialStatus,
      paymentMethod,
      paymentStatus: initialPaymentStatus,
      paymentGateway: null,
      paymentReference: null,
      paymentUpdatedAt: null,
      totalCents,
      customerNotes: trimmedCustomerNotes,
      orderingMode,
      customerName,
      customerPhone,
      pickupInfo,
      currencySnapshot: settings.currency,
      estimatedPrepMinutes: computeEstimatedOrderPrepMinutes(dtoItems),
      loyaltyAccountId: loyaltyRow?.id ?? null,
      loyaltyPointsEarned: pointsEarned,
      loyaltyPointsRedeemed: pointsRedeemed,
      createdAt: nowIso,
      updatedAt: nowIso,
      readyAt: null,
      items: dtoItems,
    };

    // 9. Store idempotency completion inside the same atomic transaction
    db.prepare(
      `UPDATE idempotency_keys
       SET status = 'COMPLETED', response_status = 201, response_body = ?
       WHERE id = ? AND restaurant_id = ?`
    ).run(
      JSON.stringify({ order: createdOrder, loyaltyAccount: updatedLoyaltyAccount }),
      idempId,
      params.restaurantId
    );

    writeAuditLog(db, {
      restaurantId: params.restaurantId,
      actorType: 'TABLE_SESSION',
      actorId: params.tableSessionId,
      action: 'ORDER_CREATED',
      resourceType: 'ORDER',
      resourceId: orderId,
      ipAddress: params.ipAddress ?? null,
      metadata: {
        orderNumber: createdOrder.orderNumber,
        orderingMode,
        paymentMethod,
        totalCents: createdOrder.totalCents,
        itemCount: preparedItems.length,
        loyaltyAccountId: loyaltyRow?.id ?? null,
        pointsEarned,
        pointsRedeemed,
      },
    });

    return { createdOrder, updatedLoyaltyAccount };
  });

  try {
    const { createdOrder, updatedLoyaltyAccount } = runImmediateTx.immediate();
    if (hub) {
      hub.emitOrderCreated(createdOrder);
    }
    return {
      statusCode: 201,
      order: createdOrder,
      loyaltyAccount: updatedLoyaltyAccount,
      replayed: false,
    };
  } catch (err: unknown) {
    const sqliteCode = (err as { code?: string })?.code;
    if (sqliteCode === 'SQLITE_CONSTRAINT_UNIQUE') {
      const existing = db
        .prepare(
          `SELECT request_hash, status, response_status, response_body
           FROM idempotency_keys
           WHERE restaurant_id = ? AND table_session_id = ? AND idempotency_key = ?`
        )
        .get(params.restaurantId, params.tableSessionId, params.idempotencyKey) as
        | {
            request_hash: string;
            status: 'IN_PROGRESS' | 'COMPLETED';
            response_status: number | null;
            response_body: string | null;
          }
        | undefined;

      if (!existing) {
        throw err;
      }
      if (existing.request_hash !== requestHash) {
        throw new AppError(
          409,
          'IDEMPOTENCY_CONFLICT',
          'Idempotency key was already used with a different order payload'
        );
      }
      if (existing.status === 'COMPLETED' && existing.response_body) {
        const parsed = JSON.parse(existing.response_body) as {
          order: OrderBroadcastDto;
          loyaltyAccount?: LoyaltyAccountDto | null;
        };
        return {
          statusCode: 200,
          order: parsed.order,
          loyaltyAccount: parsed.loyaltyAccount ?? null,
          replayed: true,
        };
      }
      throw new AppError(
        409,
        'ORDER_IN_PROGRESS',
        'An identical order request is currently being processed',
        2
      );
    }
    throw err;
  }
}

export function transitionOrderStatus(
  db: Database.Database,
  hub: RealtimeHub | null,
  params: {
    restaurantId: string;
    orderId: string;
    nextStatus: OrderStatus;
    actorId: string;
    actorRole: StaffRole;
    ipAddress?: string;
  }
): OrderBroadcastDto {
  const updated = db.transaction(() => {
    const current = db
      .prepare(`SELECT id, status, order_number FROM orders WHERE id = ? AND restaurant_id = ?`)
      .get(params.orderId, params.restaurantId) as
      | { id: string; status: OrderStatus; order_number: number }
      | undefined;

    if (!current) {
      throw notFoundError();
    }

    const check = validateTransition(current.status, params.nextStatus, params.actorRole);
    if (!check.ok) {
      if (check.reason === 'FORBIDDEN_ROLE') {
        throw new AppError(
          403,
          'FORBIDDEN_TRANSITION',
          `Role ${params.actorRole} cannot transition order from ${current.status} to ${params.nextStatus}`
        );
      }
      throw new AppError(
        409,
        'INVALID_ORDER_TRANSITION',
        `Cannot transition order from ${current.status} to ${params.nextStatus}`
      );
    }

    const nowIso = new Date().toISOString();
    const res =
      params.nextStatus === 'READY'
        ? db
            .prepare(
              `UPDATE orders
               SET status = ?, updated_at = ?, ready_at = COALESCE(ready_at, ?)
               WHERE id = ? AND restaurant_id = ? AND status = ?`
            )
            .run(
              params.nextStatus,
              nowIso,
              nowIso,
              params.orderId,
              params.restaurantId,
              current.status
            )
        : db
            .prepare(
              `UPDATE orders
               SET status = ?, updated_at = ?
               WHERE id = ? AND restaurant_id = ? AND status = ?`
            )
            .run(params.nextStatus, nowIso, params.orderId, params.restaurantId, current.status);

    if (res.changes !== 1) {
      throw new AppError(409, 'CONCURRENT_MODIFICATION', 'Order status changed concurrently');
    }

    writeAuditLog(db, {
      restaurantId: params.restaurantId,
      actorType: 'STAFF',
      actorId: params.actorId,
      action: 'ORDER_STATUS_CHANGED',
      resourceType: 'ORDER',
      resourceId: params.orderId,
      ipAddress: params.ipAddress ?? null,
      metadata: {
        orderNumber: current.order_number,
        from: current.status,
        to: params.nextStatus,
        role: params.actorRole,
      },
    });

    return getOrderWithItems(db, params.restaurantId, params.orderId)!;
  }).immediate();

  if (hub) {
    hub.emitOrderUpdated(updated);
  }
  return updated;
}

export function cancelOrderByCustomer(
  db: Database.Database,
  hub: RealtimeHub | null,
  params: {
    restaurantId: string;
    tableSessionId: string;
    orderId: string;
    ipAddress?: string;
  }
): OrderBroadcastDto {
  const updated = db.transaction(() => {
    const settings = getOrderExecutionSettings(db, params.restaurantId);
    if (!settings || !settings.allowCustomerCancel) {
      throw new AppError(
        403,
        'CUSTOMER_CANCEL_DISABLED',
        'Self-service order cancellation is disabled by this venue'
      );
    }

    const current = db
      .prepare(
        `SELECT id, table_session_id, status, order_number, loyalty_account_id,
                loyalty_points_earned, loyalty_points_redeemed
         FROM orders WHERE id = ? AND restaurant_id = ?`
      )
      .get(params.orderId, params.restaurantId) as
      | {
          id: string;
          table_session_id: string;
          status: OrderStatus;
          order_number: number;
          loyalty_account_id: string | null;
          loyalty_points_earned: number;
          loyalty_points_redeemed: number;
        }
      | undefined;

    if (!current || current.table_session_id !== params.tableSessionId) {
      throw notFoundError();
    }

    if (current.status !== 'PENDING') {
      throw new AppError(
        409,
        'ORDER_CANNOT_BE_CANCELLED',
        'Only pending orders not yet confirmed by the bar can be cancelled by guests'
      );
    }

    const nowIso = new Date().toISOString();
    const res = db
      .prepare(
        `UPDATE orders SET status = 'CANCELLED', updated_at = ?
         WHERE id = ? AND restaurant_id = ? AND status = 'PENDING'`
      )
      .run(nowIso, params.orderId, params.restaurantId);
    if (res.changes !== 1) {
      throw new AppError(409, 'CONCURRENT_MODIFICATION', 'Order status changed concurrently');
    }

    // Reverse any earned/redeemed loyalty points atomically upon cancellation
    if (
      current.loyalty_account_id &&
      (current.loyalty_points_earned > 0 || current.loyalty_points_redeemed > 0)
    ) {
      const account = db
        .prepare(
          `SELECT id, points_balance FROM loyalty_accounts WHERE id = ? AND restaurant_id = ?`
        )
        .get(current.loyalty_account_id, params.restaurantId) as
        | { id: string; points_balance: number }
        | undefined;

      if (account) {
        const netReversal = current.loyalty_points_redeemed - current.loyalty_points_earned;
        const nextBalance = Math.max(0, account.points_balance + netReversal);
        db.prepare(
          `UPDATE loyalty_accounts
           SET points_balance = ?,
               lifetime_points_earned = MAX(0, lifetime_points_earned - ?),
               lifetime_points_redeemed = MAX(0, lifetime_points_redeemed - ?),
               updated_at = ?
           WHERE id = ? AND restaurant_id = ?`
        ).run(
          nextBalance,
          current.loyalty_points_earned,
          current.loyalty_points_redeemed,
          nowIso,
          account.id,
          params.restaurantId
        );

        db.prepare(
          `INSERT INTO loyalty_transactions (
            id, restaurant_id, loyalty_account_id, order_id, type, points_delta, balance_after, description, created_at
          ) VALUES (?, ?, ?, ?, 'ADJUST', ?, ?, ?, ?)`
        ).run(
          `ltx_${crypto.randomUUID()}`,
          params.restaurantId,
          account.id,
          current.id,
          nextBalance - account.points_balance,
          nextBalance,
          `Reversed points for cancelled Order #${current.order_number}`,
          nowIso
        );
      }
    }

    writeAuditLog(db, {
      restaurantId: params.restaurantId,
      actorType: 'TABLE_SESSION',
      actorId: params.tableSessionId,
      action: 'ORDER_CANCELLED_BY_CUSTOMER',
      resourceType: 'ORDER',
      resourceId: params.orderId,
      ipAddress: params.ipAddress ?? null,
      metadata: { orderNumber: current.order_number },
    });

    return getOrderWithItems(db, params.restaurantId, params.orderId)!;
  }).immediate();

  if (hub) {
    hub.emitOrderUpdated(updated);
  }
  return updated;
}

export function modifyOrderByCustomer(
  db: Database.Database,
  hub: RealtimeHub | null,
  params: {
    restaurantId: string;
    tableSessionId: string;
    orderId: string;
    customerNotes?: string;
    pickupInfo?: string;
    ipAddress?: string;
  }
): OrderBroadcastDto {
  const updated = db.transaction(() => {
    const settings = getOrderExecutionSettings(db, params.restaurantId);
    if (!settings || !settings.allowCustomerModify) {
      throw new AppError(
        403,
        'CUSTOMER_MODIFY_DISABLED',
        'Self-service order editing is disabled by this venue'
      );
    }

    const current = db
      .prepare(
        `SELECT id, table_session_id, status, order_number, customer_notes, pickup_info
         FROM orders WHERE id = ? AND restaurant_id = ?`
      )
      .get(params.orderId, params.restaurantId) as
      | {
          id: string;
          table_session_id: string;
          status: OrderStatus;
          order_number: number;
          customer_notes: string;
          pickup_info: string;
        }
      | undefined;

    if (!current || current.table_session_id !== params.tableSessionId) {
      throw notFoundError();
    }
    if (current.status !== 'PENDING') {
      throw new AppError(
        409,
        'ORDER_CANNOT_BE_MODIFIED',
        'Only pending orders not yet confirmed by the bar can be modified'
      );
    }

    const nextNotes =
      params.customerNotes !== undefined
        ? settings.allowCustomerNotes
          ? params.customerNotes.trim()
          : current.customer_notes
        : current.customer_notes;
    const nextPickup =
      params.pickupInfo !== undefined ? params.pickupInfo.trim() : current.pickup_info;

    const nowIso = new Date().toISOString();
    db.prepare(
      `UPDATE orders SET customer_notes = ?, pickup_info = ?, updated_at = ?
       WHERE id = ? AND restaurant_id = ? AND status = 'PENDING'`
    ).run(nextNotes, nextPickup, nowIso, params.orderId, params.restaurantId);

    writeAuditLog(db, {
      restaurantId: params.restaurantId,
      actorType: 'TABLE_SESSION',
      actorId: params.tableSessionId,
      action: 'ORDER_MODIFIED_BY_CUSTOMER',
      resourceType: 'ORDER',
      resourceId: params.orderId,
      ipAddress: params.ipAddress ?? null,
      metadata: { orderNumber: current.order_number },
    });

    return getOrderWithItems(db, params.restaurantId, params.orderId)!;
  }).immediate();

  if (hub) {
    hub.emitOrderUpdated(updated);
  }
  return updated;
}

