import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { io as ioClient, type Socket } from 'socket.io-client';
import { createSmartMenuServer, type SmartMenuRuntime } from '../src/server/app.ts';
import {
  ensureExistingCafeAdminsHandover,
  ensurePlatformOwnerSeeded,
  UNIQUE_TEMP_PASSWORDS_MIGRATION_ID,
} from '../src/server/seed.ts';
import { generateTotpCode } from '../src/server/totp.ts';
import { formatEnjoyFooter } from '../src/shared/i18n.ts';

const TEST_OWNER_PASSWORD = 'TestOwnerPass!2026';

async function startTestRuntime(limiterOverrides?: {
  loginMax?: number;
  qrMax?: number;
  orderMax?: number;
}): Promise<{ runtime: SmartMenuRuntime; baseUrl: string }> {
  const runtime = createSmartMenuServer({
    initialOwnerPassword: TEST_OWNER_PASSWORD,
    configOverrides: {
      NODE_ENV: 'test',
      SMARTMENU_DB_PATH: ':memory:',
      JWT_SECRET: 'test-secret-key-at-least-32-characters-long',
      ALLOWED_ORIGINS: 'http://localhost:3000',
    },
    limiterOverrides: {
      loginMax: limiterOverrides?.loginMax ?? 100,
      qrMax: limiterOverrides?.qrMax ?? 200,
      orderMax: limiterOverrides?.orderMax ?? 200,
    },
  });

  await new Promise<void>((resolve) => {
    runtime.httpServer.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = runtime.httpServer.address();
  assert(addr && typeof addr === 'object');
  return {
    runtime,
    baseUrl: `http://127.0.0.1:${addr.port}`,
  };
}

async function apiFetch(
  baseUrl: string,
  path: string,
  options: RequestInit & { token?: string; headers?: Record<string, string> } = {}
) {
  const headers: Record<string, string> = {
    ...(options.headers || {}),
  };
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  const res = await fetch(`${baseUrl}${path}`, { ...options, headers });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, headers: res.headers, body };
}

async function loginStaff(baseUrl: string, email: string, password: string) {
  const res = await apiFetch(baseUrl, '/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200);
  return res.body as {
    accessToken: string;
    refreshToken: string;
    accessibleCafes: Array<{ id: string; name: string; isActive: boolean; role: string }>;
    user: {
      id: string;
      restaurantId: string;
      role: string;
      currency?: string;
      mustChangePassword?: boolean;
    };
  };
}

test('Tenant isolation: Coffee Shop A cannot read, mutate, or rotate Coffee Shop B resources', async () => {
  const { runtime, baseUrl } = await startTestRuntime();
  try {
    const adminA = await loginStaff(baseUrl, 'admin@cafe-lumiere.local', 'LumiereAdmin!2026');
    const adminB = await loginStaff(baseUrl, 'admin@maison-kawa.local', 'KawaAdmin!2026');
    assert.equal(adminA.user.currency, 'TND');

    const prodsB = await apiFetch(baseUrl, '/api/admin/products', { token: adminB.accessToken });
    const prodBId = prodsB.body.products[0].id as string;

    const catsB = await apiFetch(baseUrl, '/api/admin/categories', { token: adminB.accessToken });
    const catBId = catsB.body.categories[0].id as string;

    const tablesB = await apiFetch(baseUrl, '/api/admin/tables', { token: adminB.accessToken });
    const tableBId = tablesB.body.tables[0].id as string;

    const ordersB = await apiFetch(baseUrl, '/api/admin/orders', { token: adminB.accessToken });
    const orderBId = ordersB.body.orders[0].id as string;

    // Identical 404 body for nonexistent and cross-tenant resources
    const getForeignProd = await apiFetch(baseUrl, `/api/admin/products/${prodBId}`, {
      token: adminA.accessToken,
    });
    const getMissingProd = await apiFetch(baseUrl, '/api/admin/products/nonexistent_id', {
      token: adminA.accessToken,
    });
    assert.equal(getForeignProd.status, 404);
    assert.equal(getMissingProd.status, 404);
    assert.deepEqual(getForeignProd.body, getMissingProd.body);

    const patchForeignProd = await apiFetch(baseUrl, `/api/admin/products/${prodBId}`, {
      method: 'PATCH',
      token: adminA.accessToken,
      body: JSON.stringify({ name: 'Hijacked' }),
    });
    assert.equal(patchForeignProd.status, 404);

    const delForeignProd = await apiFetch(baseUrl, `/api/admin/products/${prodBId}`, {
      method: 'DELETE',
      token: adminA.accessToken,
    });
    assert.equal(delForeignProd.status, 404);

    // Cross-tenant product creation referencing B's category fails with 404
    const crossCatCreate = await apiFetch(baseUrl, '/api/admin/products', {
      method: 'POST',
      token: adminA.accessToken,
      body: JSON.stringify({
        categoryId: catBId,
        name: 'Cross Tenant Espresso',
        priceCents: 4500,
      }),
    });
    assert.equal(crossCatCreate.status, 404);

    // Staff of A cannot rotate/revoke B's QR or read/mutate B's orders
    const rotateB = await apiFetch(baseUrl, `/api/admin/tables/${tableBId}/qr/rotate`, {
      method: 'POST',
      token: adminA.accessToken,
    });
    assert.equal(rotateB.status, 404);

    const orderBRead = await apiFetch(baseUrl, `/api/admin/orders/${orderBId}`, {
      token: adminA.accessToken,
    });
    assert.equal(orderBRead.status, 404);

    // Lists only return own tenant data
    const ordersA = await apiFetch(baseUrl, '/api/admin/orders', { token: adminA.accessToken });
    assert.equal(
      ordersA.body.orders.every((o: { restaurantId: string }) => o.restaurantId === 'rest_lumiere'),
      true
    );
  } finally {
    await runtime.close();
  }
});

test('Auth, 2FA, JWT scope isolation, refresh token reuse detection, and logout revocation', async () => {
  const { runtime, baseUrl } = await startTestRuntime();
  try {
    // Missing auth
    const noAuth = await apiFetch(baseUrl, '/api/admin/products');
    assert.equal(noAuth.status, 401);

    // Sign in and enable TOTP 2FA
    const admin = await loginStaff(baseUrl, 'admin@cafe-lumiere.local', 'LumiereAdmin!2026');
    const setupRes = await apiFetch(baseUrl, '/api/auth/2fa/setup', {
      method: 'POST',
      token: admin.accessToken,
    });
    assert.equal(setupRes.status, 200);
    const code = generateTotpCode(setupRes.body.secret);

    const enableRes = await apiFetch(baseUrl, '/api/auth/2fa/enable', {
      method: 'POST',
      token: admin.accessToken,
      body: JSON.stringify({ code }),
    });
    assert.equal(enableRes.status, 200);

    // Next login requires 2FA and issues a 2fa-pending token that CANNOT access admin routes
    const pendingLogin = await apiFetch(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'admin@cafe-lumiere.local',
        password: 'LumiereAdmin!2026',
      }),
    });
    assert.equal(pendingLogin.status, 200);
    assert.equal(pendingLogin.body.requiresTwoFactor, true);

    const pendingOnAdmin = await apiFetch(baseUrl, '/api/admin/products', {
      token: pendingLogin.body.pendingToken,
    });
    assert.equal(pendingOnAdmin.status, 401);

    // Verify 2FA completes login
    const verified = await apiFetch(baseUrl, '/api/auth/2fa/verify', {
      method: 'POST',
      body: JSON.stringify({
        pendingToken: pendingLogin.body.pendingToken,
        code: generateTotpCode(setupRes.body.secret),
      }),
    });
    assert.equal(verified.status, 200);
    assert.ok(verified.body.accessToken);

    // Table session token CANNOT access staff routes; staff token CANNOT place table orders
    const qrTokenB = runtime.seeded!.verde.tables[0].qrToken;
    const tableSess = await apiFetch(baseUrl, '/api/qr/exchange', {
      method: 'POST',
      body: JSON.stringify({ qrToken: qrTokenB }),
    });
    assert.equal(tableSess.status, 201);

    const tableOnStaff = await apiFetch(baseUrl, '/api/admin/orders', {
      token: tableSess.body.sessionToken,
    });
    assert.equal(tableOnStaff.status, 401);

    const staffOnTable = await apiFetch(baseUrl, '/api/table/menu', {
      token: verified.body.accessToken,
    });
    assert.equal(staffOnTable.status, 401);

    // Refresh token rotation + reuse detection
    const rotated = await apiFetch(baseUrl, '/api/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refreshToken: verified.body.refreshToken }),
    });
    assert.equal(rotated.status, 200);

    // Reusing old refresh token triggers family revocation (401)
    const reused = await apiFetch(baseUrl, '/api/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refreshToken: verified.body.refreshToken }),
    });
    assert.equal(reused.status, 401);

    // Logout bumps tokenVersion and immediately invalidates active access tokens
    const freshLogin = await apiFetch(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'barista@cafe-lumiere.local',
        password: 'LumiereBarista!2026',
      }),
    });
    const baristaToken = freshLogin.body.accessToken as string;
    const logoutRes = await apiFetch(baseUrl, '/api/auth/logout', {
      method: 'POST',
      token: baristaToken,
    });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await apiFetch(baseUrl, '/api/admin/orders', { token: baristaToken });
    assert.equal(afterLogout.status, 401);
  } finally {
    await runtime.close();
  }
});

test('QR rotation, revocation, closed sessions, and Socket.IO tenant room isolation', async () => {
  const { runtime, baseUrl } = await startTestRuntime();
  const sockets: Socket[] = [];
  try {
    const adminA = await loginStaff(baseUrl, 'admin@cafe-lumiere.local', 'LumiereAdmin!2026');
    const adminB = await loginStaff(baseUrl, 'admin@maison-kawa.local', 'KawaAdmin!2026');

    const tableA = runtime.seeded!.lumiere.tables[0];
    const oldQrToken = tableA.qrToken;

    // Rotate QR for Table 1 -> old QR token becomes invalid (401), new token succeeds (201)
    const rotRes = await apiFetch(baseUrl, `/api/admin/tables/${tableA.id}/qr/rotate`, {
      method: 'POST',
      token: adminA.accessToken,
    });
    assert.equal(rotRes.status, 200);
    const newQrToken = rotRes.body.qrToken as string;

    const oldExchange = await apiFetch(baseUrl, '/api/qr/exchange', {
      method: 'POST',
      body: JSON.stringify({ qrToken: oldQrToken }),
    });
    assert.equal(oldExchange.status, 401);

    const newExchange = await apiFetch(baseUrl, '/api/qr/exchange', {
      method: 'POST',
      body: JSON.stringify({ qrToken: newQrToken }),
    });
    assert.equal(newExchange.status, 201);
    const tableTokenA = newExchange.body.sessionToken as string;

    // Unauthenticated socket handshake rejected
    await assert.rejects(async () => {
      await new Promise<void>((resolve, reject) => {
        const s = ioClient(baseUrl, { transports: ['websocket'] });
        sockets.push(s);
        s.on('connect', () => resolve());
        s.on('connect_error', (err) => reject(err));
      });
    });

    // Connect staff sockets for Coffee Shop A and Coffee Shop B
    const connectSocket = (token: string) =>
      new Promise<Socket>((resolve, reject) => {
        const s = ioClient(baseUrl, { auth: { token }, transports: ['websocket'] });
        sockets.push(s);
        s.on('connect', () => resolve(s));
        s.on('connect_error', (err) => reject(err));
      });

    const socketA = await connectSocket(adminA.accessToken);
    const socketB = await connectSocket(adminB.accessToken);

    const receivedA: unknown[] = [];
    const receivedB: unknown[] = [];
    const rejectedEvents: unknown[] = [];
    socketA.on('order:created', (d) => receivedA.push(d));
    socketB.on('order:created', (d) => receivedB.push(d));
    socketB.on('error:rejected', (d) => rejectedEvents.push(d));

    // Coffee Shop B trying to join Coffee Shop A's room is rejected
    socketB.emit('join', 'r:rest_lumiere');
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(rejectedEvents.length, 1);

    // Place order in Coffee Shop A -> only socketA receives order:created, socketB receives 0
    const orderRes = await apiFetch(baseUrl, '/api/table/orders', {
      method: 'POST',
      token: tableTokenA,
      headers: { 'Idempotency-Key': 'key-socket-isolation-1' },
      body: JSON.stringify({
        items: [{ productId: 'prod_lum_flat_white', quantity: 1 }],
      }),
    });
    assert.equal(orderRes.status, 201);
    await new Promise((r) => setTimeout(r, 100));

    assert.equal(receivedA.length, 1);
    assert.equal(receivedB.length, 0);

    // Revoking QR closes active table sessions; subsequent order returns 409
    const revokeRes = await apiFetch(baseUrl, `/api/admin/tables/${tableA.id}/qr/revoke`, {
      method: 'POST',
      token: adminA.accessToken,
    });
    assert.equal(revokeRes.status, 200);

    const orderAfterClose = await apiFetch(baseUrl, '/api/table/orders', {
      method: 'POST',
      token: tableTokenA,
      headers: { 'Idempotency-Key': 'key-after-close-1' },
      body: JSON.stringify({
        items: [{ productId: 'prod_lum_flat_white', quantity: 1 }],
      }),
    });
    assert.equal(orderAfterClose.status, 409);
  } finally {
    for (const s of sockets) s.disconnect();
    await runtime.close();
  }
});

