import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { formatCents } from '../shared/orderRules.ts';
import type { PaymentGateway, PaymentMode } from '../shared/restaurantSettings.ts';
import { writeAuditLog } from './db.ts';
import { AppError, notFoundError } from './errors.ts';
import { getOrderWithItems } from './orders.ts';
import { getInternalPaymentCredentials } from './restaurantConfig.ts';
import type { OrderBroadcastDto, RealtimeHub } from './socket.ts';

export type PaymentSessionStatus = 'PENDING' | 'PAID' | 'FAILED';

export interface OrderPaymentSessionResult {
  sessionId: string;
  checkoutUrl: string;
  paymentReference: string;
  gateway: PaymentGateway;
  mode: PaymentMode;
  status: PaymentSessionStatus;
}

const ALLOWED_GATEWAY_HOSTS = new Set([
  'api.sandbox.konnect.network',
  'api.konnect.network',
  'sandbox.konnect.network',
  'konnect.network',
  'api.stripe.com',
  'checkout.stripe.com',
]);

function assertAllowedGatewayUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' || !ALLOWED_GATEWAY_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new AppError(502, 'UNTRUSTED_GATEWAY_URL', 'Blocked unexpected gateway URL');
  }
  return parsed;
}

function deriveHmacKey(jwtSecret: string): string {
  return crypto.createHmac('sha256', jwtSecret).update('smartmenu-payment-checkout-v1').digest('hex');
}

export function signPaymentSessionId(sessionId: string, jwtSecret: string): string {
  return crypto
    .createHmac('sha256', deriveHmacKey(jwtSecret))
    .update(sessionId)
    .digest('base64url');
}

export function verifyPaymentSessionSignature(
  sessionId: string,
  sig: string,
  jwtSecret: string
): boolean {
  if (!sig || typeof sig !== 'string') return false;
  const expected = signPaymentSessionId(sessionId, jwtSecret);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function classifySandboxTestCard(cardNumberRaw: string): {
  validFormat: boolean;
  status: PaymentSessionStatus;
  reason: string;
} {
  const digits = cardNumberRaw.replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) {
    return {
      validFormat: false,
      status: 'FAILED',
      reason: 'Use one of the test cards shown below.',
    };
  }
  if (digits === '4000000000000002' || digits.endsWith('0002')) {
    return {
      validFormat: true,
      status: 'FAILED',
      reason: 'Card declined by issuer (sandbox test card)',
    };
  }
  if (digits === '4000000000000119' || digits.endsWith('0119')) {
    return {
      validFormat: true,
      status: 'PENDING',
      reason: '3DS bank confirmation pending (sandbox test card)',
    };
  }
  if (digits === '4242424242424242' || digits.endsWith('4242')) {
    return {
      validFormat: true,
      status: 'PAID',
      reason: 'Authorised in sandbox mode',
    };
  }
  return {
    validFormat: false,
    status: 'FAILED',
    reason: 'Unknown test card — please select one of the provided sandbox test cards.',
  };
}

