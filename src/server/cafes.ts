import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { getCurrencyDecimals } from '../shared/orderRules.ts';
import {
  createDefaultAppearanceSettings,
  createDefaultBusinessHours,
  createDefaultCustomerInfoConfig,
} from '../shared/restaurantSettings.ts';
import {
  generateCryptographicToken,
  generateTemporaryPassword,
  hashOpaqueToken,
  hashPassword,
} from './auth.ts';
import { writeAuditLog } from './db.ts';
import { AppError, notFoundError } from './errors.ts';

export type StarterMenuOption = 'empty' | 'starter';

export interface PlatformCafeAdminSummary {
  id: string;
  name: string;
  email: string;
  isActive: boolean;
  mustChangePassword: boolean;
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
  status: 'ACTIVE' | 'TEMPORARILY_CLOSED' | 'INACTIVE';
  createdAt: string;
  tableCount: number;
  categoryCount: number;
  productCount: number;
  orderCount: number;
  adminUser: PlatformCafeAdminSummary | null;
}

export interface CreateCafeInput {
  name: string;
  address?: string;
  phone?: string;
  currency: 'TND' | 'EUR' | 'USD';
  defaultLanguage: 'en' | 'fr' | 'ar';
  starterMenu: StarterMenuOption;
  adminEmail?: string;
  adminName?: string;
  adminPassword?: string;
  actorUserId: string;
  ipAddress?: string;
}

export interface UpdateCafeInput {
  name?: string;
  address?: string;
  phone?: string;
  currency?: 'TND' | 'EUR' | 'USD';
  defaultLanguage?: 'en' | 'fr' | 'ar';
  isActive?: boolean;
  actorUserId: string;
  ipAddress?: string;
}

function slugifyCafeName(name: string): string {
  const base = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 48);
  return base || 'cafe';
}