test('Order integrity: server pricing in TND millimes, unavailable item 409, 50 concurrent orders, idempotency race', async () => {
  const { runtime, baseUrl } = await startTestRuntime();
  try {
    const adminA = await loginStaff(baseUrl, 'admin@cafe-lumiere.local', 'LumiereAdmin!2026');
    await apiFetch(baseUrl, '/api/admin/settings/tax', {
      method: 'PATCH',
      token: adminA.accessToken,
      body: JSON.stringify({ vatRatePercent: 0, serviceFeeRatePercent: 0 }),
    });
    const sess = await apiFetch(baseUrl, '/api/demo/showcase-session', { method: 'POST' });
    assert.equal(sess.status, 201);
    assert.equal(sess.body.restaurant.currency, 'TND');
    const tableToken = sess.body.sessionToken as string;

    // Tampered extra fields (price/total/restaurantId) rejected by strict schema (400)
    const tampered = await apiFetch(baseUrl, '/api/table/orders', {
      method: 'POST',
      token: tableToken,
      headers: { 'Idempotency-Key': 'tampered-key-1234' },
      body: JSON.stringify({
        restaurantId: 'rest_kawa',
        totalCents: 1,
        items: [{ productId: 'prod_lum_flat_white', quantity: 1 }],
      }),
    });
    assert.equal(tampered.status, 400);

    // Unavailable product rejected (409)
    const unavailable = await apiFetch(baseUrl, '/api/table/orders', {
      method: 'POST',
      token: tableToken,
      headers: { 'Idempotency-Key': 'unavail-key-1234' },
      body: JSON.stringify({
        items: [{ productId: 'prod_lum_cardamom_cold_brew', quantity: 1 }],
      }),
    });
    assert.equal(unavailable.status, 409);

    // Foreign coffee shop product rejected (404)
    const foreignProd = await apiFetch(baseUrl, '/api/table/orders', {
      method: 'POST',
      token: tableToken,
      headers: { 'Idempotency-Key': 'foreign-key-1234' },
      body: JSON.stringify({
        items: [{ productId: 'prod_kawa_mint_tonic', quantity: 1 }],
      }),
    });
    assert.equal(foreignProd.status, 404);

    // Same idempotency key with different payload -> 409 conflict
    const firstOrder = await apiFetch(baseUrl, '/api/table/orders', {
      method: 'POST',
      token: tableToken,
      headers: { 'Idempotency-Key': 'idemp-reuse-test-1' },
      body: JSON.stringify({
        items: [{ productId: 'prod_lum_flat_white', quantity: 1 }],
      }),
    });
    assert.equal(firstOrder.status, 201);
    assert.equal(firstOrder.body.order.totalCents, 5500);

    const diffBody = await apiFetch(baseUrl, '/api/table/orders', {
      method: 'POST',
      token: tableToken,
      headers: { 'Idempotency-Key': 'idemp-reuse-test-1' },
      body: JSON.stringify({
        items: [{ productId: 'prod_lum_flat_white', quantity: 2 }],
      }),
    });
    assert.equal(diffBody.status, 409);

    // Concurrent identical requests via Promise.all create exactly ONE order
    const raceKey = `race-key-${crypto.randomUUID()}`;
    const racePayload = JSON.stringify({
      items: [{ productId: 'prod_lum_iced_matcha', quantity: 2 }],
    });
    const [race1, race2] = await Promise.all([
      apiFetch(baseUrl, '/api/table/orders', {
        method: 'POST',
        token: tableToken,
        headers: { 'Idempotency-Key': raceKey },
        body: racePayload,
      }),
      apiFetch(baseUrl, '/api/table/orders', {
        method: 'POST',
        token: tableToken,
        headers: { 'Idempotency-Key': raceKey },
        body: racePayload,
      }),
    ]);

    assert.ok([200, 201].includes(race1.status));
    assert.ok([200, 201].includes(race2.status));
    assert.equal(race1.body.order.id, race2.body.order.id);
    assert.equal(race1.body.order.totalCents, 17000);

    // 50 concurrent orders with distinct keys -> 50 unique sequential orderNumbers, 0 duplicates
    const concurrentResults = await Promise.all(
      Array.from({ length: 50 }, (_, idx) =>
        apiFetch(baseUrl, '/api/table/orders', {
          method: 'POST',
          token: tableToken,
          headers: { 'Idempotency-Key': `concurrent-50-${idx}-${crypto.randomUUID()}` },
          body: JSON.stringify({
            items: [{ productId: 'prod_lum_pistachio_croissant', quantity: 1 }],
          }),
        })
      )
    );

    const successes = concurrentResults.filter((r) => r.status === 201);
    assert.equal(successes.length, 50);
    const orderNumbers = new Set(successes.map((r) => r.body.order.orderNumber));
    assert.equal(orderNumbers.size, 50);
  } finally {
    await runtime.close();
  }
});

test('Rate limiter enforces exact threshold N -> 429 with Retry-After and isolates keys', async () => {
  const { runtime, baseUrl } = await startTestRuntime({ loginMax: 3 });
  try {
    for (let i = 0; i < 3; i++) {
      const res = await apiFetch(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: 'admin@cafe-lumiere.local',
          password: 'wrong-password',
        }),
      });
      assert.equal(res.status, 401);
    }

    // 4th attempt for same IP+email triggers 429 with Retry-After
    const blocked = await apiFetch(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'admin@cafe-lumiere.local',
        password: 'wrong-password',
      }),
    });
    assert.equal(blocked.status, 429);
    assert.ok(blocked.headers.get('retry-after'));

    // Different email key is NOT throttled
    const otherKey = await apiFetch(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'admin@maison-kawa.local',
        password: 'KawaAdmin!2026',
      }),
    });
    assert.equal(otherKey.status, 200);
  } finally {
    await runtime.close();
  }
});

test('Admin stats endpoint returns tenant-scoped TND metrics, topDishes, and date-range filtering', async () => {
  const { runtime, baseUrl } = await startTestRuntime();
  try {
    const adminA = await loginStaff(baseUrl, 'admin@cafe-lumiere.local', 'LumiereAdmin!2026');
    await apiFetch(baseUrl, '/api/admin/settings/tax', {
      method: 'PATCH',
      token: adminA.accessToken,
      body: JSON.stringify({ vatRatePercent: 0, serviceFeeRatePercent: 0 }),
    });
    const demoRes = await apiFetch(baseUrl, '/api/demo/showcase-session', { method: 'POST' });
    assert.equal(demoRes.status, 201);
    const tableToken = demoRes.body.sessionToken as string;

    const beforeStats = await apiFetch(baseUrl, '/api/admin/stats', { token: adminA.accessToken });
    assert.equal(beforeStats.status, 200);
    assert.equal(beforeStats.body.stats.currency, 'TND');
    const initialDaily = beforeStats.body.stats.dailyMetrics;
    assert.equal(initialDaily.activeOrders, 2);
    assert.equal(initialDaily.revenueTodayCents, 64100);
    assert.equal(initialDaily.prepSampleCount, 2);
    assert.equal(typeof initialDaily.avgPrepMinutes, 'number');
    assert.ok(Array.isArray(initialDaily.hourlySeries) && initialDaily.hourlySeries.length >= 10);
    assert.ok(beforeStats.body.stats.topDishes.length >= 4);

    // Place a new order and transition it through READY -> SERVED
    const created = await apiFetch(baseUrl, '/api/table/orders', {
      method: 'POST',
      token: tableToken,
      headers: { 'Idempotency-Key': `stats-test-${crypto.randomUUID()}` },
      body: JSON.stringify({
        items: [{ productId: 'prod_lum_flat_white', quantity: 1 }],
      }),
    });
    assert.equal(created.status, 201);
    const orderId = created.body.order.id as string;

    for (const nextStatus of ['CONFIRMED', 'PREPARING', 'READY', 'SERVED']) {
      const tr = await apiFetch(baseUrl, `/api/admin/orders/${orderId}/status`, {
        method: 'PATCH',
        token: adminA.accessToken,
        body: JSON.stringify({ status: nextStatus }),
      });
      assert.equal(tr.status, 200);
      if (nextStatus === 'READY' || nextStatus === 'SERVED') {
        assert.ok(tr.body.order.readyAt);
      }
    }

    const afterStats = await apiFetch(baseUrl, '/api/admin/stats', { token: adminA.accessToken });
    assert.equal(afterStats.status, 200);
    assert.equal(afterStats.body.stats.dailyMetrics.revenueTodayCents, 64100 + 5500);
    assert.equal(afterStats.body.stats.dailyMetrics.servedTodayOrders, 2);
    assert.equal(afterStats.body.stats.dailyMetrics.prepSampleCount, 3);

    // Date-range filtering: Yesterday (0 orders since seeded orders are today or 3 days ago)
    const now = new Date();
    const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const yestStart = new Date(todayUtc - 86_400_000).toISOString();
    const yestEnd = new Date(todayUtc).toISOString();
    const yestStats = await apiFetch(
      baseUrl,
      `/api/admin/stats?dayStart=${encodeURIComponent(yestStart)}&dayEnd=${encodeURIComponent(yestEnd)}&tzOffsetMinutes=0&rangeLabel=Yesterday`,
      { token: adminA.accessToken }
    );
    assert.equal(yestStats.status, 200);
    assert.equal(yestStats.body.stats.totalOrders, 0);
    assert.equal(yestStats.body.stats.revenueCents, 0);
    assert.equal(yestStats.body.stats.topDishes.length, 0);
    assert.equal(yestStats.body.stats.dailyMetrics.rangeLabel, 'Yesterday');
    assert.equal(yestStats.body.stats.dailyMetrics.bucketGranularity, 'hour');
    assert.equal(yestStats.body.stats.dailyMetrics.revenueTodayCents, 0);

    // Multi-day 7-day window includes Order #4 (3 days ago, 46000) + today's orders (69600) = 115600
    const weekStart = new Date(todayUtc - 6 * 86_400_000).toISOString();
    const weekEnd = new Date(todayUtc + 86_400_000).toISOString();
    const weekStats = await apiFetch(
      baseUrl,
      `/api/admin/stats?dayStart=${encodeURIComponent(weekStart)}&dayEnd=${encodeURIComponent(weekEnd)}&tzOffsetMinutes=0&rangeLabel=${encodeURIComponent('Last 7 Days')}`,
      { token: adminA.accessToken }
    );
    assert.equal(weekStats.status, 200);
    assert.equal(weekStats.body.stats.dailyMetrics.bucketGranularity, 'day');
    assert.equal(weekStats.body.stats.dailyMetrics.hourlySeries.length, 7);
    assert.equal(weekStats.body.stats.dailyMetrics.revenueTodayCents, 115600);
    assert.ok(weekStats.body.stats.topDishes.length > 0);
  } finally {
    await runtime.close();
  }
});

test('Menu Management: image upload, real-time TND price updates, availability toggles, and hideOutOfStock guest filtering', async () => {
  const { runtime, baseUrl } = await startTestRuntime();
  const sockets: Socket[] = [];
  try {
    const adminA = await loginStaff(baseUrl, 'admin@cafe-lumiere.local', 'LumiereAdmin!2026');
    const adminB = await loginStaff(baseUrl, 'admin@maison-kawa.local', 'KawaAdmin!2026');

    const sessA = await apiFetch(baseUrl, '/api/demo/showcase-session', { method: 'POST' });
    assert.equal(sessA.status, 201);
    const tableTokenA = sessA.body.sessionToken as string;

    const qrTokenB = runtime.seeded!.verde.tables[0].qrToken;
    const sessB = await apiFetch(baseUrl, '/api/qr/exchange', {
      method: 'POST',
      body: JSON.stringify({ qrToken: qrTokenB }),
    });
    assert.equal(sessB.status, 201);
    const tableTokenB = sessB.body.sessionToken as string;

    const connectSocket = (token: string) =>
      new Promise<Socket>((resolve, reject) => {
        const s = ioClient(baseUrl, { auth: { token }, transports: ['websocket'] });
        sockets.push(s);
        s.on('connect', () => resolve(s));
        s.on('connect_error', (err) => reject(err));
      });

    const guestSocketA = await connectSocket(tableTokenA);
    const guestSocketB = await connectSocket(tableTokenB);
    const menuEventsA: unknown[] = [];
    const menuEventsB: unknown[] = [];
    guestSocketA.on('menu:updated', (d) => menuEventsA.push(d));
    guestSocketB.on('menu:updated', (d) => menuEventsB.push(d));

    // Initial customer menu includes unavailable prod_lum_cardamom_cold_brew when hideOutOfStock = false
    const menuBefore = await apiFetch(baseUrl, '/api/table/menu', { token: tableTokenA });
    assert.equal(menuBefore.status, 200);
    assert.equal(menuBefore.body.restaurant.hideOutOfStock, false);
    assert.ok(
      menuBefore.body.products.some(
        (p: { id: string }) => p.id === 'prod_lum_cardamom_cold_brew'
      )
    );

    // Upload a tiny valid 1x1 PNG image and attach it to Double Espresso Origin
    const tinyPngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const uploadRes = await apiFetch(baseUrl, '/api/admin/products/upload-image', {
      method: 'POST',
      token: adminA.accessToken,
      body: JSON.stringify({
        dataUrl: `data:image/png;base64,${tinyPngBase64}`,
        filename: 'espresso.png',
      }),
    });
    assert.equal(uploadRes.status, 201);
    assert.match(uploadRes.body.imageUrl, /^\/uploads\/rest_lumiere\/prod_[a-f0-9-]+\.png$/);

    // Verify uploaded image is served statically over HTTP
    const imgFetch = await fetch(`${baseUrl}${uploadRes.body.imageUrl}`);
    assert.equal(imgFetch.status, 200);

    const imagePatch = await apiFetch(baseUrl, '/api/admin/products/prod_lum_double_espresso', {
      method: 'PATCH',
      token: adminA.accessToken,
      body: JSON.stringify({ imageUrl: uploadRes.body.imageUrl }),
    });
    assert.equal(imagePatch.status, 200);
    assert.equal(imagePatch.body.product.imageUrl, uploadRes.body.imageUrl);

    // Admin A updates price of Artisan Flat White in millimes (6.250 DT)
    const pricePatch = await apiFetch(baseUrl, '/api/admin/products/prod_lum_flat_white', {
      method: 'PATCH',
      token: adminA.accessToken,
      body: JSON.stringify({ priceCents: 6250 }),
    });
    assert.equal(pricePatch.status, 200);
    assert.equal(pricePatch.body.product.priceCents, 6250);

    // Admin A enables hideOutOfStock -> emits menu:updated and hides unavailable items from /api/table/menu
    const settingsPatch = await apiFetch(baseUrl, '/api/admin/menu-settings', {
      method: 'PATCH',
      token: adminA.accessToken,
      body: JSON.stringify({ hideOutOfStock: true }),
    });
    assert.equal(settingsPatch.status, 200);
    assert.equal(settingsPatch.body.menuSettings.hideOutOfStock, true);

    // Admin A marks Iced Ceremonial Matcha out of stock
    const availPatch = await apiFetch(baseUrl, '/api/admin/products/prod_lum_iced_matcha', {
      method: 'PATCH',
      token: adminA.accessToken,
      body: JSON.stringify({ isAvailable: false }),
    });
    assert.equal(availPatch.status, 200);

    await new Promise((r) => setTimeout(r, 140));
    assert.equal(menuEventsA.length, 4);
    assert.equal(menuEventsB.length, 0);

    const menuAfterHide = await apiFetch(baseUrl, '/api/table/menu', { token: tableTokenA });
    assert.equal(menuAfterHide.status, 200);
    assert.equal(menuAfterHide.body.restaurant.hideOutOfStock, true);
    const updatedFlatWhite = menuAfterHide.body.products.find(
      (p: { id: string }) => p.id === 'prod_lum_flat_white'
    );
    assert.equal(updatedFlatWhite.priceCents, 6250);
    const updatedEspresso = menuAfterHide.body.products.find(
      (p: { id: string }) => p.id === 'prod_lum_double_espresso'
    );
    assert.equal(updatedEspresso.imageUrl, uploadRes.body.imageUrl);
    assert.equal(
      menuAfterHide.body.products.some(
        (p: { id: string }) => p.id === 'prod_lum_cardamom_cold_brew'
      ),
      false
    );
    assert.equal(
      menuAfterHide.body.products.some((p: { id: string }) => p.id === 'prod_lum_iced_matcha'),
      false
    );

    // Coffee Shop B's settings remain unaffected (hideOutOfStock === false)
    const menuB = await apiFetch(baseUrl, '/api/table/menu', { token: tableTokenB });
    assert.equal(menuB.status, 200);
    assert.equal(menuB.body.restaurant.hideOutOfStock, false);

    // Coffee Shop B cannot modify Coffee Shop A's product
    const crossUpdate = await apiFetch(baseUrl, '/api/admin/products/prod_lum_flat_white', {
      method: 'PATCH',
      token: adminB.accessToken,
      body: JSON.stringify({ priceCents: 100 }),
    });
    assert.equal(crossUpdate.status, 404);
  } finally {
    for (const s of sockets) s.disconnect();
    await runtime.close();
  }
});

