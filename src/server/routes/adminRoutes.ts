import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { Router } from 'express';
import QRCode from 'qrcode';
import { z } from 'zod';
import { generateCryptographicToken, hashOpaqueToken } from '../auth.ts';
import { writeAuditLog } from '../db.ts';
import { AppError, asyncHandler, notFoundError } from '../errors.ts';
import { createAuthMiddleware } from '../middleware.ts';
import { getOrderWithItems, getOrdersWithItemsBatch, transitionOrderStatus } from '../orders.ts';
import { buildTableQrUrl, resolveRequestPublicBaseUrl } from '../qrUrl.ts';
import { getClientIp, type createRateLimiters } from '../rateLimit.ts';
import type { RealtimeHub } from '../socket.ts';
import { computeDailyDashboardMetrics } from '../../shared/dashboardMetrics.ts';
import type { CategoryTranslations, ProductTranslations } from '../../shared/i18n.ts';
import {
  ALLOWED_BODY_FONTS,
  ALLOWED_HEADING_FONTS,
} from '../../shared/restaurantSettings.ts';
import {
  applyRestaurantBusinessPreset,
  getFullRestaurantSettings,
  updateRestaurantAppearanceSettings,
  updateRestaurantHoursSettings,
  updateRestaurantOrderingSettings,
  updateRestaurantPaymentSettings,
  updateRestaurantProfileSettings,
  updateRestaurantRegionalSettings,
  updateRestaurantTaxSettings,
} from '../restaurantConfig.ts';
import {
  createCafeTransactional,
  listPlatformCafes,
  resetCafeAdminPassword,
  updatePlatformCafe,
} from '../cafes.ts';
import { createStaffUser, listStaffUsers, updateStaffUser } from '../staff.ts';

const safeImageUrlSchema = z
  .string()
  .trim()
  .max(1000)
  .refine(
    (val) =>
      val === '' ||
      val.startsWith('/uploads/') ||
      val.startsWith('/src/assets/') ||
      val.startsWith('/assets/') ||
      val.startsWith('https://') ||
      val.startsWith('http://'),
    'Image URL must be a relative upload/asset path or http(s) URL'
  )
  .transform((val) => (val === '' ? null : val))
  .nullable()
  .optional();

const localizedFieldMapSchema = z
  .object({
    en: z.string().trim().max(600).optional(),
    fr: z.string().trim().max(600).optional(),
    ar: z.string().trim().max(600).optional(),
  })
  .strict();

const categoryTranslationsSchema = z
  .object({
    name: localizedFieldMapSchema.optional(),
    description: localizedFieldMapSchema.optional(),
  })
  .strict();

const productTranslationsSchema = z
  .object({
    name: localizedFieldMapSchema.optional(),
    description: localizedFieldMapSchema.optional(),
    dietaryTags: localizedFieldMapSchema.optional(),
  })
  .strict();

function parseTranslationsJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as T) : fallback;
  } catch {
    return fallback;
  }
}

const categoryCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().max(400).default(''),
    imageUrl: safeImageUrlSchema,
    sortOrder: z.number().int().min(0).max(999).default(0),
    isActive: z.boolean().default(true),
    translations: categoryTranslationsSchema.optional(),
  })
  .strict();

const categoryUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    description: z.string().trim().max(400).optional(),
    imageUrl: safeImageUrlSchema,
    sortOrder: z.number().int().min(0).max(999).optional(),
    isActive: z.boolean().optional(),
    translations: categoryTranslationsSchema.optional(),
  })
  .strict();

const categoryReorderSchema = z
  .object({
    orderedIds: z.array(z.string().min(1)).min(1).max(200),
  })
  .strict();

const availabilityStatusSchema = z.enum([
  'AVAILABLE',
  'TEMPORARILY_UNAVAILABLE',
  'OUT_OF_STOCK',
]);

const productCreateSchema = z
  .object({
    categoryId: z.string().min(1),
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(600).default(''),
    priceCents: z.number().int().min(0).max(10_000_000),
    imageUrl: safeImageUrlSchema,
    dietaryTags: z.string().max(120).default(''),
    prepMinutes: z.number().int().min(1).max(180).default(5),
    isAvailable: z.boolean().default(true),
    availabilityStatus: availabilityStatusSchema.optional(),
    isFeatured: z.boolean().default(false),
    rewardPointsCost: z.number().int().min(10).max(100_000).nullable().optional(),
    translations: productTranslationsSchema.optional(),
  })
  .strict();

const productUpdateSchema = z
  .object({
    categoryId: z.string().min(1).optional(),
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(600).optional(),
    priceCents: z.number().int().min(0).max(10_000_000).optional(),
    imageUrl: safeImageUrlSchema,
    dietaryTags: z.string().max(120).optional(),
    prepMinutes: z.number().int().min(1).max(180).optional(),
    isAvailable: z.boolean().optional(),
    availabilityStatus: availabilityStatusSchema.optional(),
    isFeatured: z.boolean().optional(),
    rewardPointsCost: z.number().int().min(10).max(100_000).nullable().optional(),
    translations: productTranslationsSchema.optional(),
  })
  .strict();

const productImageUploadSchema = z
  .object({
    dataUrl: z.string().min(20).max(5_000_000),
    filename: z.string().max(120).optional(),
  })
  .strict();

const tableCreateSchema = z
  .object({
    label: z.string().trim().min(1).max(40),
    seats: z.number().int().min(1).max(30).default(4),
    area: z.string().trim().min(1).max(60).default('Main Room'),
    isActive: z.boolean().default(true),
  })
  .strict();

const tableUpdateSchema = z
  .object({
    label: z.string().trim().min(1).max(40).optional(),
    seats: z.number().int().min(1).max(30).optional(),
    area: z.string().trim().min(1).max(60).optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

const bulkQrSchema = z
  .object({
    tableIds: z.array(z.string().min(1)).max(100).optional(),
  })
  .strict();

const orderTransitionSchema = z
  .object({
    status: z.enum(['CONFIRMED', 'PREPARING', 'READY', 'SERVED', 'CANCELLED']),
  })
  .strict();

const releaseSessionSchema = z
  .object({
    reason: z.enum(['PAID', 'RELEASED', 'REVOKED']).default('RELEASED'),
  })
  .strict();

const menuSettingsUpdateSchema = z
  .object({
    hideOutOfStock: z.boolean(),
  })
  .strict();

const hexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Color must be a 6-digit hex code');
const hhmmSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must be HH:MM');
const dateIsoSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD');

const businessTypeSchema = z.enum([
  'coffee_shop',
  'restaurant',
  'fast_food',
  'ice_cream',
  'bakery',
  'custom',
]);

const settingsProfilePatchSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    tagline: z.string().trim().max(160).optional(),
    businessType: businessTypeSchema.optional(),
    status: z.enum(['ACTIVE', 'TEMPORARILY_CLOSED', 'INACTIVE']).optional(),
    description: z.string().trim().max(800).optional(),
    logoUrl: safeImageUrlSchema,
    coverUrl: safeImageUrlSchema,
    phone: z.string().trim().max(40).optional(),
    email: z.union([z.literal(''), z.string().trim().email().max(160)]).optional(),
    address: z.string().trim().max(240).optional(),
    website: z.string().trim().max(240).optional(),
    socialLinks: z
      .object({
        instagram: z.string().trim().max(180).optional(),
        facebook: z.string().trim().max(180).optional(),
        tiktok: z.string().trim().max(180).optional(),
      })
      .strict()
      .optional(),
    showName: z.boolean().optional(),
    showDescription: z.boolean().optional(),
    showAddress: z.boolean().optional(),
    showPhone: z.boolean().optional(),
    showSocialLinks: z.boolean().optional(),
    welcomeMessage: z.string().trim().max(240).optional(),
    announcementMessage: z.string().trim().max(240).optional(),
  })
  .strict();

const settingsRegionalPatchSchema = z
  .object({
    timezone: z.string().trim().min(1).max(80).optional(),
    defaultLanguage: z.enum(['en', 'fr', 'ar']).optional(),
    enabledLanguages: z.array(z.enum(['en', 'fr', 'ar'])).min(1).max(3).optional(),
    currency: z.enum(['TND', 'EUR', 'USD']).optional(),
    currencyDecimals: z.union([z.literal(2), z.literal(3)]).optional(),
  })
  .strict();

const settingsAppearancePatchSchema = z
  .object({
    themeMode: z.enum(['light', 'dark', 'auto']).optional(),
    primaryColor: hexColorSchema.optional(),
    secondaryColor: hexColorSchema.optional(),
    accentColor: hexColorSchema.optional(),
    backgroundColor: hexColorSchema.optional(),
    textColor: hexColorSchema.optional(),
    headingFont: z.enum(ALLOWED_HEADING_FONTS).optional(),
    bodyFont: z.enum(ALLOWED_BODY_FONTS).optional(),
    cardStyle: z.enum(['elevated', 'bordered', 'minimal']).optional(),
    layoutMode: z.enum(['grid', 'list']).optional(),
    imageStyle: z.enum(['rounded', 'square', 'compact']).optional(),
    categoryNavStyle: z.enum(['tabs', 'sidebar', 'dropdown']).optional(),
    headerLayout: z.enum(['standard', 'centered', 'compact']).optional(),
    logoPosition: z.enum(['left', 'center', 'hidden']).optional(),
    density: z.enum(['comfortable', 'compact']).optional(),
    showProductDescriptions: z.boolean().optional(),
    showPrepTime: z.boolean().optional(),
    showDietaryTags: z.boolean().optional(),
    showProductImages: z.boolean().optional(),
  })
  .strict();

const customerInfoModeRequirementSchema = z
  .object({
    requireName: z.boolean(),
    requirePhone: z.boolean(),
    requirePickupTime: z.boolean(),
  })
  .strict();

