import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalizeOrderPayload,
  computeLineTotalCents,
  computeOrderTotalCents,
  formatCents,
  validateTransition,
} from '../src/shared/orderRules.ts';
import { assertSafeTestDbPath } from '../src/server/db.ts';
import { redactValue } from '../src/server/logger.ts';
import { generateTotpCode, generateTotpSecret, verifyTotpCode } from '../src/server/totp.ts';

test('money math computes exact integer cents and rejects invalid values', () => {
  assert.equal(computeLineTotalCents(2800, 3), 8400);
  assert.equal(computeOrderTotalCents([8400, 1400, 1300]), 11100);
  assert.throws(() => computeLineTotalCents(-1, 1));
  assert.throws(() => computeLineTotalCents(100, 0));
  assert.throws(() => computeLineTotalCents(10.5, 1));
});

test('order state machine enforces valid transitions and role permissions', () => {
  assert.deepEqual(validateTransition('PENDING', 'CONFIRMED', 'KITCHEN'), { ok: true });
  assert.deepEqual(validateTransition('CONFIRMED', 'PREPARING', 'KITCHEN'), { ok: true });
  assert.deepEqual(validateTransition('PREPARING', 'READY', 'KITCHEN'), { ok: true });
  assert.deepEqual(validateTransition('READY', 'SERVED', 'WAITER'), { ok: true });

  // Waiter cannot confirm or start cooking; Kitchen cannot mark served
  assert.deepEqual(validateTransition('PENDING', 'CONFIRMED', 'WAITER'), {
    ok: false,
    reason: 'FORBIDDEN_ROLE',
  });
  assert.deepEqual(validateTransition('READY', 'SERVED', 'KITCHEN'), {
    ok: false,
    reason: 'FORBIDDEN_ROLE',
  });

  // Cannot skip states or leave terminal states
  assert.deepEqual(validateTransition('PENDING', 'READY', 'ADMIN'), {
    ok: false,
    reason: 'INVALID_TRANSITION',
  });
  assert.deepEqual(validateTransition('PREPARING', 'CANCELLED', 'ADMIN'), {
    ok: false,
    reason: 'INVALID_TRANSITION',
  });
  assert.deepEqual(validateTransition('SERVED', 'CANCELLED', 'ADMIN'), {
    ok: false,
    reason: 'TERMINAL',
  });
  assert.deepEqual(validateTransition('CANCELLED', 'CONFIRMED', 'ADMIN'), {
    ok: false,
    reason: 'TERMINAL',
  });
});

test('canonicalizeOrderPayload produces identical hashes regardless of item order or whitespace', () => {
  const hashA = canonicalizeOrderPayload(
    [
      { productId: 'p2', quantity: 1, notes: '  no ice ' },
      { productId: 'p1', quantity: 2 },
    ],
    '  table note  '
  );
  const hashB = canonicalizeOrderPayload(
    [
      { productId: 'p1', quantity: 2, notes: '' },
      { productId: 'p2', quantity: 1, notes: 'no ice' },
    ],
    'table note'
  );
  const hashC = canonicalizeOrderPayload(
    [
      { productId: 'p1', quantity: 3, notes: '' },
      { productId: 'p2', quantity: 1, notes: 'no ice' },
    ],
    'table note'
  );

  assert.equal(hashA, hashB);
  assert.notEqual(hashA, hashC);
});

test('TOTP RFC 6238 generates and verifies 6-digit codes', () => {
  const secret = generateTotpSecret();
  const now = 1_760_000_000_000;
  const code = generateTotpCode(secret, now);
  assert.match(code, /^\d{6}$/);
  assert.equal(verifyTotpCode(secret, code, now), true);
  assert.equal(verifyTotpCode(secret, '000000', now), code === '000000');
});

test('test DB guard blocks production DB paths under NODE_ENV=test', () => {
  assert.doesNotThrow(() => assertSafeTestDbPath(':memory:', 'test'));
  assert.doesNotThrow(() => assertSafeTestDbPath('data/smartmenu_test_ci.db', 'test'));
  assert.throws(() => assertSafeTestDbPath('data/smartmenu.db', 'test'));
  assert.throws(() => assertSafeTestDbPath('prod.db', 'test'));
});

test('logger redaction scrubs secrets and JWT-like tokens', () => {
  const cleaned = redactValue({
    password: 'SecretValue123',
    qrToken: 'tok_abcdef123456',
    authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.payload12345.sig',
    rawHeader: 'Bearer eyJhbGciOiJIUzI1NiJ9.payload12345.sig',
    nested: { jwt: 'eyJhbGciOiJIUzI1NiJ9.payload12345.sig', safe: 'ok' },
  }) as Record<string, unknown>;

  assert.equal(cleaned.password, '[REDACTED]');
  assert.equal(cleaned.qrToken, '[REDACTED]');
  assert.equal(cleaned.authorization, '[REDACTED]');
  assert.equal(cleaned.rawHeader, 'Bearer [REDACTED]');
  assert.equal((cleaned.nested as Record<string, unknown>).jwt, '[REDACTED]');
  assert.equal((cleaned.nested as Record<string, unknown>).safe, 'ok');
});

test('loadConfig falls back to 64-char random key when JWT_SECRET is short or placeholder', async () => {
  const { loadConfig } = await import('../src/server/env.ts');
  const shortCfg = loadConfig({ NODE_ENV: 'test', JWT_SECRET: 'too-short' });
  assert.equal(shortCfg.jwtSecret.length, 64);

  const placeholderCfg = loadConfig({
    NODE_ENV: 'test',
    JWT_SECRET: 'MY_SUPER_LONG_PLACEHOLDER_SECRET_KEY_VALUE',
  });
  assert.equal(placeholderCfg.jwtSecret.length, 64);
  assert.notEqual(
    placeholderCfg.jwtSecret,
    'MY_SUPER_LONG_PLACEHOLDER_SECRET_KEY_VALUE'
  );
});