export async function initOrderPaymentSession(
  db: Database.Database,
  hub: RealtimeHub | null,
  params: {
    restaurantId: string;
    tableSessionId: string;
    orderId: string;
    baseUrl: string;
    jwtSecret: string;
    ipAddress?: string;
  }
): Promise<OrderPaymentSessionResult> {
  const order = db
    .prepare(
      `SELECT o.id, o.restaurant_id, o.table_session_id, o.order_number, o.status,
              o.total_cents, o.currency_snapshot, o.payment_method, o.payment_status,
              r.name AS restaurant_name
       FROM orders o
       JOIN restaurants r ON r.id = o.restaurant_id
       WHERE o.id = ? AND o.restaurant_id = ?`
    )
    .get(params.orderId, params.restaurantId) as
    | {
        id: string;
        restaurant_id: string;
        table_session_id: string;
        order_number: number;
        status: string;
        total_cents: number;
        currency_snapshot: string;
        payment_method: string;
        payment_status: string;
        restaurant_name: string;
      }
    | undefined;

  if (!order || order.table_session_id !== params.tableSessionId) {
    throw notFoundError();
  }
  if (order.status === 'CANCELLED') {
    throw new AppError(409, 'ORDER_CANCELLED', 'Cancelled orders cannot be paid online.');
  }
  if (order.payment_method !== 'ONLINE_CARD') {
    throw new AppError(
      409,
      'INVALID_PAYMENT_METHOD',
      'Only orders configured with Pay by card now can open a card checkout session.'
    );
  }
  if (order.payment_status === 'PAID') {
    throw new AppError(409, 'ALREADY_PAID', 'This order has already been paid.');
  }

  const creds = getInternalPaymentCredentials(db, params.restaurantId);
  if (!creds) {
    throw new AppError(500, 'PAYMENT_CONFIG_MISSING', 'Payment configuration unavailable.');
  }
  if (creds.mode === 'LIVE' && !creds.hasRealKeys) {
    throw new AppError(
      400,
      'LIVE_KEYS_REQUIRED',
      'Live mode requires the café owner’s own live gateway keys in Admin Settings.'
    );
  }

  const sessionId = `psess_${crypto.randomUUID()}`;
  const sig = signPaymentSessionId(sessionId, params.jwtSecret);
  const nowIso = new Date().toISOString();
  const returnBase = `${params.baseUrl.replace(/\/+$/, '')}/client?payment_return=1&orderId=${encodeURIComponent(order.id)}`;

  let gatewayRef = '';
  let checkoutUrl = '';
  let providerKind: 'SANDBOX_SIMULATOR' | 'LIVE_API' = 'SANDBOX_SIMULATOR';

  if (creds.hasRealKeys) {
    if (creds.gateway === 'KONNECT') {
      const apiBase =
        creds.mode === 'LIVE'
          ? 'https://api.konnect.network'
          : 'https://api.sandbox.konnect.network';
      const targetUrl = assertAllowedGatewayUrl(`${apiBase}/api/v2/payments/init-payment`);
      const resp = await fetch(targetUrl.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': creds.secretKey,
        },
        body: JSON.stringify({
          receiverWalletId: creds.publishableKey,
          token: order.currency_snapshot || 'TND',
          type: 'immediate',
          amount: order.total_cents,
          lifespan: 20,
          checkoutForm: true,
          addPaymentFeesToAmount: false,
          orderId: `ord_${order.order_number}_${order.id.slice(-8)}`,
          description: `${order.restaurant_name} · Order #${order.order_number}`,
          acceptedPaymentMethods: ['bank_card', 'wallet', 'e-DINAR'],
          successUrl: `${returnBase}&gateway=KONNECT`,
          failUrl: `${returnBase}&gateway=KONNECT`,
        }),
      });
      if (!resp.ok) {
        const text = await resp.text().catch(() => '');
        throw new AppError(
          502,
          'GATEWAY_INIT_FAILED',
          `Konnect gateway returned HTTP ${resp.status}${text ? `: ${text.slice(0, 120)}` : ''}`
        );
      }
      const data = (await resp.json()) as { payUrl?: string; paymentRef?: string };
      if (!data.payUrl || !data.paymentRef) {
        throw new AppError(502, 'GATEWAY_INVALID_RESPONSE', 'Konnect returned incomplete response');
      }
      assertAllowedGatewayUrl(data.payUrl);
      gatewayRef = data.paymentRef;
      checkoutUrl = data.payUrl;
      providerKind = 'LIVE_API';
    } else {
      const targetUrl = assertAllowedGatewayUrl('https://api.stripe.com/v1/checkout/sessions');
      const unitAmount = order.total_cents;
      const body = new URLSearchParams({
        mode: 'payment',
        success_url: `${returnBase}&gateway=STRIPE&paymentRef={CHECKOUT_SESSION_ID}`,
        cancel_url: `${returnBase}&gateway=STRIPE&paymentRef={CHECKOUT_SESSION_ID}`,
        'line_items[0][price_data][currency]': (order.currency_snapshot || 'TND').toLowerCase(),
        'line_items[0][price_data][product_data][name]': `${order.restaurant_name} · Order #${order.order_number}`,
        'line_items[0][price_data][unit_amount]': String(unitAmount),
        'line_items[0][quantity]': '1',
      });
      const resp = await fetch(targetUrl.toString(), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${creds.secretKey}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
      });
      if (!resp.ok) {
        const text = await resp.text().catch(() => '');
        throw new AppError(
          502,
          'GATEWAY_INIT_FAILED',
          `Stripe gateway returned HTTP ${resp.status}${text ? `: ${text.slice(0, 120)}` : ''}`
        );
      }
      const data = (await resp.json()) as { id?: string; url?: string };
      if (!data.id || !data.url) {
        throw new AppError(502, 'GATEWAY_INVALID_RESPONSE', 'Stripe returned incomplete response');
      }
      assertAllowedGatewayUrl(data.url);
      gatewayRef = data.id;
      checkoutUrl = data.url;
      providerKind = 'LIVE_API';
    }
  } else {
    // Sandbox / Test Mode using hosted server gateway checkout (zero live charge, zero card inputs in React SPA)
    const prefix = creds.gateway === 'STRIPE' ? 'cs_test_' : 'KNX-TEST-';
    gatewayRef = `${prefix}${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
    checkoutUrl = `/api/payments/sandbox-checkout/${encodeURIComponent(sessionId)}?sig=${encodeURIComponent(sig)}`;
    providerKind = 'SANDBOX_SIMULATOR';
  }

  db.transaction(() => {
    db.prepare(
      `INSERT INTO payment_sessions (
        id, restaurant_id, order_id, table_session_id, gateway, mode, amount_cents, currency,
        status, gateway_ref, checkout_url, provider_kind, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?, ?, ?, ?)`
    ).run(
      sessionId,
      params.restaurantId,
      order.id,
      params.tableSessionId,
      creds.gateway,
      creds.mode,
      order.total_cents,
      order.currency_snapshot || 'TND',
      gatewayRef,
      checkoutUrl,
      providerKind,
      nowIso,
      nowIso
    );

    db.prepare(
      `UPDATE orders
       SET payment_status = 'PENDING',
           payment_gateway = ?,
           payment_reference = ?,
           payment_updated_at = ?,
           updated_at = ?
       WHERE id = ? AND restaurant_id = ?`
    ).run(creds.gateway, gatewayRef, nowIso, nowIso, order.id, params.restaurantId);

    writeAuditLog(db, {
      restaurantId: params.restaurantId,
      actorType: 'TABLE_SESSION',
      actorId: params.tableSessionId,
      action: 'ORDER_PAYMENT_INITIATED',
      resourceType: 'ORDER',
      resourceId: order.id,
      ipAddress: params.ipAddress ?? null,
      metadata: {
        gateway: creds.gateway,
        mode: creds.mode,
        providerKind,
        paymentReference: gatewayRef,
      },
    });
  }).immediate();

  const updated = getOrderWithItems(db, params.restaurantId, order.id);
  if (hub && updated) {
    hub.emitOrderUpdated(updated);
  }

  return {
    sessionId,
    checkoutUrl,
    paymentReference: gatewayRef,
    gateway: creds.gateway,
    mode: creds.mode,
    status: 'PENDING',
  };
}

export async function verifyOrderPayment(
  db: Database.Database,
  hub: RealtimeHub | null,
  params: {
    restaurantId: string;
    tableSessionId: string;
    orderId: string;
    paymentReference?: string;
    ipAddress?: string;
  }
): Promise<{
  order: OrderBroadcastDto;
  paymentStatus: PaymentSessionStatus;
  paymentReference: string | null;
}> {
  const orderRow = db
    .prepare(
      `SELECT id, table_session_id, payment_method, payment_status, payment_gateway, payment_reference
       FROM orders
       WHERE id = ? AND restaurant_id = ?`
    )
    .get(params.orderId, params.restaurantId) as
    | {
        id: string;
        table_session_id: string;
        payment_method: string;
        payment_status: string;
        payment_gateway: PaymentGateway | null;
        payment_reference: string | null;
      }
    | undefined;

  if (!orderRow || orderRow.table_session_id !== params.tableSessionId) {
    throw notFoundError();
  }

  const sessionRow = (params.paymentReference
    ? db
        .prepare(
          `SELECT id, gateway, mode, status, gateway_ref, provider_kind
           FROM payment_sessions
           WHERE restaurant_id = ? AND order_id = ? AND gateway_ref = ?
           ORDER BY created_at DESC LIMIT 1`
        )
        .get(params.restaurantId, params.orderId, params.paymentReference)
    : db
        .prepare(
          `SELECT id, gateway, mode, status, gateway_ref, provider_kind
           FROM payment_sessions
           WHERE restaurant_id = ? AND order_id = ?
           ORDER BY created_at DESC LIMIT 1`
        )
        .get(params.restaurantId, params.orderId)) as
    | {
        id: string;
        gateway: PaymentGateway;
        mode: PaymentMode;
        status: PaymentSessionStatus;
        gateway_ref: string;
        provider_kind: 'SANDBOX_SIMULATOR' | 'LIVE_API';
      }
    | undefined;

  if (!sessionRow) {
    const fallbackOrder = getOrderWithItems(db, params.restaurantId, params.orderId)!;
    return {
      order: fallbackOrder,
      paymentStatus: (orderRow.payment_status as PaymentSessionStatus) || 'PENDING',
      paymentReference: orderRow.payment_reference ?? null,
    };
  }

  let resolvedStatus: PaymentSessionStatus = sessionRow.status;

  if (sessionRow.provider_kind === 'LIVE_API') {
    const creds = getInternalPaymentCredentials(db, params.restaurantId);
    if (creds && creds.hasRealKeys) {
      if (sessionRow.gateway === 'KONNECT') {
        const apiBase =
          sessionRow.mode === 'LIVE'
            ? 'https://api.konnect.network'
            : 'https://api.sandbox.konnect.network';
        const url = assertAllowedGatewayUrl(
          `${apiBase}/api/v2/payments/${encodeURIComponent(sessionRow.gateway_ref)}`
        );
        const resp = await fetch(url.toString(), {
          headers: { 'x-api-key': creds.secretKey },
        });
        if (resp.ok) {
          const payload = (await resp.json()) as {
            payment?: { status?: string };
            status?: string;
          };
          const rawStatus = (payload.payment?.status ?? payload.status ?? '').toLowerCase();
          if (rawStatus === 'completed') resolvedStatus = 'PAID';
          else if (rawStatus === 'failed' || rawStatus === 'expired') resolvedStatus = 'FAILED';
          else resolvedStatus = 'PENDING';
        }
      } else {
        const url = assertAllowedGatewayUrl(
          `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionRow.gateway_ref)}`
        );
        const resp = await fetch(url.toString(), {
          headers: { Authorization: `Bearer ${creds.secretKey}` },
        });
        if (resp.ok) {
          const payload = (await resp.json()) as {
            payment_status?: string;
            status?: string;
          };
          if (payload.payment_status === 'paid') resolvedStatus = 'PAID';
          else if (payload.status === 'expired') resolvedStatus = 'FAILED';
          else resolvedStatus = 'PENDING';
        }
      }
    }
  }

  const nowIso = new Date().toISOString();
  db.transaction(() => {
    db.prepare(
      `UPDATE payment_sessions SET status = ?, updated_at = ? WHERE id = ? AND restaurant_id = ?`
    ).run(resolvedStatus, nowIso, sessionRow.id, params.restaurantId);

    db.prepare(
      `UPDATE orders
       SET payment_status = ?,
           payment_gateway = ?,
           payment_reference = ?,
           payment_updated_at = ?,
           updated_at = ?
       WHERE id = ? AND restaurant_id = ?`
    ).run(
      resolvedStatus,
      sessionRow.gateway,
      sessionRow.gateway_ref,
      nowIso,
      nowIso,
      params.orderId,
      params.restaurantId
    );

    writeAuditLog(db, {
      restaurantId: params.restaurantId,
      actorType: 'TABLE_SESSION',
      actorId: params.tableSessionId,
      action: 'ORDER_PAYMENT_VERIFIED',
      resourceType: 'ORDER',
      resourceId: params.orderId,
      ipAddress: params.ipAddress ?? null,
      metadata: {
        gateway: sessionRow.gateway,
        mode: sessionRow.mode,
        paymentStatus: resolvedStatus,
        paymentReference: sessionRow.gateway_ref,
      },
    });
  }).immediate();

  const updated = getOrderWithItems(db, params.restaurantId, params.orderId)!;
  if (hub) {
    hub.emitOrderUpdated(updated);
  }

  return {
    order: updated,
    paymentStatus: resolvedStatus,
    paymentReference: sessionRow.gateway_ref,
  };
}

export function switchOrderToCashOnDelivery(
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
    const order = db
      .prepare(
        `SELECT id, table_session_id, status, payment_method, payment_status
         FROM orders WHERE id = ? AND restaurant_id = ?`
      )
      .get(params.orderId, params.restaurantId) as
      | {
          id: string;
          table_session_id: string;
          status: string;
          payment_method: string;
          payment_status: string;
        }
      | undefined;

    if (!order || order.table_session_id !== params.tableSessionId) {
      throw notFoundError();
    }
    if (order.status === 'CANCELLED') {
      throw new AppError(409, 'ORDER_CANCELLED', 'Cancelled orders cannot change payment method.');
    }
    if (order.payment_status === 'PAID') {
      throw new AppError(409, 'ALREADY_PAID', 'Paid orders cannot switch to Cash on delivery.');
    }

    const nowIso = new Date().toISOString();
    db.prepare(
      `UPDATE orders
       SET payment_method = 'CASH_ON_DELIVERY',
           payment_status = 'UNPAID',
           payment_gateway = NULL,
           payment_reference = NULL,
           payment_updated_at = ?,
           updated_at = ?
       WHERE id = ? AND restaurant_id = ?`
    ).run(nowIso, nowIso, params.orderId, params.restaurantId);

    writeAuditLog(db, {
      restaurantId: params.restaurantId,
      actorType: 'TABLE_SESSION',
      actorId: params.tableSessionId,
      action: 'ORDER_PAYMENT_SWITCHED_TO_CASH',
      resourceType: 'ORDER',
      resourceId: params.orderId,
      ipAddress: params.ipAddress ?? null,
      metadata: { previousMethod: order.payment_method, previousStatus: order.payment_status },
    });

    return getOrderWithItems(db, params.restaurantId, params.orderId)!;
  }).immediate();

  if (hub) {
    hub.emitOrderUpdated(updated);
  }
  return updated;
}

export function getHostedSandboxSessionDetails(
  db: Database.Database,
  sessionId: string
): {
  id: string;
  restaurantId: string;
  orderId: string;
  orderNumber: number;
  restaurantName: string;
  gateway: PaymentGateway;
  mode: PaymentMode;
  amountCents: number;
  currency: string;
  currencyDecimals: 2 | 3;
  status: PaymentSessionStatus;
  gatewayRef: string;
} | null {
  const row = db
    .prepare(
      `SELECT ps.id, ps.restaurant_id, ps.order_id, ps.gateway, ps.mode, ps.amount_cents,
              ps.currency, ps.status, ps.gateway_ref,
              o.order_number, r.name AS restaurant_name,
              COALESCE(rs.currency_decimals, 3) AS currency_decimals
       FROM payment_sessions ps
       JOIN orders o ON o.id = ps.order_id AND o.restaurant_id = ps.restaurant_id
       JOIN restaurants r ON r.id = ps.restaurant_id
       LEFT JOIN restaurant_settings rs ON rs.restaurant_id = ps.restaurant_id
       WHERE ps.id = ?`
    )
    .get(sessionId) as
    | {
        id: string;
        restaurant_id: string;
        order_id: string;
        order_number: number;
        restaurant_name: string;
        gateway: PaymentGateway;
        mode: PaymentMode;
        amount_cents: number;
        currency: string;
        currency_decimals: number;
        status: PaymentSessionStatus;
        gateway_ref: string;
      }
    | undefined;

  if (!row) return null;
  return {
    id: row.id,
    restaurantId: row.restaurant_id,
    orderId: row.order_id,
    orderNumber: row.order_number,
    restaurantName: row.restaurant_name,
    gateway: row.gateway,
    mode: row.mode,
    amountCents: row.amount_cents,
    currency: row.currency,
    currencyDecimals: row.currency_decimals === 2 ? 2 : 3,
    status: row.status,
    gatewayRef: row.gateway_ref,
  };
}

export function completeHostedSandboxSession(
  db: Database.Database,
  hub: RealtimeHub | null,
  params: {
    sessionId: string;
    outcome: PaymentSessionStatus;
    ipAddress?: string;
  }
): {
  orderId: string;
  gateway: PaymentGateway;
  paymentReference: string;
  status: PaymentSessionStatus;
} {
  const row = db
    .prepare(
      `SELECT id, restaurant_id, order_id, gateway, gateway_ref
       FROM payment_sessions WHERE id = ?`
    )
    .get(params.sessionId) as
    | {
        id: string;
        restaurant_id: string;
        order_id: string;
        gateway: PaymentGateway;
        gateway_ref: string;
      }
    | undefined;
  if (!row) throw notFoundError();

  const nowIso = new Date().toISOString();
  db.transaction(() => {
    db.prepare(`UPDATE payment_sessions SET status = ?, updated_at = ? WHERE id = ?`).run(
      params.outcome,
      nowIso,
      row.id
    );
    db.prepare(
      `UPDATE orders
       SET payment_status = ?,
           payment_gateway = ?,
           payment_reference = ?,
           payment_updated_at = ?,
           updated_at = ?
       WHERE id = ? AND restaurant_id = ?`
    ).run(
      params.outcome,
      row.gateway,
      row.gateway_ref,
      nowIso,
      nowIso,
      row.order_id,
      row.restaurant_id
    );
    writeAuditLog(db, {
      restaurantId: row.restaurant_id,
      actorType: 'SYSTEM',
      actorId: row.gateway,
      action: 'HOSTED_SANDBOX_PAYMENT_COMPLETED',
      resourceType: 'ORDER',
      resourceId: row.order_id,
      ipAddress: params.ipAddress ?? null,
      metadata: {
        gateway: row.gateway,
        status: params.outcome,
        paymentReference: row.gateway_ref,
      },
    });
  }).immediate();

  const updated = getOrderWithItems(db, row.restaurant_id, row.order_id);
  if (hub && updated) {
    hub.emitOrderUpdated(updated);
  }

  return {
    orderId: row.order_id,
    gateway: row.gateway,
    paymentReference: row.gateway_ref,
    status: params.outcome,
  };
}

export function renderHostedSandboxCheckoutHtml(
  details: NonNullable<ReturnType<typeof getHostedSandboxSessionDetails>>,
  sig: string,
  errorNotice?: string
): string {
  const gatewayLabel =
    details.gateway === 'STRIPE' ? 'Stripe Hosted Checkout' : 'Konnect Hosted Checkout';
  const amountFormatted = formatCents(
    details.amountCents,
    details.currency,
    details.currencyDecimals
  );
  const actionUrl = `/api/payments/sandbox-checkout/${encodeURIComponent(details.id)}/complete?sig=${encodeURIComponent(sig)}`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(gatewayLabel)} · Sandbox</title>
  <style>
    * { box-sizing: border-box; font-family: system-ui, -apple-system, sans-serif; }
    body { margin: 0; background: #f3f1ec; color: #18181b; padding: 24px 16px; }
    .card { max-width: 460px; margin: 0 auto; background: #fff; border: 1px solid #e6e3dc; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 30px rgba(0,0,0,0.06); }
    .header { background: ${details.gateway === 'STRIPE' ? '#0f172a' : '#14532d'}; color: #fff; padding: 20px 24px; }
    .badge { display: inline-block; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; background: rgba(255,255,255,0.16); padding: 4px 8px; border-radius: 6px; }
    .title { margin: 10px 0 4px; font-size: 20px; font-weight: 700; }
    .sub { margin: 0; font-size: 13px; opacity: 0.85; }
    .body { padding: 20px 24px; }
    .summary { background: #f8f7f4; border: 1px solid #e6e3dc; border-radius: 12px; padding: 14px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 18px; }
    .amount { font-family: ui-monospace, monospace; font-size: 20px; font-weight: 800; color: #14532d; }
    .presets { display: grid; grid-template-columns: 1fr; gap: 8px; margin-bottom: 16px; }
    .preset-btn { text-align: left; background: #f8f7f4; border: 1px solid #d6d3cb; border-radius: 10px; padding: 10px 12px; cursor: pointer; font-size: 12px; }
    .preset-btn:hover { border-color: #14532d; background: #f0fdf4; }
    .preset-code { font-family: ui-monospace, monospace; font-weight: 700; color: #18181b; }
    label { display: block; font-size: 12px; font-weight: 600; color: #57534e; margin-bottom: 4px; }
    input { width: 100%; padding: 10px 12px; border: 1px solid #d6d3cb; border-radius: 8px; font-size: 14px; font-family: ui-monospace, monospace; margin-bottom: 12px; }
    .row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .btn-primary { width: 100%; background: #14532d; color: #fff; border: 0; border-radius: 10px; padding: 12px; font-size: 14px; font-weight: 700; cursor: pointer; }
    .btn-secondary { width: 100%; margin-top: 8px; background: #fff; color: #57534e; border: 1px solid #d6d3cb; border-radius: 10px; padding: 10px; font-size: 13px; font-weight: 600; cursor: pointer; }
    .warn { background: #fef3c7; border: 1px solid #f59e0b; color: #92400e; padding: 10px 12px; border-radius: 10px; font-size: 12px; margin-bottom: 14px; }
    .err { background: #fee2e2; border: 1px solid #ef4444; color: #991b1b; padding: 10px 12px; border-radius: 10px; font-size: 12px; margin-bottom: 14px; }
    .meta { font-size: 11px; color: #78716c; text-align: center; margin-top: 14px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <span class="badge">TEST / SANDBOX MODE · NO REAL CHARGE</span>
      <h1 class="title">${escapeHtml(gatewayLabel)}</h1>
      <p class="sub">${escapeHtml(details.restaurantName)} · Order #${details.orderNumber} · Ref ${escapeHtml(details.gatewayRef)}</p>
    </div>
    <div class="body">
      <div class="summary">
        <div>
          <div style="font-size:12px;color:#57534e;font-weight:600;">Total to authorize</div>
          <div style="font-size:11px;color:#78716c;">Gateway: ${escapeHtml(details.gateway)} (Sandbox)</div>
        </div>
        <div class="amount">${escapeHtml(amountFormatted)}</div>
      </div>

      ${errorNotice ? `<div class="err">${escapeHtml(errorNotice)}</div>` : ''}

      <div class="warn">
        <strong>Hosted Gateway Form:</strong> Card details are entered only on this gateway checkout page and are never stored by the café app.
      </div>

      <div class="presets">
        <button type="button" class="preset-btn" onclick="fillTestCard('4242 4242 4242 4242', '12/29', '424')">
          <span class="preset-code">4242 4242 4242 4242</span> — Success (Authorised / Paid)
        </button>
        <button type="button" class="preset-btn" onclick="fillTestCard('4000 0000 0000 0002', '12/29', '002')">
          <span class="preset-code">4000 0000 0000 0002</span> — Declined / Failed
        </button>
        <button type="button" class="preset-btn" onclick="fillTestCard('4000 0000 0000 0119', '12/29', '119')">
          <span class="preset-code">4000 0000 0000 0119</span> — Pending / 3DS Timeout
        </button>
      </div>

      <form method="POST" action="${actionUrl}">
        <label for="cardNumber">Test Card Number</label>
        <input id="cardNumber" name="cardNumber" type="text" autocomplete="off" value="4242 4242 4242 4242" required />
        <div class="row">
          <div>
            <label for="expiry">Expiry</label>
            <input id="expiry" name="expiry" type="text" autocomplete="off" value="12/29" required />
          </div>
          <div>
            <label for="cvc">CVC</label>
            <input id="cvc" name="cvc" type="text" autocomplete="off" value="424" required />
          </div>
        </div>
        <button type="submit" name="action" value="pay" class="btn-primary">Authorize ${escapeHtml(amountFormatted)} (Test)</button>
        <button type="submit" name="action" value="cancel" class="btn-secondary">Cancel &amp; Return to Café</button>
      </form>
      <p class="meta">Sandbox reference: ${escapeHtml(details.gatewayRef)}</p>
    </div>
  </div>
  <script>
    function fillTestCard(num, exp, cvc) {
      document.getElementById('cardNumber').value = num;
      document.getElementById('expiry').value = exp;
      document.getElementById('cvc').value = cvc;
    }
  </script>
</body>
</html>`;
}
