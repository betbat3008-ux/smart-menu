import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import express, { Router } from 'express';
import { z } from 'zod';
import {
  getLoyaltyEarnRateLabel,
  normalizeLoyaltyIdentifier,
} from '../../shared/loyaltyRules.ts';
import { extractQrToken } from '../../shared/spaceRouting.ts';
import { hashOpaqueToken, signTableToken } from '../auth.ts';
import { writeAuditLog } from '../db.ts';
import { AppError, asyncHandler, notFoundError } from '../errors.ts';
import { createAuthMiddleware } from '../middleware.ts';
import {
  cancelOrderByCustomer,
  createOrderTransactional,
  getOrderWithItems,
  getOrdersWithItemsBatch,
  modifyOrderByCustomer,
} from '../orders.ts';
import {
  classifySandboxTestCard,
  completeHostedSandboxSession,
  getHostedSandboxSessionDetails,
  initOrderPaymentSession,
  renderHostedSandboxCheckoutHtml,
  switchOrderToCashOnDelivery,
  verifyOrderPayment,
  verifyPaymentSessionSignature,
} from '../payments.ts';
import { resolveRequestPublicBaseUrl } from '../qrUrl.ts';
import { getClientIp, type createRateLimiters } from '../rateLimit.ts';
import { getFullRestaurantSettings, getPublicRestaurantConfig } from '../restaurantConfig.ts';
import type { RealtimeHub } from '../socket.ts';

const qrExchangeSchema = z
  .object({
    qrToken: z.string().trim().min(16).max(512),
  })
  .strict();

const cafeGuestSessionSchema = z
  .object({
    tableId: z.string().trim().min(1).max(80).optional(),
  })
  .strict();

const loyaltyCheckInSchema = z
  .object({
    identifier: z.string().trim().min(4).max(160),
    customerName: z.string().trim().min(2).max(80).optional(),
  })
  .strict();

const createOrderBodySchema = z
  .object({
    items: z
      .array(
        z
          .object({
            productId: z.string().min(1),
            quantity: z.number().int().min(1).max(50),
            notes: z.string().max(300).optional(),
            isReward: z.boolean().optional(),
            modifiers: z
              .object({
                size: z.enum(['small', 'medium', 'large']).optional(),
                milk: z.enum(['whole', 'oat', 'almond', 'skim']).optional(),
                temperature: z.enum(['hot', 'iced']).optional(),
                extraShot: z.boolean().optional(),
                extraSyrup: z.boolean().optional(),
              })
              .strict()
              .optional(),
          })
          .strict()
      )
      .min(1)
      .max(50),
    customerNotes: z.string().max(500).optional(),
    orderingMode: z.enum(['DINE_IN', 'TAKEAWAY', 'PICKUP']).optional(),
    customerName: z.string().max(120).optional(),
    customerPhone: z.string().max(40).optional(),
    pickupInfo: z.string().max(160).optional(),
    paymentMethod: z
      .enum(['CASH_ON_DELIVERY', 'CARD_ON_DELIVERY', 'DEMO_CARD', 'ONLINE_CARD'])
      .optional(),
    loyaltyAccountId: z.string().min(1).max(120).optional(),
  })
  .strict();

const verifyPaymentBodySchema = z
  .object({
    paymentReference: z.string().trim().max(200).optional(),
  })
  .strict();

const modifyOrderBodySchema = z
  .object({
    customerNotes: z.string().max(500).optional(),
    pickupInfo: z.string().max(160).optional(),
  })
  .strict();

