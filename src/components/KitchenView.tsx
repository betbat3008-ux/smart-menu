import React, { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { RefreshCw, CheckCircle2, Clock, Gift, KeyRound } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { OrderDto, OrderStatus, StaffUser, TableDto } from '../lib/types';
import { formatCents } from '../shared/orderRules';
import { computeOrderPrepProgress, type PrepUrgency } from '../shared/orderProgress';
import {
  getTextDir,
  resolveLocalizedProductName,
  STAFF_AUTH_I18N,
  STAFF_SHARED_I18N,
  type LangCode,
} from '../shared/i18n';
import { canAccessStaffSubView, type StaffSubView } from '../shared/spaceRouting';
import { RoleBlockedNotice } from './RoleBlockedNotice';

interface KitchenViewProps {
  mode: 'kitchen' | 'floor';
  lang?: LangCode;
  staffToken: string | null;
  staffUser: StaffUser | null;
  onOpenSignIn: () => void;
  onOpenChangePassword?: () => void;
  onNavigateStaffView?: (target: StaffSubView) => void;
  onSessionRevoked?: () => void;
}

const PROGRESS_BAR_COLOR: Record<PrepUrgency, string> = {
  on_track: 'bg-[#14532D]',
  due_soon: 'bg-[#D97706]',
  overdue: 'bg-[#DC2626]',
  ready: 'bg-[#15803D]',
};

const PROGRESS_TEXT_COLOR: Record<PrepUrgency, string> = {
  on_track: 'text-[#14532D]',
  due_soon: 'text-[#B45309]',
  overdue: 'text-[#B91C1C]',
  ready: 'text-[#15803D]',
};

export const KitchenView: React.FC<KitchenViewProps> = ({
  mode,
  lang = 'en',
  staffToken,
  staffUser,
  onOpenSignIn,
  onOpenChangePassword,
  onNavigateStaffView,
  onSessionRevoked,
}) => {
  const st = STAFF_SHARED_I18N[lang];
  const at = STAFF_AUTH_I18N[lang] ?? STAFF_AUTH_I18N.en;
  const textDir = getTextDir(lang);
  const [orders, setOrders] = useState<OrderDto[]>([]);
  const [tables, setTables] = useState<TableDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [socketConnected, setSocketConnected] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const isRoleAllowed = staffUser !== null && canAccessStaffSubView(staffUser.role, mode);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 5000);
    return () => window.clearInterval(timer);
  }, []);

  const loadData = useCallback(async () => {
    if (!staffToken || !isRoleAllowed) return;
    setLoading(true);
    setError(null);
    try {
      const [ordersRes, tablesRes] = await Promise.all([
        api.getOrders(staffToken),
        api.getTables(staffToken),
      ]);
      setOrders(ordersRes.orders);
      setTables(tablesRes.tables);
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.status === 401 &&
        (err.code === 'TOKEN_REVOKED' || err.code === 'ACCOUNT_DISABLED')
      ) {
        onSessionRevoked?.();
        return;
      }
      setError(err instanceof ApiError ? err.message : 'Unable to load operations feed');
    } finally {
      setLoading(false);
    }
  }, [staffToken, isRoleAllowed, onSessionRevoked]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const loadDataRef = useRef(loadData);
  loadDataRef.current = loadData;

  // Tenant-isolated Socket.IO connection for Kitchen & Floor staff
  useEffect(() => {
    if (!staffToken || !isRoleAllowed) {
      setSocketConnected(false);
      return;
    }
    const socket: Socket = io({
      auth: { token: staffToken },
      reconnection: true,
      reconnectionAttempts: 20,
      reconnectionDelay: 1000,
    });

    socket.on('connect', () => {
      setSocketConnected(true);
      loadDataRef.current(); // Resync missed orders on reconnect
    });

    socket.on('disconnect', () => {
      setSocketConnected(false);
    });

    socket.on('order:created', (incoming: OrderDto) => {
      setOrders((prev) => {
        if (prev.some((o) => o.id === incoming.id)) return prev;
        return [incoming, ...prev];
      });
    });

    socket.on('order:updated', (incoming: OrderDto) => {
      setOrders((prev) => {
        const exists = prev.some((o) => o.id === incoming.id);
        if (!exists) return [incoming, ...prev];
        return prev.map((o) => (o.id === incoming.id ? incoming : o));
      });
    });

    socket.on('settings:updated', () => {
      loadDataRef.current();
    });

    socket.on('session:revoked', () => {
      onSessionRevoked?.();
    });

    return () => {
      socket.disconnect();
    };
  }, [staffToken, isRoleAllowed, onSessionRevoked]);

  const handleTransition = async (orderId: string, nextStatus: OrderStatus) => {
    if (!staffToken) return;
    setError(null);
    try {
      const res = await api.updateOrderStatus(staffToken, orderId, nextStatus);
      setOrders((prev) => prev.map((o) => (o.id === res.order.id ? res.order : o)));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Status update failed');
    }
  };

  const handleReleaseSession = async (sessionId: string) => {
    if (!staffToken) return;
    setError(null);
    try {
      await api.releaseTableSession(staffToken, sessionId, 'PAID');
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to release table session');
    }
  };

  if (!staffToken || !staffUser) {
    return (
      <main dir={textDir} lang={lang} className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-8">
          <h1 className="text-2xl font-bold text-[#18181B]">
            {mode === 'kitchen' ? st.baristaQueueTitle : st.floorServiceTitle}
          </h1>
          <p className="mt-2 text-sm text-[#57534E]">
            {lang === 'fr'
              ? 'Connectez-vous avec un compte barista, comptoir ou manager pour voir les commandes du café en direct.'
              : lang === 'ar'
                ? 'سجّل الدخول بحساب باريستا أو كاونتر أو مدير لمتابعة طلبات المقهى المباشرة.'
                : 'Sign in with a barista, counter, or manager account to view live coffee shop orders.'}
          </p>
          <button
            type="button"
            onClick={onOpenSignIn}
            className="mt-6 rounded-lg bg-[#14532D] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0F3F22]"
          >
            {st.signIn}
          </button>
        </div>
      </main>
    );
  }

  if (!isRoleAllowed) {
    return (
      <RoleBlockedNotice
        lang={lang}
        staffUser={staffUser}
        blockedScreen={mode}
        onGoToAllowedScreen={(target) => onNavigateStaffView?.(target)}
      />
    );
  }

  const currency = staffUser.currency || 'TND';
  const currencyDecimals = staffUser.currencyDecimals;
  const canKitchenAct = ['KITCHEN', 'ADMIN', 'MANAGER', 'SUPER_ADMIN'].includes(staffUser.role);
  const canWaiterAct = ['WAITER', 'ADMIN', 'MANAGER', 'SUPER_ADMIN'].includes(staffUser.role);

  const pendingOrders = orders.filter((o) => o.status === 'PENDING');
  const preparingOrders = orders.filter(
    (o) => o.status === 'CONFIRMED' || o.status === 'PREPARING'
  );
  const readyOrders = orders.filter((o) => o.status === 'READY');

  const modeLabels = {
    DINE_IN: st.modeDineIn,
    TAKEAWAY: st.modeTakeaway,
    PICKUP: st.modePickup,
    DELIVERY: lang === 'fr' ? 'Livraison' : lang === 'ar' ? 'توصيل' : 'Delivery',
  } as const;

  return (
    <main dir={textDir} lang={lang} className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <div className="flex flex-col justify-between gap-4 border-b border-[#E6E3DC] pb-5 sm:flex-row sm:items-end">
        <div>
          <div className="flex items-center gap-2 text-xs text-[#57534E]">
            <span className="font-semibold text-[#14532D]">
              {staffUser.restaurantName || 'Coffee Shop'}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {staffUser.name} (
              {at.roleLabels[staffUser.role as keyof typeof at.roleLabels] ?? staffUser.role})
            </span>
            <span aria-hidden="true">·</span>
            <span>{socketConnected ? st.realtimeConnected : st.syncing}</span>
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#18181B]">
            {mode === 'kitchen' ? st.baristaQueueTitle : st.floorServiceTitle}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenChangePassword && (
            <button
              type="button"
              data-testid="kitchen-change-password-btn"
              onClick={onOpenChangePassword}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6D3CB] bg-white px-3 py-2 text-xs font-semibold text-[#18181B] hover:bg-[#EFECE6] whitespace-nowrap shrink-0"
            >
              <KeyRound className="h-3.5 w-3.5 text-[#14532D]" />
              {at.changePasswordBtn}
            </button>
          )}
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6D3CB] bg-white px-3.5 py-2 text-xs font-semibold text-[#18181B] hover:bg-[#EFECE6] whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {st.resyncFeed}
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-5 rounded-lg border border-[#DC2626]/25 bg-[#DC2626]/5 px-4 py-3 text-sm text-[#B91C1C]"
        >
          {error}
        </div>
      )}

      {mode === 'kitchen' ? (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
          {[
            { title: st.incomingCol, list: pendingOrders, empty: st.emptyPendingTickets },
            { title: st.brewingPrepCol, list: preparingOrders, empty: st.emptyDrinksFiring },
            { title: st.readyBarCol, list: readyOrders, empty: st.emptyPickupBar },
          ].map((col) => (
            <section
              key={col.title}
              className="rounded-xl border border-[#E6E3DC] bg-[#F3F1EC]/70 p-4"
            >
              <div className="flex items-center justify-between pb-3">
                <h2 className="text-sm font-bold text-[#18181B]">{col.title}</h2>
                <span className="font-mono text-xs font-semibold text-[#57534E] tabular-nums">
                  {col.list.length}
                </span>
              </div>

              {col.list.length === 0 ? (
                <p className="rounded-lg border border-dashed border-[#D6D3CB] bg-white/60 py-10 text-center text-xs text-[#78716C]">
                  {col.empty}
                </p>
              ) : (
                <div className="space-y-3">
                  {col.list.map((order) => {
                    const progress = computeOrderPrepProgress(order, nowMs, lang);
                    const estReadyTime = new Date(progress.estimatedReadyAtIso).toLocaleTimeString(
                      [],
                      {
                        hour: '2-digit',
                        minute: '2-digit',
                      }
                    );
                    return (
                      <article
                        key={order.id}
                        data-testid={`kitchen-ticket-${order.orderNumber}`}
                        className="rounded-lg border border-[#E6E3DC] bg-white p-4"
                      >
                        <div className="flex items-center justify-between border-b border-[#F0EDE6] pb-2.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-base font-bold text-[#18181B] tabular-nums">
                              #{order.orderNumber}
                            </span>
                            <span className="text-xs font-semibold text-[#14532D]">
                              {order.tableLabel}
                            </span>
                            {order.orderingMode && order.orderingMode !== 'DINE_IN' && (
                              <span className="text-[11px] font-bold text-[#B45309]">
                                · {modeLabels[order.orderingMode]}
                              </span>
                            )}
                            <span
                              data-testid={`ticket-payment-${order.orderNumber}`}
                              className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                order.paymentMethod === 'ONLINE_CARD'
                                  ? 'bg-[#7C3AED]/10 text-[#6D28D9]'
                                  : order.paymentMethod === 'DEMO_CARD'
                                    ? 'bg-[#B45309]/15 text-[#B45309]'
                                    : order.paymentMethod === 'CARD_ON_DELIVERY'
                                      ? 'bg-[#1D4ED8]/10 text-[#1D4ED8]'
                                      : 'bg-[#14532D]/10 text-[#14532D]'
                              }`}
                            >
                              {order.paymentMethod === 'ONLINE_CARD'
                                ? st.payOnlineCard
                                : order.paymentMethod === 'DEMO_CARD'
                                  ? st.payDemoCard
                                  : order.paymentMethod === 'CARD_ON_DELIVERY'
                                    ? st.payCard
                                    : st.payCash}
                            </span>
                            {(order.paymentMethod === 'ONLINE_CARD' || order.paymentReference) &&
                              order.paymentStatus && (
                                <span
                                  data-testid={`ticket-payment-status-${order.orderNumber}`}
                                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                    order.paymentStatus === 'PAID'
                                      ? 'bg-[#15803D]/15 text-[#15803D]'
                                      : order.paymentStatus === 'FAILED'
                                        ? 'bg-[#DC2626]/15 text-[#B91C1C]'
                                        : order.paymentStatus === 'PENDING'
                                          ? 'bg-[#FEF3C7] text-[#92400E]'
                                          : 'bg-[#E6E3DC] text-[#57534E]'
                                  }`}
                                >
                                  {order.paymentStatus === 'PAID'
                                    ? st.paymentStatusPaid
                                    : order.paymentStatus === 'FAILED'
                                      ? st.paymentStatusFailed
                                      : order.paymentStatus === 'PENDING'
                                        ? st.paymentStatusPending
                                        : st.paymentStatusUnpaid}
                                  {order.paymentGateway ? ` · ${order.paymentGateway}` : ''}
                                  {order.paymentReference
                                    ? ` · ${st.gatewayRefLabel} ${order.paymentReference}`
                                    : ''}
                                </span>
                              )}
                          </div>
                          <span className="inline-flex items-center gap-1 font-mono text-xs text-[#57534E] tabular-nums">
                            <Clock className="h-3 w-3" />
                            {new Date(order.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                        {(order.customerName || order.pickupInfo) && (
                          <p className="mt-2 text-xs font-medium text-[#57534E]">
                            {st.guestLabel}: {order.customerName || st.guestLabel}
                            {order.pickupInfo ? ` · ${order.pickupInfo}` : ''}
                          </p>
                        )}

                        {/* Visual Preparation Progress Bar */}
                        <div className="mt-3 rounded-lg border border-[#F0EDE6] bg-[#F8F7F4] p-2.5">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-mono font-medium text-[#57534E] tabular-nums">
                              {st.estReadyLabel(progress.estimatedPrepMinutes, estReadyTime)}
                            </span>
                            <span
                              className={`font-mono font-semibold tabular-nums ${PROGRESS_TEXT_COLOR[progress.urgency]}`}
                            >
                              {progress.statusLabel}
                            </span>
                          </div>
                          <div
                            role="progressbar"
                            aria-label={`Preparation progress for order #${order.orderNumber}`}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={progress.percent}
                            className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#E6E3DC]"
                          >
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${PROGRESS_BAR_COLOR[progress.urgency]}`}
                              style={{ width: `${progress.percent}%` }}
                            />
                          </div>
                        </div>

                        <ul className="mt-3 space-y-1.5 text-sm">
                          {order.items.map((item) => {
                            const localizedItemName = resolveLocalizedProductName(
                              item.productId,
                              item.productName,
                              lang
                            );
                            return (
                              <li key={item.id}>
                                <div className="leading-snug">
                                  <span className="font-semibold text-[#18181B] tabular-nums">
                                    {item.quantity}×
                                  </span>{' '}
                                  <span className="text-[#18181B]">{localizedItemName}</span>
                                  {item.isLoyaltyReward && (
                                    <span className="ms-1.5 inline-flex items-center gap-1 rounded bg-[#14532D]/10 px-1.5 py-0.5 align-middle text-[10px] font-semibold text-[#14532D]">
                                      <Gift className="h-2.5 w-2.5" aria-hidden="true" />
                                      {st.freeReward}
                                    </span>
                                  )}
                                </div>
                                {item.modifiers && item.modifiers.length > 0 && (
                                  <p className="ms-5 text-xs font-semibold text-[#14532D]">
                                    {item.modifiers.map((m) => m.name).join(' · ')}
                                  </p>
                                )}
                                {item.notes && !item.modifiers?.length && (
                                  <p className="ms-5 text-xs font-medium text-[#B45309]">
                                    {st.notePrefix}: {item.notes}
                                  </p>
                                )}
                              </li>
                            );
                          })}
                        </ul>

                        <div className="mt-2.5 flex items-center justify-between border-t border-[#F0EDE6] pt-2 text-xs">
                          <span className="font-semibold text-[#57534E]">{st.colTotal}:</span>
                          <span dir="ltr" className="font-mono font-bold text-[#18181B] tabular-nums">
                            {formatCents(order.totalCents, order.currencySnapshot || 'TND')}
                          </span>
                        </div>

                        {order.customerNotes && (
                          <p className="mt-2.5 rounded bg-[#FEF3C7]/60 px-2.5 py-1.5 text-xs font-medium text-[#92400E]">
                            {st.tableNotePrefix}: {order.customerNotes}
                          </p>
                        )}

                      <div className="mt-4 flex flex-wrap gap-2">
                        {order.status === 'PENDING' && canKitchenAct && (
                          <button
                            type="button"
                            onClick={() => handleTransition(order.id, 'CONFIRMED')}
                            className="flex-1 rounded-md bg-[#18181B] px-3 py-2 text-xs font-semibold text-white hover:bg-[#27272A]"
                          >
                            {st.confirmTicket}
                          </button>
                        )}
                        {order.status === 'CONFIRMED' && canKitchenAct && (
                          <button
                            type="button"
                            onClick={() => handleTransition(order.id, 'PREPARING')}
                            className="flex-1 rounded-md bg-[#B45309] px-3 py-2 text-xs font-semibold text-white hover:bg-[#92400E]"
                          >
                            {st.startPreparing}
                          </button>
                        )}
                        {order.status === 'PREPARING' && canKitchenAct && (
                          <button
                            type="button"
                            onClick={() => handleTransition(order.id, 'READY')}
                            className="flex-1 rounded-md bg-[#14532D] px-3 py-2 text-xs font-semibold text-white hover:bg-[#0F3F22]"
                          >
                            {st.markReady}
                          </button>
                        )}
                        {order.status === 'READY' && canWaiterAct && (
                          <button
                            type="button"
                            onClick={() => handleTransition(order.id, 'SERVED')}
                            className="flex-1 rounded-md border border-[#14532D] bg-white px-3 py-2 text-xs font-semibold text-[#14532D] hover:bg-[#14532D]/5"
                          >
                            {st.markServed}
                          </button>
                        )}
                      </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          ))}
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-12">
          <section className="lg:col-span-7">
            <h2 className="text-sm font-bold text-[#18181B]">
              {st.readyForDelivery} ({readyOrders.length})
            </h2>
            {readyOrders.length === 0 ? (
              <div className="mt-3 rounded-xl border border-[#E6E3DC] bg-white p-8 text-center text-sm text-[#57534E]">
                {st.noOrdersWaitingBar}
              </div>
            ) : (
              <div className="mt-3 space-y-3">
                {readyOrders.map((order) => (
                  <div
                    key={order.id}
                    className="flex flex-col justify-between gap-4 rounded-xl border border-[#E6E3DC] bg-white p-4 sm:flex-row sm:items-center"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-[#18181B]">
                        <span className="font-mono tabular-nums">#{order.orderNumber}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#14532D]">{order.tableLabel}</span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            order.paymentMethod === 'ONLINE_CARD'
                              ? 'bg-[#7C3AED]/10 text-[#6D28D9]'
                              : order.paymentMethod === 'DEMO_CARD'
                                ? 'bg-[#B45309]/15 text-[#B45309]'
                                : order.paymentMethod === 'CARD_ON_DELIVERY'
                                  ? 'bg-[#1D4ED8]/10 text-[#1D4ED8]'
                                  : 'bg-[#14532D]/10 text-[#14532D]'
                          }`}
                        >
                          {order.paymentMethod === 'ONLINE_CARD'
                            ? st.payOnlineCard
                            : order.paymentMethod === 'DEMO_CARD'
                              ? st.payDemoCard
                              : order.paymentMethod === 'CARD_ON_DELIVERY'
                                ? st.payCard
                                : st.payCash}
                        </span>
                        {(order.paymentMethod === 'ONLINE_CARD' || order.paymentReference) &&
                          order.paymentStatus && (
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                order.paymentStatus === 'PAID'
                                  ? 'bg-[#15803D]/15 text-[#15803D]'
                                  : order.paymentStatus === 'FAILED'
                                    ? 'bg-[#DC2626]/15 text-[#B91C1C]'
                                    : 'bg-[#FEF3C7] text-[#92400E]'
                              }`}
                            >
                              {order.paymentStatus === 'PAID'
                                ? st.paymentStatusPaid
                                : order.paymentStatus === 'FAILED'
                                  ? st.paymentStatusFailed
                                  : st.paymentStatusPending}
                              {order.paymentReference
                                ? ` · ${st.gatewayRefLabel} ${order.paymentReference}`
                                : ''}
                            </span>
                          )}
                      </div>
                      <p className="mt-1 text-xs text-[#57534E]">
                        {order.items
                          .map(
                            (i) =>
                              `${i.quantity}× ${resolveLocalizedProductName(i.productId, i.productName, lang)}`
                          )
                          .join(', ')}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span dir="ltr" className="font-mono text-sm font-semibold tabular-nums">
                        {formatCents(
                          order.totalCents,
                          order.currencySnapshot || currency,
                          currencyDecimals
                        )}
                      </span>
                      {canWaiterAct && (
                        <button
                          type="button"
                          onClick={() => handleTransition(order.id, 'SERVED')}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#14532D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F3F22] whitespace-nowrap shrink-0"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {st.markServed}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="lg:col-span-5">
            <h2 className="text-sm font-bold text-[#18181B]">{st.cafeTables}</h2>
            <div className="mt-3 space-y-2.5">
              {tables.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between rounded-xl border border-[#E6E3DC] bg-white px-4 py-3"
                >
                  <div>
                    <p className="text-sm font-semibold text-[#18181B]">{t.label}</p>
                    <p className="text-xs text-[#57534E]">
                      {t.area ? `${t.area} · ` : ''}
                      {t.seats} {st.seatsUnit} · {t.activeSessionId ? st.activeSession : st.vacant}
                    </p>
                  </div>
                  {t.activeSessionId && canWaiterAct && (
                    <button
                      type="button"
                      onClick={() => handleReleaseSession(t.activeSessionId!)}
                      className="rounded-lg border border-[#D6D3CB] px-3 py-1.5 text-xs font-semibold text-[#18181B] hover:bg-[#EFECE6] whitespace-nowrap shrink-0"
                    >
                      {st.closeAndPaid}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </main>
  );
};