const settingsOrderingPatchSchema = z
  .object({
    enabledModes: z.array(z.enum(['DINE_IN', 'TAKEAWAY', 'PICKUP'])).min(1).max(3).optional(),
    allowCustomerNotes: z.boolean().optional(),
    allowMultipleOrders: z.boolean().optional(),
    autoConfirmOrders: z.boolean().optional(),
    minOrderCents: z.number().int().min(0).max(10_000_000).optional(),
    defaultPrepMinutes: z.number().int().min(1).max(180).optional(),
    allowCustomerCancel: z.boolean().optional(),
    allowCustomerModify: z.boolean().optional(),
    customerInfoConfig: z
      .object({
        DINE_IN: customerInfoModeRequirementSchema.optional(),
        TAKEAWAY: customerInfoModeRequirementSchema.optional(),
        PICKUP: customerInfoModeRequirementSchema.optional(),
      })
      .strict()
      .optional(),
    visibleStatuses: z
      .array(z.enum(['PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'SERVED', 'CANCELLED']))
      .min(1)
      .max(6)
      .optional(),
    closedOrderingPolicy: z.enum(['BLOCK_ORDERS', 'BROWSE_ONLY']).optional(),
    hideOutOfStock: z.boolean().optional(),
    loyaltyEnabled: z.boolean().optional(),
  })
  .strict();

const settingsHoursPatchSchema = z
  .object({
    businessHours: z
      .array(
        z
          .object({
            dayOfWeek: z.number().int().min(0).max(6),
            isOpen: z.boolean(),
            openTime: hhmmSchema,
            closeTime: hhmmSchema,
            breakStart: hhmmSchema.nullable(),
            breakEnd: hhmmSchema.nullable(),
            isOvernight: z.boolean(),
          })
          .strict()
      )
      .length(7)
      .optional(),
    holidays: z
      .array(
        z
          .object({
            id: z.string().max(80).optional(),
            dateIso: dateIsoSchema,
            endDateIso: dateIsoSchema.nullable().optional(),
            label: z.string().trim().min(1).max(120),
            isClosed: z.boolean(),
            openTime: hhmmSchema.nullable().optional(),
            closeTime: hhmmSchema.nullable().optional(),
          })
          .strict()
      )
      .max(60)
      .optional(),
  })
  .strict();

const settingsApplyPresetSchema = z
  .object({
    businessType: businessTypeSchema,
    applyCategories: z.boolean().default(true),
    applyDefaultPrepMinutes: z.boolean().default(true),
  })
  .strict();

const settingsPaymentPatchSchema = z
  .object({
    gateway: z.enum(['KONNECT', 'STRIPE']).optional(),
    mode: z.enum(['TEST', 'LIVE']).optional(),
    publishableKey: z.string().trim().max(240).optional(),
    secretKey: z.string().trim().max(240).optional(),
  })
  .strict();

const settingsTaxPatchSchema = z
  .object({
    vatRatePercent: z.coerce.number().min(0).max(100).optional(),
    serviceFeeRatePercent: z.coerce.number().min(0).max(100).optional(),
    phone: z.string().trim().max(50).optional(),
    taxNumber: z.string().trim().max(100).optional(),
  })
  .strict();

const cafeCreateSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    address: z.string().trim().max(240).default(''),
    phone: z.string().trim().max(40).default(''),
    currency: z.enum(['TND', 'EUR', 'USD']).default('TND'),
    defaultLanguage: z.enum(['en', 'fr', 'ar']).default('en'),
    starterMenu: z.enum(['empty', 'starter']).default('empty'),
    adminEmail: z.union([z.literal(''), z.string().trim().email().max(160)]).optional(),
    adminName: z.string().trim().max(80).optional(),
    adminPassword: z.union([z.literal(''), z.string().min(10).max(200)]).optional(),
  })
  .strict();

const cafeUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    address: z.string().trim().max(240).optional(),
    phone: z.string().trim().max(40).optional(),
    currency: z.enum(['TND', 'EUR', 'USD']).optional(),
    defaultLanguage: z.enum(['en', 'fr', 'ar']).optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

const staffCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    email: z.string().trim().email().max(200),
    password: z.string().min(8).max(200),
    role: z.enum(['ADMIN', 'KITCHEN', 'WAITER']),
    restaurantId: z.string().trim().min(1).max(80).optional(),
  })
  .strict();

const staffUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    email: z.string().trim().email().max(200).optional(),
    role: z.enum(['ADMIN', 'KITCHEN', 'WAITER']).optional(),
    restaurantId: z.string().trim().min(1).max(80).optional(),
    isActive: z.boolean().optional(),
    newPassword: z.union([z.literal(''), z.string().min(8).max(200)]).optional(),
  })
  .strict();