test('Customer Loyalty: member check-in/enroll, earn on paid items, redeem free items, idempotency, and cross-tenant isolation', async () => {
  const { runtime, baseUrl } = await startTestRuntime();
  try {
    const adminA = await loginStaff(baseUrl, 'admin@cafe-lumiere.local', 'LumiereAdmin!2026');
    await apiFetch(baseUrl, '/api/admin/settings/tax', {
      method: 'PATCH',
      token: adminA.accessToken,
      body: JSON.stringify({ vatRatePercent: 0, serviceFeeRatePercent: 0 }),
    });
    const adminB = await loginStaff(baseUrl, 'admin@maison-kawa.local', 'KawaAdmin!2026');

    const sessA = await apiFetch(baseUrl, '/api/demo/showcase-session', { method: 'POST' });
    assert.equal(sessA.status, 201);
    const tableTokenA = sessA.body.sessionToken as string;

    // 1. Seeded regular check-in (+21620111222 -> Amina Ben Ali, 320 pts)
    const checkExisting = await apiFetch(baseUrl, '/api/table/loyalty/check-in', {
      method: 'POST',
      token: tableTokenA,
      body: JSON.stringify({ identifier: '+216 20 111 222' }),
    });
    assert.equal(checkExisting.status, 200);
    assert.equal(checkExisting.body.found, true);
    assert.equal(checkExisting.body.account.customerName, 'Amina Ben Ali');
    assert.equal(checkExisting.body.account.pointsBalance, 320);

    const accountIdA = checkExisting.body.account.id as string;

    // 2. Redeem free Double Espresso Origin (-150 pts, 0 DT) + paid Artisan Flat White (5.500 DT => +55 pts)
    // Expected balance: 320 - 150 + 55 = 225 pts
    const idempKey = `loyalty-order-${crypto.randomUUID()}`;
    const orderRes = await apiFetch(baseUrl, '/api/table/orders', {
      method: 'POST',
      token: tableTokenA,
      headers: { 'Idempotency-Key': idempKey },
      body: JSON.stringify({
        loyaltyAccountId: accountIdA,
        items: [
          { productId: 'prod_lum_double_espresso', quantity: 1, isReward: true },
          { productId: 'prod_lum_flat_white', quantity: 1, isReward: false },
        ],
      }),
    });
    assert.equal(orderRes.status, 201);
    assert.equal(orderRes.body.order.totalCents, 5500);
    assert.equal(orderRes.body.order.loyaltyPointsRedeemed, 150);
    assert.equal(orderRes.body.order.loyaltyPointsEarned, 55);
    assert.equal(orderRes.body.order.estimatedPrepMinutes >= 4, true);
    assert.equal(orderRes.body.loyaltyAccount.pointsBalance, 225);

    const rewardItem = orderRes.body.order.items.find(
      (i: { isLoyaltyReward?: boolean }) => i.isLoyaltyReward === true
    );
    assert.ok(rewardItem);
    assert.equal(rewardItem.unitPriceCents, 0);
    assert.equal(rewardItem.lineTotalCents, 0);

    // 3. Idempotent replay MUST NOT double-spend or double-earn points
    const replayRes = await apiFetch(baseUrl, '/api/table/orders', {
      method: 'POST',
      token: tableTokenA,
      headers: { 'Idempotency-Key': idempKey },
      body: JSON.stringify({
        loyaltyAccountId: accountIdA,
        items: [
          { productId: 'prod_lum_double_espresso', quantity: 1, isReward: true },
          { productId: 'prod_lum_flat_white', quantity: 1, isReward: false },
        ],
      }),
    });
    assert.equal(replayRes.status, 200);
    assert.equal(replayRes.body.replayed, true);
    assert.equal(replayRes.body.loyaltyAccount.pointsBalance, 225);

    // 4. Insufficient points rejected with 409 (225 pts available, trying 2x 150 = 300 pts)
    const tooManyRewards = await apiFetch(baseUrl, '/api/table/orders', {
      method: 'POST',
      token: tableTokenA,
      headers: { 'Idempotency-Key': `too-many-${crypto.randomUUID()}` },
      body: JSON.stringify({
        loyaltyAccountId: accountIdA,
        items: [{ productId: 'prod_lum_double_espresso', quantity: 2, isReward: true }],
      }),
    });
    assert.equal(tooManyRewards.status, 409);

    // 5. Non-redeemable product (rewardPointsCost = null) rejected with 409
    const setNullReward = await apiFetch(baseUrl, '/api/admin/products/prod_lum_pistachio_croissant', {
      method: 'PATCH',
      token: adminA.accessToken,
      body: JSON.stringify({ rewardPointsCost: null }),
    });
    assert.equal(setNullReward.status, 200);

    const nonRedeemable = await apiFetch(baseUrl, '/api/table/orders', {
      method: 'POST',
      token: tableTokenA,
      headers: { 'Idempotency-Key': `non-red-${crypto.randomUUID()}` },
      body: JSON.stringify({
        loyaltyAccountId: accountIdA,
        items: [{ productId: 'prod_lum_pistachio_croissant', quantity: 1, isReward: true }],
      }),
    });
    assert.equal(nonRedeemable.status, 409);

    // 6. Cross-tenant loyaltyAccountId rejected (404) when used from Coffee Shop B
    const qrTokenB = runtime.seeded!.verde.tables[0].qrToken;
    const sessB = await apiFetch(baseUrl, '/api/qr/exchange', {
      method: 'POST',
      body: JSON.stringify({ qrToken: qrTokenB }),
    });
    assert.equal(sessB.status, 201);
    const crossTenantOrder = await apiFetch(baseUrl, '/api/table/orders', {
      method: 'POST',
      token: sessB.body.sessionToken,
      headers: { 'Idempotency-Key': `cross-loy-${crypto.randomUUID()}` },
      body: JSON.stringify({
        loyaltyAccountId: accountIdA,
        items: [{ productId: 'prod_kawa_mint_tonic', quantity: 1 }],
      }),
    });
    assert.equal(crossTenantOrder.status, 404);

    // 7. New guest enrollment (found: false first, then created: true with name)
    const lookupNew = await apiFetch(baseUrl, '/api/table/loyalty/check-in', {
      method: 'POST',
      token: tableTokenA,
      body: JSON.stringify({ identifier: 'yasmine@coffee.tn' }),
    });
    assert.equal(lookupNew.status, 200);
    assert.equal(lookupNew.body.found, false);
    assert.equal(lookupNew.body.account, null);

    const enrollNew = await apiFetch(baseUrl, '/api/table/loyalty/check-in', {
      method: 'POST',
      token: tableTokenA,
      body: JSON.stringify({ identifier: 'yasmine@coffee.tn', customerName: 'Yasmine Mansour' }),
    });
    assert.equal(enrollNew.status, 201);
    assert.equal(enrollNew.body.created, true);
    assert.equal(enrollNew.body.account.pointsBalance, 0);

    // 8. Admin loyalty management & point adjustments + tenant scoping
    const adminLoy = await apiFetch(baseUrl, '/api/admin/loyalty', { token: adminA.accessToken });
    assert.equal(adminLoy.status, 200);
    assert.ok(adminLoy.body.members.some((m: { id: string }) => m.id === accountIdA));
    assert.ok(
      adminLoy.body.members.every((m: { restaurantId: string }) => m.restaurantId === 'rest_lumiere')
    );

    const adjPlus = await apiFetch(baseUrl, `/api/admin/loyalty/${accountIdA}/adjust`, {
      method: 'POST',
      token: adminA.accessToken,
      body: JSON.stringify({ pointsDelta: 50, reason: 'Birthday espresso gift' }),
    });
    assert.equal(adjPlus.status, 200);
    assert.equal(adjPlus.body.member.pointsBalance, 275);

    const adjNegTooFar = await apiFetch(baseUrl, `/api/admin/loyalty/${accountIdA}/adjust`, {
      method: 'POST',
      token: adminA.accessToken,
      body: JSON.stringify({ pointsDelta: -500, reason: 'Invalid over-deduction' }),
    });
    assert.equal(adjNegTooFar.status, 409);

    const crossAdj = await apiFetch(baseUrl, `/api/admin/loyalty/${accountIdA}/adjust`, {
      method: 'POST',
      token: adminB.accessToken,
      body: JSON.stringify({ pointsDelta: 100, reason: 'Cross-tenant attempt' }),
    });
    assert.equal(crossAdj.status, 404);
  } finally {
    await runtime.close();
  }
});

test('QR provisioning builds /client?qr= URL with forwarded host and /api/qr/exchange accepts pasted URLs', async () => {
  const { runtime, baseUrl } = await startTestRuntime();
  try {
    const adminA = await loginStaff(baseUrl, 'admin@cafe-lumiere.local', 'LumiereAdmin!2026');
    const createdTable = await apiFetch(baseUrl, '/api/admin/tables', {
      method: 'POST',
      token: adminA.accessToken,
      headers: {
        'X-Forwarded-Host': 'espresso.example.run.app',
        'X-Forwarded-Proto': 'https',
      },
      body: JSON.stringify({ label: 'Patio 9', seats: 2 }),
    });
    assert.equal(createdTable.status, 201);
    const qrUrl = createdTable.body.qrProvision.qrUrl as string;
    assert.equal(
      qrUrl,
      `https://espresso.example.run.app/client?qr=${encodeURIComponent(createdTable.body.qrProvision.qrToken)}`
    );

    // Pasting the full QR URL into /api/qr/exchange extracts the raw token and opens a table session
    const exchanged = await apiFetch(baseUrl, '/api/qr/exchange', {
      method: 'POST',
      body: JSON.stringify({ qrToken: qrUrl }),
    });
    assert.equal(exchanged.status, 201);
    assert.equal(exchanged.body.session.tableLabel, 'Patio 9');
  } finally {
    await runtime.close();
  }
});

test('Phase 1 Settings: tenant isolation, live preset merge, and guest QR config isolation', async () => {
  const { runtime, baseUrl } = await startTestRuntime();
  try {
    const adminA = await loginStaff(baseUrl, 'admin@cafe-lumiere.local', 'LumiereAdmin!2026');
    const adminB = await loginStaff(baseUrl, 'admin@maison-kawa.local', 'KawaAdmin!2026');

    const getA = await apiFetch(baseUrl, '/api/admin/settings', { token: adminA.accessToken });
    const getB = await apiFetch(baseUrl, '/api/admin/settings', { token: adminB.accessToken });
    assert.equal(getA.status, 200);
    assert.equal(getB.status, 200);
    assert.equal(getA.body.settings.profile.name, 'Café Lumière');
    assert.equal(getB.body.settings.profile.name, 'Maison Kawa');

    // Connect socket on Tenant B to ensure Tenant A settings updates do not leak cross-tenant
    const socketB: Socket = ioClient(baseUrl, {
      auth: { token: adminB.accessToken },
      transports: ['websocket'],
    });
    await new Promise<void>((resolve) => socketB.on('connect', () => resolve()));
    let tenantBSettingsEvents = 0;
    socketB.on('settings:updated', () => {
      tenantBSettingsEvents += 1;
    });

    // Update Tenant A profile & appearance
    const patchProfileA = await apiFetch(baseUrl, '/api/admin/settings/profile', {
      method: 'PATCH',
      token: adminA.accessToken,
      body: JSON.stringify({
        tagline: 'Custom Roastery Edition',
        welcomeMessage: 'Welcome to Lumière!',
        showPhone: false,
      }),
    });
    assert.equal(patchProfileA.status, 200);
    assert.equal(patchProfileA.body.settings.profile.tagline, 'Custom Roastery Edition');

    const patchAppA = await apiFetch(baseUrl, '/api/admin/settings/appearance', {
      method: 'PATCH',
      token: adminA.accessToken,
      body: JSON.stringify({
        themeMode: 'dark',
        primaryColor: '#0F766E',
        layoutMode: 'list',
      }),
    });
    assert.equal(patchAppA.status, 200);
    assert.equal(patchAppA.body.settings.appearance.themeMode, 'dark');
    assert.equal(patchAppA.body.settings.appearance.primaryColor, '#0F766E');

    // Apply bakery preset safely (merge missing categories only)
    const catsBefore = await apiFetch(baseUrl, '/api/admin/categories', { token: adminA.accessToken });
    const beforeCount = catsBefore.body.categories.length;
    const presetRes = await apiFetch(baseUrl, '/api/admin/settings/apply-preset', {
      method: 'POST',
      token: adminA.accessToken,
      body: JSON.stringify({
        businessType: 'bakery',
        applyCategories: true,
        applyDefaultPrepMinutes: true,
      }),
    });
    assert.equal(presetRes.status, 200);
    assert.ok(presetRes.body.addedCategories.includes('Bread'));
    const catsAfter = await apiFetch(baseUrl, '/api/admin/categories', { token: adminA.accessToken });
    assert.ok(catsAfter.body.categories.length > beforeCount);

    await new Promise((r) => setTimeout(r, 60));
    assert.equal(tenantBSettingsEvents, 0);
    socketB.disconnect();

    // Verify Tenant B settings and Guest QR payload remain completely unaffected
    const getBAfter = await apiFetch(baseUrl, '/api/admin/settings', { token: adminB.accessToken });
    assert.equal(getBAfter.body.settings.appearance.themeMode, 'light');
    assert.equal(getBAfter.body.settings.profile.name, 'Maison Kawa');

    const qrTokenB = runtime.seeded!.verde.tables[0].qrToken;
    const sessB = await apiFetch(baseUrl, '/api/qr/exchange', {
      method: 'POST',
      body: JSON.stringify({ qrToken: qrTokenB }),
    });
    assert.equal(sessB.status, 201);
    assert.equal(sessB.body.restaurant.name, 'Maison Kawa');
    assert.equal(sessB.body.restaurant.appearance.themeMode, 'light');

    const qrTokenA = runtime.seeded!.lumiere.tables[0].qrToken;
    const sessA = await apiFetch(baseUrl, '/api/qr/exchange', {
      method: 'POST',
      body: JSON.stringify({ qrToken: qrTokenA }),
    });
    assert.equal(sessA.status, 201);
    assert.equal(sessA.body.restaurant.appearance.themeMode, 'dark');
    assert.equal(sessA.body.restaurant.appearance.primaryColor, '#0F766E');
    assert.equal(sessA.body.restaurant.phone, null);

    // Bulk printable QR sheet endpoint generates scoped QR provisions for Tenant A tables
    const bulkQr = await apiFetch(baseUrl, '/api/admin/tables/bulk-qr', {
      method: 'POST',
      token: adminA.accessToken,
      body: JSON.stringify({}),
    });
    assert.equal(bulkQr.status, 200);
    assert.ok(Array.isArray(bulkQr.body.items));
    assert.ok(bulkQr.body.items.length >= 2);
    assert.ok(bulkQr.body.items[0].qrUrl.includes('/client?qr='));
  } finally {
    await runtime.close();
  }
});