function resolveUniqueSlug(db: Database.Database, name: string): string {
  const base = slugifyCafeName(name);
  let candidate = base;
  let suffix = 2;
  const checkStmt = db.prepare(`SELECT 1 FROM restaurants WHERE slug = ?`);
  while (checkStmt.get(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

function mapPlatformCafeRow(row: {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  currency: string;
  is_active: number;
  created_at: string;
  address: string | null;
  phone: string | null;
  default_language: string | null;
  currency_decimals: number | null;
  status: string | null;
  table_count: number;
  category_count: number;
  product_count: number;
  order_count: number;
  admin_id: string | null;
  admin_name: string | null;
  admin_email: string | null;
  admin_is_active: number | null;
  admin_must_change_password: number | null;
}): PlatformCafeDto {
  const upperCurrency = (row.currency || 'TND').toUpperCase();
  const currency: 'TND' | 'EUR' | 'USD' =
    upperCurrency === 'EUR' || upperCurrency === 'USD' ? upperCurrency : 'TND';
  const currencyDecimals: 2 | 3 =
    row.currency_decimals === 2 || row.currency_decimals === 3
      ? row.currency_decimals
      : getCurrencyDecimals(currency) === 3
        ? 3
        : 2;
  const defaultLanguage: 'en' | 'fr' | 'ar' =
    row.default_language === 'fr' || row.default_language === 'ar' ? row.default_language : 'en';
  const isActive = row.is_active === 1;
  const status: 'ACTIVE' | 'TEMPORARILY_CLOSED' | 'INACTIVE' = !isActive
    ? 'INACTIVE'
    : row.status === 'TEMPORARILY_CLOSED' || row.status === 'INACTIVE'
      ? row.status
      : 'ACTIVE';

  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    address: row.address ?? '',
    phone: row.phone ?? '',
    tagline: row.tagline ?? '',
    currency,
    currencyDecimals,
    defaultLanguage,
    isActive,
    status,
    createdAt: row.created_at,
    tableCount: row.table_count,
    categoryCount: row.category_count,
    productCount: row.product_count,
    orderCount: row.order_count,
    adminUser:
      row.admin_id && row.admin_email
        ? {
            id: row.admin_id,
            name: row.admin_name ?? row.admin_email,
            email: row.admin_email,
            isActive: row.admin_is_active === 1,
            mustChangePassword: row.admin_must_change_password === 1,
          }
        : null,
  };
}

export function listPlatformCafes(db: Database.Database): PlatformCafeDto[] {
  const rows = db
    .prepare(
      `SELECT r.id, r.slug, r.name, r.tagline, r.currency, r.is_active, r.created_at,
              rs.address, rs.phone, rs.default_language, rs.currency_decimals, rs.status,
              (SELECT COUNT(*) FROM tables t WHERE t.restaurant_id = r.id) AS table_count,
              (SELECT COUNT(*) FROM categories c WHERE c.restaurant_id = r.id) AS category_count,
              (SELECT COUNT(*) FROM products p WHERE p.restaurant_id = r.id) AS product_count,
              (SELECT COUNT(*) FROM orders o WHERE o.restaurant_id = r.id) AS order_count,
              au.id AS admin_id, au.name AS admin_name, au.email AS admin_email,
              au.is_active AS admin_is_active, au.must_change_password AS admin_must_change_password
       FROM restaurants r
       LEFT JOIN restaurant_settings rs ON rs.restaurant_id = r.id
       LEFT JOIN users au ON au.id = (
         SELECT u2.id FROM users u2
         WHERE u2.restaurant_id = r.id AND u2.role = 'ADMIN'
         ORDER BY u2.is_active DESC, u2.created_at ASC
         LIMIT 1
       )
       ORDER BY
         CASE WHEN r.id = 'rest_lumiere' THEN 0 WHEN r.id = 'rest_kawa' THEN 1 ELSE 2 END,
         r.created_at ASC,
         r.name ASC`
    )
    .all() as Array<Parameters<typeof mapPlatformCafeRow>[0]>;

  return rows.map(mapPlatformCafeRow);
}

export function getPlatformCafeById(db: Database.Database, cafeId: string): PlatformCafeDto | null {
  const row = db
    .prepare(
      `SELECT r.id, r.slug, r.name, r.tagline, r.currency, r.is_active, r.created_at,
              rs.address, rs.phone, rs.default_language, rs.currency_decimals, rs.status,
              (SELECT COUNT(*) FROM tables t WHERE t.restaurant_id = r.id) AS table_count,
              (SELECT COUNT(*) FROM categories c WHERE c.restaurant_id = r.id) AS category_count,
              (SELECT COUNT(*) FROM products p WHERE p.restaurant_id = r.id) AS product_count,
              (SELECT COUNT(*) FROM orders o WHERE o.restaurant_id = r.id) AS order_count,
              au.id AS admin_id, au.name AS admin_name, au.email AS admin_email,
              au.is_active AS admin_is_active, au.must_change_password AS admin_must_change_password
       FROM restaurants r
       LEFT JOIN restaurant_settings rs ON rs.restaurant_id = r.id
       LEFT JOIN users au ON au.id = (
         SELECT u2.id FROM users u2
         WHERE u2.restaurant_id = r.id AND u2.role = 'ADMIN'
         ORDER BY u2.is_active DESC, u2.created_at ASC
         LIMIT 1
       )
       WHERE r.id = ?`
    )
    .get(cafeId) as Parameters<typeof mapPlatformCafeRow>[0] | undefined;

  return row ? mapPlatformCafeRow(row) : null;
}

export function createCafeTransactional(
  db: Database.Database,
  input: CreateCafeInput
): {
  cafe: PlatformCafeDto;
  createdStaffEmail: string | null;
  createdStaffName: string | null;
  temporaryAdminPassword: string | null;
} {
  const nowIso = new Date().toISOString();
  const name = input.name.trim();
  const address = (input.address ?? '').trim();
  const phone = (input.phone ?? '').trim();
  const currency = input.currency;
  const currencyDecimals: 2 | 3 = getCurrencyDecimals(currency) === 3 ? 3 : 2;
  const defaultLanguage = input.defaultLanguage;
  const enabledLanguages = Array.from(new Set([defaultLanguage, 'en', 'fr', 'ar']));

  const adminEmail = input.adminEmail?.trim().toLowerCase() || '';
  const explicitAdminPassword = input.adminPassword ?? '';
  const adminName = input.adminName?.trim() || `${name} Admin`;

  if (!adminEmail && explicitAdminPassword) {
    throw new AppError(
      400,
      'INCOMPLETE_STAFF_CREDENTIALS',
      'Provide an admin email when setting an admin password, or leave both blank'
    );
  }

  const usedTempPassword = Boolean(adminEmail && !explicitAdminPassword);
  const resolvedAdminPassword = adminEmail
    ? explicitAdminPassword || generateTemporaryPassword(16)
    : '';
  if (adminEmail && resolvedAdminPassword.length < 8) {
    throw new AppError(
      400,
      'INCOMPLETE_STAFF_CREDENTIALS',
      'Admin password must be at least 8 characters'
    );
  }

  return db
    .transaction(() => {
      if (adminEmail) {
        const existingUser = db
          .prepare(`SELECT id FROM users WHERE email = ?`)
          .get(adminEmail) as { id: string } | undefined;
        if (existingUser) {
          throw new AppError(409, 'EMAIL_IN_USE', 'A staff account with that email already exists');
        }
      }

      const cafeId = `rest_${crypto.randomUUID().slice(0, 8)}`;
      const slug = resolveUniqueSlug(db, name);
      const tagline =
        defaultLanguage === 'fr'
          ? `Bienvenue chez ${name} · Commande directe à table`
          : defaultLanguage === 'ar'
            ? `مرحباً بكم في ${name} · اطلب مباشرة من طاولتك`
            : `Welcome to ${name} · Table QR Ordering`;

      db.prepare(
        `INSERT INTO restaurants (
          id, slug, name, tagline, currency, order_sequence, hide_out_of_stock, is_active, created_at
        ) VALUES (?, ?, ?, ?, ?, 0, 0, 1, ?)`
      ).run(cafeId, slug, name, tagline, currency, nowIso);

      const defaultAppearance = createDefaultAppearanceSettings();
      const defaultCustomerInfo = createDefaultCustomerInfoConfig();
      const defaultPaymentJson = JSON.stringify({
        gateway: 'KONNECT',
        mode: 'TEST',
        publishableKey: 'KONNECT_WALLET_TEST_PLACEHOLDER',
        secretKey: 'KONNECT_TEST_API_KEY_PLACEHOLDER',
      });

      db.prepare(
        `INSERT INTO restaurant_settings (
          restaurant_id, business_type, status, description, phone, email, address, website,
          social_links_json, show_name, show_description, show_address, show_phone, show_social_links,
          welcome_message, announcement_message, timezone, default_language, enabled_languages_json,
          currency_decimals, appearance_json, enabled_modes_json, allow_customer_notes,
          allow_multiple_orders, auto_confirm_orders, min_order_cents, default_prep_minutes,
          allow_customer_cancel, allow_customer_modify, customer_info_config_json,
          visible_statuses_json, closed_ordering_policy, loyalty_enabled, payment_settings_json, updated_at
        ) VALUES (?, 'coffee_shop', 'ACTIVE', '', ?, ?, ?, '', '{}', 1, 1, 1, 1, 1, ?, '', 'Africa/Tunis', ?, ?, ?, ?, '["DINE_IN","TAKEAWAY"]', 1, 1, 0, 0, 4, 0, 0, ?, '["PENDING","CONFIRMED","PREPARING","READY","SERVED","CANCELLED"]', 'BLOCK_ORDERS', 1, ?, ?)`
      ).run(
        cafeId,
        phone,
        adminEmail || `contact@${slug}.local`,
        address,
        tagline,
        defaultLanguage,
        JSON.stringify(enabledLanguages),
        currencyDecimals,
        JSON.stringify(defaultAppearance),
        JSON.stringify(defaultCustomerInfo),
        defaultPaymentJson,
        nowIso
      );

      // 7 default business hours (open daily)
      const insertHour = db.prepare(
        `INSERT INTO business_hours (
          id, restaurant_id, day_of_week, is_open, open_time, close_time, break_start, break_end, is_overnight
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const day of createDefaultBusinessHours()) {
        insertHour.run(
          `bh_${cafeId}_${day.dayOfWeek}`,
          cafeId,
          day.dayOfWeek,
          day.isOpen ? 1 : 0,
          day.openTime,
          day.closeTime,
          day.breakStart,
          day.breakEnd,
          day.isOvernight ? 1 : 0
        );
      }

      // Starter isolated tables with fresh 192-bit (32-char) cryptographic QR tokens
      const insertTable = db.prepare(
        `INSERT INTO tables (
          id, restaurant_id, label, area, seats, is_active, is_demo_showcase,
          qr_token_hash, qr_token_raw, qr_token_version, qr_rotated_at, created_at
        ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, 1, ?, ?)`
      );
      for (const spec of [
        { label: 'Table 1', area: 'Main Room', seats: 2, showcase: 1 },
        { label: 'Table 2', area: 'Main Room', seats: 4, showcase: 0 },
      ]) {
        const rawToken = generateCryptographicToken(24);
        insertTable.run(
          `tbl_${crypto.randomUUID()}`,
          cafeId,
          spec.label,
          spec.area,
          spec.seats,
          spec.showcase,
          hashOpaqueToken(rawToken),
          rawToken,
          nowIso,
          nowIso
        );
      }

      // Starter menu (generic only — NEVER copies Café Lumière or Maison Kawa)
      if (input.starterMenu === 'starter') {
        const catHotId = `cat_${crypto.randomUUID()}`;
        const catPastriesId = `cat_${crypto.randomUUID()}`;
        const insertCat = db.prepare(
          `INSERT INTO categories (id, restaurant_id, name, description, sort_order, is_active, translations_json, created_at)
           VALUES (?, ?, ?, '', ?, 1, ?, ?)`
        );
        insertCat.run(
          catHotId,
          cafeId,
          'Hot Drinks',
          1,
          JSON.stringify({
            name: { en: 'Hot Drinks', fr: 'Boissons Chaudes', ar: 'مشروبات ساخنة' },
          }),
          nowIso
        );
        insertCat.run(
          catPastriesId,
          cafeId,
          'Pastries & Snacks',
          2,
          JSON.stringify({
            name: { en: 'Pastries & Snacks', fr: 'Pâtisseries & Snacks', ar: 'معجنات ووجبات خفيفة' },
          }),
          nowIso
        );

        const priceFactor = currencyDecimals === 3 ? 10 : 1;
        const insertProd = db.prepare(
          `INSERT INTO products (
            id, restaurant_id, category_id, name, description, price_cents, image_url,
            dietary_tags, prep_minutes, is_available, availability_status, is_featured,
            reward_points_cost, translations_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'AVAILABLE', ?, ?, ?, ?)`
        );

        insertProd.run(
          `prod_${crypto.randomUUID()}`,
          cafeId,
          catHotId,
          'House Espresso',
          'Freshly pulled espresso shot with balanced crema.',
          350 * priceFactor,
          '/src/assets/images/coffee_double_espresso_1796570271021.jpg',
          'Classic',
          3,
          1,
          150,
          JSON.stringify({
            name: { en: 'House Espresso', fr: 'Espresso Maison', ar: 'إسبريسو الدار' },
            description: {
              en: 'Freshly pulled espresso shot with balanced crema.',
              fr: 'Espresso fraîchement extrait avec une crème équilibrée.',
              ar: 'جرعة إسبريسو طازجة برغوة متوازنة.',
            },
          }),
          nowIso
        );

        insertProd.run(
          `prod_${crypto.randomUUID()}`,
          cafeId,
          catHotId,
          'Classic Latte',
          'Espresso topped with steamed milk and a light micro-foam.',
          500 * priceFactor,
          '/src/assets/images/coffee_artisan_latte.jpg',
          'Vegetarian',
          4,
          1,
          220,
          JSON.stringify({
            name: { en: 'Classic Latte', fr: 'Latte Classique', ar: 'لاتيه كلاسيكي' },
            description: {
              en: 'Espresso topped with steamed milk and a light micro-foam.',
              fr: 'Espresso allongé au lait chaud et mousse fine.',
              ar: 'إسبريسو مع حليب مبخّر ورغوة خفيفة.',
            },
          }),
          nowIso
        );

        insertProd.run(
          `prod_${crypto.randomUUID()}`,
          cafeId,
          catPastriesId,
          'Butter Croissant',
          'Warm flaky pastry baked fresh each morning.',
          400 * priceFactor,
          '/src/assets/images/pastry_honey_almond_brioche.jpg',
          'Fresh Baked',
          2,
          0,
          180,
          JSON.stringify({
            name: { en: 'Butter Croissant', fr: 'Croissant au Beurre', ar: 'كرواسون بالزبدة' },
            description: {
              en: 'Warm flaky pastry baked fresh each morning.',
              fr: 'Viennoiserie feuilletée cuite chaque matin.',
              ar: 'كرواسون طازج وهش يُخبز كل صباح.',
            },
          }),
          nowIso
        );
      }

      if (adminEmail) {
        const userId = `usr_${crypto.randomUUID()}`;
        db.prepare(
          `INSERT INTO users (
            id, restaurant_id, email, name, role, password_hash, is_active, token_version, totp_enabled, must_change_password, created_at
          ) VALUES (?, ?, ?, ?, 'ADMIN', ?, 1, 1, 0, ?, ?)`
        ).run(
          userId,
          cafeId,
          adminEmail,
          adminName,
          hashPassword(resolvedAdminPassword),
          usedTempPassword ? 1 : 0,
          nowIso
        );
      }

      writeAuditLog(db, {
        restaurantId: cafeId,
        actorType: 'STAFF',
        actorId: input.actorUserId,
        action: 'PLATFORM_CAFE_CREATED',
        resourceType: 'RESTAURANT',
        resourceId: cafeId,
        ipAddress: input.ipAddress ?? null,
        metadata: {
          name,
          slug,
          currency,
          defaultLanguage,
          starterMenu: input.starterMenu,
          createdAdminEmail: adminEmail || null,
          mustChangePassword: usedTempPassword,
        },
      });

      return {
        cafe: getPlatformCafeById(db, cafeId)!,
        createdStaffEmail: adminEmail || null,
        createdStaffName: adminEmail ? adminName : null,
        temporaryAdminPassword: usedTempPassword ? resolvedAdminPassword : null,
      };
    })
    .immediate();
}

export function updatePlatformCafe(
  db: Database.Database,
  cafeId: string,
  patch: UpdateCafeInput
): PlatformCafeDto {
  const existing = getPlatformCafeById(db, cafeId);
  if (!existing) throw notFoundError();

  const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
  const nextAddress = patch.address !== undefined ? patch.address.trim() : existing.address;
  const nextPhone = patch.phone !== undefined ? patch.phone.trim() : existing.phone;
  const nextCurrency = patch.currency ?? existing.currency;
  const nextCurrencyDecimals: 2 | 3 = getCurrencyDecimals(nextCurrency) === 3 ? 3 : 2;
  const nextLanguage = patch.defaultLanguage ?? existing.defaultLanguage;
  const nextIsActive = patch.isActive !== undefined ? patch.isActive : existing.isActive;
  const nowIso = new Date().toISOString();

  db.transaction(() => {
    db.prepare(
      `UPDATE restaurants SET name = ?, currency = ?, is_active = ? WHERE id = ?`
    ).run(nextName, nextCurrency, nextIsActive ? 1 : 0, cafeId);

    const settingsRow = db
      .prepare(`SELECT enabled_languages_json, status FROM restaurant_settings WHERE restaurant_id = ?`)
      .get(cafeId) as { enabled_languages_json: string; status: string } | undefined;

    let enabledLangs: Array<'en' | 'fr' | 'ar'> = ['en', 'fr', 'ar'];
    if (settingsRow?.enabled_languages_json) {
      try {
        const parsed = JSON.parse(settingsRow.enabled_languages_json);
        if (Array.isArray(parsed)) {
          enabledLangs = parsed.filter((l) => l === 'en' || l === 'fr' || l === 'ar');
        }
      } catch {
        enabledLangs = ['en', 'fr', 'ar'];
      }
    }
    if (!enabledLangs.includes(nextLanguage)) {
      enabledLangs = [nextLanguage, ...enabledLangs];
    }

    const nextStatus =
      patch.isActive === false
        ? 'INACTIVE'
        : patch.isActive === true
          ? 'ACTIVE'
          : settingsRow?.status === 'INACTIVE' && nextIsActive
            ? 'ACTIVE'
            : settingsRow?.status ?? 'ACTIVE';

    db.prepare(
      `UPDATE restaurant_settings
       SET address = ?, phone = ?, default_language = ?, enabled_languages_json = ?,
           currency_decimals = ?, status = ?, updated_at = ?
       WHERE restaurant_id = ?`
    ).run(
      nextAddress,
      nextPhone,
      nextLanguage,
      JSON.stringify(enabledLangs),
      nextCurrencyDecimals,
      nextStatus,
      nowIso,
      cafeId
    );

    writeAuditLog(db, {
      restaurantId: cafeId,
      actorType: 'STAFF',
      actorId: patch.actorUserId,
      action: 'PLATFORM_CAFE_UPDATED',
      resourceType: 'RESTAURANT',
      resourceId: cafeId,
      ipAddress: patch.ipAddress ?? null,
      metadata: {
        name: nextName,
        currency: nextCurrency,
        defaultLanguage: nextLanguage,
        isActive: nextIsActive,
      },
    });
  }).immediate();

  return getPlatformCafeById(db, cafeId)!;
}

export function resetCafeAdminPassword(
  db: Database.Database,
  cafeId: string,
  actor: { userId: string; ipAddress?: string | null }
): {
  cafe: PlatformCafeDto;
  adminEmail: string;
  adminName: string;
  resetUserIds: string[];
  temporaryPassword: string;
} {
  const existing = db
    .prepare(`SELECT id, name FROM restaurants WHERE id = ?`)
    .get(cafeId) as { id: string; name: string } | undefined;
  if (!existing) throw notFoundError();

  const nowIso = new Date().toISOString();

  return db
    .transaction(() => {
      const admins = db
        .prepare(
          `SELECT id, name, email FROM users
           WHERE restaurant_id = ? AND role = 'ADMIN'
           ORDER BY is_active DESC, created_at ASC`
        )
        .all(cafeId) as Array<{ id: string; name: string; email: string }>;

      if (admins.length === 0) {
        throw new AppError(
          404,
          'CAFE_ADMIN_NOT_FOUND',
          'This café does not have a dedicated Admin account yet.'
        );
      }

      const updateStmt = db.prepare(
        `UPDATE users
         SET password_hash = ?, must_change_password = 1, token_version = token_version + 1
         WHERE id = ? AND role = 'ADMIN'`
      );
      const revokeRefreshStmt = db.prepare(
        `UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, ?) WHERE user_id = ?`
      );

      const primaryTempPassword = generateTemporaryPassword(16);
      const resetUserIds: string[] = [];
      for (let i = 0; i < admins.length; i++) {
        const admin = admins[i];
        const tempPw = i === 0 ? primaryTempPassword : generateTemporaryPassword(16);
        updateStmt.run(hashPassword(tempPw), admin.id);
        revokeRefreshStmt.run(nowIso, admin.id);
        resetUserIds.push(admin.id);
      }

      writeAuditLog(db, {
        restaurantId: cafeId,
        actorType: 'STAFF',
        actorId: actor.userId,
        action: 'CAFE_ADMIN_PASSWORD_RESET',
        resourceType: 'RESTAURANT',
        resourceId: cafeId,
        ipAddress: actor.ipAddress ?? null,
        metadata: {
          cafeName: existing.name,
          adminEmails: admins.map((a) => a.email),
          mustChangePassword: true,
        },
      });

      return {
        cafe: getPlatformCafeById(db, cafeId)!,
        adminEmail: admins[0].email,
        adminName: admins[0].name,
        resetUserIds,
        temporaryPassword: primaryTempPassword,
      };
    })
    .immediate();
}