test('computeDailyDashboardMetrics calculates active orders, average prep time, and daily revenue accurately', async () => {
  const { computeDailyDashboardMetrics } = await import('../src/shared/dashboardMetrics.ts');
  const dayStartMs = Date.parse('2026-11-26T00:00:00.000Z');
  const dayEndMs = dayStartMs + 24 * 60 * 60 * 1000;
  const nowMs = Date.parse('2026-11-26T14:30:00.000Z');

  const metrics = computeDailyDashboardMetrics(
    [
      {
        id: 'o1',
        orderNumber: 1,
        tableLabel: 'Table 1',
        status: 'SERVED',
        totalCents: 4200,
        createdAt: '2026-11-26T10:00:00.000Z',
        readyAt: '2026-11-26T10:12:00.000Z',
        updatedAt: '2026-11-26T10:20:00.000Z',
      },
      {
        id: 'o2',
        orderNumber: 2,
        tableLabel: 'Table 2',
        status: 'READY',
        totalCents: 3000,
        createdAt: '2026-11-26T12:00:00.000Z',
        readyAt: '2026-11-26T12:18:00.000Z',
        updatedAt: '2026-11-26T12:18:00.000Z',
      },
      {
        id: 'o3',
        orderNumber: 3,
        tableLabel: 'Table 4',
        status: 'PREPARING',
        totalCents: 2800,
        createdAt: '2026-11-26T14:20:00.000Z',
        readyAt: null,
        updatedAt: '2026-11-26T14:22:00.000Z',
      },
      {
        id: 'o4',
        orderNumber: 4,
        tableLabel: 'Table 6',
        status: 'CANCELLED',
        totalCents: 9900,
        createdAt: '2026-11-26T13:00:00.000Z',
        readyAt: null,
        updatedAt: '2026-11-26T13:02:00.000Z',
      },
      {
        id: 'o_yesterday',
        orderNumber: 99,
        tableLabel: 'Table 1',
        status: 'SERVED',
        totalCents: 5000,
        createdAt: '2026-11-25T20:00:00.000Z',
        readyAt: '2026-11-25T20:10:00.000Z',
        updatedAt: '2026-11-25T20:15:00.000Z',
      },
    ],
    { dayStartMs, dayEndMs, nowMs, tzOffsetMinutes: 0 }
  );

  // Active orders = o2 (READY) + o3 (PREPARING)
  assert.equal(metrics.activeOrders, 2);
  assert.equal(metrics.readyOrders, 1);
  assert.equal(metrics.preparingOrders, 1);
  // Daily revenue excludes CANCELLED and yesterday's order: 4200 + 3000 + 2800 = 10000
  assert.equal(metrics.revenueTodayCents, 10000);
  assert.equal(metrics.ordersTodayCount, 3);
  assert.equal(metrics.cancelledTodayOrders, 1);
  // Avg prep uses readyAt for SERVED (12m) and READY (18m) -> 15.0m
  assert.equal(metrics.avgPrepMinutes, 15);
  assert.equal(metrics.prepSampleCount, 2);
  // In-flight wait for o3 (14:20 -> 14:30) = 10.0m
  assert.equal(metrics.activeQueueAvgWaitMinutes, 10);

  const hour12 = metrics.hourlySeries.find((h) => h.hour === 12);
  assert.ok(hour12);
  assert.equal(hour12.revenueCents, 3000);
  assert.equal(hour12.cumulativeRevenueCents, 7200);
});

test('computeDailyDashboardMetrics handles empty order list cleanly without NaN', async () => {
  const { computeDailyDashboardMetrics } = await import('../src/shared/dashboardMetrics.ts');
  const dayStartMs = Date.parse('2026-11-26T00:00:00.000Z');
  const empty = computeDailyDashboardMetrics([], {
    dayStartMs,
    dayEndMs: dayStartMs + 86_400_000,
    nowMs: dayStartMs + 12 * 3_600_000,
  });
  assert.equal(empty.activeOrders, 0);
  assert.equal(empty.revenueTodayCents, 0);
  assert.equal(empty.avgPrepMinutes, null);
  assert.equal(empty.activeQueueAvgWaitMinutes, null);
  assert.ok(empty.hourlySeries.length >= 10);
});

test('spaceRouting separates portal, client space, and staff space paths deterministically', async () => {
  const { resolveLocationState, buildPathForSpace } = await import('../src/shared/spaceRouting.ts');

  assert.deepEqual(resolveLocationState('/', ''), {
    space: 'portal',
    staffView: 'admin',
    qrToken: null,
    autostart: false,
  });

  assert.deepEqual(resolveLocationState('/client', ''), {
    space: 'client',
    staffView: 'admin',
    qrToken: null,
    autostart: false,
  });

  assert.deepEqual(resolveLocationState('/staff/kitchen', ''), {
    space: 'staff',
    staffView: 'kitchen',
    qrToken: null,
    autostart: false,
  });

  assert.deepEqual(resolveLocationState('/staff/floor', ''), {
    space: 'staff',
    staffView: 'floor',
    qrToken: null,
    autostart: false,
  });

  assert.deepEqual(resolveLocationState('/', '?qr=abc_token'), {
    space: 'client',
    staffView: 'admin',
    qrToken: 'abc_token',
    autostart: false,
  });

  assert.equal(buildPathForSpace('portal'), '/');
  assert.equal(buildPathForSpace('client'), '/client');
  assert.equal(buildPathForSpace('staff', 'kitchen'), '/staff/kitchen');
});