test('Phase 1 Enforcement: hours, category active, product availability, ordering rules, self-cancel/modify & currency snapshot', async () => {
  const { runtime, baseUrl } = await startTestRuntime();
  try {
    const adminA = await loginStaff(baseUrl, 'admin@cafe-lumiere.local', 'LumiereAdmin!2026');
    const qrTokenA = runtime.seeded!.lumiere.tables[0].qrToken;
    const sessA = await apiFetch(baseUrl, '/api/qr/exchange', {
      method: 'POST',
      body: JSON.stringify({ qrToken: qrTokenA }),
    });
    assert.equal(sessA.status, 201);
    const tableTokenA = sessA.body.sessionToken as string;

    // 1. Temporarily closed restaurant rejects order with 409 RESTAURANT_CLOSED
    await apiFetch(baseUrl, '/api/admin/settings/profile', {
      method: 'PATCH',
      token: adminA.accessToken,
      body: JSON.stringify({ status: 'TEMPORARILY_CLOSED' }),
    });
    const closedOrder = await apiFetch(baseUrl, '/api/table/orders', {
      method: 'POST',
      token: tableTokenA,
      headers: { 'Idempotency-Key': `closed-${crypto.randomUUID()}` },
      body: JSON.stringify({
        items: [{ productId: 'prod_lum_double_espresso', quantity: 1 }],
      }),
    });
    assert.equal(closedOrder.status, 409);
    assert.equal(closedOrder.body.error.code, 'RESTAURANT_CLOSED');

    // Reopen
    await apiFetch(baseUrl, '/api/admin/settings/profile', {
      method: 'PATCH',
      token: adminA.accessToken,
      body: JSON.stringify({ status: 'ACTIVE' }),
    });

    // 2. Hidden category & TEMPORARILY_UNAVAILABLE product enforcement
    await apiFetch(baseUrl, '/api/admin/categories/cat_lum_pastries', {
      method: 'PATCH',
      token: adminA.accessToken,
      body: JSON.stringify({ isActive: false }),
    });
    await apiFetch(baseUrl, '/api/admin/products/prod_lum_double_espresso', {
      method: 'PATCH',
      token: adminA.accessToken,
      body: JSON.stringify({ availabilityStatus: 'TEMPORARILY_UNAVAILABLE' }),
    });

    const menuRes = await apiFetch(baseUrl, '/api/table/menu', { token: tableTokenA });
    assert.equal(menuRes.status, 200);
    assert.ok(!menuRes.body.categories.some((c: { id: string }) => c.id === 'cat_lum_pastries'));
    const espressoMenu = menuRes.body.products.find(
      (p: { id: string }) => p.id === 'prod_lum_double_espresso'
    );
    assert.equal(espressoMenu.availabilityStatus, 'TEMPORARILY_UNAVAILABLE');
    assert.equal(espressoMenu.isAvailable, false);

    const hiddenCatOrder = await apiFetch(baseUrl, '/api/table/orders', {
      method: 'POST',
      token: tableTokenA,
      headers: { 'Idempotency-Key': `hcat-${crypto.randomUUID()}` },
      body: JSON.stringify({
        items: [{ productId: 'prod_lum_pistachio_croissant', quantity: 1 }],
      }),
    });
    assert.equal(hiddenCatOrder.status, 409);
    assert.equal(hiddenCatOrder.body.error.code, 'CATEGORY_INACTIVE');

    const tempUnavailOrder = await apiFetch(baseUrl, '/api/table/orders', {
      method: 'POST',
      token: tableTokenA,
      headers: { 'Idempotency-Key': `tempu-${crypto.randomUUID()}` },
      body: JSON.stringify({
        items: [{ productId: 'prod_lum_double_espresso', quantity: 1 }],
      }),
    });
    assert.equal(tempUnavailOrder.status, 409);

    // Restore both
    await apiFetch(baseUrl, '/api/admin/categories/cat_lum_pastries', {
      method: 'PATCH',
      token: adminA.accessToken,
      body: JSON.stringify({ isActive: true }),
    });
    await apiFetch(baseUrl, '/api/admin/products/prod_lum_double_espresso', {
      method: 'PATCH',
      token: adminA.accessToken,
      body: JSON.stringify({ availabilityStatus: 'AVAILABLE' }),
    });

    // 3. Enforce minOrderCents, TAKEAWAY customerName requirement, and loyaltyEnabled=false
    await apiFetch(baseUrl, '/api/admin/settings/ordering', {
      method: 'PATCH',
      token: adminA.accessToken,
      body: JSON.stringify({
        minOrderCents: 10000, // 10.000 DT
        loyaltyEnabled: false,
        allowCustomerCancel: true,
        allowCustomerModify: true,
      }),
    });

    const loyalCheckDisabled = await apiFetch(baseUrl, '/api/table/loyalty/check-in', {
      method: 'POST',
      token: tableTokenA,
      body: JSON.stringify({ identifier: '+21620111222' }),
    });
    assert.equal(loyalCheckDisabled.status, 409);
    assert.equal(loyalCheckDisabled.body.error.code, 'LOYALTY_DISABLED');

    const missingNameTakeaway = await apiFetch(baseUrl, '/api/table/orders', {
      method: 'POST',
      token: tableTokenA,
      headers: { 'Idempotency-Key': `takeaway-noname-${crypto.randomUUID()}` },
      body: JSON.stringify({
        orderingMode: 'TAKEAWAY',
        items: [{ productId: 'prod_lum_flat_white', quantity: 2 }],
      }),
    });
    assert.equal(missingNameTakeaway.status, 400);
    assert.equal(missingNameTakeaway.body.error.code, 'CUSTOMER_NAME_REQUIRED');

    const underMinOrder = await apiFetch(baseUrl, '/api/table/orders', {
      method: 'POST',
      token: tableTokenA,
      headers: { 'Idempotency-Key': `min-${crypto.randomUUID()}` },
      body: JSON.stringify({
        orderingMode: 'DINE_IN',
        items: [{ productId: 'prod_lum_double_espresso', quantity: 1 }], // 3.500 DT < 10.000 DT
      }),
    });
    assert.equal(underMinOrder.status, 409);
    assert.equal(underMinOrder.body.error.code, 'MIN_ORDER_NOT_MET');

    // 4. Place valid TAKEAWAY order (autoConfirm=false -> PENDING), modify notes, then cancel (with loyalty re-enabled so points reverse!)
    await apiFetch(baseUrl, '/api/admin/settings/ordering', {
      method: 'PATCH',
      token: adminA.accessToken,
      body: JSON.stringify({
        minOrderCents: 0,
        loyaltyEnabled: true,
      }),
    });

    const loyMember = await apiFetch(baseUrl, '/api/table/loyalty/check-in', {
      method: 'POST',
      token: tableTokenA,
      body: JSON.stringify({ identifier: '+21620111222' }),
    });
    const balanceBefore = loyMember.body.account.pointsBalance as number;
    const loyAccountId = loyMember.body.account.id as string;

    const validOrderRes = await apiFetch(baseUrl, '/api/table/orders', {
      method: 'POST',
      token: tableTokenA,
      headers: { 'Idempotency-Key': `valid-${crypto.randomUUID()}` },
      body: JSON.stringify({
        orderingMode: 'TAKEAWAY',
        customerName: 'Leila',
        pickupInfo: 'In 10 min',
        loyaltyAccountId: loyAccountId,
        items: [{ productId: 'prod_lum_flat_white', quantity: 2 }],
      }),
    });
    assert.equal(validOrderRes.status, 201);
    assert.equal(validOrderRes.body.order.status, 'PENDING');
    assert.equal(validOrderRes.body.order.currencySnapshot, 'TND');
    const orderId = validOrderRes.body.order.id as string;

    const modifiedRes = await apiFetch(baseUrl, `/api/table/orders/${orderId}`, {
      method: 'PATCH',
      token: tableTokenA,
      body: JSON.stringify({ customerNotes: 'Oat milk please', pickupInfo: 'In 15 min' }),
    });
    assert.equal(modifiedRes.status, 200);
    assert.equal(modifiedRes.body.order.customerNotes, 'Oat milk please');
    assert.equal(modifiedRes.body.order.pickupInfo, 'In 15 min');

    // Place a second order that auto-confirms, then verify currency snapshot preservation
    const cancelRes = await apiFetch(baseUrl, `/api/table/orders/${orderId}/cancel`, {
      method: 'POST',
      token: tableTokenA,
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.body.order.status, 'CANCELLED');

    const loyAfterCancel = await apiFetch(baseUrl, `/api/table/loyalty/${loyAccountId}`, {
      token: tableTokenA,
    });
    assert.equal(loyAfterCancel.body.account.pointsBalance, balanceBefore);

    // 5. autoConfirmOrders=true + allowMultipleOrders=false + currency switch preserves historical snapshot
    await apiFetch(baseUrl, '/api/admin/settings/ordering', {
      method: 'PATCH',
      token: adminA.accessToken,
      body: JSON.stringify({
        autoConfirmOrders: true,
        allowMultipleOrders: false,
      }),
    });

    const autoConfRes = await apiFetch(baseUrl, '/api/table/orders', {
      method: 'POST',
      token: tableTokenA,
      headers: { 'Idempotency-Key': `autoconf-${crypto.randomUUID()}` },
      body: JSON.stringify({
        items: [{ productId: 'prod_lum_flat_white', quantity: 1 }],
      }),
    });
    assert.equal(autoConfRes.status, 201);
    assert.equal(autoConfRes.body.order.status, 'CONFIRMED');
    assert.equal(autoConfRes.body.order.currencySnapshot, 'TND');

    const secondBlocked = await apiFetch(baseUrl, '/api/table/orders', {
      method: 'POST',
      token: tableTokenA,
      headers: { 'Idempotency-Key': `multiblock-${crypto.randomUUID()}` },
      body: JSON.stringify({
        items: [{ productId: 'prod_lum_double_espresso', quantity: 1 }],
      }),
    });
    assert.equal(secondBlocked.status, 409);
    assert.equal(secondBlocked.body.error.code, 'MULTIPLE_ORDERS_DISABLED');

    // Switch currency to EUR; historical order retains TND currencySnapshot
    await apiFetch(baseUrl, '/api/admin/settings/regional', {
      method: 'PATCH',
      token: adminA.accessToken,
      body: JSON.stringify({ currency: 'EUR', currencyDecimals: 2 }),
    });
    const guestOrderAfter = await apiFetch(baseUrl, `/api/table/orders/${autoConfRes.body.order.id}`, {
      token: tableTokenA,
    });
    assert.equal(guestOrderAfter.body.order.currencySnapshot, 'TND');
  } finally {
    await runtime.close();
  }
});

test('Fast order placement, batch order retrieval, and 30-day stats series integrity', async () => {
  const { runtime, baseUrl } = await startTestRuntime();
  try {
    const adminA = await loginStaff(baseUrl, 'admin@cafe-lumiere.local', 'LumiereAdmin!2026');
    const demoRes = await apiFetch(baseUrl, '/api/demo/showcase-session', { method: 'POST' });
    assert.equal(demoRes.status, 201);
    const tableToken = demoRes.body.sessionToken as string;

    const menuRes = await apiFetch(baseUrl, '/api/table/menu', { token: tableToken });
    assert.equal(menuRes.status, 200);
    const availProducts = (menuRes.body.products as Array<{ id: string; isAvailable: boolean }>).filter(
      (p) => p.isAvailable
    );
    assert.ok(availProducts.length >= 2);
    const firstProdId = availProducts[0].id;
    const secondProdId = availProducts[1].id;

    // Place 10 orders sequentially and verify fast completion & accurate DTO construction
    const t0 = performance.now();
    const createdOrderNumbers: number[] = [];
    for (let i = 0; i < 10; i += 1) {
      const ordRes = await apiFetch(baseUrl, '/api/table/orders', {
        method: 'POST',
        token: tableToken,
        headers: { 'Idempotency-Key': `fast-order-${i}-${crypto.randomUUID()}` },
        body: JSON.stringify({
          items: [
            { productId: firstProdId, quantity: 1 },
            { productId: secondProdId, quantity: 2 },
          ],
          orderingMode: 'DINE_IN',
          customerNotes: `Batch order ${i}`,
        }),
      });
      assert.equal(ordRes.status, 201);
      assert.ok(ordRes.body.order.tableLabel);
      assert.ok(ordRes.body.order.estimatedPrepMinutes > 0);
      assert.equal(ordRes.body.order.items.length, 2);
      createdOrderNumbers.push(ordRes.body.order.orderNumber);
    }
    const elapsedMs = performance.now() - t0;
    assert.ok(elapsedMs < 3000, `Expected 10 orders to finish well under 3s, took ${elapsedMs}ms`);

    // Verify batch order retrieval preserves descending createdAt order
    const tableOrdersRes = await apiFetch(baseUrl, '/api/table/orders', { token: tableToken });
    assert.equal(tableOrdersRes.status, 200);
    assert.ok(tableOrdersRes.body.orders.length >= 10);

    const adminOrdersRes = await apiFetch(baseUrl, '/api/admin/orders', {
      token: adminA.accessToken,
    });
    assert.equal(adminOrdersRes.status, 200);
    assert.equal(
      adminOrdersRes.body.orders[0].orderNumber,
      createdOrderNumbers[createdOrderNumbers.length - 1]
    );

    // Verify 30-day stats endpoint returns 30 daily buckets including newly created orders
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29, 0, 0, 0, 0);
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
    const params = new URLSearchParams({
      dayStart: start.toISOString(),
      dayEnd: end.toISOString(),
      tzOffsetMinutes: String(start.getTimezoneOffset()),
      rangeLabel: 'Last 30 Days',
    });
    const statsRes = await apiFetch(baseUrl, `/api/admin/stats?${params.toString()}`, {
      token: adminA.accessToken,
    });
    assert.equal(statsRes.status, 200);
    assert.equal(statsRes.body.stats.dailyMetrics.bucketGranularity, 'day');
    assert.equal(statsRes.body.stats.dailyMetrics.hourlySeries.length, 30);
    assert.ok(statsRes.body.stats.totalOrders >= 10);
  } finally {
    await runtime.close();
  }
});