export function createAdminRouter(
  db: Database.Database,
  jwtSecret: string,
  limiters: ReturnType<typeof createRateLimiters>,
  getHub: () => RealtimeHub | null,
  uploadsDir: string = path.join(os.tmpdir(), 'smartmenu-uploads')
): Router {
  const router = Router();
  const { requireStaffAuth, requirePasswordChanged, requireRestaurantScope, requireRole } =
    createAuthMiddleware(db, jwtSecret);

  // Platform Owner (SUPER_ADMIN) Multi-Tenant Café Onboarding & Management
  router.get(
    '/cafes',
    requireStaffAuth,
    requirePasswordChanged,
    requireRole('SUPER_ADMIN'),
    asyncHandler((_req, res) => {
      res.status(200).json({ cafes: listPlatformCafes(db) });
    })
  );

  router.post(
    '/cafes',
    requireStaffAuth,
    requirePasswordChanged,
    requireRole('SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const parsed = cafeCreateSchema.parse(req.body);
      const result = createCafeTransactional(db, {
        name: parsed.name,
        address: parsed.address,
        phone: parsed.phone,
        currency: parsed.currency,
        defaultLanguage: parsed.defaultLanguage,
        starterMenu: parsed.starterMenu,
        adminEmail: parsed.adminEmail || undefined,
        adminName: parsed.adminName || undefined,
        adminPassword: parsed.adminPassword || undefined,
        actorUserId: req.staff!.userId,
        ipAddress: getClientIp(req),
      });
      res.status(201).json(result);
    })
  );

  router.patch(
    '/cafes/:cafeId',
    requireStaffAuth,
    requirePasswordChanged,
    requireRole('SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const cafeId = String(req.params.cafeId);
      const parsed = cafeUpdateSchema.parse(req.body);
      const cafe = updatePlatformCafe(db, cafeId, {
        ...parsed,
        actorUserId: req.staff!.userId,
        ipAddress: getClientIp(req),
      });
      getHub()?.emitSettingsUpdated(cafeId);
      res.status(200).json({ cafe });
    })
  );

  router.post(
    '/cafes/:cafeId/reset-admin-password',
    requireStaffAuth,
    requirePasswordChanged,
    requireRole('SUPER_ADMIN'),
    limiters.qrRotate.middleware((req) => getClientIp(req)),
    asyncHandler((req, res) => {
      const cafeId = String(req.params.cafeId);
      const result = resetCafeAdminPassword(db, cafeId, {
        userId: req.staff!.userId,
        ipAddress: getClientIp(req),
      });
      for (const userId of result.resetUserIds) {
        getHub()?.disconnectStaffUser(userId);
      }
      res.status(200).json({
        cafe: result.cafe,
        adminEmail: result.adminEmail,
        adminName: result.adminName,
        temporaryPassword: result.temporaryPassword,
      });
    })
  );

  // Staff / Users Management (Visible & accessible ONLY to ADMIN and Platform Owner SUPER_ADMIN)
  router.get(
    '/staff',
    requireStaffAuth,
    requirePasswordChanged,
    requireRole('ADMIN', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const filterRestaurantId =
        typeof req.query.restaurantId === 'string' ? req.query.restaurantId.trim() : undefined;
      const staff = listStaffUsers(
        db,
        { role: req.staff!.role, restaurantId: req.staff!.restaurantId },
        filterRestaurantId
      );
      res.status(200).json({ staff });
    })
  );

  router.post(
    '/staff',
    requireStaffAuth,
    requirePasswordChanged,
    requireRole('ADMIN', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const parsed = staffCreateSchema.parse(req.body);
      const created = createStaffUser(
        db,
        {
          userId: req.staff!.userId,
          role: req.staff!.role,
          restaurantId: req.staff!.restaurantId,
        },
        {
          name: parsed.name,
          email: parsed.email,
          password: parsed.password,
          role: parsed.role,
          restaurantId: parsed.restaurantId,
          ipAddress: getClientIp(req),
        }
      );
      res.status(201).json({ staff: created });
    })
  );

  router.patch(
    '/staff/:userId',
    requireStaffAuth,
    requirePasswordChanged,
    requireRole('ADMIN', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const targetUserId = String(req.params.userId);
      const parsed = staffUpdateSchema.parse(req.body);
      const { staff, shouldDisconnectSession } = updateStaffUser(
        db,
        {
          userId: req.staff!.userId,
          role: req.staff!.role,
          restaurantId: req.staff!.restaurantId,
        },
        targetUserId,
        {
          name: parsed.name,
          email: parsed.email,
          role: parsed.role,
          restaurantId: parsed.restaurantId,
          isActive: parsed.isActive,
          newPassword: parsed.newPassword || undefined,
          ipAddress: getClientIp(req),
        }
      );
      if (shouldDisconnectSession) {
        getHub()?.disconnectStaffUser(targetUserId);
      }
      res.status(200).json({ staff });
    })
  );

  // Every tenant staff/admin/kitchen/waiter route enforces authentication + password-changed + restaurant tenant scope
  router.use(requireStaffAuth, requirePasswordChanged, requireRestaurantScope);

  // --- Categories ---
  router.get(
    '/categories',
    requireRole('ADMIN', 'MANAGER', 'KITCHEN', 'WAITER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const rows = db
        .prepare(
          `SELECT id, name, description, image_url, sort_order, is_active, translations_json, created_at
           FROM categories WHERE restaurant_id = ?
           ORDER BY sort_order ASC, name ASC`
        )
        .all(tenantId) as Array<{
        id: string;
        name: string;
        description: string;
        image_url: string | null;
        sort_order: number;
        is_active: number;
        translations_json: string;
        created_at: string;
      }>;

      res.status(200).json({
        categories: rows.map((r) => ({
          id: r.id,
          name: r.name,
          description: r.description ?? '',
          imageUrl: r.image_url ?? null,
          sortOrder: r.sort_order,
          isActive: r.is_active === 1,
          translations: parseTranslationsJson<CategoryTranslations>(r.translations_json, {}),
          createdAt: r.created_at,
        })),
      });
    })
  );

  router.post(
    '/categories',
    requireRole('ADMIN', 'MANAGER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const parsed = categoryCreateSchema.parse(req.body);
      const id = `cat_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const translationsObj: CategoryTranslations = parsed.translations ?? {};

      try {
        db.prepare(
          `INSERT INTO categories (id, restaurant_id, name, description, image_url, sort_order, is_active, translations_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          id,
          tenantId,
          parsed.name,
          parsed.description,
          parsed.imageUrl ?? null,
          parsed.sortOrder,
          parsed.isActive ? 1 : 0,
          JSON.stringify(translationsObj),
          nowIso
        );
      } catch (err: unknown) {
        if ((err as { code?: string })?.code === 'SQLITE_CONSTRAINT_UNIQUE') {
          throw new AppError(409, 'DUPLICATE_CATEGORY', 'Category name already exists');
        }
        throw err;
      }

      writeAuditLog(db, {
        restaurantId: tenantId,
        actorType: 'STAFF',
        actorId: req.staff!.userId,
        action: 'CATEGORY_CREATED',
        resourceType: 'CATEGORY',
        resourceId: id,
        ipAddress: getClientIp(req),
        metadata: { name: parsed.name },
      });

      getHub()?.emitMenuUpdated(tenantId);
      res.status(201).json({
        category: {
          id,
          name: parsed.name,
          description: parsed.description,
          imageUrl: parsed.imageUrl ?? null,
          sortOrder: parsed.sortOrder,
          isActive: parsed.isActive,
          translations: translationsObj,
          createdAt: nowIso,
        },
      });
    })
  );

  router.patch(
    '/categories/reorder',
    requireRole('ADMIN', 'MANAGER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const parsed = categoryReorderSchema.parse(req.body);

      const categories = db.transaction(() => {
        const existing = db
          .prepare(`SELECT id FROM categories WHERE restaurant_id = ?`)
          .all(tenantId) as Array<{ id: string }>;
        const existingSet = new Set(existing.map((c) => c.id));
        for (const catId of parsed.orderedIds) {
          if (!existingSet.has(catId)) {
            throw notFoundError();
          }
        }
        const updateSort = db.prepare(
          `UPDATE categories SET sort_order = ? WHERE id = ? AND restaurant_id = ?`
        );
        parsed.orderedIds.forEach((catId, index) => {
          updateSort.run(index + 1, catId, tenantId);
        });

        writeAuditLog(db, {
          restaurantId: tenantId,
          actorType: 'STAFF',
          actorId: req.staff!.userId,
          action: 'CATEGORIES_REORDERED',
          resourceType: 'CATEGORY',
          ipAddress: getClientIp(req),
          metadata: { count: parsed.orderedIds.length },
        });

        return db
          .prepare(
            `SELECT id, name, description, image_url, sort_order, is_active, translations_json, created_at
             FROM categories WHERE restaurant_id = ?
             ORDER BY sort_order ASC, name ASC`
          )
          .all(tenantId) as Array<{
          id: string;
          name: string;
          description: string;
          image_url: string | null;
          sort_order: number;
          is_active: number;
          translations_json: string;
          created_at: string;
        }>;
      }).immediate();

      getHub()?.emitMenuUpdated(tenantId);
      res.status(200).json({
        categories: categories.map((r) => ({
          id: r.id,
          name: r.name,
          description: r.description ?? '',
          imageUrl: r.image_url ?? null,
          sortOrder: r.sort_order,
          isActive: r.is_active === 1,
          translations: parseTranslationsJson<CategoryTranslations>(r.translations_json, {}),
          createdAt: r.created_at,
        })),
      });
    })
  );

  router.patch(
    '/categories/:id',
    requireRole('ADMIN', 'MANAGER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const id = String(req.params.id);
      const parsed = categoryUpdateSchema.parse(req.body);

      const updated = db.transaction(() => {
        const current = db
          .prepare(
            `SELECT id, name, description, image_url, sort_order, is_active, translations_json
             FROM categories WHERE id = ? AND restaurant_id = ?`
          )
          .get(id, tenantId) as
          | {
              id: string;
              name: string;
              description: string;
              image_url: string | null;
              sort_order: number;
              is_active: number;
              translations_json: string;
            }
          | undefined;
        if (!current) throw notFoundError();

        const nextName = parsed.name ?? current.name;
        const nextDescription = parsed.description ?? current.description;
        const nextImage = parsed.imageUrl !== undefined ? parsed.imageUrl : current.image_url;
        const nextSort = parsed.sortOrder ?? current.sort_order;
        const nextActive =
          parsed.isActive !== undefined ? (parsed.isActive ? 1 : 0) : current.is_active;
        const currentTranslations = parseTranslationsJson<CategoryTranslations>(
          current.translations_json,
          {}
        );
        const nextTranslations = parsed.translations
          ? {
              ...currentTranslations,
              ...parsed.translations,
            }
          : currentTranslations;

        try {
          const resUpdate = db
            .prepare(
              `UPDATE categories
               SET name = ?, description = ?, image_url = ?, sort_order = ?, is_active = ?, translations_json = ?
               WHERE id = ? AND restaurant_id = ?`
            )
            .run(
              nextName,
              nextDescription,
              nextImage,
              nextSort,
              nextActive,
              JSON.stringify(nextTranslations),
              id,
              tenantId
            );
          if (resUpdate.changes !== 1) throw notFoundError();
        } catch (err: unknown) {
          if ((err as { code?: string })?.code === 'SQLITE_CONSTRAINT_UNIQUE') {
            throw new AppError(409, 'DUPLICATE_CATEGORY', 'Category name already exists');
          }
          throw err;
        }

        return db
          .prepare(
            `SELECT id, name, description, image_url, sort_order, is_active, translations_json, created_at
             FROM categories WHERE id = ? AND restaurant_id = ?`
          )
          .get(id, tenantId) as {
          id: string;
          name: string;
          description: string;
          image_url: string | null;
          sort_order: number;
          is_active: number;
          translations_json: string;
          created_at: string;
        };
      }).immediate();

      getHub()?.emitMenuUpdated(tenantId);
      res.status(200).json({
        category: {
          id: updated.id,
          name: updated.name,
          description: updated.description ?? '',
          imageUrl: updated.image_url ?? null,
          sortOrder: updated.sort_order,
          isActive: updated.is_active === 1,
          translations: parseTranslationsJson<CategoryTranslations>(updated.translations_json, {}),
          createdAt: updated.created_at,
        },
      });
    })
  );

  router.delete(
    '/categories/:id',
    requireRole('ADMIN', 'MANAGER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const id = String(req.params.id);
      try {
        const result = db
          .prepare(`DELETE FROM categories WHERE id = ? AND restaurant_id = ?`)
          .run(id, tenantId);
        if (result.changes !== 1) throw notFoundError();
      } catch (err: unknown) {
        if ((err as { code?: string })?.code === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
          throw new AppError(
            409,
            'CATEGORY_IN_USE',
            'Cannot delete a category that still contains products'
          );
        }
        throw err;
      }

      getHub()?.emitMenuUpdated(tenantId);
      res.status(200).json({ deleted: true });
    })
  );

  // --- Products ---
  router.get(
    '/products',
    requireRole('ADMIN', 'MANAGER', 'KITCHEN', 'WAITER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const search = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      const categoryId =
        typeof req.query.categoryId === 'string' ? req.query.categoryId.trim() : '';

      let sql = `SELECT p.id, p.category_id, c.name AS category_name, p.name, p.description,
                        p.price_cents, p.image_url, p.dietary_tags, p.prep_minutes, p.is_available,
                        p.availability_status, p.is_featured, p.reward_points_cost, p.translations_json, p.created_at
                 FROM products p
                 JOIN categories c ON c.id = p.category_id AND c.restaurant_id = p.restaurant_id
                 WHERE p.restaurant_id = ?`;
      const args: unknown[] = [tenantId];

      if (categoryId) {
        sql += ` AND p.category_id = ?`;
        args.push(categoryId);
      }
      if (search) {
        sql += ` AND (LOWER(p.name) LIKE ? OR LOWER(p.description) LIKE ?)`;
        args.push(`%${search}%`, `%${search}%`);
      }
      sql += ` ORDER BY c.sort_order ASC, p.name ASC`;

      const rows = db.prepare(sql).all(...args) as Array<{
        id: string;
        category_id: string;
        category_name: string;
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
        created_at: string;
      }>;

      const settingsRow = db
        .prepare(`SELECT hide_out_of_stock FROM restaurants WHERE id = ?`)
        .get(tenantId) as { hide_out_of_stock: number } | undefined;

      res.status(200).json({
        menuSettings: {
          hideOutOfStock: settingsRow?.hide_out_of_stock === 1,
        },
        products: rows.map((p) => ({
          id: p.id,
          categoryId: p.category_id,
          categoryName: p.category_name,
          name: p.name,
          description: p.description,
          priceCents: p.price_cents,
          imageUrl: p.image_url,
          dietaryTags: p.dietary_tags,
          prepMinutes: p.prep_minutes,
          isAvailable: p.is_available === 1,
          availabilityStatus:
            (p.availability_status as 'AVAILABLE' | 'TEMPORARILY_UNAVAILABLE' | 'OUT_OF_STOCK') ??
            (p.is_available === 1 ? 'AVAILABLE' : 'OUT_OF_STOCK'),
          isFeatured: p.is_featured === 1,
          rewardPointsCost: p.reward_points_cost ?? null,
          translations: parseTranslationsJson<ProductTranslations>(p.translations_json, {}),
          createdAt: p.created_at,
        })),
      });
    })
  );

  router.get(
    '/menu-settings',
    requireRole('ADMIN', 'MANAGER', 'KITCHEN', 'WAITER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const row = db
        .prepare(`SELECT hide_out_of_stock FROM restaurants WHERE id = ?`)
        .get(tenantId) as { hide_out_of_stock: number } | undefined;
      if (!row) throw notFoundError();
      res.status(200).json({
        menuSettings: { hideOutOfStock: row.hide_out_of_stock === 1 },
      });
    })
  );

  router.patch(
    '/menu-settings',
    requireRole('ADMIN', 'MANAGER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const parsed = menuSettingsUpdateSchema.parse(req.body);

      const result = db
        .prepare(`UPDATE restaurants SET hide_out_of_stock = ? WHERE id = ?`)
        .run(parsed.hideOutOfStock ? 1 : 0, tenantId);
      if (result.changes !== 1) throw notFoundError();

      writeAuditLog(db, {
        restaurantId: tenantId,
        actorType: 'STAFF',
        actorId: req.staff!.userId,
        action: 'MENU_SETTINGS_UPDATED',
        resourceType: 'RESTAURANT',
        resourceId: tenantId,
        ipAddress: getClientIp(req),
        metadata: { hideOutOfStock: parsed.hideOutOfStock },
      });

      getHub()?.emitMenuUpdated(tenantId);
      getHub()?.emitSettingsUpdated(tenantId);
      res.status(200).json({
        menuSettings: { hideOutOfStock: parsed.hideOutOfStock },
      });
    })
  );

  router.get(
    '/products/:id',
    requireRole('ADMIN', 'MANAGER', 'KITCHEN', 'WAITER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const id = String(req.params.id);
      const p = db
        .prepare(
          `SELECT id, category_id, name, description, price_cents, image_url, dietary_tags, prep_minutes,
                  is_available, availability_status, is_featured, reward_points_cost, translations_json, created_at
           FROM products WHERE id = ? AND restaurant_id = ?`
        )
        .get(id, tenantId) as
        | {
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
            created_at: string;
          }
        | undefined;
      if (!p) throw notFoundError();

      res.status(200).json({
        product: {
          id: p.id,
          categoryId: p.category_id,
          name: p.name,
          description: p.description,
          priceCents: p.price_cents,
          imageUrl: p.image_url,
          dietaryTags: p.dietary_tags,
          prepMinutes: p.prep_minutes,
          isAvailable: p.is_available === 1,
          availabilityStatus:
            (p.availability_status as 'AVAILABLE' | 'TEMPORARILY_UNAVAILABLE' | 'OUT_OF_STOCK') ??
            (p.is_available === 1 ? 'AVAILABLE' : 'OUT_OF_STOCK'),
          isFeatured: p.is_featured === 1,
          rewardPointsCost: p.reward_points_cost ?? null,
          translations: parseTranslationsJson<ProductTranslations>(p.translations_json, {}),
          createdAt: p.created_at,
        },
      });
    })
  );

  const handleImageUpload = (
    tenantId: string,
    staffUserId: string,
    ipAddress: string,
    body: unknown,
    prefix: 'prod' | 'asset'
  ) => {
    const parsed = productImageUploadSchema.parse(body);
    const match = /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i.exec(
      parsed.dataUrl.trim()
    );
    if (!match) {
      throw new AppError(
        400,
        'INVALID_IMAGE_FORMAT',
        'Upload must be a base64 PNG, JPEG, WEBP, or GIF image'
      );
    }
    const subtype = match[1].toLowerCase();
    const ext = subtype === 'jpeg' ? 'jpg' : subtype;
    const base64Clean = match[2].replace(/\s+/g, '');
    const buffer = Buffer.from(base64Clean, 'base64');
    if (buffer.length === 0 || buffer.length > 3 * 1024 * 1024) {
      throw new AppError(
        400,
        'IMAGE_TOO_LARGE',
        'Image must be non-empty and under 3 MB'
      );
    }

    const safeTenant = tenantId.replace(/[^a-zA-Z0-9_-]/g, '');
    const tenantDir = path.join(uploadsDir, safeTenant);
    fs.mkdirSync(tenantDir, { recursive: true });
    const fileName = `${prefix}_${crypto.randomUUID()}.${ext}`;
    fs.writeFileSync(path.join(tenantDir, fileName), buffer);

    const imageUrl = `/uploads/${safeTenant}/${fileName}`;
    writeAuditLog(db, {
      restaurantId: tenantId,
      actorType: 'STAFF',
      actorId: staffUserId,
      action: prefix === 'prod' ? 'PRODUCT_IMAGE_UPLOADED' : 'MEDIA_ASSET_UPLOADED',
      resourceType: 'PRODUCT_IMAGE',
      ipAddress,
      metadata: { imageUrl, bytes: buffer.length },
    });

    return { imageUrl };
  };

  router.post(
    '/products/upload-image',
    requireRole('ADMIN', 'MANAGER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const result = handleImageUpload(
        req.staff!.restaurantId!,
        req.staff!.userId,
        getClientIp(req),
        req.body,
        'prod'
      );
      res.status(201).json(result);
    })
  );

  router.post(
    '/media/upload',
    requireRole('ADMIN', 'MANAGER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const result = handleImageUpload(
        req.staff!.restaurantId!,
        req.staff!.userId,
        getClientIp(req),
        req.body,
        'asset'
      );
      res.status(201).json(result);
    })
  );

  router.post(
    '/products',
    requireRole('ADMIN', 'MANAGER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const parsed = productCreateSchema.parse(req.body);

      const category = db
        .prepare(`SELECT id FROM categories WHERE id = ? AND restaurant_id = ?`)
        .get(parsed.categoryId, tenantId);
      if (!category) throw notFoundError();

      const resolvedStatus =
        parsed.availabilityStatus ??
        (parsed.isAvailable === false ? 'OUT_OF_STOCK' : 'AVAILABLE');
      const resolvedAvailable = resolvedStatus === 'AVAILABLE';

      const id = `prod_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const translationsObj: ProductTranslations = parsed.translations ?? {};

      db.prepare(
        `INSERT INTO products (
          id, restaurant_id, category_id, name, description, price_cents, image_url, dietary_tags,
          prep_minutes, is_available, availability_status, is_featured, reward_points_cost, translations_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        tenantId,
        parsed.categoryId,
        parsed.name,
        parsed.description,
        parsed.priceCents,
        parsed.imageUrl ?? null,
        parsed.dietaryTags,
        parsed.prepMinutes,
        resolvedAvailable ? 1 : 0,
        resolvedStatus,
        parsed.isFeatured ? 1 : 0,
        parsed.rewardPointsCost ?? null,
        JSON.stringify(translationsObj),
        nowIso
      );

      writeAuditLog(db, {
        restaurantId: tenantId,
        actorType: 'STAFF',
        actorId: req.staff!.userId,
        action: 'PRODUCT_CREATED',
        resourceType: 'PRODUCT',
        resourceId: id,
        ipAddress: getClientIp(req),
        metadata: { name: parsed.name, priceCents: parsed.priceCents },
      });

      getHub()?.emitMenuUpdated(tenantId);
      res.status(201).json({
        product: {
          id,
          categoryId: parsed.categoryId,
          name: parsed.name,
          description: parsed.description,
          priceCents: parsed.priceCents,
          imageUrl: parsed.imageUrl ?? null,
          dietaryTags: parsed.dietaryTags,
          prepMinutes: parsed.prepMinutes,
          isAvailable: resolvedAvailable,
          availabilityStatus: resolvedStatus,
          isFeatured: parsed.isFeatured,
          rewardPointsCost: parsed.rewardPointsCost ?? null,
          translations: translationsObj,
          createdAt: nowIso,
        },
      });
    })
  );

  router.patch(
    '/products/:id',
    requireRole('ADMIN', 'MANAGER', 'KITCHEN', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const id = String(req.params.id);
      const parsed = productUpdateSchema.parse(req.body);

      if (req.staff!.role === 'KITCHEN') {
        const keys = Object.keys(parsed);
        if (keys.some((k) => k !== 'isAvailable' && k !== 'availabilityStatus')) {
          throw new AppError(
            403,
            'FORBIDDEN',
            'Kitchen staff may only toggle product availability'
          );
        }
      }

      const updated = db.transaction(() => {
        const current = db
          .prepare(
            `SELECT id, category_id, name, description, price_cents, image_url, dietary_tags, prep_minutes,
                    is_available, availability_status, is_featured, reward_points_cost, translations_json
             FROM products WHERE id = ? AND restaurant_id = ?`
          )
          .get(id, tenantId) as
          | {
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
            }
          | undefined;
        if (!current) throw notFoundError();

        const nextCategoryId = parsed.categoryId ?? current.category_id;
        if (parsed.categoryId) {
          const cat = db
            .prepare(`SELECT id FROM categories WHERE id = ? AND restaurant_id = ?`)
            .get(parsed.categoryId, tenantId);
          if (!cat) throw notFoundError();
        }

        let nextAvailable = current.is_available;
        let nextStatus = current.availability_status || (current.is_available === 1 ? 'AVAILABLE' : 'OUT_OF_STOCK');
        if (parsed.availabilityStatus !== undefined) {
          nextStatus = parsed.availabilityStatus;
          nextAvailable = nextStatus === 'AVAILABLE' ? 1 : 0;
        } else if (parsed.isAvailable !== undefined) {
          nextAvailable = parsed.isAvailable ? 1 : 0;
          nextStatus = parsed.isAvailable ? 'AVAILABLE' : 'OUT_OF_STOCK';
        }

        const currentTranslations = parseTranslationsJson<ProductTranslations>(
          current.translations_json,
          {}
        );
        const nextTranslations = parsed.translations
          ? {
              ...currentTranslations,
              ...parsed.translations,
            }
          : currentTranslations;

        const resUpdate = db
          .prepare(
            `UPDATE products
             SET category_id = ?, name = ?, description = ?, price_cents = ?, image_url = ?, dietary_tags = ?,
                 prep_minutes = ?, is_available = ?, availability_status = ?, is_featured = ?, reward_points_cost = ?,
                 translations_json = ?
             WHERE id = ? AND restaurant_id = ?`
          )
          .run(
            nextCategoryId,
            parsed.name ?? current.name,
            parsed.description ?? current.description,
            parsed.priceCents ?? current.price_cents,
            parsed.imageUrl !== undefined ? parsed.imageUrl : current.image_url,
            parsed.dietaryTags ?? current.dietary_tags,
            parsed.prepMinutes ?? current.prep_minutes,
            nextAvailable,
            nextStatus,
            parsed.isFeatured !== undefined ? (parsed.isFeatured ? 1 : 0) : current.is_featured,
            parsed.rewardPointsCost !== undefined
              ? parsed.rewardPointsCost
              : current.reward_points_cost,
            JSON.stringify(nextTranslations),
            id,
            tenantId
          );

        if (resUpdate.changes !== 1) throw notFoundError();

        writeAuditLog(db, {
          restaurantId: tenantId,
          actorType: 'STAFF',
          actorId: req.staff!.userId,
          action: 'PRODUCT_UPDATED',
          resourceType: 'PRODUCT',
          resourceId: id,
          ipAddress: getClientIp(req),
          metadata: {
            prevPriceCents: current.price_cents,
            nextPriceCents: parsed.priceCents ?? current.price_cents,
            isAvailable: nextAvailable === 1,
            availabilityStatus: nextStatus,
          },
        });

        return db
          .prepare(
            `SELECT id, category_id, name, description, price_cents, image_url, dietary_tags, prep_minutes,
                    is_available, availability_status, is_featured, reward_points_cost, translations_json, created_at
             FROM products WHERE id = ? AND restaurant_id = ?`
          )
          .get(id, tenantId) as {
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
          created_at: string;
        };
      }).immediate();

      getHub()?.emitMenuUpdated(tenantId);
      res.status(200).json({
        product: {
          id: updated.id,
          categoryId: updated.category_id,
          name: updated.name,
          description: updated.description,
          priceCents: updated.price_cents,
          imageUrl: updated.image_url,
          dietaryTags: updated.dietary_tags,
          prepMinutes: updated.prep_minutes,
          isAvailable: updated.is_available === 1,
          availabilityStatus: updated.availability_status,
          isFeatured: updated.is_featured === 1,
          rewardPointsCost: updated.reward_points_cost ?? null,
          translations: parseTranslationsJson<ProductTranslations>(updated.translations_json, {}),
          createdAt: updated.created_at,
        },
      });
    })
  );

  router.delete(
    '/products/:id',
    requireRole('ADMIN', 'MANAGER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const id = String(req.params.id);
      try {
        const resDel = db
          .prepare(`DELETE FROM products WHERE id = ? AND restaurant_id = ?`)
          .run(id, tenantId);
        if (resDel.changes !== 1) throw notFoundError();
      } catch (err: unknown) {
        if ((err as { code?: string })?.code === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
          throw new AppError(
            409,
            'PRODUCT_HAS_ORDERS',
            'Cannot delete a dish referenced by historical orders; mark it unavailable instead'
          );
        }
        throw err;
      }

      writeAuditLog(db, {
        restaurantId: tenantId,
        actorType: 'STAFF',
        actorId: req.staff!.userId,
        action: 'PRODUCT_DELETED',
        resourceType: 'PRODUCT',
        resourceId: id,
        ipAddress: getClientIp(req),
      });

      getHub()?.emitMenuUpdated(tenantId);
      res.status(200).json({ deleted: true });
    })
  );

  // --- Tables & QR Codes ---
  router.get(
    '/tables',
    requireRole('ADMIN', 'MANAGER', 'WAITER', 'KITCHEN', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const rows = db
        .prepare(
          `SELECT t.id, t.label, t.seats, t.area, t.is_active, t.qr_token_version, t.qr_rotated_at, t.created_at,
                  (SELECT id FROM table_sessions ts
                   WHERE ts.table_id = t.id AND ts.restaurant_id = t.restaurant_id AND ts.ended_at IS NULL AND ts.expires_at > ?
                   ORDER BY ts.started_at DESC LIMIT 1) AS active_session_id
           FROM tables t
           WHERE t.restaurant_id = ?
           ORDER BY t.area ASC, t.label ASC`
        )
        .all(new Date().toISOString(), tenantId) as Array<{
        id: string;
        label: string;
        seats: number;
        area: string;
        is_active: number;
        qr_token_version: number;
        qr_rotated_at: string | null;
        created_at: string;
        active_session_id: string | null;
      }>;

      res.status(200).json({
        tables: rows.map((t) => ({
          id: t.id,
          label: t.label,
          seats: t.seats,
          area: t.area || 'Main Room',
          isActive: t.is_active === 1,
          qrTokenVersion: t.qr_token_version,
          qrRotatedAt: t.qr_rotated_at,
          createdAt: t.created_at,
          activeSessionId: t.active_session_id,
        })),
      });
    })
  );

  router.post(
    '/tables',
    requireRole('ADMIN', 'MANAGER', 'SUPER_ADMIN'),
    asyncHandler(async (req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const parsed = tableCreateSchema.parse(req.body);
      const normalizedLabel = parsed.label.replace(/^table\s+/i, 'Table ');
      const id = `tbl_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const rawQrToken = generateCryptographicToken(24);
      const qrTokenHash = hashOpaqueToken(rawQrToken);

      try {
        db.prepare(
          `INSERT INTO tables (
            id, restaurant_id, label, seats, area, is_active, is_demo_showcase, qr_token_hash, qr_token_version, qr_rotated_at, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, 1, ?, ?)`
        ).run(
          id,
          tenantId,
          normalizedLabel,
          parsed.seats,
          parsed.area,
          parsed.isActive ? 1 : 0,
          qrTokenHash,
          nowIso,
          nowIso
        );
      } catch (err: unknown) {
        if ((err as { code?: string })?.code === 'SQLITE_CONSTRAINT_UNIQUE') {
          throw new AppError(409, 'DUPLICATE_TABLE', 'Table label already exists');
        }
        throw err;
      }

      const publicBaseUrl = resolveRequestPublicBaseUrl(req);
      const qrUrl = buildTableQrUrl(publicBaseUrl, rawQrToken);
      const qrSvg = await QRCode.toString(qrUrl, { type: 'svg', margin: 2, width: 240 });

      writeAuditLog(db, {
        restaurantId: tenantId,
        actorType: 'STAFF',
        actorId: req.staff!.userId,
        action: 'TABLE_CREATED',
        resourceType: 'TABLE',
        resourceId: id,
        ipAddress: getClientIp(req),
        metadata: { label: parsed.label, area: parsed.area },
      });

      res.status(201).json({
        table: {
          id,
          label: parsed.label,
          seats: parsed.seats,
          area: parsed.area,
          isActive: parsed.isActive,
          qrTokenVersion: 1,
          qrRotatedAt: nowIso,
          createdAt: nowIso,
        },
        qrProvision: {
          qrToken: rawQrToken,
          qrUrl,
          qrSvg,
        },
      });
    })
  );

  router.get(
    '/tables/qr-sheet',
    requireRole('ADMIN', 'MANAGER', 'SUPER_ADMIN'),
    asyncHandler(async (req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const publicBaseUrl = resolveRequestPublicBaseUrl(req);
      const rawIdsParam = typeof req.query.tableIds === 'string' ? req.query.tableIds : '';
      const requestedIds = rawIdsParam
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean);

      const allTables = db
        .prepare(
          `SELECT id, label, seats, area, qr_token_version, qr_token_raw
           FROM tables
           WHERE restaurant_id = ?
             AND is_active = 1
             AND qr_token_hash IS NOT NULL
             AND qr_token_raw IS NOT NULL
           ORDER BY area ASC, label ASC`
        )
        .all(tenantId) as Array<{
        id: string;
        label: string;
        seats: number;
        area: string;
        qr_token_version: number;
        qr_token_raw: string;
      }>;

      const targetTables =
        requestedIds.length > 0
          ? allTables.filter((t) => requestedIds.includes(t.id))
          : allTables;

      const items = await Promise.all(
        targetTables.map(async (t) => {
          const qrUrl = buildTableQrUrl(publicBaseUrl, t.qr_token_raw);
          const qrSvg = await QRCode.toString(qrUrl, { type: 'svg', margin: 2, width: 220 });
          return {
            tableId: t.id,
            label: t.label,
            area: t.area || 'Main Room',
            seats: t.seats,
            qrTokenVersion: t.qr_token_version,
            qrToken: t.qr_token_raw,
            qrUrl,
            qrSvg,
          };
        })
      );

      res.status(200).json({ items });
    })
  );

  router.post(
    '/tables/bulk-qr',
    requireRole('ADMIN', 'MANAGER', 'SUPER_ADMIN'),
    limiters.qrRotate.middleware((req) => `${req.staff!.restaurantId}:${req.staff!.userId}`),
    asyncHandler(async (req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const parsed = bulkQrSchema.parse(req.body ?? {});
      const nowIso = new Date().toISOString();
      const publicBaseUrl = resolveRequestPublicBaseUrl(req);

      const provisioned = db.transaction(() => {
        const allTables = db
          .prepare(
            `SELECT id, label, seats, area, is_active
             FROM tables WHERE restaurant_id = ? AND is_active = 1
             ORDER BY area ASC, label ASC`
          )
          .all(tenantId) as Array<{
          id: string;
          label: string;
          seats: number;
          area: string;
          is_active: number;
        }>;

        const targetTables =
          parsed.tableIds && parsed.tableIds.length > 0
            ? allTables.filter((t) => parsed.tableIds!.includes(t.id))
            : allTables;

        const updateStmt = db.prepare(
          `UPDATE tables
           SET qr_token_hash = ?, qr_token_raw = ?, qr_token_version = qr_token_version + 1, qr_rotated_at = ?
           WHERE id = ? AND restaurant_id = ?
           RETURNING qr_token_version`
        );

        const list: Array<{
          tableId: string;
          label: string;
          area: string;
          seats: number;
          qrTokenVersion: number;
          qrToken: string;
          qrUrl: string;
        }> = [];

        for (const t of targetTables) {
          const rawQrToken = generateCryptographicToken(24);
          const qrTokenHash = hashOpaqueToken(rawQrToken);
          const updatedRow = updateStmt.get(qrTokenHash, rawQrToken, nowIso, t.id, tenantId) as {
            qr_token_version: number;
          };
          list.push({
            tableId: t.id,
            label: t.label,
            area: t.area || 'Main Room',
            seats: t.seats,
            qrTokenVersion: updatedRow.qr_token_version,
            qrToken: rawQrToken,
            qrUrl: buildTableQrUrl(publicBaseUrl, rawQrToken),
          });
        }

        writeAuditLog(db, {
          restaurantId: tenantId,
          actorType: 'STAFF',
          actorId: req.staff!.userId,
          action: 'QR_BULK_PROVISIONED',
          resourceType: 'TABLE',
          ipAddress: getClientIp(req),
          metadata: { count: list.length },
        });

        return list;
      }).immediate();

      const items = await Promise.all(
        provisioned.map(async (item) => ({
          ...item,
          qrSvg: await QRCode.toString(item.qrUrl, { type: 'svg', margin: 2, width: 220 }),
        }))
      );

      res.status(200).json({ items });
    })
  );

  router.patch(
    '/tables/:id',
    requireRole('ADMIN', 'MANAGER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const id = String(req.params.id);
      const parsed = tableUpdateSchema.parse(req.body);

      const updated = db.transaction(() => {
        const current = db
          .prepare(
            `SELECT id, label, seats, area, is_active FROM tables WHERE id = ? AND restaurant_id = ?`
          )
          .get(id, tenantId) as
          | { id: string; label: string; seats: number; area: string; is_active: number }
          | undefined;
        if (!current) throw notFoundError();

        const nextLabel =
          parsed.label !== undefined
            ? parsed.label.replace(/^table\s+/i, 'Table ')
            : current.label;

        const resUpdate = db
          .prepare(
            `UPDATE tables SET label = ?, seats = ?, area = ?, is_active = ?
             WHERE id = ? AND restaurant_id = ?`
          )
          .run(
            nextLabel,
            parsed.seats ?? current.seats,
            parsed.area ?? current.area,
            parsed.isActive !== undefined ? (parsed.isActive ? 1 : 0) : current.is_active,
            id,
            tenantId
          );
        if (resUpdate.changes !== 1) throw notFoundError();

        return db
          .prepare(
            `SELECT id, label, seats, area, is_active, qr_token_version, qr_rotated_at, created_at
             FROM tables WHERE id = ? AND restaurant_id = ?`
          )
          .get(id, tenantId) as {
          id: string;
          label: string;
          seats: number;
          area: string;
          is_active: number;
          qr_token_version: number;
          qr_rotated_at: string | null;
          created_at: string;
        };
      }).immediate();

      res.status(200).json({
        table: {
          id: updated.id,
          label: updated.label,
          seats: updated.seats,
          area: updated.area || 'Main Room',
          isActive: updated.is_active === 1,
          qrTokenVersion: updated.qr_token_version,
          qrRotatedAt: updated.qr_rotated_at,
          createdAt: updated.created_at,
        },
      });
    })
  );

  router.post(
    '/tables/:id/qr/rotate',
    requireRole('ADMIN', 'MANAGER', 'SUPER_ADMIN'),
    limiters.qrRotate.middleware((req) => `${req.staff!.restaurantId}:${req.staff!.userId}`),
    asyncHandler(async (req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const id = String(req.params.id);
      const nowIso = new Date().toISOString();
      const rawQrToken = generateCryptographicToken(24);
      const qrTokenHash = hashOpaqueToken(rawQrToken);

      const result = db
        .prepare(
          `UPDATE tables
           SET qr_token_hash = ?, qr_token_raw = ?, qr_token_version = qr_token_version + 1, qr_rotated_at = ?
           WHERE id = ? AND restaurant_id = ?
           RETURNING id, label, qr_token_version, qr_rotated_at`
        )
        .get(qrTokenHash, rawQrToken, nowIso, id, tenantId) as
        | { id: string; label: string; qr_token_version: number; qr_rotated_at: string }
        | undefined;

      if (!result) throw notFoundError();

      const publicBaseUrl = resolveRequestPublicBaseUrl(req);
      const qrUrl = buildTableQrUrl(publicBaseUrl, rawQrToken);
      const qrSvg = await QRCode.toString(qrUrl, { type: 'svg', margin: 2, width: 240 });

      writeAuditLog(db, {
        restaurantId: tenantId,
        actorType: 'STAFF',
        actorId: req.staff!.userId,
        action: 'QR_TOKEN_ROTATED',
        resourceType: 'TABLE',
        resourceId: id,
        ipAddress: getClientIp(req),
        metadata: { label: result.label, qrTokenVersion: result.qr_token_version },
      });

      res.status(200).json({
        tableId: result.id,
        label: result.label,
        qrTokenVersion: result.qr_token_version,
        qrRotatedAt: result.qr_rotated_at,
        qrToken: rawQrToken,
        qrUrl,
        qrSvg,
      });
    })
  );

  router.post(
    '/tables/:id/qr/revoke',
    requireRole('ADMIN', 'MANAGER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const id = String(req.params.id);
      const nowIso = new Date().toISOString();

      const closedSessionIds: string[] = [];
      db.transaction(() => {
        const upd = db
          .prepare(
            `UPDATE tables
             SET qr_token_hash = NULL, qr_token_raw = NULL, qr_token_version = qr_token_version + 1, qr_rotated_at = ?
             WHERE id = ? AND restaurant_id = ?`
          )
          .run(nowIso, id, tenantId);
        if (upd.changes !== 1) throw notFoundError();

        const activeSessions = db
          .prepare(
            `SELECT id FROM table_sessions
             WHERE table_id = ? AND restaurant_id = ? AND ended_at IS NULL`
          )
          .all(id, tenantId) as Array<{ id: string }>;

        for (const s of activeSessions) {
          closedSessionIds.push(s.id);
        }

        db.prepare(
          `UPDATE table_sessions
           SET ended_at = ?, ended_reason = 'REVOKED'
           WHERE table_id = ? AND restaurant_id = ? AND ended_at IS NULL`
        ).run(nowIso, id, tenantId);

        writeAuditLog(db, {
          restaurantId: tenantId,
          actorType: 'STAFF',
          actorId: req.staff!.userId,
          action: 'QR_TOKEN_REVOKED',
          resourceType: 'TABLE',
          resourceId: id,
          ipAddress: getClientIp(req),
          metadata: { terminatedSessions: closedSessionIds.length },
        });
      }).immediate();

      const hub = getHub();
      for (const sid of closedSessionIds) {
        hub?.disconnectTableSession(sid);
      }

      res.status(200).json({ revoked: true, terminatedSessions: closedSessionIds.length });
    })
  );

  router.post(
    '/sessions/:sessionId/release',
    requireRole('ADMIN', 'MANAGER', 'WAITER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const sessionId = String(req.params.sessionId);
      const parsed = releaseSessionSchema.parse(req.body ?? {});
      const nowIso = new Date().toISOString();

      const updated = db
        .prepare(
          `UPDATE table_sessions
           SET ended_at = ?, ended_reason = ?
           WHERE id = ? AND restaurant_id = ? AND ended_at IS NULL`
        )
        .run(nowIso, parsed.reason, sessionId, tenantId);

      if (updated.changes !== 1) {
        const exists = db
          .prepare(`SELECT id FROM table_sessions WHERE id = ? AND restaurant_id = ?`)
          .get(sessionId, tenantId);
        if (!exists) throw notFoundError();
        throw new AppError(409, 'SESSION_ALREADY_CLOSED', 'Table session is already closed');
      }

      writeAuditLog(db, {
        restaurantId: tenantId,
        actorType: 'STAFF',
        actorId: req.staff!.userId,
        action: 'TABLE_SESSION_RELEASED',
        resourceType: 'TABLE_SESSION',
        resourceId: sessionId,
        ipAddress: getClientIp(req),
        metadata: { reason: parsed.reason },
      });

      getHub()?.disconnectTableSession(sessionId);
      res.status(200).json({ released: true, reason: parsed.reason });
    })
  );

  // --- Orders & Kitchen / Waiter Operations ---
  router.get(
    '/orders',
    requireRole('ADMIN', 'MANAGER', 'KITCHEN', 'WAITER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const statusFilter =
        typeof req.query.status === 'string' && req.query.status.trim()
          ? req.query.status.trim()
          : null;

      let sql = `SELECT id FROM orders WHERE restaurant_id = ?`;
      const args: unknown[] = [tenantId];
      if (statusFilter) {
        sql += ` AND status = ?`;
        args.push(statusFilter);
      }
      sql += ` ORDER BY created_at DESC LIMIT 100`;

      const rows = db.prepare(sql).all(...args) as Array<{ id: string }>;
      const orders = getOrdersWithItemsBatch(
        db,
        tenantId,
        rows.map((r) => r.id)
      );

      res.status(200).json({ orders });
    })
  );

  router.get(
    '/orders/:id',
    requireRole('ADMIN', 'MANAGER', 'KITCHEN', 'WAITER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const id = String(req.params.id);
      const order = getOrderWithItems(db, tenantId, id);
      if (!order) throw notFoundError();
      res.status(200).json({ order });
    })
  );

  router.patch(
    '/orders/:id/status',
    requireRole('ADMIN', 'MANAGER', 'KITCHEN', 'WAITER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const id = String(req.params.id);
      const parsed = orderTransitionSchema.parse(req.body);

      const order = transitionOrderStatus(db, getHub(), {
        restaurantId: tenantId,
        orderId: id,
        nextStatus: parsed.status,
        actorId: req.staff!.userId,
        actorRole: req.staff!.role,
        ipAddress: getClientIp(req),
      });

      res.status(200).json({ order });
    })
  );

  const statsQuerySchema = z.object({
    dayStart: z.string().datetime({ offset: true }).optional(),
    dayEnd: z.string().datetime({ offset: true }).optional(),
    tzOffsetMinutes: z.coerce.number().int().min(-840).max(840).optional(),
    rangeLabel: z.string().trim().min(1).max(64).optional(),
  });

  // --- Statistics & Audit Logs (Tenant-Scoped) ---
  router.get(
    '/stats',
    requireRole('ADMIN', 'MANAGER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const query = statsQuerySchema.parse(req.query);

      const now = new Date();
      let dayStartMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
      let dayEndMs = dayStartMs + 24 * 60 * 60 * 1000;
      if (query.dayStart && query.dayEnd) {
        const parsedStart = Date.parse(query.dayStart);
        const parsedEnd = Date.parse(query.dayEnd);
        if (
          Number.isFinite(parsedStart) &&
          Number.isFinite(parsedEnd) &&
          parsedEnd > parsedStart &&
          parsedEnd - parsedStart <= 95 * 24 * 60 * 60 * 1000
        ) {
          dayStartMs = parsedStart;
          dayEndMs = parsedEnd;
        }
      }

      const dayStartIso = new Date(dayStartMs).toISOString();
      const dayEndIso = new Date(dayEndMs).toISOString();

      const summary = db
        .prepare(
          `SELECT
             SUM(CASE WHEN created_at >= ? AND created_at < ? THEN 1 ELSE 0 END) AS total_orders,
             COALESCE(SUM(CASE WHEN created_at >= ? AND created_at < ? AND status != 'CANCELLED' THEN total_cents ELSE 0 END), 0) AS revenue_cents,
             SUM(CASE WHEN status IN ('PENDING','CONFIRMED','PREPARING','READY') THEN 1 ELSE 0 END) AS active_orders,
             SUM(CASE WHEN created_at >= ? AND created_at < ? AND status = 'SERVED' THEN 1 ELSE 0 END) AS served_orders
           FROM orders WHERE restaurant_id = ?`
        )
        .get(dayStartIso, dayEndIso, dayStartIso, dayEndIso, dayStartIso, dayEndIso, tenantId) as {
        total_orders: number | null;
        revenue_cents: number | null;
        active_orders: number | null;
        served_orders: number | null;
      };

      const topDishes = db
        .prepare(
          `SELECT oi.product_id,
                  COALESCE(p.name, MAX(oi.product_name_snapshot)) AS name,
                  p.image_url AS image_url,
                  SUM(oi.quantity) AS units_sold,
                  SUM(oi.line_total_cents) AS revenue_cents
           FROM order_items oi
           JOIN orders o ON o.id = oi.order_id AND o.restaurant_id = oi.restaurant_id
           LEFT JOIN products p ON p.id = oi.product_id AND p.restaurant_id = oi.restaurant_id
           WHERE oi.restaurant_id = ?
             AND o.status != 'CANCELLED'
             AND o.created_at >= ?
             AND o.created_at < ?
           GROUP BY oi.product_id
           ORDER BY units_sold DESC, revenue_cents DESC
           LIMIT 12`
        )
        .all(tenantId, dayStartIso, dayEndIso) as Array<{
        product_id: string;
        name: string;
        image_url: string | null;
        units_sold: number;
        revenue_cents: number;
      }>;

      const tenantRow = db
        .prepare(
          `SELECT r.currency, COALESCE(rs.currency_decimals, 3) AS currency_decimals
           FROM restaurants r
           LEFT JOIN restaurant_settings rs ON rs.restaurant_id = r.id
           WHERE r.id = ?`
        )
        .get(tenantId) as { currency: string; currency_decimals: number } | undefined;

      const dayOrderRows = db
        .prepare(
          `SELECT o.id, o.order_number, t.label AS table_label, o.status,
                  o.total_cents, o.created_at, o.updated_at, o.ready_at
           FROM orders o
           JOIN tables t ON t.id = o.table_id AND t.restaurant_id = o.restaurant_id
           WHERE o.restaurant_id = ?
             AND ((o.created_at >= ? AND o.created_at < ?)
                  OR o.status IN ('PENDING', 'CONFIRMED', 'PREPARING', 'READY'))
           ORDER BY o.created_at ASC`
        )
        .all(tenantId, dayStartIso, dayEndIso) as Array<{
        id: string;
        order_number: number;
        table_label: string;
        status: string;
        total_cents: number;
        created_at: string;
        updated_at: string;
        ready_at: string | null;
      }>;

      const dailyMetrics = computeDailyDashboardMetrics(
        dayOrderRows.map((o) => ({
          id: o.id,
          orderNumber: o.order_number,
          tableLabel: o.table_label,
          status: o.status,
          totalCents: o.total_cents,
          createdAt: o.created_at,
          updatedAt: o.updated_at,
          readyAt: o.ready_at,
        })),
        {
          dayStartMs,
          dayEndMs,
          nowMs: now.getTime(),
          tzOffsetMinutes: query.tzOffsetMinutes ?? 0,
          rangeLabel: query.rangeLabel,
        }
      );

      res.status(200).json({
        stats: {
          currency: tenantRow?.currency ?? 'TND',
          currencyDecimals: tenantRow?.currency_decimals === 2 ? 2 : 3,
          totalOrders: summary.total_orders ?? 0,
          revenueCents: summary.revenue_cents ?? 0,
          activeOrders: summary.active_orders ?? 0,
          servedOrders: summary.served_orders ?? 0,
          topDishes: topDishes.map((d) => ({
            productId: d.product_id,
            name: d.name,
            unitsSold: d.units_sold,
            revenueCents: d.revenue_cents,
            imageUrl: d.image_url,
          })),
          dailyMetrics,
        },
      });
    })
  );

  router.get(
    '/audit-logs',
    requireRole('ADMIN', 'MANAGER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const limit = Math.min(
        100,
        Math.max(1, Number(req.query.limit ?? 30) || 30)
      );
      const cursor = typeof req.query.cursor === 'string' ? req.query.cursor.trim() : '';

      let rows: Array<{
        id: string;
        actor_type: string;
        actor_id: string | null;
        action: string;
        resource_type: string;
        resource_id: string | null;
        ip_address: string | null;
        metadata_json: string | null;
        created_at: string;
      }>;

      if (cursor) {
        const [cursorTs, cursorId] = cursor.split('|');
        rows = db
          .prepare(
            `SELECT id, actor_type, actor_id, action, resource_type, resource_id, ip_address, metadata_json, created_at
             FROM audit_logs
             WHERE restaurant_id = ? AND (created_at < ? OR (created_at = ? AND id < ?))
             ORDER BY created_at DESC, id DESC
             LIMIT ?`
          )
          .all(tenantId, cursorTs, cursorTs, cursorId, limit) as typeof rows;
      } else {
        rows = db
          .prepare(
            `SELECT id, actor_type, actor_id, action, resource_type, resource_id, ip_address, metadata_json, created_at
             FROM audit_logs
             WHERE restaurant_id = ?
             ORDER BY created_at DESC, id DESC
             LIMIT ?`
          )
          .all(tenantId, limit) as typeof rows;
      }

      const last = rows[rows.length - 1];
      const nextCursor =
        rows.length === limit && last ? `${last.created_at}|${last.id}` : null;

      res.status(200).json({
        logs: rows.map((r) => ({
          id: r.id,
          actorType: r.actor_type,
          actorId: r.actor_id,
          action: r.action,
          resourceType: r.resource_type,
          resourceId: r.resource_id,
          ipAddress: r.ip_address,
          metadata: r.metadata_json ? JSON.parse(r.metadata_json) : null,
          createdAt: r.created_at,
        })),
        nextCursor,
      });
    })
  );

  // --- Customer Loyalty Management (Tenant-Scoped) ---
  router.get(
    '/loyalty',
    requireRole('ADMIN', 'MANAGER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;

      const members = db
        .prepare(
          `SELECT id, restaurant_id, identifier_display, customer_name, points_balance,
                  lifetime_points_earned, lifetime_points_redeemed, visits_count, created_at, updated_at
           FROM loyalty_accounts
           WHERE restaurant_id = ?
           ORDER BY points_balance DESC, updated_at DESC`
        )
        .all(tenantId) as Array<{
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
      }>;

      const transactions = db
        .prepare(
          `SELECT lt.id, lt.loyalty_account_id, la.customer_name, lt.order_id, lt.type,
                  lt.points_delta, lt.balance_after, lt.description, lt.created_at
           FROM loyalty_transactions lt
           JOIN loyalty_accounts la
             ON la.id = lt.loyalty_account_id AND la.restaurant_id = lt.restaurant_id
           WHERE lt.restaurant_id = ?
           ORDER BY lt.created_at DESC, lt.rowid DESC
           LIMIT 30`
        )
        .all(tenantId) as Array<{
        id: string;
        loyalty_account_id: string;
        customer_name: string;
        order_id: string | null;
        type: 'EARN' | 'REDEEM' | 'ADJUST';
        points_delta: number;
        balance_after: number;
        description: string;
        created_at: string;
      }>;

      const summary = db
        .prepare(
          `SELECT COUNT(*) AS total_members,
                  COALESCE(SUM(points_balance), 0) AS total_points_outstanding,
                  COALESCE(SUM(lifetime_points_earned), 0) AS total_points_earned,
                  COALESCE(SUM(lifetime_points_redeemed), 0) AS total_points_redeemed
           FROM loyalty_accounts
           WHERE restaurant_id = ?`
        )
        .get(tenantId) as {
        total_members: number;
        total_points_outstanding: number;
        total_points_earned: number;
        total_points_redeemed: number;
      };

      const rewardItemsRow = db
        .prepare(
          `SELECT COUNT(*) AS count
           FROM products
           WHERE restaurant_id = ? AND reward_points_cost IS NOT NULL AND reward_points_cost > 0`
        )
        .get(tenantId) as { count: number };

      res.status(200).json({
        summary: {
          totalMembers: summary.total_members,
          totalPointsOutstanding: summary.total_points_outstanding,
          totalPointsEarned: summary.total_points_earned,
          totalPointsRedeemed: summary.total_points_redeemed,
          redeemableItemsCount: rewardItemsRow.count,
        },
        members: members.map((m) => ({
          id: m.id,
          restaurantId: m.restaurant_id,
          identifierDisplay: m.identifier_display,
          customerName: m.customer_name,
          pointsBalance: m.points_balance,
          lifetimePointsEarned: m.lifetime_points_earned,
          lifetimePointsRedeemed: m.lifetime_points_redeemed,
          visitsCount: m.visits_count,
          createdAt: m.created_at,
          updatedAt: m.updated_at,
        })),
        transactions: transactions.map((t) => ({
          id: t.id,
          loyaltyAccountId: t.loyalty_account_id,
          customerName: t.customer_name,
          orderId: t.order_id,
          type: t.type,
          pointsDelta: t.points_delta,
          balanceAfter: t.balance_after,
          description: t.description,
          createdAt: t.created_at,
        })),
      });
    })
  );

  const loyaltyAdjustSchema = z
    .object({
      pointsDelta: z.number().int().min(-10000).max(10000).refine((n) => n !== 0, 'Delta must be non-zero'),
      reason: z.string().trim().min(2).max(200),
    })
    .strict();

  router.post(
    '/loyalty/:accountId/adjust',
    requireRole('ADMIN', 'MANAGER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const accountId = String(req.params.accountId);
      const parsed = loyaltyAdjustSchema.parse(req.body);
      const nowIso = new Date().toISOString();

      const updatedMember = db.transaction(() => {
        const account = db
          .prepare(
            `SELECT id, points_balance, lifetime_points_earned, lifetime_points_redeemed
             FROM loyalty_accounts
             WHERE id = ? AND restaurant_id = ?`
          )
          .get(accountId, tenantId) as
          | {
              id: string;
              points_balance: number;
              lifetime_points_earned: number;
              lifetime_points_redeemed: number;
            }
          | undefined;

        if (!account) throw notFoundError();

        const nextBalance = account.points_balance + parsed.pointsDelta;
        if (nextBalance < 0) {
          throw new AppError(
            409,
            'INSUFFICIENT_LOYALTY_POINTS',
            'Adjustment would make loyalty points balance negative'
          );
        }

        const earnedInc = parsed.pointsDelta > 0 ? parsed.pointsDelta : 0;
        const upd = db
          .prepare(
            `UPDATE loyalty_accounts
             SET points_balance = ?,
                 lifetime_points_earned = lifetime_points_earned + ?,
                 updated_at = ?
             WHERE id = ? AND restaurant_id = ? AND points_balance + ? >= 0`
          )
          .run(nextBalance, earnedInc, nowIso, accountId, tenantId, parsed.pointsDelta);

        if (upd.changes !== 1) {
          throw new AppError(409, 'CONCURRENT_MODIFICATION', 'Balance changed concurrently');
        }

        db.prepare(
          `INSERT INTO loyalty_transactions (
            id, restaurant_id, loyalty_account_id, order_id, type, points_delta, balance_after, description, created_at
          ) VALUES (?, ?, ?, NULL, 'ADJUST', ?, ?, ?, ?)`
        ).run(
          `ltx_${crypto.randomUUID()}`,
          tenantId,
          accountId,
          parsed.pointsDelta,
          nextBalance,
          parsed.reason,
          nowIso
        );

        writeAuditLog(db, {
          restaurantId: tenantId,
          actorType: 'STAFF',
          actorId: req.staff!.userId,
          action: 'LOYALTY_POINTS_ADJUSTED',
          resourceType: 'LOYALTY_ACCOUNT',
          resourceId: accountId,
          ipAddress: getClientIp(req),
          metadata: { pointsDelta: parsed.pointsDelta, reason: parsed.reason },
        });

        return db
          .prepare(
            `SELECT id, restaurant_id, identifier_display, customer_name, points_balance,
                    lifetime_points_earned, lifetime_points_redeemed, visits_count, created_at, updated_at
             FROM loyalty_accounts WHERE id = ? AND restaurant_id = ?`
          )
          .get(accountId, tenantId) as {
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
        };
      }).immediate();

      res.status(200).json({
        member: {
          id: updatedMember.id,
          restaurantId: updatedMember.restaurant_id,
          identifierDisplay: updatedMember.identifier_display,
          customerName: updatedMember.customer_name,
          pointsBalance: updatedMember.points_balance,
          lifetimePointsEarned: updatedMember.lifetime_points_earned,
          lifetimePointsRedeemed: updatedMember.lifetime_points_redeemed,
          visitsCount: updatedMember.visits_count,
          createdAt: updatedMember.created_at,
          updatedAt: updatedMember.updated_at,
        },
      });
    })
  );

  // --- Restaurant Settings & Customization (Phase 1, Strictly Tenant-Scoped) ---
  router.get(
    '/settings',
    requireRole('ADMIN', 'MANAGER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const settings = getFullRestaurantSettings(db, tenantId);
      if (!settings) throw notFoundError();
      res.status(200).json({ settings });
    })
  );

  router.patch(
    '/settings/profile',
    requireRole('ADMIN', 'MANAGER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const parsed = settingsProfilePatchSchema.parse(req.body);
      const settings = updateRestaurantProfileSettings(db, tenantId, parsed);

      writeAuditLog(db, {
        restaurantId: tenantId,
        actorType: 'STAFF',
        actorId: req.staff!.userId,
        action: 'SETTINGS_PROFILE_UPDATED',
        resourceType: 'RESTAURANT_SETTINGS',
        resourceId: tenantId,
        ipAddress: getClientIp(req),
        metadata: { status: settings.profile.status, businessType: settings.profile.businessType },
      });

      getHub()?.emitSettingsUpdated(tenantId);
      getHub()?.emitMenuUpdated(tenantId);
      res.status(200).json({ settings });
    })
  );

  router.patch(
    '/settings/regional',
    requireRole('ADMIN', 'MANAGER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const parsed = settingsRegionalPatchSchema.parse(req.body);

      if (parsed.timezone) {
        try {
          new Intl.DateTimeFormat('en-US', { timeZone: parsed.timezone }).format(new Date());
        } catch {
          throw new AppError(400, 'INVALID_TIMEZONE', 'Unsupported IANA timezone identifier');
        }
      }

      const settings = updateRestaurantRegionalSettings(db, tenantId, parsed);

      writeAuditLog(db, {
        restaurantId: tenantId,
        actorType: 'STAFF',
        actorId: req.staff!.userId,
        action: 'SETTINGS_REGIONAL_UPDATED',
        resourceType: 'RESTAURANT_SETTINGS',
        resourceId: tenantId,
        ipAddress: getClientIp(req),
        metadata: {
          currency: settings.regional.currency,
          currencyDecimals: settings.regional.currencyDecimals,
          timezone: settings.regional.timezone,
        },
      });

      getHub()?.emitSettingsUpdated(tenantId);
      res.status(200).json({ settings });
    })
  );

  router.patch(
    '/settings/appearance',
    requireRole('ADMIN', 'MANAGER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const parsed = settingsAppearancePatchSchema.parse(req.body);
      const settings = updateRestaurantAppearanceSettings(db, tenantId, parsed);

      writeAuditLog(db, {
        restaurantId: tenantId,
        actorType: 'STAFF',
        actorId: req.staff!.userId,
        action: 'SETTINGS_APPEARANCE_UPDATED',
        resourceType: 'RESTAURANT_SETTINGS',
        resourceId: tenantId,
        ipAddress: getClientIp(req),
        metadata: {
          themeMode: settings.appearance.themeMode,
          layoutMode: settings.appearance.layoutMode,
        },
      });

      getHub()?.emitSettingsUpdated(tenantId);
      res.status(200).json({ settings });
    })
  );

  router.patch(
    '/settings/ordering',
    requireRole('ADMIN', 'MANAGER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const parsed = settingsOrderingPatchSchema.parse(req.body);
      const current = getFullRestaurantSettings(db, tenantId);
      if (!current) throw notFoundError();

      const mergedCustomerInfo = parsed.customerInfoConfig
        ? {
            DINE_IN: {
              ...current.ordering.customerInfoConfig.DINE_IN,
              ...(parsed.customerInfoConfig.DINE_IN ?? {}),
            },
            TAKEAWAY: {
              ...current.ordering.customerInfoConfig.TAKEAWAY,
              ...(parsed.customerInfoConfig.TAKEAWAY ?? {}),
            },
            PICKUP: {
              ...current.ordering.customerInfoConfig.PICKUP,
              ...(parsed.customerInfoConfig.PICKUP ?? {}),
            },
            DELIVERY: {
              ...current.ordering.customerInfoConfig.DELIVERY,
            },
          }
        : undefined;

      const settings = updateRestaurantOrderingSettings(db, tenantId, {
        ...parsed,
        customerInfoConfig: mergedCustomerInfo,
      });

      writeAuditLog(db, {
        restaurantId: tenantId,
        actorType: 'STAFF',
        actorId: req.staff!.userId,
        action: 'SETTINGS_ORDERING_UPDATED',
        resourceType: 'RESTAURANT_SETTINGS',
        resourceId: tenantId,
        ipAddress: getClientIp(req),
        metadata: {
          enabledModes: settings.ordering.enabledModes,
          autoConfirmOrders: settings.ordering.autoConfirmOrders,
          loyaltyEnabled: settings.ordering.loyaltyEnabled,
        },
      });

      getHub()?.emitSettingsUpdated(tenantId);
      getHub()?.emitMenuUpdated(tenantId);
      res.status(200).json({ settings });
    })
  );

  router.patch(
    '/settings/hours',
    requireRole('ADMIN', 'MANAGER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const parsed = settingsHoursPatchSchema.parse(req.body);

      if (parsed.businessHours) {
        const days = new Set(parsed.businessHours.map((d) => d.dayOfWeek));
        if (days.size !== 7) {
          throw new AppError(400, 'INVALID_BUSINESS_HOURS', 'All 7 days (0-6) must be specified');
        }
      }

      const settings = updateRestaurantHoursSettings(db, tenantId, {
        businessHours: parsed.businessHours,
        holidays: parsed.holidays?.map((h) => ({
          id: h.id,
          dateIso: h.dateIso,
          endDateIso: h.endDateIso ?? null,
          label: h.label,
          isClosed: h.isClosed,
          openTime: h.openTime ?? null,
          closeTime: h.closeTime ?? null,
        })),
      });

      writeAuditLog(db, {
        restaurantId: tenantId,
        actorType: 'STAFF',
        actorId: req.staff!.userId,
        action: 'SETTINGS_HOURS_UPDATED',
        resourceType: 'RESTAURANT_SETTINGS',
        resourceId: tenantId,
        ipAddress: getClientIp(req),
        metadata: { holidaysCount: settings.holidays.length },
      });

      getHub()?.emitSettingsUpdated(tenantId);
      res.status(200).json({ settings });
    })
  );

  router.post(
    '/settings/apply-preset',
    requireRole('ADMIN', 'MANAGER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const parsed = settingsApplyPresetSchema.parse(req.body);

      const { settings, addedCategories } = applyRestaurantBusinessPreset(db, tenantId, {
        businessType: parsed.businessType,
        applyCategories: parsed.applyCategories,
        applyDefaultPrepMinutes: parsed.applyDefaultPrepMinutes,
      });

      writeAuditLog(db, {
        restaurantId: tenantId,
        actorType: 'STAFF',
        actorId: req.staff!.userId,
        action: 'SETTINGS_PRESET_APPLIED',
        resourceType: 'RESTAURANT_SETTINGS',
        resourceId: tenantId,
        ipAddress: getClientIp(req),
        metadata: { businessType: parsed.businessType, addedCategories },
      });

      getHub()?.emitSettingsUpdated(tenantId);
      getHub()?.emitMenuUpdated(tenantId);
      res.status(200).json({ settings, addedCategories });
    })
  );

  router.patch(
    '/settings/payment',
    requireRole('ADMIN', 'MANAGER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const parsed = settingsPaymentPatchSchema.parse(req.body);
      const settings = updateRestaurantPaymentSettings(db, tenantId, parsed);

      writeAuditLog(db, {
        restaurantId: tenantId,
        actorType: 'STAFF',
        actorId: req.staff!.userId,
        action: 'SETTINGS_PAYMENT_UPDATED',
        resourceType: 'RESTAURANT_SETTINGS',
        resourceId: tenantId,
        ipAddress: getClientIp(req),
        metadata: {
          gateway: settings.payment.gateway,
          mode: settings.payment.mode,
          hasRealKeys: settings.payment.hasRealKeys,
        },
      });

      getHub()?.emitSettingsUpdated(tenantId);
      res.status(200).json({ settings });
    })
  );

  router.patch(
    '/settings/tax',
    requireRole('ADMIN', 'MANAGER', 'SUPER_ADMIN'),
    asyncHandler((req, res) => {
      const tenantId = req.staff!.restaurantId!;
      const parsed = settingsTaxPatchSchema.parse(req.body);
      const settings = updateRestaurantTaxSettings(db, tenantId, parsed);

      writeAuditLog(db, {
        restaurantId: tenantId,
        actorType: 'STAFF',
        actorId: req.staff!.userId,
        action: 'SETTINGS_TAX_FEES_UPDATED',
        resourceType: 'RESTAURANT_SETTINGS',
        resourceId: tenantId,
        ipAddress: getClientIp(req),
        metadata: {
          vatRatePercent: settings.tax.vatRatePercent,
          serviceFeeRatePercent: settings.tax.serviceFeeRatePercent,
          taxNumber: settings.tax.taxNumber,
          phone: settings.tax.phone,
        },
      });

      getHub()?.emitSettingsUpdated(tenantId);
      getHub()?.emitMenuUpdated(tenantId);
      res.status(200).json({ settings });
    })
  );

  return router;
}