test('buildDashboardMetricsPdfDocument generates a valid %PDF document for current metrics', async () => {
  const { computeDailyDashboardMetrics } = await import('../src/shared/dashboardMetrics.ts');
  const { buildDashboardMetricsPdfDocument, buildDashboardMetricsPdfFilename } = await import(
    '../src/lib/exportMetricsPdf.ts'
  );

  const dayStartMs = Date.parse('2026-12-02T00:00:00.000Z');
  const metrics = computeDailyDashboardMetrics(
    [
      {
        id: 'o1',
        orderNumber: 1,
        tableLabel: 'Table 2',
        status: 'READY',
        totalCents: 4500,
        createdAt: '2026-12-02T12:00:00.000Z',
        readyAt: '2026-12-02T12:14:00.000Z',
        updatedAt: '2026-12-02T12:14:00.000Z',
      },
    ],
    { dayStartMs, dayEndMs: dayStartMs + 86_400_000, nowMs: dayStartMs + 13 * 3_600_000 }
  );

  const doc = buildDashboardMetricsPdfDocument({
    restaurantName: 'Café Lumière',
    exportedBy: 'Claire Moreau',
    currency: 'TND',
    stats: {
      currency: 'TND',
      totalOrders: 1,
      revenueCents: 17200,
      activeOrders: 1,
      servedOrders: 0,
      topDishes: [{ productId: 'p1', name: 'Artisan Flat White', unitsSold: 2, revenueCents: 11000 }],
      dailyMetrics: metrics,
    },
    metrics,
  });

  const pdfBytes = new Uint8Array(doc.output('arraybuffer'));
  const header = new TextDecoder().decode(pdfBytes.slice(0, 5));
  assert.equal(header, '%PDF-');
  assert.ok(pdfBytes.length > 1000);

  const filename = buildDashboardMetricsPdfFilename('Café Lumière', new Date('2026-12-02T12:00:00Z'));
  assert.match(filename, /^smart-menu-caf-lumi-re-metrics-2026-12-02\.pdf$/);
});

test('resolveDateRangeSelection builds deterministic today, yesterday, last7, and custom ranges across month boundaries', async () => {
  const { resolveDateRangeSelection } = await import('../src/shared/dashboardMetrics.ts');
  const refNow = new Date(2026, 11, 2, 15, 30, 0); // Dec 2, 2026 local

  const today = resolveDateRangeSelection('today', undefined, refNow);
  assert.equal(today.startDate, '2026-12-02');
  assert.equal(today.endDate, '2026-12-02');
  assert.equal(today.label, 'Today');

  const yesterday = resolveDateRangeSelection('yesterday', undefined, refNow);
  assert.equal(yesterday.startDate, '2026-12-01');
  assert.equal(yesterday.endDate, '2026-12-01');
  assert.equal(yesterday.label, 'Yesterday');

  const last7 = resolveDateRangeSelection('last7', undefined, refNow);
  assert.equal(last7.startDate, '2026-11-26');
  assert.equal(last7.endDate, '2026-12-02');
  assert.equal(last7.label, 'Last 7 Days');

  const custom = resolveDateRangeSelection(
    'custom',
    { startDate: '2026-11-28', endDate: '2026-12-02' },
    refNow
  );
  assert.equal(custom.startDate, '2026-11-28');
  assert.equal(custom.endDate, '2026-12-02');
  assert.equal(custom.label, 'Nov 28 – Dec 2, 2026');
});

test('computeDailyDashboardMetrics aggregates multi-day windows into daily buckets and excludes out-of-range orders', async () => {
  const { computeDailyDashboardMetrics } = await import('../src/shared/dashboardMetrics.ts');
  const dayStartMs = Date.parse('2026-11-26T00:00:00.000Z');
  const dayEndMs = Date.parse('2026-12-03T00:00:00.000Z'); // 7 days: Nov 26 .. Dec 2
  const nowMs = Date.parse('2026-12-02T14:00:00.000Z');

  const metrics = computeDailyDashboardMetrics(
    [
      {
        id: 'o_old',
        orderNumber: 1,
        tableLabel: 'Table 1',
        status: 'SERVED',
        totalCents: 9000,
        createdAt: '2026-11-25T18:00:00.000Z',
        readyAt: '2026-11-25T18:10:00.000Z',
        updatedAt: '2026-11-25T18:15:00.000Z',
      },
      {
        id: 'o_nov26',
        orderNumber: 2,
        tableLabel: 'Table 2',
        status: 'SERVED',
        totalCents: 4200,
        createdAt: '2026-11-26T12:00:00.000Z',
        readyAt: '2026-11-26T12:12:00.000Z',
        updatedAt: '2026-11-26T12:20:00.000Z',
      },
      {
        id: 'o_dec2',
        orderNumber: 3,
        tableLabel: 'Table 4',
        status: 'READY',
        totalCents: 3100,
        createdAt: '2026-12-02T11:00:00.000Z',
        readyAt: '2026-12-02T11:16:00.000Z',
        updatedAt: '2026-12-02T11:16:00.000Z',
      },
    ],
    { dayStartMs, dayEndMs, nowMs, tzOffsetMinutes: 0, rangeLabel: 'Last 7 Days' }
  );

  assert.equal(metrics.bucketGranularity, 'day');
  assert.equal(metrics.rangeLabel, 'Last 7 Days');
  assert.equal(metrics.hourlySeries.length, 7);
  assert.equal(metrics.ordersTodayCount, 2);
  assert.equal(metrics.revenueTodayCents, 7300);
  assert.equal(metrics.avgPrepMinutes, 14);
  assert.equal(metrics.hourlySeries[0].label, 'Nov 26');
  assert.equal(metrics.hourlySeries[0].revenueCents, 4200);
  assert.equal(metrics.hourlySeries[6].label, 'Dec 2');
  assert.equal(metrics.hourlySeries[6].cumulativeRevenueCents, 7300);
});