export function createCustomerRouter(
  db: Database.Database,
  jwtSecret: string,
  limiters: ReturnType<typeof createRateLimiters>,
  getHub: () => RealtimeHub | null
): Router {
  const router = Router();
  const { requireTableSession } = createAuthMiddleware(db, jwtSecret);

  const openSessionForTable = (
    table: { id: string; restaurant_id: string; label: string; seats: number },
    ipAddress: string,
    via: 'QR_SCAN' | 'DEMO_SHOWCASE'
  ) => {
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const expiresAtIso = new Date(now + 2 * 60 * 60 * 1000).toISOString();
    const sessionId = `sess_${crypto.randomUUID()}`;

    db.prepare(
      `INSERT INTO table_sessions (id, restaurant_id, table_id, started_at, expires_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(sessionId, table.restaurant_id, table.id, nowIso, expiresAtIso);

    writeAuditLog(db, {
      restaurantId: table.restaurant_id,
      actorType: 'TABLE_SESSION',
      actorId: sessionId,
      action: 'TABLE_SESSION_STARTED',
      resourceType: 'TABLE_SESSION',
      resourceId: sessionId,
      ipAddress,
      metadata: { tableId: table.id, tableLabel: table.label, via },
    });

    const tableToken = signTableToken(jwtSecret, {
      sessionId,
      restaurantId: table.restaurant_id,
      tableId: table.id,
    });

    const publicRestaurant = getPublicRestaurantConfig(db, table.restaurant_id);
    if (!publicRestaurant) {
      throw notFoundError();
    }

    return {
      sessionToken: tableToken,
      session: {
        id: sessionId,
        restaurantId: table.restaurant_id,
        tableId: table.id,
        tableLabel: table.label,
        seats: table.seats,
        expiresAt: expiresAtIso,
      },
      restaurant: publicRestaurant,
    };
  };

  // Exchange a cryptographic QR token (or full QR link) for a scoped table-session JWT
  router.post(
    '/qr/exchange',
    limiters.qrScan.middleware((req) => getClientIp(req)),
    asyncHandler((req, res) => {
      const parsed = qrExchangeSchema.parse(req.body);
      const extractedToken = extractQrToken(parsed.qrToken);
      if (extractedToken.length < 16 || extractedToken.length > 256) {
        throw new AppError(401, 'INVALID_QR_TOKEN', 'This QR code is invalid or has been rotated');
      }
      const tokenHash = hashOpaqueToken(extractedToken);

      const table = db
        .prepare(
          `SELECT t.id, t.restaurant_id, t.label, t.seats, t.is_active, r.is_active AS restaurant_active
           FROM tables t
           JOIN restaurants r ON r.id = t.restaurant_id
           WHERE t.qr_token_hash = ?`
        )
        .get(tokenHash) as
        | {
            id: string;
            restaurant_id: string;
            label: string;
            seats: number;
            is_active: number;
            restaurant_active: number;
          }
        | undefined;

      if (!table) {
        throw new AppError(401, 'INVALID_QR_TOKEN', 'This QR code is invalid or has been rotated');
      }
      if (table.restaurant_active !== 1) {
        throw new AppError(
          409,
          'CAFE_DISABLED',
          'This café is currently disabled and not accepting new guests'
        );
      }
      if (table.is_active !== 1) {
        throw new AppError(409, 'TABLE_INACTIVE', 'This table is currently inactive');
      }

      const payload = openSessionForTable(table, getClientIp(req), 'QR_SCAN');
      res.status(201).json(payload);
    })
  );

  // Public list of enabled cafés + their active tables for the Portal / Client Space tenant picker
  router.get(
    '/cafes',
    asyncHandler((_req, res) => {
      const cafes = db
        .prepare(
          `SELECT r.id, r.slug, r.name, r.tagline, r.currency,
                  COALESCE(rs.currency_decimals, 3) AS currency_decimals,
                  COALESCE(rs.default_language, 'en') AS default_language
           FROM restaurants r
           LEFT JOIN restaurant_settings rs ON rs.restaurant_id = r.id
           WHERE r.is_active = 1
           ORDER BY
             CASE WHEN r.id = 'rest_lumiere' THEN 0 WHEN r.id = 'rest_kawa' THEN 1 ELSE 2 END,
             r.created_at ASC,
             r.name ASC`
        )
        .all() as Array<{
        id: string;
        slug: string;
        name: string;
        tagline: string;
        currency: string;
        currency_decimals: number;
        default_language: string;
      }>;

      const tablesRows = db
        .prepare(
          `SELECT id, restaurant_id, label, area, seats, is_demo_showcase
           FROM tables
           WHERE is_active = 1 AND qr_token_hash IS NOT NULL
           ORDER BY is_demo_showcase DESC, area ASC, label ASC`
        )
        .all() as Array<{
        id: string;
        restaurant_id: string;
        label: string;
        area: string;
        seats: number;
        is_demo_showcase: number;
      }>;

      const tablesByCafe = new Map<
        string,
        Array<{ id: string; label: string; area: string; seats: number }>
      >();
      for (const t of tablesRows) {
        const list = tablesByCafe.get(t.restaurant_id) ?? [];
        list.push({ id: t.id, label: t.label, area: t.area || 'Main Room', seats: t.seats });
        tablesByCafe.set(t.restaurant_id, list);
      }

      res.status(200).json({
        cafes: cafes.map((c) => ({
          id: c.id,
          slug: c.slug,
          name: c.name,
          tagline: c.tagline,
          currency: c.currency,
          currencyDecimals: (c.currency_decimals === 2 ? 2 : 3) as 2 | 3,
          defaultLanguage: (c.default_language === 'fr' || c.default_language === 'ar'
            ? c.default_language
            : 'en') as 'en' | 'fr' | 'ar',
          tables: tablesByCafe.get(c.id) ?? [],
        })),
      });
    })
  );

  // Open a guest table session strictly scoped to the selected enabled café & table
  router.post(
    '/cafes/:restaurantId/guest-session',
    limiters.qrScan.middleware((req) => getClientIp(req)),
    asyncHandler((req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const parsed = cafeGuestSessionSchema.parse(req.body ?? {});

      const rest = db
        .prepare(`SELECT id, is_active FROM restaurants WHERE id = ?`)
        .get(restaurantId) as { id: string; is_active: number } | undefined;

      if (!rest) {
        throw notFoundError();
      }
      if (rest.is_active !== 1) {
        throw new AppError(
          409,
          'CAFE_DISABLED',
          'This café is currently disabled and not accepting new guests'
        );
      }

      const table = parsed.tableId
        ? (db
            .prepare(
              `SELECT id, restaurant_id, label, seats, is_active
               FROM tables
               WHERE id = ? AND restaurant_id = ? AND is_active = 1 AND qr_token_hash IS NOT NULL`
            )
            .get(parsed.tableId, restaurantId) as
            | { id: string; restaurant_id: string; label: string; seats: number; is_active: number }
            | undefined)
        : (db
            .prepare(
              `SELECT id, restaurant_id, label, seats, is_active
               FROM tables
               WHERE restaurant_id = ? AND is_active = 1 AND qr_token_hash IS NOT NULL
               ORDER BY is_demo_showcase DESC, area ASC, label ASC
               LIMIT 1`
            )
            .get(restaurantId) as
            | { id: string; restaurant_id: string; label: string; seats: number; is_active: number }
            | undefined);

      if (!table) {
        throw new AppError(
          409,
          'NO_ACTIVE_TABLES',
          'This café currently has no active tables with a valid QR session'
        );
      }

      const payload = openSessionForTable(table, getClientIp(req), 'DEMO_SHOWCASE');
      res.status(201).json(payload);
    })
  );

  // One-click preview launcher ONLY for the designated demo showcase table (Table 4)
  router.post(
    '/demo/showcase-session',
    limiters.qrScan.middleware((req) => getClientIp(req)),
    asyncHandler((req, res) => {
      const table = db
        .prepare(
          `SELECT t.id, t.restaurant_id, t.label, t.seats, t.is_active
           FROM tables t
           JOIN restaurants r ON r.id = t.restaurant_id
           WHERE t.is_demo_showcase = 1 AND t.is_active = 1 AND r.is_active = 1
           ORDER BY CASE WHEN t.restaurant_id = 'rest_lumiere' THEN 0 ELSE 1 END, t.created_at ASC
           LIMIT 1`
        )
        .get() as
        | { id: string; restaurant_id: string; label: string; seats: number; is_active: number }
        | undefined;

      if (!table) {
        throw notFoundError();
      }
      const payload = openSessionForTable(table, getClientIp(req), 'DEMO_SHOWCASE');
      res.status(201).json(payload);
    })
  );

  router.post(
    '/table/session/renew',
    requireTableSession,
    asyncHandler((req, res) => {
      const ctx = req.tableSession!;
      const newExpires = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
      const updated = db
        .prepare(
          `UPDATE table_sessions
           SET expires_at = ?
           WHERE id = ? AND restaurant_id = ? AND ended_at IS NULL`
        )
        .run(newExpires, ctx.sessionId, ctx.restaurantId);

      if (updated.changes !== 1) {
        throw new AppError(409, 'SESSION_CLOSED', 'Table session is closed');
      }

      const sessionToken = signTableToken(jwtSecret, {
        sessionId: ctx.sessionId,
        restaurantId: ctx.restaurantId,
        tableId: ctx.tableId,
      });

      res.status(200).json({
        sessionToken,
        expiresAt: newExpires,
      });
    })
  );

  router.get(
    '/table/menu',
    requireTableSession,
    asyncHandler((req, res) => {
      const ctx = req.tableSession!;
      const publicRestaurant = getPublicRestaurantConfig(db, ctx.restaurantId);
      if (!publicRestaurant) throw notFoundError();

      const hideOutOfStock = publicRestaurant.hideOutOfStock;

      const parseJsonObj = <T>(raw: string | null | undefined, fallback: T): T => {
        if (!raw) return fallback;
        try {
          return JSON.parse(raw) as T;
        } catch {
          return fallback;
        }
      };

      const categories = db
        .prepare(
          `SELECT id, name, description, image_url, sort_order, is_active, translations_json
           FROM categories
           WHERE restaurant_id = ? AND is_active = 1
           ORDER BY sort_order ASC, name ASC`
        )
        .all(ctx.restaurantId) as Array<{
        id: string;
        name: string;
        description: string;
        image_url: string | null;
        sort_order: number;
        is_active: number;
        translations_json: string;
      }>;

      const products = db
        .prepare(
          `SELECT p.id, p.category_id, p.name, p.description, p.price_cents, p.image_url,
                  p.dietary_tags, p.prep_minutes, p.is_available, p.availability_status,
                  p.is_featured, p.reward_points_cost, p.translations_json
           FROM products p
           JOIN categories c ON c.id = p.category_id AND c.restaurant_id = p.restaurant_id
           WHERE p.restaurant_id = ? AND c.is_active = 1${
             hideOutOfStock
               ? " AND p.is_available = 1 AND p.availability_status = 'AVAILABLE'"
               : ''
           }
           ORDER BY p.is_featured DESC, p.name ASC`
        )
        .all(ctx.restaurantId) as Array<{
        id: string;
        category_id: string;
        name: string;
        description: string;
        price_cents: number;
        image_url: string | null;
        dietary_tags: string;
        prep_minutes: number;
        is_available: number;
        availability_status: string;
        is_featured: number;
        reward_points_cost: number | null;
        translations_json: string;
      }>;

      res.status(200).json({
        restaurant: publicRestaurant,
        table: {
          id: ctx.tableId,
          label: ctx.tableLabel,
          sessionId: ctx.sessionId,
        },
        categories: categories.map((c) => ({
          id: c.id,
          name: c.name,
          description: c.description ?? '',
          imageUrl: c.image_url ?? null,
          sortOrder: c.sort_order,
          isActive: c.is_active === 1,
          translations: parseJsonObj<Record<string, unknown>>(c.translations_json, {}),
        })),
        products: products.map((p) => ({
          id: p.id,
          categoryId: p.category_id,
          name: p.name,
          description: p.description,
          priceCents: p.price_cents,
          imageUrl: p.image_url,
          dietaryTags: p.dietary_tags,
          prepMinutes: p.prep_minutes,
          isAvailable: p.is_available === 1 && p.availability_status === 'AVAILABLE',
          availabilityStatus:
            (p.availability_status as 'AVAILABLE' | 'TEMPORARILY_UNAVAILABLE' | 'OUT_OF_STOCK') ??
            (p.is_available === 1 ? 'AVAILABLE' : 'OUT_OF_STOCK'),
          isFeatured: p.is_featured === 1,
          rewardPointsCost: p.reward_points_cost ?? null,
          translations: parseJsonObj<Record<string, unknown>>(p.translations_json, {}),
        })),
      });
    })
  );

  // Customer Loyalty Check-In / Enrollment (strictly scoped to current table's coffee shop)
  router.post(
    '/table/loyalty/check-in',
    requireTableSession,
    asyncHandler((req, res) => {
      const ctx = req.tableSession!;
      const settings = getFullRestaurantSettings(db, ctx.restaurantId);
      if (!settings || !settings.ordering.loyaltyEnabled) {
        throw new AppError(
          409,
          'LOYALTY_DISABLED',
          'Customer loyalty is currently disabled for this venue'
        );
      }

      const parsed = loyaltyCheckInSchema.parse(req.body);
      const normalized = normalizeLoyaltyIdentifier(parsed.identifier);
      if (!normalized) {
        throw new AppError(
          400,
          'INVALID_LOYALTY_IDENTIFIER',
          'Enter a valid phone number (6-15 digits) or email address'
        );
      }

      const earnRateLabel = getLoyaltyEarnRateLabel(settings.regional.currency ?? 'TND');

      const fetchTransactions = (accountId: string) => {
        const rows = db
          .prepare(
            `SELECT id, loyalty_account_id, order_id, type, points_delta, balance_after, description, created_at
             FROM loyalty_transactions
             WHERE restaurant_id = ? AND loyalty_account_id = ?
             ORDER BY created_at DESC, rowid DESC
             LIMIT 10`
          )
          .all(ctx.restaurantId, accountId) as Array<{
          id: string;
          loyalty_account_id: string;
          order_id: string | null;
          type: 'EARN' | 'REDEEM' | 'ADJUST';
          points_delta: number;
          balance_after: number;
          description: string;
          created_at: string;
        }>;
        return rows.map((r) => ({
          id: r.id,
          loyaltyAccountId: r.loyalty_account_id,
          orderId: r.order_id,
          type: r.type,
          pointsDelta: r.points_delta,
          balanceAfter: r.balance_after,
          description: r.description,
          createdAt: r.created_at,
        }));
      };

      const existing = db
        .prepare(
          `SELECT id, restaurant_id, identifier_display, customer_name, points_balance,
                  lifetime_points_earned, lifetime_points_redeemed, visits_count, created_at, updated_at
           FROM loyalty_accounts
           WHERE restaurant_id = ? AND identifier_normalized = ?`
        )
        .get(ctx.restaurantId, normalized.normalized) as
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

      if (existing) {
        res.status(200).json({
          found: true,
          created: false,
          earnRateLabel,
          account: {
            id: existing.id,
            restaurantId: existing.restaurant_id,
            identifierDisplay: existing.identifier_display,
            customerName: existing.customer_name,
            pointsBalance: existing.points_balance,
            lifetimePointsEarned: existing.lifetime_points_earned,
            lifetimePointsRedeemed: existing.lifetime_points_redeemed,
            visitsCount: existing.visits_count,
            createdAt: existing.created_at,
            updatedAt: existing.updated_at,
          },
          transactions: fetchTransactions(existing.id),
        });
        return;
      }

      if (!parsed.customerName) {
        res.status(200).json({
          found: false,
          created: false,
          earnRateLabel,
          account: null,
          transactions: [],
        });
        return;
      }

      const accountId = `loy_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      db.prepare(
        `INSERT INTO loyalty_accounts (
          id, restaurant_id, identifier_normalized, identifier_display, customer_name,
          points_balance, lifetime_points_earned, lifetime_points_redeemed, visits_count, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 0, 0, 0, 0, ?, ?)`
      ).run(
        accountId,
        ctx.restaurantId,
        normalized.normalized,
        normalized.display,
        parsed.customerName.trim(),
        nowIso,
        nowIso
      );

      writeAuditLog(db, {
        restaurantId: ctx.restaurantId,
        actorType: 'TABLE_SESSION',
        actorId: ctx.sessionId,
        action: 'LOYALTY_MEMBER_ENROLLED',
        resourceType: 'LOYALTY_ACCOUNT',
        resourceId: accountId,
        ipAddress: getClientIp(req),
        metadata: { identifierKind: normalized.kind },
      });

      res.status(201).json({
        found: true,
        created: true,
        earnRateLabel,
        account: {
          id: accountId,
          restaurantId: ctx.restaurantId,
          identifierDisplay: normalized.display,
          customerName: parsed.customerName.trim(),
          pointsBalance: 0,
          lifetimePointsEarned: 0,
          lifetimePointsRedeemed: 0,
          visitsCount: 0,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        transactions: [],
      });
    })
  );

  router.get(
    '/table/loyalty/:accountId',
    requireTableSession,
    asyncHandler((req, res) => {
      const ctx = req.tableSession!;
      const settings = getFullRestaurantSettings(db, ctx.restaurantId);
      if (!settings || !settings.ordering.loyaltyEnabled) {
        throw new AppError(
          409,
          'LOYALTY_DISABLED',
          'Customer loyalty is currently disabled for this venue'
        );
      }
      const accountId = String(req.params.accountId);
      const account = db
        .prepare(
          `SELECT id, restaurant_id, identifier_display, customer_name, points_balance,
                  lifetime_points_earned, lifetime_points_redeemed, visits_count, created_at, updated_at
           FROM loyalty_accounts
           WHERE id = ? AND restaurant_id = ?`
        )
        .get(accountId, ctx.restaurantId) as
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

      if (!account) throw notFoundError();

      const txRows = db
        .prepare(
          `SELECT id, loyalty_account_id, order_id, type, points_delta, balance_after, description, created_at
           FROM loyalty_transactions
           WHERE restaurant_id = ? AND loyalty_account_id = ?
           ORDER BY created_at DESC, rowid DESC
           LIMIT 10`
        )
        .all(ctx.restaurantId, accountId) as Array<{
        id: string;
        loyalty_account_id: string;
        order_id: string | null;
        type: 'EARN' | 'REDEEM' | 'ADJUST';
        points_delta: number;
        balance_after: number;
        description: string;
        created_at: string;
      }>;

      res.status(200).json({
        account: {
          id: account.id,
          restaurantId: account.restaurant_id,
          identifierDisplay: account.identifier_display,
          customerName: account.customer_name,
          pointsBalance: account.points_balance,
          lifetimePointsEarned: account.lifetime_points_earned,
          lifetimePointsRedeemed: account.lifetime_points_redeemed,
          visitsCount: account.visits_count,
          createdAt: account.created_at,
          updatedAt: account.updated_at,
        },
        transactions: txRows.map((r) => ({
          id: r.id,
          loyaltyAccountId: r.loyalty_account_id,
          orderId: r.order_id,
          type: r.type,
          pointsDelta: r.points_delta,
          balanceAfter: r.balance_after,
          description: r.description,
          createdAt: r.created_at,
        })),
      });
    })
  );

  router.get(
    '/table/orders',
    requireTableSession,
    asyncHandler((req, res) => {
      const ctx = req.tableSession!;
      const orderRows = db
        .prepare(
          `SELECT id FROM orders
           WHERE restaurant_id = ? AND table_session_id = ?
           ORDER BY created_at DESC`
        )
        .all(ctx.restaurantId, ctx.sessionId) as Array<{ id: string }>;

      const orders = getOrdersWithItemsBatch(
        db,
        ctx.restaurantId,
        orderRows.map((r) => r.id)
      );

      res.status(200).json({ orders });
    })
  );

  router.get(
    '/table/orders/:orderId',
    requireTableSession,
    asyncHandler((req, res) => {
      const ctx = req.tableSession!;
      const orderId = String(req.params.orderId);
      const order = getOrderWithItems(db, ctx.restaurantId, orderId);
      if (!order || order.tableSessionId !== ctx.sessionId) {
        throw notFoundError();
      }
      res.status(200).json({ order });
    })
  );

  router.post(
    '/table/orders',
    requireTableSession,
    limiters.orderCreate.middleware((req) => req.tableSession!.sessionId),
    asyncHandler(async (req, res) => {
      const ctx = req.tableSession!;
      const rawKey = req.header('Idempotency-Key')?.trim();
      if (!rawKey || rawKey.length < 8 || rawKey.length > 128) {
        throw new AppError(
          400,
          'MISSING_IDEMPOTENCY_KEY',
          'Header Idempotency-Key (8-128 chars) is required'
        );
      }

      // Note: strict() rejects forged restaurantId / tableId / tableSessionId / price / total fields
      const parsed = createOrderBodySchema.parse(req.body);

      const result = createOrderTransactional(db, getHub(), {
        restaurantId: ctx.restaurantId,
        tableId: ctx.tableId,
        tableSessionId: ctx.sessionId,
        idempotencyKey: rawKey,
        items: parsed.items,
        customerNotes: parsed.customerNotes ?? '',
        orderingMode: parsed.orderingMode,
        customerName: parsed.customerName,
        customerPhone: parsed.customerPhone,
        pickupInfo: parsed.pickupInfo,
        paymentMethod: parsed.paymentMethod,
        loyaltyAccountId: parsed.loyaltyAccountId ?? null,
        ipAddress: getClientIp(req),
      });

      let paymentSession = null;
      if (result.order.paymentMethod === 'ONLINE_CARD' && result.order.paymentStatus !== 'PAID') {
        paymentSession = await initOrderPaymentSession(db, getHub(), {
          restaurantId: ctx.restaurantId,
          tableSessionId: ctx.sessionId,
          orderId: result.order.id,
          baseUrl: resolveRequestPublicBaseUrl(req),
          jwtSecret,
          ipAddress: getClientIp(req),
        });
      }

      const freshOrder = paymentSession
        ? getOrderWithItems(db, ctx.restaurantId, result.order.id) ?? result.order
        : result.order;

      res.status(result.statusCode).json({
        order: freshOrder,
        loyaltyAccount: result.loyaltyAccount,
        replayed: result.replayed,
        paymentSession,
      });
    })
  );

  router.post(
    '/table/orders/:orderId/payment/init',
    requireTableSession,
    asyncHandler(async (req, res) => {
      const ctx = req.tableSession!;
      const orderId = String(req.params.orderId);
      const paymentSession = await initOrderPaymentSession(db, getHub(), {
        restaurantId: ctx.restaurantId,
        tableSessionId: ctx.sessionId,
        orderId,
        baseUrl: resolveRequestPublicBaseUrl(req),
        jwtSecret,
        ipAddress: getClientIp(req),
      });
      const order = getOrderWithItems(db, ctx.restaurantId, orderId);
      res.status(200).json({ order, paymentSession });
    })
  );

  router.post(
    '/table/orders/:orderId/payment/verify',
    requireTableSession,
    asyncHandler(async (req, res) => {
      const ctx = req.tableSession!;
      const orderId = String(req.params.orderId);
      const parsed = verifyPaymentBodySchema.parse(req.body ?? {});
      const result = await verifyOrderPayment(db, getHub(), {
        restaurantId: ctx.restaurantId,
        tableSessionId: ctx.sessionId,
        orderId,
        paymentReference: parsed.paymentReference,
        ipAddress: getClientIp(req),
      });
      res.status(200).json(result);
    })
  );

  router.post(
    '/table/orders/:orderId/payment/switch-cash',
    requireTableSession,
    asyncHandler((req, res) => {
      const ctx = req.tableSession!;
      const orderId = String(req.params.orderId);
      const order = switchOrderToCashOnDelivery(db, getHub(), {
        restaurantId: ctx.restaurantId,
        tableSessionId: ctx.sessionId,
        orderId,
        ipAddress: getClientIp(req),
      });
      res.status(200).json({ order });
    })
  );

  // Hosted Sandbox Checkout page (outside React SPA — guest enters test card only here)
  router.get(
    '/payments/sandbox-checkout/:sessionId',
    asyncHandler((req, res) => {
      const sessionId = String(req.params.sessionId);
      const sig = typeof req.query.sig === 'string' ? req.query.sig : '';
      if (!verifyPaymentSessionSignature(sessionId, sig, jwtSecret)) {
        res.status(403).type('text/plain').send('Invalid or expired payment checkout signature.');
        return;
      }
      const details = getHostedSandboxSessionDetails(db, sessionId);
      if (!details) {
        res.status(404).type('text/plain').send('Payment session not found.');
        return;
      }
      res.status(200).type('html').send(renderHostedSandboxCheckoutHtml(details, sig));
    })
  );

  router.post(
    '/payments/sandbox-checkout/:sessionId/complete',
    express.urlencoded({ extended: false }),
    asyncHandler((req, res) => {
      const sessionId = String(req.params.sessionId);
      const sig = typeof req.query.sig === 'string' ? req.query.sig : '';
      if (!verifyPaymentSessionSignature(sessionId, sig, jwtSecret)) {
        res.status(403).type('text/plain').send('Invalid or expired payment checkout signature.');
        return;
      }
      const details = getHostedSandboxSessionDetails(db, sessionId);
      if (!details) {
        res.status(404).type('text/plain').send('Payment session not found.');
        return;
      }

      const body = (req.body ?? {}) as Record<string, string | undefined>;
      const action = body.action === 'cancel' ? 'cancel' : 'pay';
      let outcome: 'PAID' | 'FAILED' | 'PENDING' = 'FAILED';

      if (action === 'pay') {
        const cardRes = classifySandboxTestCard(body.cardNumber ?? '');
        if (!cardRes.validFormat && !req.headers.accept?.includes('application/json')) {
          res
            .status(400)
            .type('html')
            .send(renderHostedSandboxCheckoutHtml(details, sig, cardRes.reason));
          return;
        }
        outcome = cardRes.status;
      } else {
        outcome = 'FAILED';
      }

      const completed = completeHostedSandboxSession(db, getHub(), {
        sessionId,
        outcome,
        ipAddress: getClientIp(req),
      });

      const returnUrl = `/client?payment_return=1&orderId=${encodeURIComponent(completed.orderId)}&paymentRef=${encodeURIComponent(completed.paymentReference)}`;
      if (req.headers.accept?.includes('application/json')) {
        res.status(200).json({ ...completed, returnUrl });
        return;
      }
      res.redirect(303, returnUrl);
    })
  );

  router.post(
    '/table/orders/:orderId/cancel',
    requireTableSession,
    asyncHandler((req, res) => {
      const ctx = req.tableSession!;
      const orderId = String(req.params.orderId);
      const order = cancelOrderByCustomer(db, getHub(), {
        restaurantId: ctx.restaurantId,
        tableSessionId: ctx.sessionId,
        orderId,
        ipAddress: getClientIp(req),
      });
      res.status(200).json({ order });
    })
  );

  router.patch(
    '/table/orders/:orderId',
    requireTableSession,
    asyncHandler((req, res) => {
      const ctx = req.tableSession!;
      const orderId = String(req.params.orderId);
      const parsed = modifyOrderBodySchema.parse(req.body);
      const order = modifyOrderByCustomer(db, getHub(), {
        restaurantId: ctx.restaurantId,
        tableSessionId: ctx.sessionId,
        orderId,
        customerNotes: parsed.customerNotes,
        pickupInfo: parsed.pickupInfo,
        ipAddress: getClientIp(req),
      });
      res.status(200).json({ order });
    })
  );

  return router;
}