test('Guest menu and Admin routes expose EN/FR/AR languages and category/product translations', async () => {
  const { runtime, baseUrl } = await startTestRuntime();
  try {
    const adminA = await loginStaff(baseUrl, 'admin@cafe-lumiere.local', 'LumiereAdmin!2026');
    const demoRes = await apiFetch(baseUrl, '/api/demo/showcase-session', { method: 'POST' });
    assert.equal(demoRes.status, 201);
    const tableToken = demoRes.body.sessionToken as string;

    const menuRes = await apiFetch(baseUrl, '/api/table/menu', { token: tableToken });
    assert.equal(menuRes.status, 200);
    assert.deepEqual(menuRes.body.restaurant.enabledLanguages, ['en', 'fr', 'ar']);

    const pourOver = menuRes.body.products.find(
      (p: { id: string }) => p.id === 'prod_lum_pour_over'
    );
    assert.ok(pourOver);
    assert.equal(pourOver.translations?.name?.fr, "V60 Pour-Over d'Éthiopie");
    assert.equal(pourOver.translations?.name?.ar, 'قهوة V60 إثيوبية');

    const espressoCat = menuRes.body.categories.find(
      (c: { id: string }) => c.id === 'cat_lum_espresso'
    );
    assert.ok(espressoCat);
    assert.equal(espressoCat.translations?.name?.fr, 'Espresso et Classiques');
    assert.equal(espressoCat.translations?.name?.ar, 'إسبريسو والكلاسيكيات');

    // Admin Settings reflects EN/FR/AR
    const settingsRes = await apiFetch(baseUrl, '/api/admin/settings', {
      token: adminA.accessToken,
    });
    assert.equal(settingsRes.status, 200);
    assert.deepEqual(settingsRes.body.settings.regional.enabledLanguages, ['en', 'fr', 'ar']);

    // Admin can create and update a product with custom translations
    const customProdRes = await apiFetch(baseUrl, '/api/admin/products', {
      method: 'POST',
      token: adminA.accessToken,
      body: JSON.stringify({
        categoryId: 'cat_lum_espresso',
        name: 'Cortado',
        description: 'Equal parts espresso and steamed milk.',
        priceCents: 4200,
        translations: {
          name: { en: 'Cortado', fr: 'Cortado Maison', ar: 'كورتادو' },
        },
      }),
    });
    assert.equal(customProdRes.status, 201);
    assert.equal(customProdRes.body.product.translations?.name?.ar, 'كورتادو');
  } finally {
    await runtime.close();
  }
});

test('Step 3: Cafe Lumiere (12 items) and Maison Kawa (12 items) catalog expansion and durability', async () => {
  const { runtime, baseUrl } = await startTestRuntime();
  try {
    const adminLumiere = await loginStaff(baseUrl, 'admin@cafe-lumiere.local', 'LumiereAdmin!2026');
    const adminKawa = await loginStaff(baseUrl, 'admin@maison-kawa.local', 'KawaAdmin!2026');

    // 1. Cafe Lumiere menu check
    const lumProdsRes = await apiFetch(baseUrl, '/api/admin/products', {
      token: adminLumiere.accessToken,
    });
    assert.equal(lumProdsRes.status, 200);
    const lumProds = lumProdsRes.body.products as Array<{
      id: string;
      name: string;
      priceCents: number;
      imageUrl: string | null;
      isAvailable: boolean;
      translations?: { name?: { en?: string; fr?: string; ar?: string } };
    }>;
    assert.equal(lumProds.length, 12, 'Cafe Lumiere must have exactly 12 products');

    const availableLum = lumProds.filter((p) => p.isAvailable);
    const outOfStockLum = lumProds.filter((p) => !p.isAvailable);
    assert.equal(availableLum.length, 11);
    assert.equal(outOfStockLum.length, 1);
    assert.equal(outOfStockLum[0].id, 'prod_lum_cardamom_cold_brew');

    // Verify all 12 products have valid non-null images in Cafe Lumiere
    for (const p of lumProds) {
      assert.ok(p.imageUrl, `Product ${p.id} must have an image`);
      assert.ok(p.imageUrl.startsWith('/src/assets/images/'));
      assert.ok(p.translations?.name?.fr, `Product ${p.id} must have French name`);
      assert.ok(p.translations?.name?.ar, `Product ${p.id} must have Arabic name`);
    }

    // 2. Maison Kawa menu check
    const kawaProdsRes = await apiFetch(baseUrl, '/api/admin/products', {
      token: adminKawa.accessToken,
    });
    assert.equal(kawaProdsRes.status, 200);
    const kawaProds = kawaProdsRes.body.products as Array<{
      id: string;
      name: string;
      priceCents: number;
      imageUrl: string | null;
      isAvailable: boolean;
      translations?: { name?: { en?: string; fr?: string; ar?: string } };
    }>;
    assert.equal(kawaProds.length, 12, 'Maison Kawa must have exactly 12 products');
    const availableKawa = kawaProds.filter((p) => p.isAvailable);
    assert.equal(availableKawa.length, 12);

    // Verify ALL 12 products in Maison Kawa have valid hosted photos
    for (const prod of kawaProds) {
      assert.ok(prod.imageUrl?.startsWith('/src/assets/images/'), `${prod.id} must have hosted image`);
      assert.ok(prod.translations?.name?.fr, `${prod.id} must have French name`);
      assert.ok(prod.translations?.name?.ar, `${prod.id} must have Arabic name`);
    }

    // 3. Check tenant-aware tray footer formatting
    assert.equal(formatEnjoyFooter('Café Lumière', 'en'), 'Enjoy your time at Café Lumière!');
    assert.equal(formatEnjoyFooter('Café Lumière', 'fr'), 'Profitez de votre moment au Café Lumière !');
    assert.equal(formatEnjoyFooter('Café Lumière', 'ar'), 'استمتع بوقتك في مقهى لوميير!');

    assert.equal(formatEnjoyFooter('Maison Kawa', 'en'), 'Enjoy your time at Maison Kawa!');
    assert.equal(formatEnjoyFooter('Maison Kawa', 'fr'), 'Profitez de votre moment à Maison Kawa !');
    assert.equal(formatEnjoyFooter('Maison Kawa', 'ar'), 'استمتع بوقتك في ميزون كاوا!');

    // 4. Check Terrace 6 remains in Terrace area with 6 seats
    const lumTablesRes = await apiFetch(baseUrl, '/api/admin/tables', {
      token: adminLumiere.accessToken,
    });
    assert.equal(lumTablesRes.status, 200);
    const terrace6 = lumTablesRes.body.tables.find(
      (t: { label: string }) => t.label === 'Terrace 6'
    );
    assert.ok(terrace6);
    assert.equal(terrace6.area, 'Terrace');
    assert.equal(terrace6.seats, 6);
  } finally {
    await runtime.close();
  }
});

test('Drink modifiers pricing, payment method persistence, and idempotency verification', async () => {
  const { runtime, baseUrl } = await startTestRuntime();
  try {
    const adminA = await loginStaff(baseUrl, 'admin@cafe-lumiere.local', 'LumiereAdmin!2026');
    await apiFetch(baseUrl, '/api/admin/settings/tax', {
      method: 'PATCH',
      token: adminA.accessToken,
      body: JSON.stringify({ vatRatePercent: 0, serviceFeeRatePercent: 0 }),
    });
    const sess = await apiFetch(baseUrl, '/api/demo/showcase-session', { method: 'POST' });
    assert.equal(sess.status, 201);
    const tableToken = sess.body.sessionToken as string;

    // Artisan Flat White base = 5500 millimes
    // Modifiers: large (+2000) + oat (+1000) + extraShot (+1500) = +4500 => unit 10000, qty 2 => 20000
    // Pistachio Butter Croissant base = 6200 millimes (pastry ignores tampered modifiers => +0)
    const idempKey = `mod-order-${crypto.randomUUID()}`;
    const orderRes = await apiFetch(baseUrl, '/api/table/orders', {
      method: 'POST',
      token: tableToken,
      headers: { 'Idempotency-Key': idempKey },
      body: JSON.stringify({
        paymentMethod: 'CARD_ON_DELIVERY',
        items: [
          {
            productId: 'prod_lum_flat_white',
            quantity: 2,
            modifiers: {
              size: 'large',
              milk: 'oat',
              temperature: 'hot',
              extraShot: true,
              extraSyrup: false,
            },
          },
          {
            productId: 'prod_lum_pistachio_croissant',
            quantity: 1,
            modifiers: {
              size: 'large',
              milk: 'oat',
              extraShot: true,
            },
          },
        ],
      }),
    });
    assert.equal(orderRes.status, 201);
    assert.equal(orderRes.body.order.paymentMethod, 'CARD_ON_DELIVERY');
    assert.equal(orderRes.body.order.totalCents, 26200);

    const flatWhiteLine = orderRes.body.order.items.find(
      (i: { productId: string }) => i.productId === 'prod_lum_flat_white'
    );
    assert.ok(flatWhiteLine);
    assert.equal(flatWhiteLine.unitPriceCents, 10000);
    assert.equal(flatWhiteLine.lineTotalCents, 20000);
    assert.equal(flatWhiteLine.modifiers.length, 3);

    const pastryLine = orderRes.body.order.items.find(
      (i: { productId: string }) => i.productId === 'prod_lum_pistachio_croissant'
    );
    assert.ok(pastryLine);
    assert.equal(pastryLine.unitPriceCents, 6200);
    assert.equal(pastryLine.modifiers.length, 0);

    // Same idempotency key with different paymentMethod -> 409 conflict
    const conflictRes = await apiFetch(baseUrl, '/api/table/orders', {
      method: 'POST',
      token: tableToken,
      headers: { 'Idempotency-Key': idempKey },
      body: JSON.stringify({
        paymentMethod: 'DEMO_CARD',
        items: [
          {
            productId: 'prod_lum_flat_white',
            quantity: 2,
            modifiers: {
              size: 'large',
              milk: 'oat',
              temperature: 'hot',
              extraShot: true,
              extraSyrup: false,
            },
          },
          {
            productId: 'prod_lum_pistachio_croissant',
            quantity: 1,
            modifiers: {
              size: 'large',
              milk: 'oat',
              extraShot: true,
            },
          },
        ],
      }),
    });
    assert.equal(conflictRes.status, 409);

    // DEMO_CARD order is visible to both guest orders and admin orders with paymentMethod & modifiers
    const demoCardRes = await apiFetch(baseUrl, '/api/table/orders', {
      method: 'POST',
      token: tableToken,
      headers: { 'Idempotency-Key': `demo-card-${crypto.randomUUID()}` },
      body: JSON.stringify({
        paymentMethod: 'DEMO_CARD',
        items: [
          {
            productId: 'prod_lum_iced_matcha',
            quantity: 1,
            modifiers: { size: 'medium', milk: 'almond', temperature: 'iced', extraSyrup: true },
          },
        ],
      }),
    });
    assert.equal(demoCardRes.status, 201);
    assert.equal(demoCardRes.body.order.paymentMethod, 'DEMO_CARD');
    // Matcha base = 8500 + medium(1000) + almond(1000) + syrup(1000) = 11500
    assert.equal(demoCardRes.body.order.totalCents, 11500);

    const adminOrders = await apiFetch(baseUrl, '/api/admin/orders', {
      token: adminA.accessToken,
    });
    assert.equal(adminOrders.status, 200);
    const fetchedDemo = adminOrders.body.orders.find(
      (o: { id: string }) => o.id === demoCardRes.body.order.id
    );
    assert.ok(fetchedDemo);
    assert.equal(fetchedDemo.paymentMethod, 'DEMO_CARD');
    assert.equal(fetchedDemo.items[0].modifiers.length, 3);
  } finally {
    await runtime.close();
  }
});