test('formatCents formats Tunisian Dinar (TND) millimes with 3 decimals and DT suffix', () => {
  assert.equal(formatCents(5500, 'TND'), '5.500 DT');
  assert.equal(formatCents(3500), '3.500 DT');
  assert.equal(formatCents(17200, 'TND'), '17.200 DT');
  assert.equal(formatCents(0, 'TND'), '0.000 DT');
});

test('buildTopProductSlices computes share percentages and groups overflow into Other items', async () => {
  const { buildTopProductSlices } = await import('../src/shared/dashboardMetrics.ts');

  const empty = buildTopProductSlices([], 'units');
  assert.equal(empty.totalValue, 0);
  assert.equal(empty.slices.length, 0);

  const items = Array.from({ length: 8 }, (_, idx) => ({
    productId: `p${idx + 1}`,
    name: `Coffee ${idx + 1}`,
    unitsSold: 10 - idx,
    revenueCents: (10 - idx) * 5000,
  }));

  const unitRes = buildTopProductSlices(items, 'units', 6);
  assert.equal(unitRes.slices.length, 6);
  assert.equal(unitRes.slices[5].productId, 'other_items');
  assert.equal(unitRes.slices[5].name, 'Other items');
  assert.equal(unitRes.slices[5].unitsSold, 4 + 3 + 5); // idx 5,6,7 => 5+4+3=12
  assert.equal(unitRes.totalValue, 10 + 9 + 8 + 7 + 6 + 5 + 4 + 3);

  const revRes = buildTopProductSlices(items.slice(0, 2), 'revenue', 6);
  assert.equal(revRes.slices.length, 2);
  assert.equal(revRes.totalValue, 95000);
  assert.equal(Math.round(revRes.slices[0].sharePercent + revRes.slices[1].sharePercent), 100);
});

test('orderProgress computes estimated prep time and live on_track/due_soon/overdue/ready states', async () => {
  const { computeEstimatedOrderPrepMinutes, computeOrderPrepProgress } = await import(
    '../src/shared/orderProgress.ts'
  );

  // Max item prep = 5m, totalUnits = 3 => 5 + floor((3 - 1) * 0.5) = 6m
  assert.equal(
    computeEstimatedOrderPrepMinutes([
      { prepMinutes: 3, quantity: 2 },
      { prepMinutes: 5, quantity: 1 },
    ]),
    6
  );

  const baseIso = '2026-12-02T12:00:00.000Z';
  const baseMs = Date.parse(baseIso);

  const onTrack = computeOrderPrepProgress(
    { status: 'PREPARING', createdAt: baseIso, estimatedPrepMinutes: 10 },
    baseMs + 4 * 60_000
  );
  assert.equal(onTrack.urgency, 'on_track');
  assert.equal(onTrack.percent, 40);
  assert.equal(onTrack.remainingMinutes, 6);
  assert.equal(onTrack.statusLabel, '~6m left');

  const dueSoon = computeOrderPrepProgress(
    { status: 'PREPARING', createdAt: baseIso, estimatedPrepMinutes: 10 },
    baseMs + 8 * 60_000
  );
  assert.equal(dueSoon.urgency, 'due_soon');
  assert.equal(dueSoon.percent, 80);

  const overdue = computeOrderPrepProgress(
    { status: 'PREPARING', createdAt: baseIso, estimatedPrepMinutes: 10 },
    baseMs + 13 * 60_000
  );
  assert.equal(overdue.urgency, 'overdue');
  assert.equal(overdue.percent, 100);
  assert.equal(overdue.overdueMinutes, 3);
  assert.equal(overdue.statusLabel, 'Overdue +3m');

  const ready = computeOrderPrepProgress(
    {
      status: 'READY',
      createdAt: baseIso,
      readyAt: '2026-12-02T12:07:00.000Z',
      estimatedPrepMinutes: 10,
    },
    baseMs + 15 * 60_000
  );
  assert.equal(ready.urgency, 'ready');
  assert.equal(ready.percent, 100);
  assert.equal(ready.statusLabel, 'Ready for pickup');
});

