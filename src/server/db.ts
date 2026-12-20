import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export function assertSafeTestDbPath(dbPath: string, nodeEnv: string): void {
  if (nodeEnv !== 'test') return;
  const isMemory = dbPath === ':memory:';
  const base = path.basename(dbPath);
  const isExplicitTestFile = /^smartmenu_test(_[a-zA-Z0-9_-]+)?\.db$/.test(base);
  if (!isMemory && !isExplicitTestFile) {
    throw new Error(
      `Test DB guard rejected unsafe database path "${dbPath}" under NODE_ENV=test`
    );
  }
}

export function createDatabase(dbPath: string, nodeEnv: string): Database.Database {
  assertSafeTestDbPath(dbPath, nodeEnv);

  if (dbPath !== ':memory:') {
    const dir = path.dirname(path.resolve(dbPath));
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('temp_store = MEMORY');
  db.pragma('cache_size = -16000');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  applySchema(db);
  return db;
}

export function applySchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS restaurants (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      tagline TEXT NOT NULL DEFAULT '',
      currency TEXT NOT NULL DEFAULT 'TND',
      order_sequence INTEGER NOT NULL DEFAULT 0 CHECK (order_sequence >= 0),
      hide_out_of_stock INTEGER NOT NULL DEFAULT 0 CHECK (hide_out_of_stock IN (0, 1)),
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT REFERENCES restaurants(id),
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('SUPER_ADMIN', 'ADMIN', 'MANAGER', 'KITCHEN', 'WAITER')),
      password_hash TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      token_version INTEGER NOT NULL DEFAULT 1 CHECK (token_version >= 1),
      totp_secret TEXT,
      totp_enabled INTEGER NOT NULL DEFAULT 0 CHECK (totp_enabled IN (0, 1)),
      must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0, 1)),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_restaurant_access (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('ADMIN', 'MANAGER', 'KITCHEN', 'WAITER')),
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, restaurant_id)
    );

    CREATE TABLE IF NOT EXISTS refresh_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      restaurant_id TEXT REFERENCES restaurants(id) ON DELETE SET NULL,
      token_hash TEXT NOT NULL UNIQUE,
      family_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      replaced_by_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      image_url TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      translations_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      UNIQUE (restaurant_id, id),
      UNIQUE (restaurant_id, name)
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
      category_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
      image_url TEXT,
      dietary_tags TEXT NOT NULL DEFAULT '',
      prep_minutes INTEGER NOT NULL DEFAULT 12 CHECK (prep_minutes > 0),
      is_available INTEGER NOT NULL DEFAULT 1 CHECK (is_available IN (0, 1)),
      availability_status TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK (availability_status IN ('AVAILABLE', 'TEMPORARILY_UNAVAILABLE', 'OUT_OF_STOCK')),
      is_featured INTEGER NOT NULL DEFAULT 0 CHECK (is_featured IN (0, 1)),
      reward_points_cost INTEGER CHECK (reward_points_cost IS NULL OR reward_points_cost > 0),
      translations_json TEXT NOT NULL DEFAULT '{}',
      modifier_groups_json TEXT NOT NULL DEFAULT '[]',
      allergens_json TEXT NOT NULL DEFAULT '[]',
      nutrition_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      UNIQUE (restaurant_id, id),
      FOREIGN KEY (restaurant_id, category_id) REFERENCES categories(restaurant_id, id)
    );

    CREATE TABLE IF NOT EXISTS tables (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      area TEXT NOT NULL DEFAULT 'Main Room',
      seats INTEGER NOT NULL DEFAULT 4 CHECK (seats > 0),
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      is_demo_showcase INTEGER NOT NULL DEFAULT 0 CHECK (is_demo_showcase IN (0, 1)),
      qr_token_hash TEXT UNIQUE,
      qr_token_raw TEXT,
      qr_token_version INTEGER NOT NULL DEFAULT 1 CHECK (qr_token_version >= 1),
      qr_rotated_at TEXT,
      created_at TEXT NOT NULL,
      UNIQUE (restaurant_id, id),
      UNIQUE (restaurant_id, label)
    );

    CREATE TABLE IF NOT EXISTS table_sessions (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
      table_id TEXT NOT NULL,
      started_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      ended_at TEXT,
      ended_reason TEXT CHECK (ended_reason IN ('PAID', 'RELEASED', 'EXPIRED', 'REVOKED') OR ended_reason IS NULL),
      UNIQUE (restaurant_id, id),
      FOREIGN KEY (restaurant_id, table_id) REFERENCES tables(restaurant_id, id)
    );

    CREATE TABLE IF NOT EXISTS loyalty_accounts (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
      identifier_normalized TEXT NOT NULL,
      identifier_display TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      points_balance INTEGER NOT NULL DEFAULT 0 CHECK (points_balance >= 0),
      lifetime_points_earned INTEGER NOT NULL DEFAULT 0 CHECK (lifetime_points_earned >= 0),
      lifetime_points_redeemed INTEGER NOT NULL DEFAULT 0 CHECK (lifetime_points_redeemed >= 0),
      visits_count INTEGER NOT NULL DEFAULT 0 CHECK (visits_count >= 0),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (restaurant_id, id),
      UNIQUE (restaurant_id, identifier_normalized)
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
      table_id TEXT NOT NULL,
      table_session_id TEXT NOT NULL,
      order_number INTEGER NOT NULL CHECK (order_number > 0),
      status TEXT NOT NULL CHECK (status IN ('PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'SERVED', 'CANCELLED')),
      total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
      customer_notes TEXT NOT NULL DEFAULT '',
      ordering_mode TEXT NOT NULL DEFAULT 'DINE_IN' CHECK (ordering_mode IN ('DINE_IN', 'TAKEAWAY', 'PICKUP', 'DELIVERY')),
      delivery_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (delivery_fee_cents >= 0),
      customer_name TEXT NOT NULL DEFAULT '',
      customer_phone TEXT NOT NULL DEFAULT '',
      pickup_info TEXT NOT NULL DEFAULT '',
      currency_snapshot TEXT NOT NULL DEFAULT 'TND',
      payment_method TEXT NOT NULL DEFAULT 'CASH_ON_DELIVERY' CHECK (payment_method IN ('CASH_ON_DELIVERY', 'CARD_ON_DELIVERY', 'DEMO_CARD', 'ONLINE_CARD')),
      payment_status TEXT NOT NULL DEFAULT 'UNPAID' CHECK (payment_status IN ('UNPAID', 'PENDING', 'PAID', 'FAILED')),
      payment_gateway TEXT CHECK (payment_gateway IN ('KONNECT', 'STRIPE') OR payment_gateway IS NULL),
      payment_reference TEXT,
      payment_updated_at TEXT,
      loyalty_account_id TEXT,
      loyalty_points_earned INTEGER NOT NULL DEFAULT 0 CHECK (loyalty_points_earned >= 0),
      loyalty_points_redeemed INTEGER NOT NULL DEFAULT 0 CHECK (loyalty_points_redeemed >= 0),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      ready_at TEXT,
      UNIQUE (restaurant_id, order_number),
      UNIQUE (restaurant_id, id),
      FOREIGN KEY (restaurant_id, table_id) REFERENCES tables(restaurant_id, id),
      FOREIGN KEY (restaurant_id, table_session_id) REFERENCES table_sessions(restaurant_id, id)
    );

    CREATE TABLE IF NOT EXISTS payment_sessions (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
      order_id TEXT NOT NULL,
      table_session_id TEXT NOT NULL,
      gateway TEXT NOT NULL CHECK (gateway IN ('KONNECT', 'STRIPE')),
      mode TEXT NOT NULL CHECK (mode IN ('TEST', 'LIVE')),
      amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
      currency TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('PENDING', 'PAID', 'FAILED')),
      gateway_ref TEXT NOT NULL,
      checkout_url TEXT NOT NULL,
      provider_kind TEXT NOT NULL CHECK (provider_kind IN ('SANDBOX_SIMULATOR', 'LIVE_API')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (restaurant_id, order_id) REFERENCES orders(restaurant_id, id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL,
      product_name_snapshot TEXT NOT NULL,
      unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0),
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      notes TEXT NOT NULL DEFAULT '',
      modifiers_json TEXT NOT NULL DEFAULT '[]',
      line_total_cents INTEGER NOT NULL CHECK (line_total_cents >= 0),
      is_loyalty_reward INTEGER NOT NULL DEFAULT 0 CHECK (is_loyalty_reward IN (0, 1)),
      FOREIGN KEY (restaurant_id, product_id) REFERENCES products(restaurant_id, id)
    );

    CREATE TABLE IF NOT EXISTS loyalty_transactions (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
      loyalty_account_id TEXT NOT NULL,
      order_id TEXT,
      type TEXT NOT NULL CHECK (type IN ('EARN', 'REDEEM', 'ADJUST')),
      points_delta INTEGER NOT NULL,
      balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (restaurant_id, loyalty_account_id) REFERENCES loyalty_accounts(restaurant_id, id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS idempotency_keys (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
      table_session_id TEXT NOT NULL,
      idempotency_key TEXT NOT NULL,
      request_hash TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('IN_PROGRESS', 'COMPLETED')),
      response_status INTEGER,
      response_body TEXT,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      UNIQUE (restaurant_id, table_session_id, idempotency_key),
      FOREIGN KEY (restaurant_id, table_session_id) REFERENCES table_sessions(restaurant_id, id)
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT,
      actor_type TEXT NOT NULL,
      actor_id TEXT,
      action TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT,
      ip_address TEXT,
      metadata_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS restaurant_settings (
      restaurant_id TEXT PRIMARY KEY REFERENCES restaurants(id) ON DELETE CASCADE,
      business_type TEXT NOT NULL DEFAULT 'coffee_shop',
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'TEMPORARILY_CLOSED', 'INACTIVE')),
      description TEXT NOT NULL DEFAULT '',
      logo_url TEXT,
      cover_url TEXT,
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      website TEXT NOT NULL DEFAULT '',
      social_links_json TEXT NOT NULL DEFAULT '{}',
      show_name INTEGER NOT NULL DEFAULT 1 CHECK (show_name IN (0, 1)),
      show_description INTEGER NOT NULL DEFAULT 1 CHECK (show_description IN (0, 1)),
      show_address INTEGER NOT NULL DEFAULT 1 CHECK (show_address IN (0, 1)),
      show_phone INTEGER NOT NULL DEFAULT 1 CHECK (show_phone IN (0, 1)),
      show_social_links INTEGER NOT NULL DEFAULT 1 CHECK (show_social_links IN (0, 1)),
      welcome_message TEXT NOT NULL DEFAULT '',
      announcement_message TEXT NOT NULL DEFAULT '',
      timezone TEXT NOT NULL DEFAULT 'Africa/Tunis',
      default_language TEXT NOT NULL DEFAULT 'en' CHECK (default_language IN ('en', 'fr', 'ar')),
      enabled_languages_json TEXT NOT NULL DEFAULT '["en","fr","ar"]',
      currency_decimals INTEGER NOT NULL DEFAULT 3 CHECK (currency_decimals IN (2, 3)),
      appearance_json TEXT NOT NULL DEFAULT '{}',
      enabled_modes_json TEXT NOT NULL DEFAULT '["DINE_IN","TAKEAWAY"]',
      allow_customer_notes INTEGER NOT NULL DEFAULT 1 CHECK (allow_customer_notes IN (0, 1)),
      allow_multiple_orders INTEGER NOT NULL DEFAULT 1 CHECK (allow_multiple_orders IN (0, 1)),
      auto_confirm_orders INTEGER NOT NULL DEFAULT 0 CHECK (auto_confirm_orders IN (0, 1)),
      min_order_cents INTEGER NOT NULL DEFAULT 0 CHECK (min_order_cents >= 0),
      default_prep_minutes INTEGER NOT NULL DEFAULT 4 CHECK (default_prep_minutes > 0),
      allow_customer_cancel INTEGER NOT NULL DEFAULT 0 CHECK (allow_customer_cancel IN (0, 1)),
      allow_customer_modify INTEGER NOT NULL DEFAULT 0 CHECK (allow_customer_modify IN (0, 1)),
      customer_info_config_json TEXT NOT NULL DEFAULT '{}',
      visible_statuses_json TEXT NOT NULL DEFAULT '["PENDING","CONFIRMED","PREPARING","READY","SERVED","CANCELLED"]',
      closed_ordering_policy TEXT NOT NULL DEFAULT 'BLOCK_ORDERS' CHECK (closed_ordering_policy IN ('BLOCK_ORDERS', 'BROWSE_ONLY')),
      loyalty_enabled INTEGER NOT NULL DEFAULT 1 CHECK (loyalty_enabled IN (0, 1)),
      payment_settings_json TEXT NOT NULL DEFAULT '{}',
      delivery_enabled INTEGER NOT NULL DEFAULT 0 CHECK (delivery_enabled IN (0, 1)),
      delivery_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (delivery_fee_cents >= 0),
      delivery_estimated_minutes INTEGER NOT NULL DEFAULT 30 CHECK (delivery_estimated_minutes > 0),
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS business_hours (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
      day_of_week INTEGER NOT NULL CHECK (day_of_week >= 0 AND day_of_week <= 6),
      is_open INTEGER NOT NULL DEFAULT 1 CHECK (is_open IN (0, 1)),
      open_time TEXT NOT NULL DEFAULT '07:00',
      close_time TEXT NOT NULL DEFAULT '22:00',
      break_start TEXT,
      break_end TEXT,
      is_overnight INTEGER NOT NULL DEFAULT 0 CHECK (is_overnight IN (0, 1)),
      UNIQUE (restaurant_id, day_of_week)
    );

    CREATE TABLE IF NOT EXISTS restaurant_holidays (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
      date_iso TEXT NOT NULL,
      end_date_iso TEXT,
      label TEXT NOT NULL,
      is_closed INTEGER NOT NULL DEFAULT 1 CHECK (is_closed IN (0, 1)),
      open_time TEXT,
      close_time TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_products_tenant_cat ON products (restaurant_id, category_id);
    CREATE INDEX IF NOT EXISTS idx_orders_tenant_status ON orders (restaurant_id, status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_orders_tenant_created ON orders (restaurant_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_orders_session ON orders (restaurant_id, table_session_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items (restaurant_id, order_id);
    CREATE INDEX IF NOT EXISTS idx_idempotency_cleanup ON idempotency_keys (restaurant_id, status, expires_at);
    CREATE INDEX IF NOT EXISTS idx_sessions_tenant_table ON table_sessions (restaurant_id, table_id, ended_at);
    CREATE INDEX IF NOT EXISTS idx_tables_qr_hash ON tables (qr_token_hash);
    CREATE INDEX IF NOT EXISTS idx_audit_tenant ON audit_logs (restaurant_id, created_at DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_loyalty_tenant_updated ON loyalty_accounts (restaurant_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_loyalty_tx_account ON loyalty_transactions (restaurant_id, loyalty_account_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_holidays_tenant_date ON restaurant_holidays (restaurant_id, date_iso);
    CREATE INDEX IF NOT EXISTS idx_payment_sessions_order ON payment_sessions (restaurant_id, order_id, created_at DESC);
  `);

  const categoryColumns = db.prepare(`PRAGMA table_info(categories)`).all() as Array<{ name: string }>;
  if (!categoryColumns.some((col) => col.name === 'description')) {
    db.exec(`ALTER TABLE categories ADD COLUMN description TEXT NOT NULL DEFAULT '';`);
  }
  if (!categoryColumns.some((col) => col.name === 'image_url')) {
    db.exec(`ALTER TABLE categories ADD COLUMN image_url TEXT;`);
  }
  if (!categoryColumns.some((col) => col.name === 'is_active')) {
    db.exec(`ALTER TABLE categories ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1));`);
  }
  if (!categoryColumns.some((col) => col.name === 'translations_json')) {
    db.exec(`ALTER TABLE categories ADD COLUMN translations_json TEXT NOT NULL DEFAULT '{}';`);
  }

  const productColumns = db.prepare(`PRAGMA table_info(products)`).all() as Array<{ name: string }>;
  if (!productColumns.some((col) => col.name === 'reward_points_cost')) {
    db.exec(
      `ALTER TABLE products ADD COLUMN reward_points_cost INTEGER CHECK (reward_points_cost IS NULL OR reward_points_cost > 0);`
    );
  }
  if (!productColumns.some((col) => col.name === 'availability_status')) {
    db.exec(
      `ALTER TABLE products ADD COLUMN availability_status TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK (availability_status IN ('AVAILABLE', 'TEMPORARILY_UNAVAILABLE', 'OUT_OF_STOCK'));`
    );
    db.exec(`UPDATE products SET availability_status = CASE WHEN is_available = 1 THEN 'AVAILABLE' ELSE 'OUT_OF_STOCK' END;`);
  }
  if (!productColumns.some((col) => col.name === 'is_featured')) {
    db.exec(`ALTER TABLE products ADD COLUMN is_featured INTEGER NOT NULL DEFAULT 0 CHECK (is_featured IN (0, 1));`);
  }
  if (!productColumns.some((col) => col.name === 'translations_json')) {
    db.exec(`ALTER TABLE products ADD COLUMN translations_json TEXT NOT NULL DEFAULT '{}';`);
  }
  if (!productColumns.some((col) => col.name === 'modifier_groups_json')) {
    db.exec(`ALTER TABLE products ADD COLUMN modifier_groups_json TEXT NOT NULL DEFAULT '[]';`);
  }
  if (!productColumns.some((col) => col.name === 'allergens_json')) {
    db.exec(`ALTER TABLE products ADD COLUMN allergens_json TEXT NOT NULL DEFAULT '[]';`);
  }
  if (!productColumns.some((col) => col.name === 'nutrition_json')) {
    db.exec(`ALTER TABLE products ADD COLUMN nutrition_json TEXT NOT NULL DEFAULT '{}';`);
  }

  const userColumns = db.prepare(`PRAGMA table_info(users)`).all() as Array<{ name: string }>;
  if (!userColumns.some((col) => col.name === 'must_change_password')) {
    db.exec(
      `ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0, 1));`
    );
  }

  const tableColumns = db.prepare(`PRAGMA table_info(tables)`).all() as Array<{ name: string }>;
  if (!tableColumns.some((col) => col.name === 'area')) {
    db.exec(`ALTER TABLE tables ADD COLUMN area TEXT NOT NULL DEFAULT 'Main Room';`);
  }
  if (!tableColumns.some((col) => col.name === 'qr_token_raw')) {
    db.exec(`ALTER TABLE tables ADD COLUMN qr_token_raw TEXT;`);
  }

  const orderColumns = db.prepare(`PRAGMA table_info(orders)`).all() as Array<{ name: string }>;
  if (!orderColumns.some((col) => col.name === 'ready_at')) {
    db.exec(`ALTER TABLE orders ADD COLUMN ready_at TEXT;`);
  }
  if (!orderColumns.some((col) => col.name === 'loyalty_account_id')) {
    db.exec(`ALTER TABLE orders ADD COLUMN loyalty_account_id TEXT;`);
  }
  if (!orderColumns.some((col) => col.name === 'loyalty_points_earned')) {
    db.exec(
      `ALTER TABLE orders ADD COLUMN loyalty_points_earned INTEGER NOT NULL DEFAULT 0 CHECK (loyalty_points_earned >= 0);`
    );
  }
  if (!orderColumns.some((col) => col.name === 'loyalty_points_redeemed')) {
    db.exec(
      `ALTER TABLE orders ADD COLUMN loyalty_points_redeemed INTEGER NOT NULL DEFAULT 0 CHECK (loyalty_points_redeemed >= 0);`
    );
  }
  if (!orderColumns.some((col) => col.name === 'ordering_mode')) {
    db.exec(
      `ALTER TABLE orders ADD COLUMN ordering_mode TEXT NOT NULL DEFAULT 'DINE_IN' CHECK (ordering_mode IN ('DINE_IN', 'TAKEAWAY', 'PICKUP'));`
    );
  }
  if (!orderColumns.some((col) => col.name === 'customer_name')) {
    db.exec(`ALTER TABLE orders ADD COLUMN customer_name TEXT NOT NULL DEFAULT '';`);
  }
  if (!orderColumns.some((col) => col.name === 'customer_phone')) {
    db.exec(`ALTER TABLE orders ADD COLUMN customer_phone TEXT NOT NULL DEFAULT '';`);
  }
  if (!orderColumns.some((col) => col.name === 'pickup_info')) {
    db.exec(`ALTER TABLE orders ADD COLUMN pickup_info TEXT NOT NULL DEFAULT '';`);
  }
  if (!orderColumns.some((col) => col.name === 'currency_snapshot')) {
    db.exec(`ALTER TABLE orders ADD COLUMN currency_snapshot TEXT NOT NULL DEFAULT 'TND';`);
  }
  if (!orderColumns.some((col) => col.name === 'payment_method')) {
    db.exec(`ALTER TABLE orders ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'CASH_ON_DELIVERY';`);
  }
  if (!orderColumns.some((col) => col.name === 'payment_status')) {
    db.exec(`ALTER TABLE orders ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'UNPAID';`);
  }
  if (!orderColumns.some((col) => col.name === 'payment_gateway')) {
    db.exec(`ALTER TABLE orders ADD COLUMN payment_gateway TEXT;`);
  }
  if (!orderColumns.some((col) => col.name === 'payment_reference')) {
    db.exec(`ALTER TABLE orders ADD COLUMN payment_reference TEXT;`);
  }
  if (!orderColumns.some((col) => col.name === 'payment_updated_at')) {
    db.exec(`ALTER TABLE orders ADD COLUMN payment_updated_at TEXT;`);
  }
  if (!orderColumns.some((col) => col.name === 'vat_rate_percent')) {
    db.exec(`ALTER TABLE orders ADD COLUMN vat_rate_percent REAL;`);
  }
  if (!orderColumns.some((col) => col.name === 'service_fee_rate_percent')) {
    db.exec(`ALTER TABLE orders ADD COLUMN service_fee_rate_percent REAL;`);
  }
  if (!orderColumns.some((col) => col.name === 'tax_cents')) {
    db.exec(`ALTER TABLE orders ADD COLUMN tax_cents INTEGER;`);
  }
  if (!orderColumns.some((col) => col.name === 'service_fee_cents')) {
    db.exec(`ALTER TABLE orders ADD COLUMN service_fee_cents INTEGER;`);
  }
  if (!orderColumns.some((col) => col.name === 'pre_tax_cents')) {
    db.exec(`ALTER TABLE orders ADD COLUMN pre_tax_cents INTEGER;`);
  }

  // Ensure legacy orders tables allow DELIVERY ordering_mode
  const ordersTableDdl = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'orders'`)
    .get() as { sql?: string } | undefined;
  if (
    ordersTableDdl?.sql &&
    !ordersTableDdl.sql.includes("'DELIVERY'")
  ) {
    db.pragma('foreign_keys = OFF');
    db.transaction(() => {
      db.exec(`
        CREATE TABLE orders_new (
          id TEXT PRIMARY KEY,
          restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
          table_id TEXT NOT NULL,
          table_session_id TEXT NOT NULL,
          order_number INTEGER NOT NULL CHECK (order_number > 0),
          status TEXT NOT NULL CHECK (status IN ('PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'SERVED', 'CANCELLED')),
          total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
          customer_notes TEXT NOT NULL DEFAULT '',
          ordering_mode TEXT NOT NULL DEFAULT 'DINE_IN' CHECK (ordering_mode IN ('DINE_IN', 'TAKEAWAY', 'PICKUP', 'DELIVERY')),
          delivery_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (delivery_fee_cents >= 0),
          customer_name TEXT NOT NULL DEFAULT '',
          customer_phone TEXT NOT NULL DEFAULT '',
          pickup_info TEXT NOT NULL DEFAULT '',
          currency_snapshot TEXT NOT NULL DEFAULT 'TND',
          payment_method TEXT NOT NULL DEFAULT 'CASH_ON_DELIVERY' CHECK (payment_method IN ('CASH_ON_DELIVERY', 'CARD_ON_DELIVERY', 'DEMO_CARD', 'ONLINE_CARD')),
          payment_status TEXT NOT NULL DEFAULT 'UNPAID' CHECK (payment_status IN ('UNPAID', 'PENDING', 'PAID', 'FAILED')),
          payment_gateway TEXT CHECK (payment_gateway IN ('KONNECT', 'STRIPE') OR payment_gateway IS NULL),
          payment_reference TEXT,
          payment_updated_at TEXT,
          vat_rate_percent REAL,
          service_fee_rate_percent REAL,
          tax_cents INTEGER,
          service_fee_cents INTEGER,
          pre_tax_cents INTEGER,
          loyalty_account_id TEXT,
          loyalty_points_earned INTEGER NOT NULL DEFAULT 0 CHECK (loyalty_points_earned >= 0),
          loyalty_points_redeemed INTEGER NOT NULL DEFAULT 0 CHECK (loyalty_points_redeemed >= 0),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          ready_at TEXT,
          UNIQUE (restaurant_id, order_number),
          UNIQUE (restaurant_id, id),
          FOREIGN KEY (restaurant_id, table_id) REFERENCES tables(restaurant_id, id),
          FOREIGN KEY (restaurant_id, table_session_id) REFERENCES table_sessions(restaurant_id, id)
        );
        INSERT INTO orders_new (
          id, restaurant_id, table_id, table_session_id, order_number, status, total_cents, customer_notes,
          ordering_mode, delivery_fee_cents, customer_name, customer_phone, pickup_info, currency_snapshot, payment_method,
          payment_status, payment_gateway, payment_reference, payment_updated_at,
          vat_rate_percent, service_fee_rate_percent, tax_cents, service_fee_cents, pre_tax_cents,
          loyalty_account_id, loyalty_points_earned, loyalty_points_redeemed, created_at, updated_at, ready_at
        )
        SELECT
          id, restaurant_id, table_id, table_session_id, order_number, status, total_cents, customer_notes,
          ordering_mode, 0, customer_name, customer_phone, pickup_info, currency_snapshot, payment_method,
          payment_status, payment_gateway, payment_reference, payment_updated_at,
          vat_rate_percent, service_fee_rate_percent, tax_cents, service_fee_cents, pre_tax_cents,
          loyalty_account_id, loyalty_points_earned, loyalty_points_redeemed, created_at, updated_at, ready_at
        FROM orders;
        DROP TABLE orders;
        ALTER TABLE orders_new RENAME TO orders;
        CREATE INDEX IF NOT EXISTS idx_orders_tenant_status ON orders (restaurant_id, status, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_orders_tenant_created ON orders (restaurant_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_orders_session ON orders (restaurant_id, table_session_id, created_at DESC);
      `);
    }).immediate();
    db.pragma('foreign_keys = ON');
  }

  const orderItemColumns = db.prepare(`PRAGMA table_info(order_items)`).all() as Array<{ name: string }>;
  if (!orderItemColumns.some((col) => col.name === 'is_loyalty_reward')) {
    db.exec(
      `ALTER TABLE order_items ADD COLUMN is_loyalty_reward INTEGER NOT NULL DEFAULT 0 CHECK (is_loyalty_reward IN (0, 1));`
    );
  }
  if (!orderItemColumns.some((col) => col.name === 'modifiers_json')) {
    db.exec(
      `ALTER TABLE order_items ADD COLUMN modifiers_json TEXT NOT NULL DEFAULT '[]';`
    );
  }

  const restaurantColumns = db.prepare(`PRAGMA table_info(restaurants)`).all() as Array<{ name: string }>;
  if (!restaurantColumns.some((col) => col.name === 'hide_out_of_stock')) {
    db.exec(
      `ALTER TABLE restaurants ADD COLUMN hide_out_of_stock INTEGER NOT NULL DEFAULT 0 CHECK (hide_out_of_stock IN (0, 1));`
    );
  }
  if (!restaurantColumns.some((col) => col.name === 'is_active')) {
    db.exec(
      `ALTER TABLE restaurants ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1));`
    );
  }

  const refreshColumns = db.prepare(`PRAGMA table_info(refresh_tokens)`).all() as Array<{ name: string }>;
  if (!refreshColumns.some((col) => col.name === 'restaurant_id')) {
    db.exec(
      `ALTER TABLE refresh_tokens ADD COLUMN restaurant_id TEXT REFERENCES restaurants(id) ON DELETE SET NULL;`
    );
  }

  const settingsColumns = db.prepare(`PRAGMA table_info(restaurant_settings)`).all() as Array<{ name: string }>;
  if (!settingsColumns.some((col) => col.name === 'payment_settings_json')) {
    db.exec(
      `ALTER TABLE restaurant_settings ADD COLUMN payment_settings_json TEXT NOT NULL DEFAULT '{}';`
    );
  }
  if (!settingsColumns.some((col) => col.name === 'vat_rate_percent')) {
    db.exec(
      `ALTER TABLE restaurant_settings ADD COLUMN vat_rate_percent REAL NOT NULL DEFAULT 19.0;`
    );
  }
  if (!settingsColumns.some((col) => col.name === 'service_fee_rate_percent')) {
    db.exec(
      `ALTER TABLE restaurant_settings ADD COLUMN service_fee_rate_percent REAL NOT NULL DEFAULT 0.0;`
    );
  }
  if (!settingsColumns.some((col) => col.name === 'tax_number')) {
    db.exec(
      `ALTER TABLE restaurant_settings ADD COLUMN tax_number TEXT NOT NULL DEFAULT '';`
    );
  }
  if (!settingsColumns.some((col) => col.name === 'delivery_enabled')) {
    db.exec(
      `ALTER TABLE restaurant_settings ADD COLUMN delivery_enabled INTEGER NOT NULL DEFAULT 0 CHECK (delivery_enabled IN (0, 1));`
    );
  }
  if (!settingsColumns.some((col) => col.name === 'delivery_fee_cents')) {
    db.exec(
      `ALTER TABLE restaurant_settings ADD COLUMN delivery_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (delivery_fee_cents >= 0);`
    );
  }
  if (!settingsColumns.some((col) => col.name === 'delivery_estimated_minutes')) {
    db.exec(
      `ALTER TABLE restaurant_settings ADD COLUMN delivery_estimated_minutes INTEGER NOT NULL DEFAULT 30 CHECK (delivery_estimated_minutes > 0);`
    );
  }

  // Idempotently seed default matricule fiscal (tax/VAT number) for Lumière and Kawa if empty
  db.exec(`UPDATE restaurant_settings SET tax_number = '1428570/M/A/M/000' WHERE (restaurant_id = 'rest_lumiere' OR restaurant_id LIKE '%lumiere%') AND (tax_number IS NULL OR tax_number = '');`);
  db.exec(`UPDATE restaurant_settings SET tax_number = '2345678/B/P/M/000' WHERE (restaurant_id = 'rest_kawa' OR restaurant_id LIKE '%kawa%') AND (tax_number IS NULL OR tax_number = '');`);

  // Ensure consistent "Table N" capitalisation everywhere in tables table
  db.exec(`UPDATE tables SET label = 'Table ' || SUBSTR(label, 7) WHERE label LIKE 'table %';`);
}

export interface AuditInput {
  restaurantId: string | null;
  actorType: 'STAFF' | 'TABLE_SESSION' | 'SYSTEM';
  actorId: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  ipAddress?: string | null;
  metadata?: Record<string, unknown>;
}

const AUDIT_REDACTED_KEYS = new Set([
  'password',
  'passwordhash',
  'token',
  'qrtoken',
  'resettoken',
  'totpsecret',
  'refreshtoken',
  'accesstoken',
  'secretkey',
  'apikey',
  'temporarypassword',
  'temporaryadminpassword',
  'newpassword',
  'currentpassword',
]);

function sanitizeAuditMetadata(meta?: Record<string, unknown>): string | null {
  if (!meta) return null;
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    clean[k] = AUDIT_REDACTED_KEYS.has(k.toLowerCase()) ? '[REDACTED]' : v;
  }
  return JSON.stringify(clean);
}

export function writeAuditLog(db: Database.Database, input: AuditInput): void {
  db.prepare(
    `INSERT INTO audit_logs (
      id, restaurant_id, actor_type, actor_id, action, resource_type, resource_id, ip_address, metadata_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `aud_${crypto.randomUUID()}`,
    input.restaurantId,
    input.actorType,
    input.actorId,
    input.action,
    input.resourceType,
    input.resourceId ?? null,
    input.ipAddress ?? null,
    sanitizeAuditMetadata(input.metadata),
    new Date().toISOString()
  );
}

export function exportDatabaseState(db: Database.Database) {
  return {
    restaurants: db.prepare('SELECT * FROM restaurants').all(),
    users: db.prepare('SELECT * FROM users').all(),
    user_restaurant_access: db.prepare('SELECT * FROM user_restaurant_access').all(),
    categories: db.prepare('SELECT * FROM categories').all(),
    products: db.prepare('SELECT * FROM products').all(),
    tables: db.prepare('SELECT * FROM tables').all(),
    table_sessions: db.prepare('SELECT * FROM table_sessions').all(),
    loyalty_accounts: db.prepare('SELECT * FROM loyalty_accounts').all(),
    orders: db.prepare('SELECT * FROM orders').all(),
    order_items: db.prepare('SELECT * FROM order_items').all(),
    payment_sessions: db.prepare('SELECT * FROM payment_sessions').all(),
    idempotency_keys: db.prepare('SELECT * FROM idempotency_keys').all(),
    audit_logs: db.prepare('SELECT * FROM audit_logs').all(),
    restaurant_settings: db.prepare('SELECT * FROM restaurant_settings').all(),
    business_hours: db.prepare('SELECT * FROM business_hours').all(),
    restaurant_holidays: db.prepare('SELECT * FROM restaurant_holidays').all(),
    schema_migrations: db.prepare('SELECT * FROM schema_migrations').all(),
  };
}

export function restoreDatabaseState(db: Database.Database, state: any): boolean {
  if (!state || typeof state !== 'object') return false;
  const RECOVERY_MIGRATION_ID = 'unique_temp_passwords_owner_recovery_v1';
  db.transaction(() => {
    const existingRefreshTokens = db.prepare('SELECT * FROM refresh_tokens').all() as Array<Record<string, unknown>>;
    const existingRecoveryMigration = db
      .prepare(`SELECT id, applied_at FROM schema_migrations WHERE id = ?`)
      .get(RECOVERY_MIGRATION_ID) as { id: string; applied_at: string } | undefined;
    const incomingMigrations = Array.isArray(state.schema_migrations) ? state.schema_migrations : [];
    const incomingHasRecoveryMigration = incomingMigrations.some(
      (sm: any) => sm && sm.id === RECOVERY_MIGRATION_ID
    );
    const shouldPreserveLiveCredentials = Boolean(
      existingRecoveryMigration && !incomingHasRecoveryMigration
    );
    const preservedUsersById = new Map<
      string,
      {
        password_hash: string;
        must_change_password: number;
        token_version: number;
        is_active: number;
        role: string;
        email: string;
      }
    >();
    if (shouldPreserveLiveCredentials) {
      const liveUsers = db
        .prepare(
          `SELECT id, email, password_hash, must_change_password, token_version, is_active, role FROM users`
        )
        .all() as Array<{
          id: string;
          email: string;
          password_hash: string;
          must_change_password: number;
          token_version: number;
          is_active: number;
          role: string;
        }>;
      for (const lu of liveUsers) {
        preservedUsersById.set(lu.id, lu);
      }
    }

    db.exec('DELETE FROM payment_sessions');
    db.exec('DELETE FROM order_items');
    db.exec('DELETE FROM orders');
    db.exec('DELETE FROM idempotency_keys');
    db.exec('DELETE FROM loyalty_transactions');
    db.exec('DELETE FROM loyalty_accounts');
    db.exec('DELETE FROM table_sessions');
    db.exec('DELETE FROM tables');
    db.exec('DELETE FROM products');
    db.exec('DELETE FROM categories');
    db.exec('DELETE FROM business_hours');
    db.exec('DELETE FROM restaurant_holidays');
    db.exec('DELETE FROM restaurant_settings');
    db.exec('DELETE FROM user_restaurant_access');
    db.exec('DELETE FROM refresh_tokens');
    db.exec('DELETE FROM password_resets');
    db.exec('DELETE FROM audit_logs');
    db.exec('DELETE FROM users');
    db.exec('DELETE FROM restaurants');
    db.exec('DELETE FROM schema_migrations');

    const restoredRestaurantIds = new Set<string>();
    for (const r of state.restaurants || []) {
      db.prepare(`INSERT INTO restaurants (id, slug, name, tagline, currency, order_sequence, hide_out_of_stock, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(r.id, r.slug, r.name, r.tagline, r.currency, r.order_sequence, r.hide_out_of_stock, r.is_active, r.created_at);
      if (typeof r.id === 'string') restoredRestaurantIds.add(r.id);
    }
    const restoredUserIds = new Set<string>();
    for (const u of state.users || []) {
      const preserved = shouldPreserveLiveCredentials ? preservedUsersById.get(u.id) : undefined;
      db.prepare(`INSERT INTO users (id, restaurant_id, email, name, role, password_hash, is_active, token_version, totp_secret, totp_enabled, must_change_password, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        u.id,
        u.restaurant_id,
        preserved ? preserved.email : u.email,
        u.name,
        preserved ? preserved.role : u.role,
        preserved ? preserved.password_hash : u.password_hash,
        preserved ? preserved.is_active : u.is_active,
        preserved ? preserved.token_version : u.token_version,
        u.totp_secret,
        u.totp_enabled,
        preserved ? preserved.must_change_password : u.must_change_password === 1 ? 1 : 0,
        u.created_at
      );
      if (typeof u.id === 'string') restoredUserIds.add(u.id);
    }
    for (const rt of existingRefreshTokens) {
      if (typeof rt.user_id === 'string' && restoredUserIds.has(rt.user_id)) {
        const restId =
          typeof rt.restaurant_id === 'string' && restoredRestaurantIds.has(rt.restaurant_id)
            ? rt.restaurant_id
            : null;
        db.prepare(`INSERT OR IGNORE INTO refresh_tokens (id, user_id, restaurant_id, token_hash, family_id, expires_at, revoked_at, replaced_by_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
          rt.id, rt.user_id, restId, rt.token_hash, rt.family_id, rt.expires_at, rt.revoked_at, rt.replaced_by_id, rt.created_at
        );
      }
    }
    for (const ura of state.user_restaurant_access || []) {
      db.prepare(`INSERT INTO user_restaurant_access (user_id, restaurant_id, role, created_at) VALUES (?, ?, ?, ?)`).run(ura.user_id, ura.restaurant_id, ura.role, ura.created_at);
    }
    for (const c of state.categories || []) {
      db.prepare(`INSERT INTO categories (id, restaurant_id, name, description, image_url, sort_order, is_active, translations_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(c.id, c.restaurant_id, c.name, c.description, c.image_url, c.sort_order, c.is_active, c.translations_json, c.created_at);
    }
    for (const p of state.products || []) {
      db.prepare(`INSERT INTO products (id, restaurant_id, category_id, name, description, price_cents, image_url, dietary_tags, prep_minutes, is_available, availability_status, is_featured, reward_points_cost, translations_json, modifier_groups_json, allergens_json, nutrition_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(p.id, p.restaurant_id, p.category_id, p.name, p.description, p.price_cents, p.image_url, p.dietary_tags, p.prep_minutes, p.is_available, p.availability_status, p.is_featured, p.reward_points_cost, p.translations_json, p.modifier_groups_json ?? '[]', p.allergens_json ?? '[]', p.nutrition_json ?? '{}', p.created_at);
    }
    for (const t of state.tables || []) {
      db.prepare(`INSERT INTO tables (id, restaurant_id, label, area, seats, is_active, is_demo_showcase, qr_token_hash, qr_token_raw, qr_token_version, qr_rotated_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(t.id, t.restaurant_id, t.label, t.area, t.seats, t.is_active, t.is_demo_showcase, t.qr_token_hash, t.qr_token_raw, t.qr_token_version, t.qr_rotated_at, t.created_at);
    }
    for (const ts of state.table_sessions || []) {
      db.prepare(`INSERT INTO table_sessions (id, restaurant_id, table_id, started_at, expires_at, ended_at, ended_reason) VALUES (?, ?, ?, ?, ?, ?, ?)`).run(ts.id, ts.restaurant_id, ts.table_id, ts.started_at, ts.expires_at, ts.ended_at, ts.ended_reason);
    }
    for (const la of state.loyalty_accounts || []) {
      db.prepare(`INSERT INTO loyalty_accounts (id, restaurant_id, identifier_normalized, identifier_display, customer_name, points_balance, lifetime_points_earned, lifetime_points_redeemed, visits_count, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(la.id, la.restaurant_id, la.identifier_normalized, la.identifier_display, la.customer_name, la.points_balance, la.lifetime_points_earned, la.lifetime_points_redeemed, la.visits_count, la.created_at, la.updated_at);
    }
    for (const o of state.orders || []) {
      db.prepare(`INSERT INTO orders (id, restaurant_id, table_id, table_session_id, order_number, status, total_cents, customer_notes, ordering_mode, delivery_fee_cents, customer_name, customer_phone, pickup_info, currency_snapshot, payment_method, payment_status, payment_gateway, payment_reference, payment_updated_at, loyalty_account_id, loyalty_points_earned, loyalty_points_redeemed, created_at, updated_at, ready_at, vat_rate_percent, service_fee_rate_percent, tax_cents, service_fee_cents, pre_tax_cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        o.id, o.restaurant_id, o.table_id, o.table_session_id, o.order_number, o.status, o.total_cents, o.customer_notes, o.ordering_mode, o.delivery_fee_cents ?? 0, o.customer_name, o.customer_phone, o.pickup_info, o.currency_snapshot, o.payment_method, o.payment_status, o.payment_gateway, o.payment_reference, o.payment_updated_at, o.loyalty_account_id, o.loyalty_points_earned, o.loyalty_points_redeemed, o.created_at, o.updated_at, o.ready_at, o.vat_rate_percent, o.service_fee_rate_percent, o.tax_cents, o.service_fee_cents, o.pre_tax_cents
      );
    }
    for (const oi of state.order_items || []) {
      db.prepare(`INSERT INTO order_items (id, order_id, restaurant_id, product_id, product_name_snapshot, unit_price_cents, quantity, notes, modifiers_json, line_total_cents, is_loyalty_reward) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(oi.id, oi.order_id, oi.restaurant_id, oi.product_id, oi.product_name_snapshot, oi.unit_price_cents, oi.quantity, oi.notes, oi.modifiers_json, oi.line_total_cents, oi.is_loyalty_reward);
    }
    for (const ps of state.payment_sessions || []) {
      db.prepare(`INSERT INTO payment_sessions (id, restaurant_id, order_id, table_session_id, gateway, mode, amount_cents, currency, status, gateway_ref, checkout_url, provider_kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(ps.id, ps.restaurant_id, ps.order_id, ps.table_session_id, ps.gateway, ps.mode, ps.amount_cents, ps.currency, ps.status, ps.gateway_ref, ps.checkout_url, ps.provider_kind, ps.created_at, ps.updated_at);
    }
    for (const ik of state.idempotency_keys || []) {
      db.prepare(`INSERT INTO idempotency_keys (id, restaurant_id, table_session_id, idempotency_key, request_hash, status, response_status, response_body, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(ik.id, ik.restaurant_id, ik.table_session_id, ik.idempotency_key, ik.request_hash, ik.status, ik.response_status, ik.response_body, ik.created_at, ik.expires_at);
    }
    for (const al of state.audit_logs || []) {
      db.prepare(`INSERT INTO audit_logs (id, restaurant_id, actor_type, actor_id, action, resource_type, resource_id, ip_address, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(al.id, al.restaurant_id, al.actor_type, al.actor_id, al.action, al.resource_type, al.resource_id, al.ip_address, al.metadata_json, al.created_at);
    }
    for (const rs of state.restaurant_settings || []) {
      db.prepare(`INSERT INTO restaurant_settings (restaurant_id, business_type, status, description, logo_url, cover_url, phone, email, address, website, social_links_json, show_name, show_description, show_address, show_phone, show_social_links, welcome_message, announcement_message, timezone, default_language, enabled_languages_json, currency_decimals, appearance_json, enabled_modes_json, allow_customer_notes, allow_multiple_orders, auto_confirm_orders, min_order_cents, default_prep_minutes, allow_customer_cancel, allow_customer_modify, customer_info_config_json, visible_statuses_json, closed_ordering_policy, loyalty_enabled, payment_settings_json, delivery_enabled, delivery_fee_cents, delivery_estimated_minutes, vat_rate_percent, service_fee_rate_percent, tax_number, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        rs.restaurant_id, rs.business_type, rs.status, rs.description, rs.logo_url, rs.cover_url, rs.phone, rs.email, rs.address, rs.website, rs.social_links_json, rs.show_name, rs.show_description, rs.show_address, rs.show_phone, rs.show_social_links, rs.welcome_message, rs.announcement_message, rs.timezone, rs.default_language, rs.enabled_languages_json, rs.currency_decimals, rs.appearance_json, rs.enabled_modes_json, rs.allow_customer_notes, rs.allow_multiple_orders, rs.auto_confirm_orders, rs.min_order_cents, rs.default_prep_minutes, rs.allow_customer_cancel, rs.allow_customer_modify, rs.customer_info_config_json, rs.visible_statuses_json, rs.closed_ordering_policy, rs.loyalty_enabled, rs.payment_settings_json, rs.delivery_enabled ?? 0, rs.delivery_fee_cents ?? 0, rs.delivery_estimated_minutes ?? 30, rs.vat_rate_percent, rs.service_fee_rate_percent, rs.tax_number, rs.updated_at
      );
    }
    for (const bh of state.business_hours || []) {
      db.prepare(`INSERT INTO business_hours (id, restaurant_id, day_of_week, is_open, open_time, close_time, break_start, break_end, is_overnight) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(bh.id, bh.restaurant_id, bh.day_of_week, bh.is_open, bh.open_time, bh.close_time, bh.break_start, bh.break_end, bh.is_overnight);
    }
    for (const rh of state.restaurant_holidays || []) {
      db.prepare(`INSERT INTO restaurant_holidays (id, restaurant_id, date_iso, end_date_iso, label, is_closed, open_time, close_time, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(rh.id, rh.restaurant_id, rh.date_iso, rh.end_date_iso, rh.label, rh.is_closed, rh.open_time, rh.close_time, rh.created_at);
    }
    for (const sm of incomingMigrations) {
      if (typeof sm?.id === 'string' && typeof sm?.applied_at === 'string') {
        db.prepare(`INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES (?, ?)`).run(sm.id, sm.applied_at);
      }
    }
    if (shouldPreserveLiveCredentials && existingRecoveryMigration) {
      db.prepare(`INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES (?, ?)`).run(
        existingRecoveryMigration.id,
        existingRecoveryMigration.applied_at
      );
    }
  }).immediate();
  return true;
}