test('Printable QR Sheet is strictly read-only, exposes full 32-char tokens matching SHA-256 hashes, and repairs legacy rows once', async () => {
  const { hashOpaqueToken } = await import('../src/server/auth.ts');
  const { ensureTableQrTokensBackfilled } = await import('../src/server/seed.ts');

  const { runtime, baseUrl } = await startTestRuntime();
  try {
    const adminA = await loginStaff(baseUrl, 'admin@cafe-lumiere.local', 'LumiereAdmin!2026');

    const tablesBefore = await apiFetch(baseUrl, '/api/admin/tables', {
      token: adminA.accessToken,
    });
    assert.equal(tablesBefore.status, 200);
    const versionsBefore = new Map<string, number>(
      tablesBefore.body.tables.map((t: { id: string; qrTokenVersion: number }) => [t.id, t.qrTokenVersion])
    );

    // Opening Printable QR Sheet 3 times must NEVER rotate tokens or bump versions
    const sheet1 = await apiFetch(baseUrl, '/api/admin/tables/qr-sheet', {
      token: adminA.accessToken,
    });
    const sheet2 = await apiFetch(baseUrl, '/api/admin/tables/qr-sheet', {
      token: adminA.accessToken,
    });
    const sheet3 = await apiFetch(baseUrl, '/api/admin/tables/qr-sheet', {
      token: adminA.accessToken,
    });
    assert.equal(sheet1.status, 200);
    assert.equal(sheet2.status, 200);
    assert.equal(sheet3.status, 200);
    assert.equal(sheet1.body.items.length, 4);

    assert.deepEqual(
      sheet1.body.items.map((i: { tableId: string; qrToken: string; qrTokenVersion: number }) => ({
        tableId: i.tableId,
        qrToken: i.qrToken,
        qrTokenVersion: i.qrTokenVersion,
      })),
      sheet3.body.items.map((i: { tableId: string; qrToken: string; qrTokenVersion: number }) => ({
        tableId: i.tableId,
        qrToken: i.qrToken,
        qrTokenVersion: i.qrTokenVersion,
      }))
    );

    const tablesAfterSheet = await apiFetch(baseUrl, '/api/admin/tables', {
      token: adminA.accessToken,
    });
    for (const t of tablesAfterSheet.body.tables as Array<{ id: string; qrTokenVersion: number }>) {
      assert.equal(t.qrTokenVersion, versionsBefore.get(t.id));
    }

    // Every item has a 32-char base64url token, full qrUrl, and passes /api/qr/exchange
    for (const item of sheet1.body.items as Array<{
      tableId: string;
      label: string;
      qrToken: string;
      qrUrl: string;
      qrSvg: string;
    }>) {
      assert.match(item.qrToken, /^[A-Za-z0-9_-]{32}$/);
      assert.ok(item.qrUrl.endsWith(`/client?qr=${encodeURIComponent(item.qrToken)}`));
      assert.ok(item.qrSvg.includes('<svg'));

      const exToken = await apiFetch(baseUrl, '/api/qr/exchange', {
        method: 'POST',
        body: JSON.stringify({ qrToken: item.qrToken }),
      });
      assert.equal(exToken.status, 201);
      assert.equal(exToken.body.session.tableId, item.tableId);

      const exUrl = await apiFetch(baseUrl, '/api/qr/exchange', {
        method: 'POST',
        body: JSON.stringify({ qrToken: item.qrUrl }),
      });
      assert.equal(exUrl.status, 201);
      assert.equal(exUrl.body.session.tableId, item.tableId);
    }

    // Explicit rotation increments ONLY the target table and updates what the sheet returns
    const table4Before = sheet1.body.items.find(
      (i: { tableId: string }) => i.tableId === 'tbl_lum_4'
    ) as { tableId: string; qrToken: string; qrTokenVersion: number };
    const rotated = await apiFetch(baseUrl, '/api/admin/tables/tbl_lum_4/qr/rotate', {
      method: 'POST',
      token: adminA.accessToken,
    });
    assert.equal(rotated.status, 200);
    assert.equal(rotated.body.qrTokenVersion, table4Before.qrTokenVersion + 1);
    assert.match(rotated.body.qrToken, /^[A-Za-z0-9_-]{32}$/);

    const oldExchange = await apiFetch(baseUrl, '/api/qr/exchange', {
      method: 'POST',
      body: JSON.stringify({ qrToken: table4Before.qrToken }),
    });
    assert.equal(oldExchange.status, 401);

    const sheetAfterRotate = await apiFetch(baseUrl, '/api/admin/tables/qr-sheet', {
      token: adminA.accessToken,
    });
    const table4After = sheetAfterRotate.body.items.find(
      (i: { tableId: string }) => i.tableId === 'tbl_lum_4'
    ) as { qrToken: string; qrTokenVersion: number };
    assert.equal(table4After.qrTokenVersion, table4Before.qrTokenVersion + 1);
    assert.equal(table4After.qrToken, rotated.body.qrToken);

    const newExchange = await apiFetch(baseUrl, '/api/qr/exchange', {
      method: 'POST',
      body: JSON.stringify({ qrToken: table4After.qrToken }),
    });
    assert.equal(newExchange.status, 201);
    assert.equal(newExchange.body.session.tableId, 'tbl_lum_4');

    // Legacy backfill: simulate a table whose qr_token_raw was NULL (legacy schema)
    runtime.db
      .prepare(`UPDATE tables SET qr_token_raw = NULL WHERE id = 'tbl_lum_2'`)
      .run();
    const versionBeforeBackfill = (
      runtime.db
        .prepare(`SELECT qr_token_version FROM tables WHERE id = 'tbl_lum_2'`)
        .get() as { qr_token_version: number }
    ).qr_token_version;

    ensureTableQrTokensBackfilled(runtime.db);
    const afterFirstBackfill = runtime.db
      .prepare(`SELECT qr_token_hash, qr_token_raw, qr_token_version FROM tables WHERE id = 'tbl_lum_2'`)
      .get() as { qr_token_hash: string; qr_token_raw: string | null; qr_token_version: number };
    assert.ok(afterFirstBackfill.qr_token_raw);
    assert.match(afterFirstBackfill.qr_token_raw, /^[A-Za-z0-9_-]{32}$/);
    assert.equal(hashOpaqueToken(afterFirstBackfill.qr_token_raw), afterFirstBackfill.qr_token_hash);
    assert.equal(afterFirstBackfill.qr_token_version, versionBeforeBackfill + 1);

    // Running backfill a second time MUST be a strict no-op
    ensureTableQrTokensBackfilled(runtime.db);
    const afterSecondBackfill = runtime.db
      .prepare(`SELECT qr_token_hash, qr_token_raw, qr_token_version FROM tables WHERE id = 'tbl_lum_2'`)
      .get() as { qr_token_hash: string; qr_token_raw: string | null; qr_token_version: number };
    assert.deepEqual(afterSecondBackfill, afterFirstBackfill);
  } finally {
    await runtime.close();
  }
});



test('Multi-tenant café onboarding: RBAC, empty vs generic starter menu, isolated QR/orders/staff', async () => {
  const { runtime, baseUrl } = await startTestRuntime();
  try {
    const owner = await loginStaff(baseUrl, 'owner@smartmenu.local', TEST_OWNER_PASSWORD);
    assert.equal(owner.user.role, 'SUPER_ADMIN');
    assert.ok(Array.isArray(owner.accessibleCafes));
    assert.ok(owner.accessibleCafes.length >= 2);

    const adminLum = await loginStaff(baseUrl, 'admin@cafe-lumiere.local', 'LumiereAdmin!2026');

    // Non-SUPER_ADMIN tenant admin cannot list, create, or edit platform cafés or switch tenants
    const lumListCafes = await apiFetch(baseUrl, '/api/admin/cafes', {
      token: adminLum.accessToken,
    });
    assert.equal(lumListCafes.status, 403);

    const lumCreateCafe = await apiFetch(baseUrl, '/api/admin/cafes', {
      method: 'POST',
      token: adminLum.accessToken,
      body: JSON.stringify({
        name: 'Unauthorized Cafe',
        currency: 'TND',
        defaultLanguage: 'en',
        starterMenu: 'empty',
      }),
    });
    assert.equal(lumCreateCafe.status, 403);

    const lumSwitchKawa = await apiFetch(baseUrl, '/api/auth/switch-cafe', {
      method: 'POST',
      token: adminLum.accessToken,
      body: JSON.stringify({ restaurantId: 'rest_kawa' }),
    });
    assert.equal(lumSwitchKawa.status, 403);

    // 1. Create a 3rd café with an EMPTY starter menu and dedicated admin account
    const createSolRes = await apiFetch(baseUrl, '/api/admin/cafes', {
      method: 'POST',
      token: owner.accessToken,
      body: JSON.stringify({
        name: 'Café Sol',
        address: '14 Rue de Marseille, Tunis',
        phone: '+216 71 222 333',
        currency: 'TND',
        defaultLanguage: 'fr',
        starterMenu: 'empty',
        adminEmail: 'admin@cafe-sol.local',
        adminName: 'Yasmine Sol',
        adminPassword: 'SolAdmin!2026',
      }),
    });
    assert.equal(createSolRes.status, 201);
    const cafeSol = createSolRes.body.cafe as {
      id: string;
      name: string;
      slug: string;
      currency: string;
      defaultLanguage: string;
      isActive: boolean;
      tableCount: number;
      categoryCount: number;
      productCount: number;
      orderCount: number;
    };
    assert.equal(cafeSol.name, 'Café Sol');
    assert.equal(cafeSol.currency, 'TND');
    assert.equal(cafeSol.defaultLanguage, 'fr');
    assert.equal(cafeSol.isActive, true);
    assert.equal(cafeSol.tableCount, 2);
    assert.equal(cafeSol.categoryCount, 0);
    assert.equal(cafeSol.productCount, 0);
    assert.equal(cafeSol.orderCount, 0);

    // 2. Create a 4th café with GENERIC starter menu (must NOT copy Lumière/Kawa items or orders)
    const createOasisRes = await apiFetch(baseUrl, '/api/admin/cafes', {
      method: 'POST',
      token: owner.accessToken,
      body: JSON.stringify({
        name: 'Espresso Oasis',
        address: 'La Marsa',
        phone: '+216 71 444 555',
        currency: 'TND',
        defaultLanguage: 'ar',
        starterMenu: 'starter',
      }),
    });
    assert.equal(createOasisRes.status, 201);
    const cafeOasis = createOasisRes.body.cafe as {
      id: string;
      tableCount: number;
      categoryCount: number;
      productCount: number;
      orderCount: number;
    };
    assert.equal(cafeOasis.tableCount, 2);
    assert.equal(cafeOasis.categoryCount, 2);
    assert.equal(cafeOasis.productCount, 3);
    assert.equal(cafeOasis.orderCount, 0);

    // Switch Platform Owner into Espresso Oasis and verify starter items are generic only
    const switchOasis = await apiFetch(baseUrl, '/api/auth/switch-cafe', {
      method: 'POST',
      token: owner.accessToken,
      body: JSON.stringify({ restaurantId: cafeOasis.id }),
    });
    assert.equal(switchOasis.status, 200);
    assert.equal(switchOasis.body.user.restaurantId, cafeOasis.id);
    const oasisToken = switchOasis.body.accessToken as string;

    const oasisProdsRes = await apiFetch(baseUrl, '/api/admin/products', { token: oasisToken });
    assert.equal(oasisProdsRes.status, 200);
    const oasisProds = oasisProdsRes.body.products as Array<{ name: string }>;
    assert.equal(oasisProds.length, 3);
    const oasisNames = oasisProds.map((p) => p.name);
    assert.ok(oasisNames.includes('House Espresso'));
    assert.ok(!oasisNames.some((n) => n.includes('Lumière') || n.includes('Kawa')));

    const oasisOrdersRes = await apiFetch(baseUrl, '/api/admin/orders', { token: oasisToken });
    assert.equal(oasisOrdersRes.status, 200);
    assert.equal(oasisOrdersRes.body.orders.length, 0);

    // Dedicated Café Sol admin can sign in and access ONLY Café Sol (no Lumière/Kawa access)
    const solAdmin = await loginStaff(baseUrl, 'admin@cafe-sol.local', 'SolAdmin!2026');
    assert.equal(solAdmin.user.restaurantId, cafeSol.id);
    assert.equal(solAdmin.accessibleCafes.length, 1);
    assert.equal(solAdmin.accessibleCafes[0].id, cafeSol.id);

    const solSwitchLum = await apiFetch(baseUrl, '/api/auth/switch-cafe', {
      method: 'POST',
      token: solAdmin.accessToken,
      body: JSON.stringify({ restaurantId: 'rest_lumiere' }),
    });
    assert.equal(solSwitchLum.status, 403);

    // Custom café footer localization in EN / FR / AR
    assert.equal(formatEnjoyFooter('Café Sol', 'en'), 'Enjoy your time at Café Sol!');
    assert.equal(formatEnjoyFooter('Café Sol', 'fr'), 'Profitez de votre moment à Café Sol !');
    assert.equal(formatEnjoyFooter('Café Sol', 'ar'), 'استمتع بوقتك في Café Sol!');
  } finally {
    await runtime.close();
  }
});