test('loyaltyRules normalizes phone/email, computes earned points in TND, and validates redemptions', async () => {
  const {
    normalizeLoyaltyIdentifier,
    computeEarnedLoyaltyPoints,
    validateRewardRedemptionRequest,
  } = await import('../src/shared/loyaltyRules.ts');

  assert.deepEqual(normalizeLoyaltyIdentifier('+216 20 111 222'), {
    kind: 'phone',
    normalized: 'phone:21620111222',
    display: '+21620111222',
  });
  assert.deepEqual(normalizeLoyaltyIdentifier('  Sami@Coffee.TN '), {
    kind: 'email',
    normalized: 'email:sami@coffee.tn',
    display: 'sami@coffee.tn',
  });
  assert.equal(normalizeLoyaltyIdentifier('123'), null);

  // 5.500 DT (5500 millimes) => 55 pts; 0 DT => 0 pts
  assert.equal(computeEarnedLoyaltyPoints(5500, 'TND'), 55);
  assert.equal(computeEarnedLoyaltyPoints(0, 'TND'), 0);

  const ok = validateRewardRedemptionRequest({
    pointsBalance: 320,
    items: [
      {
        productName: 'Double Espresso Origin',
        quantity: 2,
        isAvailable: true,
        rewardPointsCost: 150,
        isReward: true,
      },
    ],
  });
  assert.deepEqual(ok, { ok: true, totalPointsToRedeem: 300 });

  const insufficient = validateRewardRedemptionRequest({
    pointsBalance: 200,
    items: [
      {
        productName: 'Double Espresso Origin',
        quantity: 2,
        isAvailable: true,
        rewardPointsCost: 150,
        isReward: true,
      },
    ],
  });
  assert.equal(insufficient.ok, false);
  if (!insufficient.ok) {
    assert.equal(insufficient.code, 'INSUFFICIENT_LOYALTY_POINTS');
  }
});

test('extractQrToken and qrUrl builders resolve public origins cleanly and parse all link formats', async () => {
  const { extractQrToken } = await import('../src/shared/spaceRouting.ts');
  const { resolvePublicBaseUrl, buildTableQrUrl } = await import('../src/server/qrUrl.ts');

  assert.equal(extractQrToken('https://example.run.app/client?qr=tok_abc123'), 'tok_abc123');
  assert.equal(extractQrToken('/client?qr=tok_abc123'), 'tok_abc123');
  assert.equal(extractQrToken('?qr=tok_abc123'), 'tok_abc123');
  assert.equal(extractQrToken('qr=tok_abc123'), 'tok_abc123');
  assert.equal(extractQrToken('  tok_abc123  '), 'tok_abc123');
  assert.equal(extractQrToken('   '), '');

  const forwarded = resolvePublicBaseUrl(
    {
      forwardedHost: 'cafes.run.app',
      forwardedProto: 'https',
      protocol: 'http',
      hostHeader: 'localhost:3000',
    },
    'https://fallback.run.app'
  );
  assert.equal(forwarded, 'https://cafes.run.app');

  const fromAppUrl = resolvePublicBaseUrl(
    {
      originHeader: 'http://localhost:3000',
      protocol: 'http',
      hostHeader: 'localhost:3000',
    },
    'https://ais-dev-example.run.app'
  );
  assert.equal(fromAppUrl, 'https://ais-dev-example.run.app');
  assert.equal(
    buildTableQrUrl(fromAppUrl, 'qr_xyz+1'),
    'https://ais-dev-example.run.app/client?qr=qr_xyz%2B1'
  );
});

test('evaluateBusinessAvailability handles status, schedule, break, overnight wrap, and holidays', async () => {
  const { evaluateBusinessAvailability } = await import('../src/shared/businessHours.ts');
  const { createDefaultBusinessHours } = await import('../src/shared/restaurantSettings.ts');

  const schedule = createDefaultBusinessHours().map((d) =>
    d.dayOfWeek === 3 // Wednesday
      ? {
          ...d,
          isOpen: true,
          openTime: '08:00',
          closeTime: '20:00',
          breakStart: '13:00',
          breakEnd: '14:00',
          isOvernight: false,
        }
      : d.dayOfWeek === 5 // Friday overnight 22:00 -> 02:00
        ? {
            ...d,
            isOpen: true,
            openTime: '22:00',
            closeTime: '02:00',
            breakStart: null,
            breakEnd: null,
            isOvernight: true,
          }
        : d
  );

  // 2026-12-02 is Wednesday in UTC
  const wedOpen = Date.parse('2026-12-02T10:30:00.000Z');
  const wedBreak = Date.parse('2026-12-02T13:30:00.000Z');
  const wedClosedLate = Date.parse('2026-12-02T21:00:00.000Z');

  assert.equal(
    evaluateBusinessAvailability({
      timezone: 'UTC',
      restaurantStatus: 'ACTIVE',
      schedule,
      holidays: [],
      nowMs: wedOpen,
    }).isOpen,
    true
  );

  const breakEval = evaluateBusinessAvailability({
    timezone: 'UTC',
    restaurantStatus: 'ACTIVE',
    schedule,
    holidays: [],
    nowMs: wedBreak,
  });
  assert.equal(breakEval.isOpen, false);
  assert.equal(breakEval.reason, 'BREAK');

  const lateEval = evaluateBusinessAvailability({
    timezone: 'UTC',
    restaurantStatus: 'ACTIVE',
    schedule,
    holidays: [],
    nowMs: wedClosedLate,
  });
  assert.equal(lateEval.isOpen, false);
  assert.equal(lateEval.reason, 'OUTSIDE_HOURS');

  // TEMPORARILY_CLOSED & INACTIVE overrides open hours
  assert.equal(
    evaluateBusinessAvailability({
      timezone: 'UTC',
      restaurantStatus: 'TEMPORARILY_CLOSED',
      schedule,
      holidays: [],
      nowMs: wedOpen,
    }).reason,
    'TEMPORARILY_CLOSED'
  );
  assert.equal(
    evaluateBusinessAvailability({
      timezone: 'UTC',
      restaurantStatus: 'INACTIVE',
      schedule,
      holidays: [],
      nowMs: wedOpen,
    }).reason,
    'INACTIVE'
  );

  // Overnight wrap: Friday 2026-12-04 23:00 and Saturday 2026-12-05 01:00 are open
  assert.equal(
    evaluateBusinessAvailability({
      timezone: 'UTC',
      restaurantStatus: 'ACTIVE',
      schedule,
      holidays: [],
      nowMs: Date.parse('2026-12-04T23:00:00.000Z'),
    }).isOpen,
    true
  );
  assert.equal(
    evaluateBusinessAvailability({
      timezone: 'UTC',
      restaurantStatus: 'ACTIVE',
      schedule,
      holidays: [],
      nowMs: Date.parse('2026-12-05T01:00:00.000Z'),
    }).isOpen,
    true
  );

  // Holiday date range closed & custom holiday hours
  const holidayEval = evaluateBusinessAvailability({
    timezone: 'UTC',
    restaurantStatus: 'ACTIVE',
    schedule,
    holidays: [
      {
        id: 'hol_1',
        dateIso: '2026-12-01',
        endDateIso: '2026-12-03',
        label: 'Annual Roastery Maintenance',
        isClosed: true,
        openTime: null,
        closeTime: null,
      },
    ],
    nowMs: wedOpen,
  });
  assert.equal(holidayEval.isOpen, false);
  assert.equal(holidayEval.reason, 'HOLIDAY_CLOSED');

  const customHolOpen = evaluateBusinessAvailability({
    timezone: 'UTC',
    restaurantStatus: 'ACTIVE',
    schedule,
    holidays: [
      {
        id: 'hol_2',
        dateIso: '2026-12-02',
        endDateIso: null,
        label: 'Short Holiday Service',
        isClosed: false,
        openTime: '10:00',
        closeTime: '14:00',
      },
    ],
    nowMs: Date.parse('2026-12-02T12:00:00.000Z'),
  });
  assert.equal(customHolOpen.isOpen, true);
});

