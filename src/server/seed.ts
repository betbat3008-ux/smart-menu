import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';
import {
  SEEDED_CATEGORY_TRANSLATIONS,
  SEEDED_PRODUCT_TRANSLATIONS,
} from '../shared/i18n.ts';
import {
  generateCryptographicToken,
  generateTemporaryPassword,
  hashOpaqueToken,
  hashPassword,
} from './auth.ts';
import { ensureAllRestaurantsHaveSettings } from './restaurantConfig.ts';

export interface SeededArtifacts {
  lumiere: {
    restaurantId: string;
    adminEmail: string;
    chefEmail: string;
    waiterEmail: string;
    showcaseTableId: string;
    showcaseQrToken: string;
    tables: Array<{ id: string; label: string; qrToken: string }>;
  };
  verde: {
    restaurantId: string;
    adminEmail: string;
    chefEmail: string;
    tables: Array<{ id: string; label: string; qrToken: string }>;
  };
}

export function seedDemoDataIfEmpty(
  db: Database.Database,
  initialOwnerPassword?: string
): SeededArtifacts | null {
  const existing = db.prepare('SELECT COUNT(*) AS count FROM restaurants').get() as {
    count: number;
  };
  if (existing.count > 0) return null;

  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();

  // Coffee Shop A: Café Lumière
  const lumiereId = 'rest_lumiere';
  // Coffee Shop B: Maison Kawa (Tenant B)
  const kawaId = 'rest_kawa';

  const insertRestaurant = db.prepare(
    `INSERT INTO restaurants (id, slug, name, tagline, currency, order_sequence, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  insertRestaurant.run(
    lumiereId,
    'cafe-lumiere',
    'Café Lumière',
    'Specialty espresso bar · Single-origin pour-overs & house pastries',
    'TND',
    4,
    now
  );
  insertRestaurant.run(
    kawaId,
    'maison-kawa',
    'Maison Kawa',
    'Artisanal roastery · Cold brew & patisserie',
    'TND',
    1,
    now
  );

  // Staff Accounts
  const insertUser = db.prepare(
    `INSERT INTO users (id, restaurant_id, email, name, role, password_hash, is_active, token_version, totp_enabled, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, 1, 0, ?)`
  );

  insertUser.run(
    'usr_lum_admin',
    lumiereId,
    'admin@cafe-lumiere.local',
    'Claire Moreau',
    'ADMIN',
    hashPassword('LumiereAdmin!2026'),
    now
  );
  insertUser.run(
    'usr_lum_barista',
    lumiereId,
    'barista@cafe-lumiere.local',
    'Henri Laurent',
    'KITCHEN',
    hashPassword('LumiereBarista!2026'),
    now
  );
  insertUser.run(
    'usr_lum_counter',
    lumiereId,
    'counter@cafe-lumiere.local',
    'Lucas Bernard',
    'WAITER',
    hashPassword('LumiereCounter!2026'),
    now
  );

  insertUser.run(
    'usr_kawa_admin',
    kawaId,
    'admin@maison-kawa.local',
    'Amira Mansour',
    'ADMIN',
    hashPassword('KawaAdmin!2026'),
    now
  );
  insertUser.run(
    'usr_kawa_barista',
    kawaId,
    'barista@maison-kawa.local',
    'Youssef Trabelsi',
    'KITCHEN',
    hashPassword('KawaBarista!2026'),
    now
  );

  ensurePlatformOwnerSeeded(db, initialOwnerPassword);

  // Categories
  const insertCategory = db.prepare(
    `INSERT INTO categories (id, restaurant_id, name, sort_order, translations_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  insertCategory.run(
    'cat_lum_espresso',
    lumiereId,
    'Espresso & Classics',
    1,
    JSON.stringify(SEEDED_CATEGORY_TRANSLATIONS.cat_lum_espresso),
    now
  );
  insertCategory.run(
    'cat_lum_cold',
    lumiereId,
    'Cold Brew & Matcha',
    2,
    JSON.stringify(SEEDED_CATEGORY_TRANSLATIONS.cat_lum_cold),
    now
  );
  insertCategory.run(
    'cat_lum_pastries',
    lumiereId,
    'Bakery & Pastries',
    3,
    JSON.stringify(SEEDED_CATEGORY_TRANSLATIONS.cat_lum_pastries),
    now
  );
  insertCategory.run(
    'cat_lum_filter',
    lumiereId,
    'Single-Origin Filter',
    4,
    JSON.stringify(SEEDED_CATEGORY_TRANSLATIONS.cat_lum_filter),
    now
  );

  insertCategory.run(
    'cat_kawa_signature',
    kawaId,
    'Signature Coffee',
    1,
    JSON.stringify(SEEDED_CATEGORY_TRANSLATIONS.cat_kawa_signature),
    now
  );
  insertCategory.run(
    'cat_kawa_bakery',
    kawaId,
    'Patisserie',
    2,
    JSON.stringify(SEEDED_CATEGORY_TRANSLATIONS.cat_kawa_bakery),
    now
  );

  // Coffee Shop Products (prices stored in millimes for TND: 1000 = 1.000 DT)
  const insertProduct = db.prepare(
    `INSERT INTO products (
      id, restaurant_id, category_id, name, description, price_cents, image_url, dietary_tags, prep_minutes, is_available, availability_status, is_featured, reward_points_cost, translations_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  insertProduct.run(
    'prod_lum_flat_white',
    lumiereId,
    'cat_lum_espresso',
    'Artisan Flat White',
    'Velvety double shot with micro-foamed whole milk, pulled from our house espresso blend.',
    5500,
    '/src/assets/images/coffee_flat_white_1796238280798.jpg',
    'House Roast',
    4,
    1,
    'AVAILABLE',
    1,
    250,
    JSON.stringify(SEEDED_PRODUCT_TRANSLATIONS.prod_lum_flat_white),
    now
  );
  insertProduct.run(
    'prod_lum_iced_matcha',
    lumiereId,
    'cat_lum_cold',
    'Iced Ceremonial Matcha',
    'Ceremonial-grade matcha whisked with chilled oat milk and a whisper of vanilla.',
    8500,
    '/src/assets/images/coffee_iced_matcha_1796238280148.jpg',
    'Dairy-Free · Oat',
    4,
    1,
    'AVAILABLE',
    1,
    380,
    JSON.stringify(SEEDED_PRODUCT_TRANSLATIONS.prod_lum_iced_matcha),
    now
  );
  insertProduct.run(
    'prod_lum_pistachio_croissant',
    lumiereId,
    'cat_lum_pastries',
    'Pistachio Butter Croissant',
    'Flaky croissant filled with silky pistachio butter and toasted pistachio crumble.',
    6200,
    '/src/assets/images/pastry_pistachio_croissant_1796238282253.jpg',
    'Fresh Baked',
    2,
    1,
    'AVAILABLE',
    0,
    280,
    JSON.stringify(SEEDED_PRODUCT_TRANSLATIONS.prod_lum_pistachio_croissant),
    now
  );
  insertProduct.run(
    'prod_lum_pour_over',
    lumiereId,
    'cat_lum_filter',
    'Ethiopia V60 Pour-Over',
    'Bright, citrusy single origin poured over a V60. Notes of jasmine, bergamot, and sun-dried fruit.',
    7000,
    '/src/assets/images/coffee_pour_over_1796238281358.jpg',
    'Single Origin',
    6,
    1,
    'AVAILABLE',
    0,
    320,
    JSON.stringify(SEEDED_PRODUCT_TRANSLATIONS.prod_lum_pour_over),
    now
  );
  insertProduct.run(
    'prod_lum_double_espresso',
    lumiereId,
    'cat_lum_espresso',
    'Double Espresso Origin',
    'Bold, single-origin double shot with honey sweetness and a syrupy body.',
    3500,
    '/src/assets/images/coffee_double_espresso_1796570271021.jpg',
    'Vegan',
    2,
    1,
    'AVAILABLE',
    0,
    150,
    JSON.stringify(SEEDED_PRODUCT_TRANSLATIONS.prod_lum_double_espresso),
    now
  );
  insertProduct.run(
    'prod_lum_cardamom_cold_brew',
    lumiereId,
    'cat_lum_cold',
    'Spiced Cardamom Cold Brew',
    'Slow-steeped cold brew infused with cardamom and cinnamon, served over ice.',
    6800,
    '/src/assets/images/coffee_cardamom_cold_brew_1796570270759.jpg',
    'Dairy-Free',
    3,
    0, // Intentionally marked unavailable to demonstrate real-time sold-out enforcement
    'OUT_OF_STOCK',
    0,
    300,
    JSON.stringify(SEEDED_PRODUCT_TRANSLATIONS.prod_lum_cardamom_cold_brew),
    now
  );

  // Maison Kawa products (Tenant B)
  insertProduct.run(
    'prod_kawa_mint_tonic',
    kawaId,
    'cat_kawa_signature',
    'Tunisian Mint Espresso Tonic',
    'Bright espresso shot layered over botanical tonic water and fresh garden mint.',
    6500,
    '/src/assets/images/coffee_mint_espresso_tonic.jpg',
    'Refreshing',
    3,
    1,
    'AVAILABLE',
    1,
    300,
    JSON.stringify(SEEDED_PRODUCT_TRANSLATIONS.prod_kawa_mint_tonic),
    now
  );
  insertProduct.run(
    'prod_kawa_brioche',
    kawaId,
    'cat_kawa_bakery',
    'Orange Blossom Brioche',
    'Warm laminated brioche glazed with Nabeul neroli blossom syrup.',
    5800,
    '/src/assets/images/pastry_orange_blossom_brioche.jpg',
    'Vegetarian',
    2,
    1,
    'AVAILABLE',
    0,
    260,
    JSON.stringify(SEEDED_PRODUCT_TRANSLATIONS.prod_kawa_brioche),
    now
  );

  // Step 3 Expansion products for fresh databases
  for (const item of STEP_3_EXPANDED_PRODUCTS) {
    const tr = SEEDED_PRODUCT_TRANSLATIONS[item.id];
    insertProduct.run(
      item.id,
      item.restaurantId,
      item.categoryId,
      item.name,
      item.description,
      item.priceCents,
      item.imageUrl,
      item.dietaryTags,
      item.prepMinutes,
      item.isAvailable,
      item.availabilityStatus,
      item.isFeatured,
      item.rewardPointsCost,
      tr ? JSON.stringify(tr) : null,
      now
    );
  }

  // Tables with 128-bit+ cryptographic QR tokens (SHA-256 hash stored for validation, raw stored for read-only QR sheet)
  const insertTable = db.prepare(
    `INSERT INTO tables (
      id, restaurant_id, label, area, seats, is_active, is_demo_showcase, qr_token_hash, qr_token_raw, qr_token_version, qr_rotated_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
  );

  const lumTables: Array<{ id: string; label: string; qrToken: string }> = [];
  for (const spec of [
    { id: 'tbl_lum_1', label: 'Table 1', area: 'Main Room', seats: 2, active: 1, showcase: 0 },
    { id: 'tbl_lum_2', label: 'Table 2', area: 'Main Room', seats: 4, active: 1, showcase: 0 },
    { id: 'tbl_lum_4', label: 'Table 4', area: 'Window Bar', seats: 4, active: 1, showcase: 1 },
    { id: 'tbl_lum_6', label: 'Terrace 6', area: 'Terrace', seats: 6, active: 1, showcase: 0 },
  ]) {
    const rawToken = generateCryptographicToken(24);
    insertTable.run(
      spec.id,
      lumiereId,
      spec.label,
      spec.area,
      spec.seats,
      spec.active,
      spec.showcase,
      hashOpaqueToken(rawToken),
      rawToken,
      now,
      now
    );
    lumTables.push({ id: spec.id, label: spec.label, qrToken: rawToken });
  }

  const kawaTables: Array<{ id: string; label: string; qrToken: string }> = [];
  for (const spec of [
    { id: 'tbl_kawa_1', label: 'Table A1', area: 'Main Room', seats: 2, active: 1, showcase: 0 },
    { id: 'tbl_kawa_2', label: 'Table A2', area: 'Patio', seats: 4, active: 1, showcase: 0 },
  ]) {
    const rawToken = generateCryptographicToken(24);
    insertTable.run(
      spec.id,
      kawaId,
      spec.label,
      spec.area,
      spec.seats,
      spec.active,
      spec.showcase,
      hashOpaqueToken(rawToken),
      rawToken,
      now,
      now
    );
    kawaTables.push({ id: spec.id, label: spec.label, qrToken: rawToken });
  }

  // Active table sessions + coffee shop orders for Barista Queue, Floor & Circle Analytics
  const twoHoursLater = new Date(nowMs + 2 * 60 * 60 * 1000).toISOString();
  const insertSession = db.prepare(
    `INSERT INTO table_sessions (id, restaurant_id, table_id, started_at, expires_at)
     VALUES (?, ?, ?, ?, ?)`
  );
  insertSession.run('sess_lum_seed_1', lumiereId, 'tbl_lum_1', now, twoHoursLater);
  insertSession.run('sess_lum_seed_2', lumiereId, 'tbl_lum_2', now, twoHoursLater);
  insertSession.run('sess_lum_seed_3', lumiereId, 'tbl_lum_6', now, twoHoursLater);
  insertSession.run('sess_kawa_seed_1', kawaId, 'tbl_kawa_1', now, twoHoursLater);

  const insertOrder = db.prepare(
    `INSERT INTO orders (id, restaurant_id, table_id, table_session_id, order_number, status, total_cents, customer_notes, created_at, updated_at, ready_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertItem = db.prepare(
    `INSERT INTO order_items (id, order_id, restaurant_id, product_id, product_name_snapshot, unit_price_cents, quantity, notes, line_total_cents)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  // Order #1 (PREPARING, today -8m) in Café Lumière: 2x Flat White + 1x Pistachio Croissant = 17.200 DT
  insertOrder.run(
    'ord_lum_seed_1',
    lumiereId,
    'tbl_lum_1',
    'sess_lum_seed_1',
    1,
    'PREPARING',
    17200,
    'Extra hot milk',
    new Date(nowMs - 8 * 60 * 1000).toISOString(),
    now,
    null
  );
  insertItem.run(
    'oi_lum_1',
    'ord_lum_seed_1',
    lumiereId,
    'prod_lum_flat_white',
    'Artisan Flat White',
    5500,
    2,
    '',
    11000
  );
  insertItem.run(
    'oi_lum_2',
    'ord_lum_seed_1',
    lumiereId,
    'prod_lum_pistachio_croissant',
    'Pistachio Butter Croissant',
    6200,
    1,
    'Warmed',
    6200
  );

  // Order #2 (READY, today -14m, ready -10m) in Café Lumière: 2x Iced Matcha + 1x V60 = 24.000 DT
  const readyAtOrd2 = new Date(nowMs - 10 * 60 * 1000).toISOString();
  insertOrder.run(
    'ord_lum_seed_2',
    lumiereId,
    'tbl_lum_2',
    'sess_lum_seed_2',
    2,
    'READY',
    24000,
    '',
    new Date(nowMs - 14 * 60 * 1000).toISOString(),
    readyAtOrd2,
    readyAtOrd2
  );
  insertItem.run(
    'oi_lum_3',
    'ord_lum_seed_2',
    lumiereId,
    'prod_lum_iced_matcha',
    'Iced Ceremonial Matcha',
    8500,
    2,
    'Light ice',
    17000
  );
  insertItem.run(
    'oi_lum_4',
    'ord_lum_seed_2',
    lumiereId,
    'prod_lum_pour_over',
    'Ethiopia V60 Pour-Over',
    7000,
    1,
    '',
    7000
  );

  // Order #3 (SERVED, today -45m, ready -41m) in Café Lumière: 3x Double Espresso + 2x Pistachio Croissant = 22.900 DT
  const createdOrd3 = new Date(nowMs - 45 * 60 * 1000).toISOString();
  const readyOrd3 = new Date(nowMs - 41 * 60 * 1000).toISOString();
  insertOrder.run(
    'ord_lum_seed_3',
    lumiereId,
    'tbl_lum_6',
    'sess_lum_seed_3',
    3,
    'SERVED',
    22900,
    '',
    createdOrd3,
    readyOrd3,
    readyOrd3
  );
  insertItem.run(
    'oi_lum_5',
    'ord_lum_seed_3',
    lumiereId,
    'prod_lum_double_espresso',
    'Double Espresso Origin',
    3500,
    3,
    '',
    10500
  );
  insertItem.run(
    'oi_lum_6',
    'ord_lum_seed_3',
    lumiereId,
    'prod_lum_pistachio_croissant',
    'Pistachio Butter Croissant',
    6200,
    2,
    '',
    12400
  );

  // Order #4 (SERVED, 3 days ago) in Café Lumière so Last 7 Days window differs clearly from Today
  const threeDaysAgoMs = nowMs - 3 * 24 * 60 * 60 * 1000;
  const createdOrd4 = new Date(threeDaysAgoMs).toISOString();
  const readyOrd4 = new Date(threeDaysAgoMs + 4 * 60 * 1000).toISOString();
  insertOrder.run(
    'ord_lum_seed_4',
    lumiereId,
    'tbl_lum_1',
    'sess_lum_seed_1',
    4,
    'SERVED',
    46000,
    '',
    createdOrd4,
    readyOrd4,
    readyOrd4
  );
  insertItem.run(
    'oi_lum_7',
    'ord_lum_seed_4',
    lumiereId,
    'prod_lum_flat_white',
    'Artisan Flat White',
    5500,
    4,
    '',
    22000
  );
  insertItem.run(
    'oi_lum_8',
    'ord_lum_seed_4',
    lumiereId,
    'prod_lum_iced_matcha',
    'Iced Ceremonial Matcha',
    8500,
    2,
    '',
    17000
  );
  insertItem.run(
    'oi_lum_9',
    'ord_lum_seed_4',
    lumiereId,
    'prod_lum_pour_over',
    'Ethiopia V60 Pour-Over',
    7000,
    1,
    '',
    7000
  );

  // Order #1 in Maison Kawa (Tenant B — must NEVER appear in Café Lumière)
  insertOrder.run(
    'ord_kawa_seed_1',
    kawaId,
    'tbl_kawa_1',
    'sess_kawa_seed_1',
    1,
    'PENDING',
    6500,
    'Extra mint sprig',
    now,
    now,
    null
  );
  insertItem.run(
    'oi_kawa_1',
    'ord_kawa_seed_1',
    kawaId,
    'prod_kawa_mint_tonic',
    'Tunisian Mint Espresso Tonic',
    6500,
    1,
    '',
    6500
  );

  const showcase = lumTables.find((t) => t.id === 'tbl_lum_4')!;

  ensureLoyaltyBackfill(db);
  ensureAllRestaurantsHaveSettings(db);

  return {
    lumiere: {
      restaurantId: lumiereId,
      adminEmail: 'admin@cafe-lumiere.local',
      chefEmail: 'barista@cafe-lumiere.local',
      waiterEmail: 'counter@cafe-lumiere.local',
      showcaseTableId: showcase.id,
      showcaseQrToken: showcase.qrToken,
      tables: lumTables,
    },
    verde: {
      restaurantId: kawaId,
      adminEmail: 'admin@maison-kawa.local',
      chefEmail: 'barista@maison-kawa.local',
      tables: kawaTables,
    },
  };
}

/**
 * Ensures existing databases migrated from earlier schemas receive default
 * reward point thresholds on coffee shop items and starter loyalty members.
 */
export function ensureLoyaltyBackfill(db: Database.Database): void {
  const defaultRewards: Record<string, number> = {
    prod_lum_flat_white: 250,
    prod_lum_iced_matcha: 380,
    prod_lum_pistachio_croissant: 280,
    prod_lum_pour_over: 320,
    prod_lum_double_espresso: 150,
    prod_lum_cardamom_cold_brew: 300,
    prod_lum_cappuccino: 250,
    prod_lum_cafe_latte: 290,
    prod_lum_iced_vanilla_latte: 360,
    prod_lum_belgian_hot_chocolate: 320,
    prod_lum_almond_pain_au_chocolat: 270,
    prod_lum_orange_mint_juice: 300,
    prod_kawa_mint_tonic: 300,
    prod_kawa_brioche: 260,
    prod_kawa_moroccan_spiced: 270,
    prod_kawa_saffron_latte: 340,
    prod_kawa_iced_orange_blossom: 350,
    prod_kawa_mint_tea: 220,
    prod_kawa_almond_ghriba: 210,
    prod_kawa_date_walnut_cake: 270,
    prod_kawa_honey_almond_brioche: 260,
    prod_kawa_double_ristretto: 200,
    prod_kawa_rose_lemonade: 290,
    prod_kawa_spiced_drinking_choc: 310,
  };

  const hasAnyRewardCost = db
    .prepare(`SELECT COUNT(*) AS count FROM products WHERE reward_points_cost IS NOT NULL`)
    .get() as { count: number };

  if (hasAnyRewardCost.count === 0) {
    const updateStmt = db.prepare(
      `UPDATE products SET reward_points_cost = ? WHERE id = ? AND reward_points_cost IS NULL`
    );
    for (const [productId, cost] of Object.entries(defaultRewards)) {
      updateStmt.run(cost, productId);
    }
  }

  const loyaltyCount = db
    .prepare(`SELECT COUNT(*) AS count FROM loyalty_accounts`)
    .get() as { count: number };

  if (loyaltyCount.count === 0) {
    const restRows = db.prepare(`SELECT id FROM restaurants`).all() as Array<{ id: string }>;
    const restIds = new Set(restRows.map((r) => r.id));
    const now = new Date().toISOString();

    const insertAccount = db.prepare(
      `INSERT INTO loyalty_accounts (
        id, restaurant_id, identifier_normalized, identifier_display, customer_name,
        points_balance, lifetime_points_earned, lifetime_points_redeemed, visits_count, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertTx = db.prepare(
      `INSERT INTO loyalty_transactions (
        id, restaurant_id, loyalty_account_id, order_id, type, points_delta, balance_after, description, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    if (restIds.has('rest_lumiere')) {
      insertAccount.run(
        'loy_lum_amina',
        'rest_lumiere',
        'phone:21620111222',
        '+21620111222',
        'Amina Ben Ali',
        320,
        470,
        150,
        5,
        now,
        now
      );
      insertTx.run(
        'ltx_lum_seed_1',
        'rest_lumiere',
        'loy_lum_amina',
        null,
        'EARN',
        470,
        470,
        'Previous espresso bar visits',
        now
      );
      insertTx.run(
        'ltx_lum_seed_2',
        'rest_lumiere',
        'loy_lum_amina',
        null,
        'REDEEM',
        -150,
        320,
        'Redeemed Double Espresso Origin',
        now
      );

      insertAccount.run(
        'loy_lum_sami',
        'rest_lumiere',
        'email:sami@coffee.tn',
        'sami@coffee.tn',
        'Sami Khelifi',
        165,
        165,
        0,
        3,
        now,
        now
      );
      insertTx.run(
        'ltx_lum_seed_3',
        'rest_lumiere',
        'loy_lum_sami',
        null,
        'EARN',
        165,
        165,
        'Earned across morning pour-overs',
        now
      );
    }

    if (restIds.has('rest_kawa')) {
      insertAccount.run(
        'loy_kawa_lina',
        'rest_kawa',
        'phone:21655333444',
        '+21655333444',
        'Lina Gharbi',
        300,
        300,
        0,
        4,
        now,
        now
      );
      insertTx.run(
        'ltx_kawa_seed_1',
        'rest_kawa',
        'loy_kawa_lina',
        null,
        'EARN',
        300,
        300,
        'Maison Kawa regular member balance',
        now
      );
    }
  }
}

/**
 * Repairs missing or orphaned upload photos solely for the two Café Lumière
 * specialty coffee products without touching any other product, table, order, or setting.
 */
export function ensureBrokenProductImagesFixed(
  db: Database.Database,
  uploadsDir: string
): void {
  const replacements: Record<string, string> = {
    prod_lum_double_espresso: '/src/assets/images/coffee_double_espresso_1796570271021.jpg',
    prod_lum_cardamom_cold_brew: '/src/assets/images/coffee_cardamom_cold_brew_1796570270759.jpg',
  };

  const selectProduct = db.prepare(
    `SELECT image_url FROM products WHERE id = ? AND restaurant_id = 'rest_lumiere'`
  );
  const updateImage = db.prepare(
    `UPDATE products SET image_url = ? WHERE id = ? AND restaurant_id = 'rest_lumiere'`
  );

  for (const [productId, fallbackUrl] of Object.entries(replacements)) {
    const row = selectProduct.get(productId) as { image_url: string | null } | undefined;
    if (!row) continue;

    const current = row.image_url?.trim() ?? '';
    let needsRepair = current.length === 0;

    if (!needsRepair && current.startsWith('/uploads/')) {
      const relativeUpload = current.slice('/uploads/'.length);
      const diskPath = path.resolve(uploadsDir, relativeUpload);
      const safeInsideUploads =
        diskPath === uploadsDir || diskPath.startsWith(`${path.resolve(uploadsDir)}${path.sep}`);
      if (!safeInsideUploads || !fs.existsSync(diskPath)) {
        needsRepair = true;
      }
    }

    if (needsRepair) {
      updateImage.run(fallbackUrl, productId);
    }
  }
}

/**
 * Non-destructively backfills EN/FR/AR translations onto existing seeded categories
 * and products (only when translations_json is still empty) and enables Arabic alongside
 * EN/FR for legacy default settings without altering any prices, orders, tables, or photos.
 */
export function ensureLanguageTranslationsBackfill(db: Database.Database): void {
  const updateCat = db.prepare(
    `UPDATE categories
     SET translations_json = ?
     WHERE id = ? AND (translations_json IS NULL OR translations_json = '' OR translations_json = '{}')`
  );
  for (const [categoryId, tr] of Object.entries(SEEDED_CATEGORY_TRANSLATIONS)) {
    updateCat.run(JSON.stringify(tr), categoryId);
  }

  const updateProd = db.prepare(
    `UPDATE products
     SET translations_json = ?
     WHERE id = ? AND (translations_json IS NULL OR translations_json = '' OR translations_json = '{}')`
  );
  for (const [productId, tr] of Object.entries(SEEDED_PRODUCT_TRANSLATIONS)) {
    updateProd.run(JSON.stringify(tr), productId);
  }

  db.prepare(
    `UPDATE restaurant_settings
     SET enabled_languages_json = '["en","fr","ar"]'
     WHERE enabled_languages_json = '["en","fr"]'`
  ).run();
}

export interface SeedProductSpec {
  id: string;
  restaurantId: string;
  categoryId: string;
  name: string;
  description: string;
  priceCents: number;
  imageUrl: string | null;
  dietaryTags: string;
  prepMinutes: number;
  isAvailable: number;
  availabilityStatus: string;
  isFeatured: number;
  rewardPointsCost: number;
}

export const STEP_3_EXPANDED_PRODUCTS: readonly SeedProductSpec[] = [
  // --- Café Lumière (6 new items: expands 6 -> 12) ---
  {
    id: 'prod_lum_cappuccino',
    restaurantId: 'rest_lumiere',
    categoryId: 'cat_lum_espresso',
    name: 'Classic Cappuccino',
    description: 'Equal parts espresso, steamed milk and airy foam, dusted with cocoa.',
    priceCents: 5000,
    imageUrl: '/src/assets/images/coffee_cappuccino.jpg',
    dietaryTags: 'Classic',
    prepMinutes: 4,
    isAvailable: 1,
    availabilityStatus: 'AVAILABLE',
    isFeatured: 0,
    rewardPointsCost: 250,
  },
  {
    id: 'prod_lum_cafe_latte',
    restaurantId: 'rest_lumiere',
    categoryId: 'cat_lum_espresso',
    name: 'Artisan Café Latte',
    description: 'Smooth double shot under silky steamed milk, finished with latte art.',
    priceCents: 5800,
    imageUrl: '/src/assets/images/coffee_artisan_latte.jpg',
    dietaryTags: 'Vegetarian',
    prepMinutes: 5,
    isAvailable: 1,
    availabilityStatus: 'AVAILABLE',
    isFeatured: 0,
    rewardPointsCost: 290,
  },
  {
    id: 'prod_lum_iced_vanilla_latte',
    restaurantId: 'rest_lumiere',
    categoryId: 'cat_lum_cold',
    name: 'Iced Vanilla Latte',
    description: 'Chilled espresso, cold milk and vanilla over ice.',
    priceCents: 7200,
    imageUrl: '/src/assets/images/coffee_iced_vanilla_latte.jpg',
    dietaryTags: 'Iced',
    prepMinutes: 5,
    isAvailable: 1,
    availabilityStatus: 'AVAILABLE',
    isFeatured: 0,
    rewardPointsCost: 360,
  },
  {
    id: 'prod_lum_belgian_hot_chocolate',
    restaurantId: 'rest_lumiere',
    categoryId: 'cat_lum_espresso',
    name: 'Belgian Hot Chocolate',
    description: 'Thick Belgian dark chocolate melted into steamed milk, topped with cream.',
    priceCents: 6500,
    imageUrl: '/src/assets/images/beverage_belgian_hot_choc.jpg',
    dietaryTags: 'Vegetarian',
    prepMinutes: 5,
    isAvailable: 1,
    availabilityStatus: 'AVAILABLE',
    isFeatured: 1,
    rewardPointsCost: 320,
  },
  {
    id: 'prod_lum_almond_pain_au_chocolat',
    restaurantId: 'rest_lumiere',
    categoryId: 'cat_lum_pastries',
    name: 'Almond Pain au Chocolat',
    description: 'Flaky pastry with dark chocolate and toasted almonds, baked this morning.',
    priceCents: 5500,
    imageUrl: '/src/assets/images/pastry_almond_pain_au_chocolat.jpg',
    dietaryTags: 'Fresh from the oven',
    prepMinutes: 3,
    isAvailable: 1,
    availabilityStatus: 'AVAILABLE',
    isFeatured: 0,
    rewardPointsCost: 270,
  },
  {
    id: 'prod_lum_orange_mint_juice',
    restaurantId: 'rest_lumiere',
    categoryId: 'cat_lum_cold',
    name: 'Fresh Orange & Mint Juice',
    description: 'Freshly squeezed oranges with mint, served chilled.',
    priceCents: 6000,
    imageUrl: '/src/assets/images/beverage_orange_mint_juice.jpg',
    dietaryTags: 'Fresh',
    prepMinutes: 4,
    isAvailable: 1,
    availabilityStatus: 'AVAILABLE',
    isFeatured: 1,
    rewardPointsCost: 300,
  },

  // --- Maison Kawa (10 new items: expands 2 -> 12) ---
  {
    id: 'prod_kawa_moroccan_spiced',
    restaurantId: 'rest_kawa',
    categoryId: 'cat_kawa_signature',
    name: 'Moroccan Spiced Coffee',
    description: 'Dark roast with cinnamon, cardamom and a hint of orange zest, brewed Moroccan-style.',
    priceCents: 5500,
    imageUrl: '/src/assets/images/coffee_moroccan_spiced.jpg',
    dietaryTags: 'Spiced',
    prepMinutes: 4,
    isAvailable: 1,
    availabilityStatus: 'AVAILABLE',
    isFeatured: 0,
    rewardPointsCost: 270,
  },
  {
    id: 'prod_kawa_saffron_latte',
    restaurantId: 'rest_kawa',
    categoryId: 'cat_kawa_signature',
    name: 'Saffron Milk Latte',
    description: 'Silky steamed milk with espresso and a thread of saffron, lightly sweetened with honey.',
    priceCents: 6800,
    imageUrl: '/src/assets/images/coffee_saffron_latte.jpg',
    dietaryTags: 'Signature',
    prepMinutes: 5,
    isAvailable: 1,
    availabilityStatus: 'AVAILABLE',
    isFeatured: 0,
    rewardPointsCost: 340,
  },
  {
    id: 'prod_kawa_iced_orange_blossom',
    restaurantId: 'rest_kawa',
    categoryId: 'cat_kawa_signature',
    name: 'Iced Orange Blossom Latte',
    description: 'Chilled espresso over ice with milk and orange blossom water.',
    priceCents: 7000,
    imageUrl: '/src/assets/images/coffee_iced_orange_blossom.jpg',
    dietaryTags: 'Iced',
    prepMinutes: 5,
    isAvailable: 1,
    availabilityStatus: 'AVAILABLE',
    isFeatured: 0,
    rewardPointsCost: 350,
  },
  {
    id: 'prod_kawa_mint_tea',
    restaurantId: 'rest_kawa',
    categoryId: 'cat_kawa_signature',
    name: 'Mint Tea Ceremony',
    description: 'Green tea poured high with fresh mint and pine nuts, served the Moroccan way.',
    priceCents: 4500,
    imageUrl: '/src/assets/images/tea_mint_ceremony.jpg',
    dietaryTags: 'Traditional',
    prepMinutes: 5,
    isAvailable: 1,
    availabilityStatus: 'AVAILABLE',
    isFeatured: 0,
    rewardPointsCost: 220,
  },
  {
    id: 'prod_kawa_almond_ghriba',
    restaurantId: 'rest_kawa',
    categoryId: 'cat_kawa_bakery',
    name: 'Almond Ghriba',
    description: 'Soft, crumbly almond cookies dusted with icing sugar, baked in-house.',
    priceCents: 4200,
    imageUrl: '/src/assets/images/pastry_almond_ghriba.jpg',
    dietaryTags: 'Vegetarian',
    prepMinutes: 2,
    isAvailable: 1,
    availabilityStatus: 'AVAILABLE',
    isFeatured: 0,
    rewardPointsCost: 210,
  },
  {
    id: 'prod_kawa_date_walnut_cake',
    restaurantId: 'rest_kawa',
    categoryId: 'cat_kawa_bakery',
    name: 'Date & Walnut Cake',
    description: 'Moist date cake with walnuts and a touch of cinnamon, served warm.',
    priceCents: 5500,
    imageUrl: '/src/assets/images/pastry_date_walnut_cake.jpg',
    dietaryTags: 'Vegetarian',
    prepMinutes: 3,
    isAvailable: 1,
    availabilityStatus: 'AVAILABLE',
    isFeatured: 0,
    rewardPointsCost: 270,
  },
  {
    id: 'prod_kawa_honey_almond_brioche',
    restaurantId: 'rest_kawa',
    categoryId: 'cat_kawa_bakery',
    name: 'Honey Almond Brioche',
    description: 'Soft brioche brushed with honey and topped with flaked almonds.',
    priceCents: 5200,
    imageUrl: '/src/assets/images/pastry_honey_almond_brioche.jpg',
    dietaryTags: 'Vegetarian',
    prepMinutes: 3,
    isAvailable: 1,
    availabilityStatus: 'AVAILABLE',
    isFeatured: 0,
    rewardPointsCost: 260,
  },
  {
    id: 'prod_kawa_double_ristretto',
    restaurantId: 'rest_kawa',
    categoryId: 'cat_kawa_signature',
    name: 'Double Ristretto',
    description: 'Short, intense double ristretto with a thick crema and dark chocolate notes.',
    priceCents: 4000,
    imageUrl: '/src/assets/images/coffee_double_ristretto.jpg',
    dietaryTags: 'Strong',
    prepMinutes: 3,
    isAvailable: 1,
    availabilityStatus: 'AVAILABLE',
    isFeatured: 0,
    rewardPointsCost: 200,
  },
  {
    id: 'prod_kawa_rose_lemonade',
    restaurantId: 'rest_kawa',
    categoryId: 'cat_kawa_signature',
    name: 'Rose Lemonade',
    description: 'Sparkling lemonade with rose water and fresh mint, served over ice.',
    priceCents: 5800,
    imageUrl: '/src/assets/images/beverage_rose_lemonade.jpg',
    dietaryTags: 'Refreshing',
    prepMinutes: 4,
    isAvailable: 1,
    availabilityStatus: 'AVAILABLE',
    isFeatured: 0,
    rewardPointsCost: 290,
  },
  {
    id: 'prod_kawa_spiced_drinking_choc',
    restaurantId: 'rest_kawa',
    categoryId: 'cat_kawa_signature',
    name: 'Spiced Drinking Chocolate',
    description: 'Rich dark drinking chocolate with cinnamon and a whisper of chilli.',
    priceCents: 6200,
    imageUrl: '/src/assets/images/beverage_spiced_drinking_choc.jpg',
    dietaryTags: 'Vegetarian',
    prepMinutes: 5,
    isAvailable: 1,
    availabilityStatus: 'AVAILABLE',
    isFeatured: 0,
    rewardPointsCost: 310,
  },
];

/**
 * Idempotently inserts the Step 3 catalog expansion products (6 for Café Lumière,
 * 10 for Maison Kawa) into existing databases if not already present.
 * Leaves all existing products, orders, tables, and settings completely intact.
 */
export function ensureStep3CatalogExpansion(db: Database.Database): void {
  const selectExisting = db.prepare(`SELECT 1 FROM products WHERE id = ?`);
  const insertProduct = db.prepare(
    `INSERT INTO products (
      id, restaurant_id, category_id, name, description, price_cents, image_url, dietary_tags, prep_minutes, is_available, availability_status, is_featured, reward_points_cost, translations_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const now = new Date().toISOString();

  for (const item of STEP_3_EXPANDED_PRODUCTS) {
    const existing = selectExisting.get(item.id);
    if (!existing) {
      const tr = SEEDED_PRODUCT_TRANSLATIONS[item.id];
      insertProduct.run(
        item.id,
        item.restaurantId,
        item.categoryId,
        item.name,
        item.description,
        item.priceCents,
        item.imageUrl,
        item.dietaryTags,
        item.prepMinutes,
        item.isAvailable,
        item.availabilityStatus,
        item.isFeatured,
        item.rewardPointsCost,
        tr ? JSON.stringify(tr) : null,
        now
      );
    }
  }

  // Backfill photos on legacy Maison Kawa items if missing
  db.prepare(
    `UPDATE products
     SET image_url = '/src/assets/images/coffee_mint_espresso_tonic.jpg'
     WHERE id = 'prod_kawa_mint_tonic' AND (image_url IS NULL OR image_url = '')`
  ).run();
  db.prepare(
    `UPDATE products
     SET image_url = '/src/assets/images/pastry_orange_blossom_brioche.jpg'
     WHERE id = 'prod_kawa_brioche' AND (image_url IS NULL OR image_url = '')`
  ).run();
}

/**
 * Idempotently ensures every active-QR table row has a persisted 32-char base64url
 * token matching its SHA-256 `qr_token_hash`. Runs at most once for legacy rows
 * that predated `qr_token_raw`; never touches already-synced or revoked rows.
 */
export function ensureTableQrTokensBackfilled(db: Database.Database): void {
  const now = new Date().toISOString();
  db.transaction(() => {
    const rows = db
      .prepare(
        `SELECT id, qr_token_hash, qr_token_raw
         FROM tables
         WHERE qr_token_hash IS NOT NULL`
      )
      .all() as Array<{
      id: string;
      qr_token_hash: string;
      qr_token_raw: string | null;
    }>;

    const updateStmt = db.prepare(
      `UPDATE tables
       SET qr_token_hash = ?, qr_token_raw = ?, qr_token_version = qr_token_version + 1, qr_rotated_at = ?
       WHERE id = ?`
    );

    for (const row of rows) {
      if (
        row.qr_token_raw &&
        row.qr_token_raw.length === 32 &&
        hashOpaqueToken(row.qr_token_raw) === row.qr_token_hash
      ) {
        continue;
      }
      const rawToken = generateCryptographicToken(24);
      const tokenHash = hashOpaqueToken(rawToken);
      updateStmt.run(tokenHash, rawToken, now, row.id);
    }
  }).immediate();
}

/**
 * Idempotently ensures the platform owner (SUPER_ADMIN) account exists so
 * multi-tenant onboarding & Cafés Management work on both fresh and migrated DBs.
 * Never overwrites an existing owner's password hash, must_change_password flag,
 * or token_version on restart or restore.
 */
export function ensurePlatformOwnerSeeded(
  db: Database.Database,
  initialOwnerPassword?: string
): void {
  const existing = db
    .prepare(`SELECT id FROM users WHERE email = 'owner@smartmenu.local'`)
    .get() as { id: string } | undefined;
  if (existing) {
    db.prepare(
      `UPDATE users SET is_active = 1, role = 'SUPER_ADMIN' WHERE email = 'owner@smartmenu.local'`
    ).run();
    return;
  }

  const now = new Date().toISOString();
  const hasExplicitPassword = Boolean(initialOwnerPassword && initialOwnerPassword.length >= 8);
  const resolvedPassword = hasExplicitPassword
    ? initialOwnerPassword!
    : generateTemporaryPassword(18);
  const mustChange = hasExplicitPassword ? 0 : 1;

  db.prepare(
    `INSERT OR IGNORE INTO users (
      id, restaurant_id, email, name, role, password_hash, is_active, token_version, totp_enabled, must_change_password, created_at
    ) VALUES (?, NULL, ?, ?, 'SUPER_ADMIN', ?, 1, 1, 0, ?, ?)`
  ).run(
    'usr_platform_owner',
    'owner@smartmenu.local',
    'Platform Owner',
    hashPassword(resolvedPassword),
    mustChange,
    now
  );
}

export const CAFE_ADMIN_HANDOVER_MIGRATION_ID = 'cafe_admin_first_login_handover_v1';
export const UNIQUE_TEMP_PASSWORDS_MIGRATION_ID = 'unique_temp_passwords_owner_recovery_v1';

/**
 * Strictly one-time migration assigning each existing Café Lumière and Maison Kawa
 * ADMIN account its own unique cryptographic temporary password with must_change_password = 1.
 * Tracked in schema_migrations so subsequent restarts never overwrite passwords.
 */
export function ensureExistingCafeAdminsHandover(
  db: Database.Database
): {
  applied: boolean;
  updatedCount: number;
  generatedCredentials: Array<{ userId: string; email: string; temporaryPassword: string }>;
} {
  const existing = db
    .prepare(`SELECT 1 FROM schema_migrations WHERE id = ?`)
    .get(CAFE_ADMIN_HANDOVER_MIGRATION_ID);
  if (existing) return { applied: false, updatedCount: 0, generatedCredentials: [] };

  const now = new Date().toISOString();
  return db
    .transaction(() => {
      const checkAgain = db
        .prepare(`SELECT 1 FROM schema_migrations WHERE id = ?`)
        .get(CAFE_ADMIN_HANDOVER_MIGRATION_ID);
      if (checkAgain) return { applied: false, updatedCount: 0, generatedCredentials: [] };

      const targets = db
        .prepare(
          `SELECT id, email FROM users
           WHERE role = 'ADMIN'
             AND (id IN ('usr_lum_admin', 'usr_kawa_admin')
                  OR restaurant_id IN ('rest_lumiere', 'rest_kawa'))`
        )
        .all() as Array<{ id: string; email: string }>;

      const updateUser = db.prepare(
        `UPDATE users
         SET password_hash = ?, must_change_password = 1, token_version = token_version + 1
         WHERE id = ? AND role = 'ADMIN'`
      );
      const revokeRefresh = db.prepare(
        `UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, ?) WHERE user_id = ?`
      );

      let updatedCount = 0;
      const generatedCredentials: Array<{
        userId: string;
        email: string;
        temporaryPassword: string;
      }> = [];
      for (const target of targets) {
        const tempPw = generateTemporaryPassword(16);
        const res = updateUser.run(hashPassword(tempPw), target.id);
        if (res.changes > 0) {
          updatedCount += res.changes;
          revokeRefresh.run(now, target.id);
          generatedCredentials.push({
            userId: target.id,
            email: target.email,
            temporaryPassword: tempPw,
          });
        }
      }

      db.prepare(`INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)`).run(
        CAFE_ADMIN_HANDOVER_MIGRATION_ID,
        now
      );

      return { applied: true, updatedCount, generatedCredentials };
    })
    .immediate();
}