test('Tenant picker APIs, QR tenant scoping, profile edit, and disable/enable guest order enforcement', async () => {
  const { runtime, baseUrl } = await startTestRuntime();
  try {
    const owner = await loginStaff(baseUrl, 'owner@smartmenu.local', TEST_OWNER_PASSWORD);

    const createRes = await apiFetch(baseUrl, '/api/admin/cafes', {
      method: 'POST',
      token: owner.accessToken,
      body: JSON.stringify({
        name: 'Atelier Moka',
        address: 'Lac 2, Tunis',
        phone: '+216 71 888 999',
        currency: 'TND',
        defaultLanguage: 'en',
        starterMenu: 'starter',
      }),
    });
    assert.equal(createRes.status, 201);
    const cafeId = createRes.body.cafe.id as string;

    // 1. Public tenant picker lists Lumière, Kawa, and Atelier Moka
    const publicCafesRes = await apiFetch(baseUrl, '/api/cafes');
    assert.equal(publicCafesRes.status, 200);
    const publicCafes = publicCafesRes.body.cafes as Array<{
      id: string;
      name: string;
      tables: Array<{ id: string; label: string }>;
    }>;
    const pickedMoka = publicCafes.find((c) => c.id === cafeId);
    assert.ok(pickedMoka);
    assert.equal(pickedMoka.tables.length, 2);

    // 2. Client guest session opens the SELECTED café (never silently defaulting to Lumière)
    const guestSessRes = await apiFetch(baseUrl, `/api/cafes/${cafeId}/guest-session`, {
      method: 'POST',
      body: JSON.stringify({ tableId: pickedMoka.tables[0].id }),
    });
    assert.equal(guestSessRes.status, 201);
    assert.equal(guestSessRes.body.restaurant.id, cafeId);
    assert.equal(guestSessRes.body.restaurant.name, 'Atelier Moka');
    const guestToken = guestSessRes.body.sessionToken as string;

    const guestMenuRes = await apiFetch(baseUrl, '/api/table/menu', { token: guestToken });
    assert.equal(guestMenuRes.status, 200);
    assert.equal(guestMenuRes.body.restaurant.id, cafeId);
    assert.equal(guestMenuRes.body.products.length, 3);
    const espressoId = (guestMenuRes.body.products as Array<{ id: string; name: string }>).find(
      (p) => p.name === 'House Espresso'
    )!.id;

    // Switch owner to Atelier Moka to inspect its printable QR sheet (32-char tokens, scoped strictly)
    const switchedOwner = await apiFetch(baseUrl, '/api/auth/switch-cafe', {
      method: 'POST',
      token: owner.accessToken,
      body: JSON.stringify({ restaurantId: cafeId }),
    });
    assert.equal(switchedOwner.status, 200);
    const mokaOwnerToken = switchedOwner.body.accessToken as string;
    const mokaSheet = await apiFetch(baseUrl, '/api/admin/tables/qr-sheet', {
      token: mokaOwnerToken,
    });
    assert.equal(mokaSheet.status, 200);
    const mokaQrToken = mokaSheet.body.items[0].qrToken as string;
    assert.equal(mokaQrToken.length, 32);

    const qrExchangeMoka = await apiFetch(baseUrl, '/api/qr/exchange', {
      method: 'POST',
      body: JSON.stringify({ qrToken: mokaQrToken }),
    });
    assert.equal(qrExchangeMoka.status, 201);
    assert.equal(qrExchangeMoka.body.restaurant.id, cafeId);

    // 3. Edit café profile and disable café
    const editDisableRes = await apiFetch(baseUrl, `/api/admin/cafes/${cafeId}`, {
      method: 'PATCH',
      token: owner.accessToken,
      body: JSON.stringify({
        name: 'Atelier Moka Carthage',
        currency: 'EUR',
        defaultLanguage: 'fr',
        isActive: false,
      }),
    });
    assert.equal(editDisableRes.status, 200);
    assert.equal(editDisableRes.body.cafe.name, 'Atelier Moka Carthage');
    assert.equal(editDisableRes.body.cafe.currency, 'EUR');
    assert.equal(editDisableRes.body.cafe.defaultLanguage, 'fr');
    assert.equal(editDisableRes.body.cafe.isActive, false);

    // Disabled café must disappear from public picker and block new guest sessions, QR exchanges, & orders
    const publicAfterDisable = await apiFetch(baseUrl, '/api/cafes');
    assert.ok(
      !(publicAfterDisable.body.cafes as Array<{ id: string }>).some((c) => c.id === cafeId)
    );

    const disabledGuestOpen = await apiFetch(baseUrl, `/api/cafes/${cafeId}/guest-session`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    assert.equal(disabledGuestOpen.status, 409);
    assert.equal(disabledGuestOpen.body.error.code, 'CAFE_DISABLED');

    const disabledQrExchange = await apiFetch(baseUrl, '/api/qr/exchange', {
      method: 'POST',
      body: JSON.stringify({ qrToken: mokaQrToken }),
    });
    assert.equal(disabledQrExchange.status, 409);
    assert.equal(disabledQrExchange.body.error.code, 'CAFE_DISABLED');

    const blockedOrderRes = await apiFetch(baseUrl, '/api/table/orders', {
      method: 'POST',
      token: guestToken,
      headers: { 'Idempotency-Key': `disabled-ord-${crypto.randomUUID()}` },
      body: JSON.stringify({
        paymentMethod: 'CASH_ON_DELIVERY',
        items: [{ productId: espressoId, quantity: 1 }],
      }),
    });
    assert.equal(blockedOrderRes.status, 409);
    assert.equal(blockedOrderRes.body.error.code, 'CAFE_DISABLED');

    // 4. Re-enable café and verify ordering works cleanly again
    const reEnableRes = await apiFetch(baseUrl, `/api/admin/cafes/${cafeId}`, {
      method: 'PATCH',
      token: owner.accessToken,
      body: JSON.stringify({ isActive: true }),
    });
    assert.equal(reEnableRes.status, 200);
    assert.equal(reEnableRes.body.cafe.isActive, true);

    const enabledOrderRes = await apiFetch(baseUrl, '/api/table/orders', {
      method: 'POST',
      token: guestToken,
      headers: { 'Idempotency-Key': `enabled-ord-${crypto.randomUUID()}` },
      body: JSON.stringify({
        paymentMethod: 'CASH_ON_DELIVERY',
        items: [{ productId: espressoId, quantity: 1 }],
      }),
    });
    assert.equal(enabledOrderRes.status, 201);
    assert.equal(enabledOrderRes.body.order.restaurantId, cafeId);
  } finally {
    await runtime.close();
  }
});

test('Real staff accounts: CRUD, tenant & role RBAC, password change/reset, and immediate session revocation', async () => {
  const { canAccessStaffSubView, getDefaultStaffSubView } = await import(
    '../src/shared/spaceRouting.ts'
  );

  // Screen-level role access rules
  assert.equal(canAccessStaffSubView('SUPER_ADMIN', 'admin'), true);
  assert.equal(canAccessStaffSubView('SUPER_ADMIN', 'kitchen'), true);
  assert.equal(canAccessStaffSubView('SUPER_ADMIN', 'floor'), true);
  assert.equal(canAccessStaffSubView('ADMIN', 'admin'), true);
  assert.equal(canAccessStaffSubView('ADMIN', 'kitchen'), true);
  assert.equal(canAccessStaffSubView('ADMIN', 'floor'), true);
  assert.equal(canAccessStaffSubView('KITCHEN', 'kitchen'), true);
  assert.equal(canAccessStaffSubView('KITCHEN', 'floor'), true);
  assert.equal(canAccessStaffSubView('KITCHEN', 'admin'), false);
  assert.equal(canAccessStaffSubView('WAITER', 'floor'), true);
  assert.equal(canAccessStaffSubView('WAITER', 'kitchen'), false);
  assert.equal(canAccessStaffSubView('WAITER', 'admin'), false);

  assert.equal(getDefaultStaffSubView('SUPER_ADMIN'), 'admin');
  assert.equal(getDefaultStaffSubView('ADMIN'), 'admin');
  assert.equal(getDefaultStaffSubView('KITCHEN'), 'kitchen');
  assert.equal(getDefaultStaffSubView('WAITER'), 'floor');

  const { runtime, baseUrl } = await startTestRuntime();
  const sockets: Socket[] = [];
  try {
    const owner = await loginStaff(baseUrl, 'owner@smartmenu.local', TEST_OWNER_PASSWORD);
    const adminLum = await loginStaff(baseUrl, 'admin@cafe-lumiere.local', 'LumiereAdmin!2026');
    const adminKawa = await loginStaff(baseUrl, 'admin@maison-kawa.local', 'KawaAdmin!2026');
    const baristaLum = await loginStaff(baseUrl, 'barista@cafe-lumiere.local', 'LumiereBarista!2026');
    const counterLum = await loginStaff(baseUrl, 'counter@cafe-lumiere.local', 'LumiereCounter!2026');

    // 1. Only ADMIN & SUPER_ADMIN can view/create/edit staff accounts
    for (const nonAdminToken of [baristaLum.accessToken, counterLum.accessToken]) {
      const listRes = await apiFetch(baseUrl, '/api/admin/staff', { token: nonAdminToken });
      assert.equal(listRes.status, 403);
      const createRes = await apiFetch(baseUrl, '/api/admin/staff', {
        method: 'POST',
        token: nonAdminToken,
        body: JSON.stringify({
          name: 'Rogue User',
          email: 'rogue@cafe-lumiere.local',
          password: 'Password!123',
          role: 'ADMIN',
        }),
      });
      assert.equal(createRes.status, 403);
    }

    // 2. Tenant ADMIN is scoped strictly to their own café and cannot view/mutate Kawa or SUPER_ADMIN
    const lumCrossList = await apiFetch(baseUrl, '/api/admin/staff?restaurantId=rest_kawa', {
      token: adminLum.accessToken,
    });
    assert.equal(lumCrossList.status, 403);

    const lumOwnList = await apiFetch(baseUrl, '/api/admin/staff', {
      token: adminLum.accessToken,
    });
    assert.equal(lumOwnList.status, 200);
    assert.ok(
      (lumOwnList.body.staff as Array<{ restaurantId: string; role: string }>).every(
        (u) => u.restaurantId === 'rest_lumiere' && u.role !== 'SUPER_ADMIN'
      )
    );

    const lumCrossCreate = await apiFetch(baseUrl, '/api/admin/staff', {
      method: 'POST',
      token: adminLum.accessToken,
      body: JSON.stringify({
        name: 'Cross Tenant',
        email: 'cross@maison-kawa.local',
        password: 'Password!123',
        role: 'KITCHEN',
        restaurantId: 'rest_kawa',
      }),
    });
    assert.equal(lumCrossCreate.status, 403);

    const lumEditKawa = await apiFetch(baseUrl, `/api/admin/staff/${adminKawa.user.id}`, {
      method: 'PATCH',
      token: adminLum.accessToken,
      body: JSON.stringify({ name: 'Hijacked' }),
    });
    assert.equal(lumEditKawa.status, 403);

    const lumEditOwner = await apiFetch(baseUrl, `/api/admin/staff/${owner.user.id}`, {
      method: 'PATCH',
      token: adminLum.accessToken,
      body: JSON.stringify({ isActive: false }),
    });
    assert.equal(lumEditOwner.status, 403);

    // Self-disable prevented
    const selfDisable = await apiFetch(baseUrl, `/api/admin/staff/${adminLum.user.id}`, {
      method: 'PATCH',
      token: adminLum.accessToken,
      body: JSON.stringify({ isActive: false }),
    });
    assert.equal(selfDisable.status, 409);
    assert.equal(selfDisable.body.error.code, 'CANNOT_DISABLE_SELF');

    // 3. Create Test Barista & Test Admin in Café Lumière
    const createBarista = await apiFetch(baseUrl, '/api/admin/staff', {
      method: 'POST',
      token: adminLum.accessToken,
      body: JSON.stringify({
        name: 'Test Barista',
        email: 'test-barista@cafe-lumiere.local',
        password: 'TestBarista!2026',
        role: 'KITCHEN',
      }),
    });
    assert.equal(createBarista.status, 201);
    assert.equal(createBarista.body.staff.role, 'KITCHEN');
    assert.equal(createBarista.body.staff.restaurantId, 'rest_lumiere');
    const testBaristaId = createBarista.body.staff.id as string;

    const createAdmin = await apiFetch(baseUrl, '/api/admin/staff', {
      method: 'POST',
      token: adminLum.accessToken,
      body: JSON.stringify({
        name: 'Test Admin',
        email: 'test-admin@cafe-lumiere.local',
        password: 'TestAdmin!2026',
        role: 'ADMIN',
      }),
    });
    assert.equal(createAdmin.status, 201);
    assert.equal(createAdmin.body.staff.role, 'ADMIN');
    const testAdminId = createAdmin.body.staff.id as string;

    // Duplicate email rejected cleanly (409)
    const dupCreate = await apiFetch(baseUrl, '/api/admin/staff', {
      method: 'POST',
      token: adminLum.accessToken,
      body: JSON.stringify({
        name: 'Duplicate',
        email: 'TEST-BARISTA@cafe-lumiere.local',
        password: 'AnotherPassword!2026',
        role: 'KITCHEN',
      }),
    });
    assert.equal(dupCreate.status, 409);
    assert.equal(dupCreate.body.error.code, 'EMAIL_IN_USE');

    // Sign in as Test Barista (case-insensitive email) and verify role enforcement
    const testBaristaLogin = await loginStaff(
      baseUrl,
      'Test-Barista@cafe-lumiere.local',
      'TestBarista!2026'
    );
    assert.equal(testBaristaLogin.user.role, 'KITCHEN');

    const baristaOrders = await apiFetch(baseUrl, '/api/admin/orders', {
      token: testBaristaLogin.accessToken,
    });
    assert.equal(baristaOrders.status, 200);

    for (const blockedPath of ['/api/admin/settings', '/api/admin/staff', '/api/admin/stats']) {
      const blocked = await apiFetch(baseUrl, blockedPath, { token: testBaristaLogin.accessToken });
      assert.equal(blocked.status, 403);
    }

    const baristaCreateCat = await apiFetch(baseUrl, '/api/admin/categories', {
      method: 'POST',
      token: testBaristaLogin.accessToken,
      body: JSON.stringify({ name: 'Blocked Cat' }),
    });
    assert.equal(baristaCreateCat.status, 403);

    // Counter (WAITER) cannot edit product availability or read settings/staff, but can read orders
    const counterOrders = await apiFetch(baseUrl, '/api/admin/orders', {
      token: counterLum.accessToken,
    });
    assert.equal(counterOrders.status, 200);
    const counterSettings = await apiFetch(baseUrl, '/api/admin/settings', {
      token: counterLum.accessToken,
    });
    assert.equal(counterSettings.status, 403);
    const counterProdToggle = await apiFetch(
      baseUrl,
      '/api/admin/products/prod_lum_flat_white',
      {
        method: 'PATCH',
        token: counterLum.accessToken,
        body: JSON.stringify({ isAvailable: false }),
      }
    );
    assert.equal(counterProdToggle.status, 403);

    // Sign in as Test Admin and confirm Admin Console APIs work
    const testAdminLogin = await loginStaff(
      baseUrl,
      'test-admin@cafe-lumiere.local',
      'TestAdmin!2026'
    );
    const testAdminSettings = await apiFetch(baseUrl, '/api/admin/settings', {
      token: testAdminLogin.accessToken,
    });
    assert.equal(testAdminSettings.status, 200);
    const testAdminStaff = await apiFetch(baseUrl, '/api/admin/staff', {
      token: testAdminLogin.accessToken,
    });
    assert.equal(testAdminStaff.status, 200);
    assert.ok(
      (testAdminStaff.body.staff as Array<{ id: string }>).some((s) => s.id === testBaristaId)
    );

    // 4. Self-service password change revokes old tokens & requires new password
    const wrongCurr = await apiFetch(baseUrl, '/api/auth/change-password', {
      method: 'POST',
      token: testBaristaLogin.accessToken,
      body: JSON.stringify({
        currentPassword: 'WrongPassword!',
        newPassword: 'NewBarista!2026',
      }),
    });
    assert.equal(wrongCurr.status, 401);

    const changedPw = await apiFetch(baseUrl, '/api/auth/change-password', {
      method: 'POST',
      token: testBaristaLogin.accessToken,
      body: JSON.stringify({
        currentPassword: 'TestBarista!2026',
        newPassword: 'NewBarista!2026',
      }),
    });
    assert.equal(changedPw.status, 200);
    assert.ok(changedPw.body.accessToken);

    const staleMe = await apiFetch(baseUrl, '/api/auth/me', {
      token: testBaristaLogin.accessToken,
    });
    assert.equal(staleMe.status, 401);

    const oldPwLogin = await apiFetch(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'test-barista@cafe-lumiere.local',
        password: 'TestBarista!2026',
      }),
    });
    assert.equal(oldPwLogin.status, 401);

    const freshBaristaSession = await loginStaff(
      baseUrl,
      'test-barista@cafe-lumiere.local',
      'NewBarista!2026'
    );

    // 5. Disabling Test Barista disconnects live socket, revokes JWT + refresh token, and blocks login
    const baristaSocket = await new Promise<Socket>((resolve, reject) => {
      const s = ioClient(baseUrl, {
        auth: { token: freshBaristaSession.accessToken },
        transports: ['websocket'],
      });
      sockets.push(s);
      s.on('connect', () => resolve(s));
      s.on('connect_error', (err) => reject(err));
    });

    const revokedEvents: unknown[] = [];
    let disconnected = false;
    baristaSocket.on('session:revoked', (payload) => revokedEvents.push(payload));
    baristaSocket.on('disconnect', () => {
      disconnected = true;
    });

    const disableRes = await apiFetch(baseUrl, `/api/admin/staff/${testBaristaId}`, {
      method: 'PATCH',
      token: testAdminLogin.accessToken,
      body: JSON.stringify({ isActive: false }),
    });
    assert.equal(disableRes.status, 200);
    assert.equal(disableRes.body.staff.isActive, false);

    await new Promise((r) => setTimeout(r, 120));
    assert.equal(revokedEvents.length, 1);
    assert.equal(disconnected, true);

    const activeTokenAfterDisable = await apiFetch(baseUrl, '/api/admin/orders', {
      token: freshBaristaSession.accessToken,
    });
    assert.equal(activeTokenAfterDisable.status, 401);

    const refreshAfterDisable = await apiFetch(baseUrl, '/api/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refreshToken: freshBaristaSession.refreshToken }),
    });
    assert.equal(refreshAfterDisable.status, 401);

    const loginAfterDisable = await apiFetch(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'test-barista@cafe-lumiere.local',
        password: 'NewBarista!2026',
      }),
    });
    assert.equal(loginAfterDisable.status, 401);
    assert.equal(loginAfterDisable.body.error.code, 'ACCOUNT_DISABLED');

    // Re-enable Test Barista + admin password reset restores sign-in cleanly
    const reEnableRes = await apiFetch(baseUrl, `/api/admin/staff/${testBaristaId}`, {
      method: 'PATCH',
      token: owner.accessToken,
      body: JSON.stringify({
        isActive: true,
        newPassword: 'ResetBarista!2026',
      }),
    });
    assert.equal(reEnableRes.status, 200);
    assert.equal(reEnableRes.body.staff.isActive, true);

    const reloginAfterReset = await loginStaff(
      baseUrl,
      'test-barista@cafe-lumiere.local',
      'ResetBarista!2026'
    );
    assert.equal(reloginAfterReset.user.role, 'KITCHEN');
    assert.ok(testAdminId);
  } finally {
    for (const s of sockets) s.disconnect();
    await runtime.close();
  }
});