test('computePresetMergePlan merges missing categories without overwriting existing ones', async () => {
  const { computePresetMergePlan } = await import('../src/shared/businessPresets.ts');
  const plan = computePresetMergePlan([' espresso ', 'Pastries', 'House Specials'], 'coffee_shop');
  assert.equal(plan.defaultPrepMinutes, 4);
  assert.deepEqual(plan.alreadyExistingCategories, ['Espresso', 'Pastries']);
  assert.ok(plan.categoriesToAdd.includes('Iced Coffee'));
  assert.ok(!plan.categoriesToAdd.includes('Espresso'));
  assert.ok(!plan.categoriesToAdd.includes('Pastries'));
});

test('toPublicRestaurantConfig strips private email and obeys profile visibility toggles', async () => {
  const {
    createDefaultAppearanceSettings,
    createDefaultBusinessHours,
    createDefaultOrderingSettings,
    createDefaultPaymentSettings,
    toPublicRestaurantConfig,
  } = await import('../src/shared/restaurantSettings.ts');

  const pub = toPublicRestaurantConfig({
    restaurantId: 'rest_1',
    slug: 'cafe-test',
    profile: {
      name: 'Café Test',
      tagline: 'Roasters',
      businessType: 'coffee_shop',
      status: 'ACTIVE',
      description: 'Private description',
      logoUrl: null,
      coverUrl: null,
      phone: '+216 71 000 000',
      email: 'owner-secret@cafe-test.local',
      address: '10 Avenue Habib Bourguiba',
      website: 'https://cafe-test.tn',
      socialLinks: { instagram: '@cafetest' },
      showName: false,
      showDescription: false,
      showAddress: false,
      showPhone: true,
      showSocialLinks: false,
      welcomeMessage: 'Welcome',
      announcementMessage: '',
    },
    regional: {
      timezone: 'Africa/Tunis',
      defaultLanguage: 'en',
      enabledLanguages: ['en', 'fr'],
      currency: 'TND',
      currencyDecimals: 3,
    },
    appearance: createDefaultAppearanceSettings(),
    ordering: createDefaultOrderingSettings(false),
    businessHours: createDefaultBusinessHours(),
    holidays: [],
    tax: {
      vatRatePercent: 19,
      serviceFeeRatePercent: 0,
      phone: '+216 71 000 000',
      taxNumber: '1234567/A/B/C/000',
    },
    payment: createDefaultPaymentSettings(),
  });

  assert.equal('email' in pub, false);
  assert.equal(pub.name, '');
  assert.equal(pub.description, null);
  assert.equal(pub.address, null);
  assert.equal(pub.phone, '+216 71 000 000');
  assert.equal(pub.website, null);
  assert.equal(pub.socialLinks, null);
});

test('buildThirtyDayDashboardModel transforms 30-day revenue trends, TND/EUR scaling, and peaks accurately', async () => {
  const { computeDailyDashboardMetrics, resolveDateRangeSelection } = await import(
    '../src/shared/dashboardMetrics.ts'
  );
  const { buildThirtyDayDashboardModel } = await import('../src/shared/thirtyDayDashboard.ts');

  const emptyModel = buildThirtyDayDashboardModel(null, 'TND', 3);
  assert.equal(emptyModel.points.length, 0);
  assert.equal(emptyModel.summary.hasData, false);
  assert.equal(emptyModel.divisor, 1000);

  const now = new Date(2026, 11, 3, 15, 0, 0);
  const range30 = resolveDateRangeSelection('last30', undefined, now);
  const dayStartMs = Date.parse(range30.dayStartIso);

  const orders = [
    // Day 2 (first half)
    {
      id: 'ord_d2',
      orderNumber: 1,
      tableLabel: 'Table 1',
      status: 'SERVED',
      totalCents: 12500, // 12.500 TND
      createdAt: new Date(dayStartMs + 2 * 86_400_000 + 10 * 3_600_000).toISOString(),
      updatedAt: new Date(dayStartMs + 2 * 86_400_000 + 10 * 3_600_000).toISOString(),
    },
    // Day 20 (second half) - two orders on same day
    {
      id: 'ord_d20a',
      orderNumber: 2,
      tableLabel: 'Table 2',
      status: 'SERVED',
      totalCents: 18000, // 18.000 TND
      createdAt: new Date(dayStartMs + 20 * 86_400_000 + 9 * 3_600_000).toISOString(),
      updatedAt: new Date(dayStartMs + 20 * 86_400_000 + 9 * 3_600_000).toISOString(),
    },
    {
      id: 'ord_d20b',
      orderNumber: 3,
      tableLabel: 'Table 4',
      status: 'READY',
      totalCents: 7000, // 7.000 TND
      createdAt: new Date(dayStartMs + 20 * 86_400_000 + 11 * 3_600_000).toISOString(),
      updatedAt: new Date(dayStartMs + 20 * 86_400_000 + 11 * 3_600_000).toISOString(),
    },
    // Cancelled order must be excluded from revenue & order volume
    {
      id: 'ord_cancel',
      orderNumber: 4,
      tableLabel: 'Table 4',
      status: 'CANCELLED',
      totalCents: 99000,
      createdAt: new Date(dayStartMs + 20 * 86_400_000 + 12 * 3_600_000).toISOString(),
      updatedAt: new Date(dayStartMs + 20 * 86_400_000 + 12 * 3_600_000).toISOString(),
    },
  ];

  const metrics = computeDailyDashboardMetrics(orders, {
    dayStartMs,
    dayEndMs: Date.parse(range30.dayEndIso),
    nowMs: now.getTime(),
    tzOffsetMinutes: range30.tzOffsetMinutes,
    rangeLabel: range30.label,
  });

  const modelTnd = buildThirtyDayDashboardModel(metrics, 'TND', 3);
  assert.equal(modelTnd.points.length, 30);
  assert.equal(modelTnd.summary.hasData, true);
  assert.equal(modelTnd.summary.totalOrders, 3);
  assert.equal(modelTnd.summary.totalRevenueCents, 37500);
  assert.equal(modelTnd.summary.activeDaysCount, 2);
  assert.equal(modelTnd.summary.avgTicketCents, 12500);
  assert.equal(modelTnd.summary.avgDailyRevenueCents, 1250);
  assert.equal(modelTnd.summary.revenueDeltaPercent, 100); // 12.500 -> 25.000 (+100%)
  assert.equal(modelTnd.summary.orderDeltaPercent, 100); // 1 -> 2 (+100%)
  assert.equal(modelTnd.points[2].revenueMajor, 12.5);
  assert.equal(modelTnd.points[20].revenueMajor, 25);
  assert.equal(modelTnd.points[20].orderCount, 2);
  assert.equal(modelTnd.points[20].cumulativeRevenueMajor, 37.5);
  assert.equal(modelTnd.summary.peakRevenueDay?.revenueCents, 25000);
  assert.equal(modelTnd.summary.peakOrdersDay?.orderCount, 2);

  // Verify 2-decimal EUR divisor scaling
  const modelEur = buildThirtyDayDashboardModel(metrics, 'EUR', 2);
  assert.equal(modelEur.divisor, 100);
  assert.equal(modelEur.points[2].revenueMajor, 125);
  assert.equal(modelEur.points[20].revenueMajor, 250);
});

test('i18n EN/FR/AR translations resolve all Café Lumière items, categories, UI strings, and prep progress', async () => {
  const {
    GUEST_I18N,
    STAFF_SHARED_I18N,
    SEEDED_CATEGORY_TRANSLATIONS,
    SEEDED_PRODUCT_TRANSLATIONS,
    getTextDir,
    resolveLocalizedCategory,
    resolveLocalizedProduct,
    resolveLocalizedProductName,
  } = await import('../src/shared/i18n.ts');
  const { computeOrderPrepProgress } = await import('../src/shared/orderProgress.ts');

  assert.equal(getTextDir('en'), 'ltr');
  assert.equal(getTextDir('fr'), 'ltr');
  assert.equal(getTextDir('ar'), 'rtl');

  for (const lang of ['en', 'fr', 'ar'] as const) {
    assert.ok(GUEST_I18N[lang].trayTitle);
    assert.ok(GUEST_I18N[lang].loyaltyPerksTitle);
    assert.ok(GUEST_I18N[lang].noOrders);
    assert.ok(STAFF_SHARED_I18N[lang].baristaQueueTitle);
    assert.ok(STAFF_SHARED_I18N[lang].adminConsoleTitle);
  }

  assert.equal(GUEST_I18N.fr.trayTitle, 'Votre Panier');
  assert.equal(GUEST_I18N.ar.trayTitle, 'سلّتك');
  assert.equal(GUEST_I18N.fr.modeDineIn, 'Sur place');
  assert.equal(GUEST_I18N.ar.modeDineIn, 'في المقهى');

  // Verify exact Café Lumière item translations
  const pourOverFr = resolveLocalizedProduct(
    {
      id: 'prod_lum_pour_over',
      name: 'Ethiopia V60 Pour-Over',
      description: 'desc',
      dietaryTags: 'Single Origin',
      translations: SEEDED_PRODUCT_TRANSLATIONS.prod_lum_pour_over,
    },
    'fr'
  );
  assert.equal(pourOverFr.name, "V60 Pour-Over d'Éthiopie");
  assert.equal(pourOverFr.dietaryTags, 'Origine unique');

  const pourOverAr = resolveLocalizedProduct(
    {
      id: 'prod_lum_pour_over',
      name: 'Ethiopia V60 Pour-Over',
      description: 'desc',
      dietaryTags: 'Single Origin',
      translations: SEEDED_PRODUCT_TRANSLATIONS.prod_lum_pour_over,
    },
    'ar'
  );
  assert.equal(pourOverAr.name, 'قهوة V60 إثيوبية');
  assert.equal(pourOverAr.dietaryTags, 'منشأ واحد');

  const pastryCatAr = resolveLocalizedCategory(
    {
      id: 'cat_lum_pastries',
      name: 'Bakery & Pastries',
      translations: SEEDED_CATEGORY_TRANSLATIONS.cat_lum_pastries,
    },
    'ar'
  );
  assert.equal(pastryCatAr.name, 'مخبوزات وحلويات');

  assert.equal(
    resolveLocalizedProductName('prod_lum_double_espresso', 'Double Espresso Origin', 'fr'),
    "Double Espresso d'Origine"
  );
  assert.equal(
    resolveLocalizedProductName('prod_lum_double_espresso', 'Double Espresso Origin', 'ar'),
    'دبل إسبريسو من منشأ واحد'
  );

  // Prep progress labels localize into FR and AR
  const baseIso = '2026-12-02T12:00:00.000Z';
  const baseMs = Date.parse(baseIso);
  const frPrep = computeOrderPrepProgress(
    { status: 'PREPARING', createdAt: baseIso, estimatedPrepMinutes: 10 },
    baseMs + 4 * 60_000,
    'fr'
  );
  assert.equal(frPrep.statusLabel, '~6 min restantes');

  const arReady = computeOrderPrepProgress(
    {
      status: 'READY',
      createdAt: baseIso,
      readyAt: '2026-12-02T12:05:00.000Z',
      estimatedPrepMinutes: 10,
    },
    baseMs + 6 * 60_000,
    'ar'
  );
  assert.equal(arReady.statusLabel, 'جاهز للاستلام');
});