test('Café Admin first-login password flow: unique temp passwords per café, block until set, scope isolation, and unique reset', async () => {
  const { runtime, baseUrl } = await startTestRuntime();
  const sockets: Socket[] = [];
  try {
    const owner = await loginStaff(baseUrl, 'owner@smartmenu.local', TEST_OWNER_PASSWORD);
    assert.equal(owner.user.mustChangePassword, false);

    // 1. Create two cafés without adminPassword -> each gets its own UNIQUE temp password shown once
    const createRes = await apiFetch(baseUrl, '/api/admin/cafes', {
      method: 'POST',
      token: owner.accessToken,
      body: JSON.stringify({
        name: 'Café Zellige',
        currency: 'TND',
        defaultLanguage: 'fr',
        starterMenu: 'starter',
        adminName: 'Youssef Trabelsi',
        adminEmail: 'admin@cafe-zellige.local',
      }),
    });
    assert.equal(createRes.status, 201);
    const cafeId = createRes.body.cafe.id as string;
    const tempPassword = createRes.body.temporaryAdminPassword as string;
    assert.ok(typeof tempPassword === 'string' && tempPassword.length >= 16);
    assert.notEqual(tempPassword, 'SmartMenu!2026');
    assert.equal(createRes.body.createdStaffEmail, 'admin@cafe-zellige.local');
    assert.equal(createRes.body.createdStaffName, 'Youssef Trabelsi');

    const createSecondRes = await apiFetch(baseUrl, '/api/admin/cafes', {
      method: 'POST',
      token: owner.accessToken,
      body: JSON.stringify({
        name: 'Café Medina',
        currency: 'TND',
        defaultLanguage: 'ar',
        starterMenu: 'empty',
        adminName: 'Salma Haddad',
        adminEmail: 'admin@cafe-medina.local',
      }),
    });
    assert.equal(createSecondRes.status, 201);
    const secondTempPassword = createSecondRes.body.temporaryAdminPassword as string;
    assert.ok(typeof secondTempPassword === 'string' && secondTempPassword.length >= 16);
    assert.notEqual(secondTempPassword, 'SmartMenu!2026');
    assert.notEqual(secondTempPassword, tempPassword);

    // Old shared default password must NOT work on any created café
    const sharedAttempt = await apiFetch(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'admin@cafe-zellige.local', password: 'SmartMenu!2026' }),
    });
    assert.equal(sharedAttempt.status, 401);

    // GET /api/admin/cafes exposes adminUser.mustChangePassword === true, never the temp password
    const listRes = await apiFetch(baseUrl, '/api/admin/cafes', { token: owner.accessToken });
    assert.equal(listRes.status, 200);
    const zellige = listRes.body.cafes.find((c: any) => c.id === cafeId);
    assert.ok(zellige);
    assert.equal(zellige.adminUser?.email, 'admin@cafe-zellige.local');
    assert.equal(zellige.adminUser?.mustChangePassword, true);
    assert.equal(JSON.stringify(listRes.body).includes(tempPassword), false);
    assert.equal(JSON.stringify(listRes.body).includes(secondTempPassword), false);

    // Audit logs must not contain any temporary password
    const auditRows = runtime.db
      .prepare(`SELECT action, metadata_json FROM audit_logs`)
      .all() as Array<{ action: string; metadata_json: string | null }>;
    assert.equal(JSON.stringify(auditRows).includes(tempPassword), false);
    assert.equal(JSON.stringify(auditRows).includes(secondTempPassword), false);

    // 2. New admin signs in with temp password -> blocked from admin APIs & Socket.IO until changed
    const firstLogin = await loginStaff(baseUrl, 'admin@cafe-zellige.local', tempPassword);
    assert.equal(firstLogin.user.mustChangePassword, true);
    assert.equal(firstLogin.user.restaurantId, cafeId);

    const meRes = await apiFetch(baseUrl, '/api/auth/me', { token: firstLogin.accessToken });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.user.mustChangePassword, true);

    for (const path of ['/api/admin/orders', '/api/admin/settings', '/api/admin/staff', '/api/auth/cafes']) {
      const blocked = await apiFetch(baseUrl, path, { token: firstLogin.accessToken });
      assert.equal(blocked.status, 403, `Expected 403 on ${path}`);
      assert.equal(blocked.body.error.code, 'PASSWORD_CHANGE_REQUIRED', `Expected PASSWORD_CHANGE_REQUIRED on ${path}`);
    }

    // Socket.IO connection rejected while must_change_password === 1
    const socketBlocked = await new Promise<string>((resolve) => {
      const s = ioClient(baseUrl, {
        auth: { token: firstLogin.accessToken },
        transports: ['websocket'],
        reconnection: false,
      });
      sockets.push(s);
      s.on('connect', () => resolve('CONNECTED'));
      s.on('connect_error', (err) => resolve(err.message));
      setTimeout(() => resolve('TIMEOUT'), 1500);
    });
    assert.notEqual(socketBlocked, 'CONNECTED');
    assert.notEqual(socketBlocked, 'TIMEOUT');

    // 3. POST /api/auth/set-initial-password validates length and rejects reusing temp password
    const shortRes = await apiFetch(baseUrl, '/api/auth/set-initial-password', {
      method: 'POST',
      token: firstLogin.accessToken,
      body: JSON.stringify({ newPassword: 'short' }),
    });
    assert.equal(shortRes.status, 400);

    const sameRes = await apiFetch(baseUrl, '/api/auth/set-initial-password', {
      method: 'POST',
      token: firstLogin.accessToken,
      body: JSON.stringify({ newPassword: tempPassword }),
    });
    assert.equal(sameRes.status, 400);
    assert.equal(sameRes.body.error.code, 'PASSWORD_UNCHANGED');

    const chosenPassword = 'ZelligeSecret!2026';
    const setRes = await apiFetch(baseUrl, '/api/auth/set-initial-password', {
      method: 'POST',
      token: firstLogin.accessToken,
      body: JSON.stringify({ newPassword: chosenPassword }),
    });
    assert.equal(setRes.status, 200);
    assert.equal(setRes.body.user.mustChangePassword, false);
    const freshToken = setRes.body.accessToken as string;
    assert.ok(freshToken && freshToken !== firstLogin.accessToken);

    // Old token is revoked; new token unlocks own café only
    const oldTokenCheck = await apiFetch(baseUrl, '/api/admin/orders', {
      token: firstLogin.accessToken,
    });
    assert.equal(oldTokenCheck.status, 401);

    const ownOrders = await apiFetch(baseUrl, '/api/admin/orders', { token: freshToken });
    assert.equal(ownOrders.status, 200);

    const switchForeign = await apiFetch(baseUrl, '/api/auth/switch-cafe', {
      method: 'POST',
      token: freshToken,
      body: JSON.stringify({ restaurantId: 'rest_lumiere' }),
    });
    assert.equal(switchForeign.status, 403);

    // Calling set-initial-password again after flag cleared fails with PASSWORD_CHANGE_NOT_REQUIRED
    const repeatSet = await apiFetch(baseUrl, '/api/auth/set-initial-password', {
      method: 'POST',
      token: freshToken,
      body: JSON.stringify({ newPassword: 'AnotherPass!2026' }),
    });
    assert.equal(repeatSet.status, 400);
    assert.equal(repeatSet.body.error.code, 'PASSWORD_CHANGE_NOT_REQUIRED');

    // 4. Non-SUPER_ADMIN cannot reset a café admin's password; Platform Owner generates a NEW unique password each reset
    const nonOwnerReset = await apiFetch(baseUrl, `/api/admin/cafes/${cafeId}/reset-admin-password`, {
      method: 'POST',
      token: freshToken,
    });
    assert.equal(nonOwnerReset.status, 403);

    const ownerReset = await apiFetch(baseUrl, `/api/admin/cafes/${cafeId}/reset-admin-password`, {
      method: 'POST',
      token: owner.accessToken,
    });
    assert.equal(ownerReset.status, 200);
    const resetTempPassword = ownerReset.body.temporaryPassword as string;
    assert.ok(typeof resetTempPassword === 'string' && resetTempPassword.length >= 16);
    assert.notEqual(resetTempPassword, 'SmartMenu!2026');
    assert.notEqual(resetTempPassword, tempPassword);
    assert.notEqual(resetTempPassword, chosenPassword);
    assert.equal(ownerReset.body.adminEmail, 'admin@cafe-zellige.local');
    assert.equal(ownerReset.body.cafe.adminUser.mustChangePassword, true);

    // Audit log still never stores temp password
    const auditRowsAfter = runtime.db
      .prepare(`SELECT action, metadata_json FROM audit_logs`)
      .all() as Array<{ action: string; metadata_json: string | null }>;
    assert.equal(JSON.stringify(auditRowsAfter).includes(resetTempPassword), false);

    // Previous token revoked & old chosen password rejected
    const revokedAfterReset = await apiFetch(baseUrl, '/api/admin/orders', { token: freshToken });
    assert.equal(revokedAfterReset.status, 401);

    const oldPwLogin = await apiFetch(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'admin@cafe-zellige.local', password: chosenPassword }),
    });
    assert.equal(oldPwLogin.status, 401);

    // Logging in with new unique temporary password works and requires password change again
    const reloginTemp = await loginStaff(baseUrl, 'admin@cafe-zellige.local', resetTempPassword);
    assert.equal(reloginTemp.user.mustChangePassword, true);
    const blockedAgain = await apiFetch(baseUrl, '/api/admin/orders', {
      token: reloginTemp.accessToken,
    });
    assert.equal(blockedAgain.status, 403);
    assert.equal(blockedAgain.body.error.code, 'PASSWORD_CHANGE_REQUIRED');
  } finally {
    for (const s of sockets) s.disconnect();
    await runtime.close();
  }
});

test('One-time unique handover migration, non-overwriting owner seed, forced owner change, and stale restore protection', async () => {
  const runtime = createSmartMenuServer({
    applyCafeAdminHandover: false,
    configOverrides: {
      NODE_ENV: 'test',
      SMARTMENU_DB_PATH: ':memory:',
      JWT_SECRET: 'test-secret-key-at-least-32-characters-long',
      ALLOWED_ORIGINS: 'http://localhost:3000',
    },
  });
  await new Promise<void>((resolve) => {
    runtime.httpServer.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = runtime.httpServer.address();
  assert(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Fresh DB without explicit initialOwnerPassword creates owner with must_change_password = 1
    const ownerRowBefore = runtime.db
      .prepare(`SELECT password_hash, must_change_password FROM users WHERE email = 'owner@smartmenu.local'`)
      .get() as { password_hash: string; must_change_password: number };
    assert.equal(ownerRowBefore.must_change_password, 1);

    // Re-running ensurePlatformOwnerSeeded MUST NOT overwrite existing owner password hash or flag
    ensurePlatformOwnerSeeded(runtime.db, 'ShouldNotOverwrite!2026');
    const ownerRowAfter = runtime.db
      .prepare(`SELECT password_hash, must_change_password FROM users WHERE email = 'owner@smartmenu.local'`)
      .get() as { password_hash: string; must_change_password: number };
    assert.equal(ownerRowAfter.password_hash, ownerRowBefore.password_hash);
    assert.equal(ownerRowAfter.must_change_password, 1);

    // 2. Run one-time handover migration -> assigns UNIQUE temp passwords per café admin
    const migration = ensureExistingCafeAdminsHandover(runtime.db);
    assert.equal(migration.applied, true);
    assert.equal(migration.updatedCount, 2);
    const claireCred = migration.generatedCredentials.find((c) => c.email === 'admin@cafe-lumiere.local');
    const amiraCred = migration.generatedCredentials.find((c) => c.email === 'admin@maison-kawa.local');
    assert.ok(claireCred && amiraCred);
    assert.notEqual(claireCred.temporaryPassword, amiraCred.temporaryPassword);
    assert.notEqual(claireCred.temporaryPassword, 'SmartMenu!2026');
    assert.notEqual(amiraCred.temporaryPassword, 'SmartMenu!2026');

    const claire = await loginStaff(baseUrl, 'admin@cafe-lumiere.local', claireCred.temporaryPassword);
    assert.equal(claire.user.mustChangePassword, true);
    const amira = await loginStaff(baseUrl, 'admin@maison-kawa.local', amiraCred.temporaryPassword);
    assert.equal(amira.user.mustChangePassword, true);

    // Export stale snapshot BEFORE marking recovery migration or Claire changing password
    const staleExport = await apiFetch(baseUrl, '/api/persistence/export');
    assert.equal(staleExport.status, 200);

    // Claire chooses her own password and mark recovery migration applied
    const setRes = await apiFetch(baseUrl, '/api/auth/set-initial-password', {
      method: 'POST',
      token: claire.accessToken,
      body: JSON.stringify({ newPassword: 'ClairePersonal!2026' }),
    });
    assert.equal(setRes.status, 200);
    assert.equal(setRes.body.user.mustChangePassword, false);

    runtime.db
      .prepare(`INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)`)
      .run(UNIQUE_TEMP_PASSWORDS_MIGRATION_ID, new Date().toISOString());

    // Re-running migration directly is a strict no-op
    const rerun = ensureExistingCafeAdminsHandover(runtime.db);
    assert.equal(rerun.applied, false);
    const claireAfterRerun = await loginStaff(baseUrl, 'admin@cafe-lumiere.local', 'ClairePersonal!2026');
    assert.equal(claireAfterRerun.user.mustChangePassword, false);

    // Restoring stale snapshot WITHOUT recovery migration must NOT revert Claire's new password
    const restored = await apiFetch(baseUrl, '/api/persistence/restore', {
      method: 'POST',
      body: JSON.stringify({ state: staleExport.body.state }),
    });
    assert.equal(restored.status, 200);
    assert.equal(restored.body.restored, true);

    const claireAfterRestore = await loginStaff(baseUrl, 'admin@cafe-lumiere.local', 'ClairePersonal!2026');
    assert.equal(claireAfterRestore.user.mustChangePassword, false);

    // Old temp password stays rejected after stale restore
    const oldTempAfterRestore = await apiFetch(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'admin@cafe-lumiere.local', password: claireCred.temporaryPassword }),
    });
    assert.equal(oldTempAfterRestore.status, 401);
  } finally {
    await runtime.close();
  }
});