test('drink modifiers validate per product type, compute server millimes, and affect payload hashes', async () => {
  const {
    buildModifierDtoList,
    buildModifierKey,
    computeModifierExtraCents,
    getModifierGroupsForProduct,
    validateAndPriceModifiers,
  } = await import('../src/shared/modifiers.ts');

  // Pastry has no modifier groups and ignores tampered modifier inputs
  assert.deepEqual(
    getModifierGroupsForProduct('prod_lum_pistachio_croissant', 'Pistachio Croissant', 'Pastries'),
    []
  );
  const pastryRes = validateAndPriceModifiers(
    'prod_lum_pistachio_croissant',
    'Pistachio Croissant',
    'Pastries',
    { size: 'large', milk: 'oat', extraShot: true, extraSyrup: true }
  );
  assert.equal(pastryRes.extraCents, 0);
  assert.deepEqual(pastryRes.selected, {});

  // Milk coffee accepts size + milk + temp + extraShot + extraSyrup
  const flatWhiteRes = validateAndPriceModifiers(
    'prod_lum_flat_white',
    'Artisan Flat White',
    'Espresso & Classics',
    { size: 'large', milk: 'oat', temperature: 'hot', extraShot: true, extraSyrup: true }
  );
  assert.equal(flatWhiteRes.extraCents, 5500);
  assert.equal(computeModifierExtraCents(flatWhiteRes.selected), 5500);
  assert.equal(buildModifierDtoList(flatWhiteRes.selected, 'en').length, 4);

  // Non-milk coffee ignores milk and matcha ignores extraShot
  const espressoRes = validateAndPriceModifiers(
    'prod_lum_double_espresso',
    'Double Espresso Origin',
    'Espresso & Classics',
    { size: 'medium', milk: 'oat', extraShot: true }
  );
  assert.equal(espressoRes.extraCents, 2500); // medium (1000) + extraShot (1500), milk ignored
  assert.equal(espressoRes.selected.milk, undefined);

  const matchaRes = validateAndPriceModifiers(
    'prod_lum_iced_matcha',
    'Iced Ceremonial Matcha',
    'Tea & Matcha',
    { size: 'medium', milk: 'almond', extraShot: true, extraSyrup: true }
  );
  assert.equal(matchaRes.extraCents, 3000); // medium (1000) + almond (1000) + syrup (1000), extraShot ignored
  assert.equal(matchaRes.selected.extraShot, undefined);

  assert.notEqual(
    buildModifierKey({ size: 'small', milk: 'whole' }),
    buildModifierKey({ size: 'large', milk: 'oat' })
  );

  // Canonical order hash differentiates modifiers and paymentMethod
  const h1 = canonicalizeOrderPayload(
    [{ productId: 'prod_lum_flat_white', quantity: 1, modifiers: { size: 'small' } }],
    '',
    null,
    { paymentMethod: 'CASH_ON_DELIVERY' }
  );
  const h2 = canonicalizeOrderPayload(
    [{ productId: 'prod_lum_flat_white', quantity: 1, modifiers: { size: 'large', milk: 'oat' } }],
    '',
    null,
    { paymentMethod: 'CASH_ON_DELIVERY' }
  );
  const h3 = canonicalizeOrderPayload(
    [{ productId: 'prod_lum_flat_white', quantity: 1, modifiers: { size: 'small' } }],
    '',
    null,
    { paymentMethod: 'CARD_ON_DELIVERY' }
  );
  assert.notEqual(h1, h2);
  assert.notEqual(h1, h3);
});
