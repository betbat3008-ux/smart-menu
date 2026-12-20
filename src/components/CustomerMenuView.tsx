import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { ArrowLeftRight, Check, ChevronDown, Coffee, Loader2, MapPin, QrCode } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type {
  CategoryDto,
  LoyaltyAccountDto,
  LoyaltyTransactionDto,
  OrderDto,
  ProductDto,
  PublicCafeDto,
  RestaurantDto,
  TableSessionInfo,
} from '../lib/types';
import {
  getTextDir,
  GUEST_I18N,
  resolveLocalizedProductName,
  type LangCode,
} from '../shared/i18n';
import { type SelectedModifiersState } from '../shared/modifiers';
import { extractQrToken } from '../shared/spaceRouting';
import { persistSessionForPaymentRedirect, type PendingPaymentReturn } from '../App';
import {
  CustomerMenuContent,
  makeCartItemKey,
  type CustomerCartEntry,
  type CustomerOrderSubmissionInput,
} from './CustomerMenuContent';

interface CustomerMenuViewProps {
  tableToken: string | null;
  session: TableSessionInfo | null;
  restaurant: RestaurantDto | null;
  publicCafes?: PublicCafeDto[];
  selectedCafeId?: string;
  selectedTableId?: string;
  onSelectCafeId?: (cafeId: string) => void;
  onSelectTableId?: (tableId: string) => void;
  onStartCafeSession?: (cafeId: string, tableId?: string) => Promise<void> | void;
  lang?: LangCode;
  onChangeLang?: (lang: LangCode) => void;
  initialQrLoading?: boolean;
  initialQrError?: string | null;
  pendingPaymentReturn?: PendingPaymentReturn | null;
  onPaymentReturnHandled?: () => void;
  onSessionRenewed: (newToken: string, newExpiresAt: string) => void;
  onSessionInvalidated: () => void;
  onRestaurantUpdated?: (restaurant: RestaurantDto) => void;
  onStartDemoSession: () => void;
  onExchangeQrToken?: (qrToken: string) => Promise<void>;
  onOpenTablePicker?: () => void;
  stickyBarOffset?: 'page' | 'pane';
}

export const CustomerMenuView: React.FC<CustomerMenuViewProps> = ({
  tableToken,
  session,
  restaurant,
  publicCafes = [],
  selectedCafeId = '',
  selectedTableId = '',
  onSelectCafeId,
  onSelectTableId,
  onStartCafeSession,
  lang = 'en',
  onChangeLang,
  initialQrLoading = false,
  initialQrError = null,
  pendingPaymentReturn = null,
  onPaymentReturnHandled,
  onSessionRenewed,
  onSessionInvalidated,
  onRestaurantUpdated,
  onStartDemoSession,
  onExchangeQrToken,
  onOpenTablePicker,
  stickyBarOffset = 'page',
}) => {
  const t = GUEST_I18N[lang] ?? GUEST_I18N.en;
  const [openingCafe, setOpeningCafe] = useState(false);
  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [products, setProducts] = useState<ProductDto[]>([]);
  const [orders, setOrders] = useState<OrderDto[]>([]);
  const [loadingMenu, setLoadingMenu] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [qrInput, setQrInput] = useState('');
  const [exchangingQr, setExchangingQr] = useState(false);

  // Cart keyed strictly by `${restaurantId}:${sessionId}` so switching tables/tenants isolates carts
  const cartKey = session ? `${session.restaurantId}:${session.id}` : 'none';
  const [cartsBySession, setCartsBySession] = useState<
    Record<string, Record<string, CustomerCartEntry>>
  >({});
  const [customerNotes, setCustomerNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);
  const [pendingIdempKey, setPendingIdempKey] = useState<string | null>(null);
  const [socketConnected, setSocketConnected] = useState(false);
  const [activeTab, setActiveTab] = useState<'menu' | 'tracker'>('menu');

  // Loyalty state scoped to active table session
  const [loyaltyAccount, setLoyaltyAccount] = useState<LoyaltyAccountDto | null>(null);
  const [loyaltyTransactions, setLoyaltyTransactions] = useState<LoyaltyTransactionDto[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [tableSwitcherOpen, setTableSwitcherOpen] = useState(false);
  const [switchingTableId, setSwitchingTableId] = useState<string | null>(null);
  const [switchTableError, setSwitchTableError] = useState<string | null>(null);
  const tableSwitcherRef = useRef<HTMLDivElement | null>(null);

  const cart = cartsBySession[cartKey] ?? {};

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 10_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setLoyaltyAccount(null);
    setLoyaltyTransactions([]);
    setTableSwitcherOpen(false);
    setSwitchTableError(null);
  }, [cartKey]);

  useEffect(() => {
    if (!tableSwitcherOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (
        tableSwitcherRef.current &&
        !tableSwitcherRef.current.contains(event.target as Node)
      ) {
        setTableSwitcherOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setTableSwitcherOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [tableSwitcherOpen]);

  const syncCartWithLatestProducts = useCallback(
    (latestProducts: ProductDto[]) => {
      const byId = new Map(latestProducts.map((p) => [p.id, p]));
      const removedNames: string[] = [];
      let updatedPrices = false;

      setCartsBySession((prev) => {
        const current = prev[cartKey];
        if (!current || Object.keys(current).length === 0) return prev;

        const nextCart: Record<string, CustomerCartEntry> = {};
        for (const [entryKey, entry] of Object.entries(current)) {
          const fresh = byId.get(entry.product.id);
          const isOrderable =
            Boolean(fresh) &&
            fresh!.isAvailable &&
            (fresh!.availabilityStatus ?? 'AVAILABLE') === 'AVAILABLE';
          if (!fresh || !isOrderable) {
            removedNames.push(entry.product.name);
            continue;
          }
          if (entry.isReward && (!fresh.rewardPointsCost || fresh.rewardPointsCost <= 0)) {
            removedNames.push(`${entry.product.name} (reward)`);
            continue;
          }
          if (!entry.isReward && fresh.priceCents !== entry.product.priceCents) {
            updatedPrices = true;
          }
          nextCart[entryKey] = { ...entry, product: fresh };
        }
        return { ...prev, [cartKey]: nextCart };
      });

      if (removedNames.length > 0) {
        const localizedRemoved = removedNames.map((n) =>
          resolveLocalizedProductName(undefined, n, lang)
        );
        setSubmitMessage(
          lang === 'fr'
            ? `Menu mis à jour : ${localizedRemoved.join(', ')} retiré(s) du panier car indisponible(s).`
            : lang === 'ar'
              ? `تم تحديث القائمة: تمت إزالة ${localizedRemoved.join('، ')} من سلتك لعدم توفره.`
              : `Updated menu: removed ${localizedRemoved.join(', ')} from your tray because it is no longer available.`
        );
      } else if (updatedPrices) {
        setSubmitMessage(
          lang === 'fr'
            ? 'Les prix du menu ont été mis à jour.'
            : lang === 'ar'
              ? 'تم تحديث أسعار القائمة.'
              : 'Menu prices were updated.'
        );
      }
    },
    [cartKey, lang]
  );

  const onSessionInvalidatedRef = useRef(onSessionInvalidated);
  onSessionInvalidatedRef.current = onSessionInvalidated;
  const onRestaurantUpdatedRef = useRef(onRestaurantUpdated);
  onRestaurantUpdatedRef.current = onRestaurantUpdated;

  const lastSyncedAtRef = useRef<number>(0);

  const loadMenuAndOrders = useCallback(
    async (silent = false) => {
      if (!tableToken) return;
      if (!silent) setLoadingMenu(true);
      setError(null);
      try {
        const [menuRes, ordersRes] = await Promise.all([
          api.getCustomerMenu(tableToken),
          api.getCustomerOrders(tableToken),
        ]);
        lastSyncedAtRef.current = Date.now();
        if (menuRes.restaurant && onRestaurantUpdatedRef.current) {
          onRestaurantUpdatedRef.current(menuRes.restaurant);
        }
        setCategories(menuRes.categories);
        setProducts(menuRes.products);
        setOrders(ordersRes.orders);
        syncCartWithLatestProducts(menuRes.products);
      } catch (err) {
        if (err instanceof ApiError && (err.status === 401 || err.status === 409)) {
          setError(err.message);
          if (err.code === 'INVALID_TABLE_TOKEN' || err.code === 'SESSION_EXPIRED') {
            onSessionInvalidatedRef.current();
          }
        } else {
          setError(err instanceof ApiError ? err.message : 'Failed to load table menu');
        }
      } finally {
        if (!silent) setLoadingMenu(false);
      }
    },
    [tableToken, syncCartWithLatestProducts]
  );

  const loadMenuAndOrdersRef = useRef(loadMenuAndOrders);
  loadMenuAndOrdersRef.current = loadMenuAndOrders;

  useEffect(() => {
    lastSyncedAtRef.current = 0;
    loadMenuAndOrders();
  }, [loadMenuAndOrders]);

  const handledPaymentReturnRef = useRef<string | null>(null);
  const onPaymentReturnHandledRef = useRef(onPaymentReturnHandled);
  onPaymentReturnHandledRef.current = onPaymentReturnHandled;

  // Verify hosted gateway payment result upon redirect return to /client
  useEffect(() => {
    if (!pendingPaymentReturn) return;
    if (!tableToken) {
      onPaymentReturnHandledRef.current?.();
      return;
    }
    const returnKey = `${pendingPaymentReturn.orderId}:${pendingPaymentReturn.paymentRef ?? ''}`;
    if (handledPaymentReturnRef.current === returnKey) return;
    handledPaymentReturnRef.current = returnKey;

    setActiveTab('tracker');
    setError(null);
    setSubmitMessage(t.paymentVerifying);

    api
      .verifyOrderPayment(
        tableToken,
        pendingPaymentReturn.orderId,
        pendingPaymentReturn.paymentRef
      )
      .then((res) => {
        setOrders((prev) => {
          const exists = prev.some((o) => o.id === res.order.id);
          return exists ? prev.map((o) => (o.id === res.order.id ? res.order : o)) : [res.order, ...prev];
        });
        if (res.paymentStatus === 'PAID') {
          setSubmitMessage(`${t.orderNumberLabel(res.order.orderNumber)} · ${t.paymentPaidNotice}`);
          setError(null);
        } else if (res.paymentStatus === 'FAILED') {
          setSubmitMessage(null);
          setError(t.paymentFailedNotice);
        } else {
          setSubmitMessage(t.paymentPendingNotice);
        }
      })
      .catch((err) => {
        setSubmitMessage(null);
        setError(err instanceof ApiError ? err.message : 'Unable to verify card payment.');
      })
      .finally(() => {
        onPaymentReturnHandledRef.current?.();
      });
  }, [pendingPaymentReturn, tableToken, t]);

  // Real-time Socket.IO connection scoped strictly to this table session
  useEffect(() => {
    if (!tableToken) {
      setSocketConnected(false);
      return;
    }

    const socket: Socket = io({
      auth: { token: tableToken },
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 1000,
    });

    socket.on('connect', () => {
      setSocketConnected(true);
      if (Date.now() - lastSyncedAtRef.current > 3000) {
        loadMenuAndOrdersRef.current(true);
      }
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
      setOrders((prev) => prev.map((o) => (o.id === incoming.id ? incoming : o)));
    });

    socket.on('menu:updated', () => {
      loadMenuAndOrdersRef.current(true);
    });

    socket.on('settings:updated', () => {
      loadMenuAndOrdersRef.current(true);
    });

    socket.on('session:revoked', () => {
      setError('This table session has been closed or released by staff.');
      onSessionInvalidatedRef.current();
    });

    return () => {
      socket.disconnect();
    };
  }, [tableToken]);

  const cartEntries = Object.entries(cart);

  const reservedRewardPoints = useMemo(
    () =>
      cartEntries.reduce((sum, [, entry]) => {
        if (!entry.isReward) return sum;
        return sum + (entry.product.rewardPointsCost ?? 0) * entry.quantity;
      }, 0),
    [cartEntries]
  );

  const pointsAvailableAfterCart = loyaltyAccount
    ? Math.max(0, loyaltyAccount.pointsBalance - reservedRewardPoints)
    : 0;

  const updateCartQty = (
    product: ProductDto,
    delta: number,
    isReward = false,
    modifiers?: SelectedModifiersState
  ) => {
    if (isReward && delta > 0) {
      const cost = product.rewardPointsCost ?? 0;
      if (!loyaltyAccount || cost <= 0 || pointsAvailableAfterCart < cost * delta) {
        setError('Not enough available loyalty points for another reward item.');
        return;
      }
    }
    setError(null);
    setPendingIdempKey(null);
    const key = makeCartItemKey(product.id, isReward, modifiers);
    setCartsBySession((prev) => {
      const current = { ...(prev[cartKey] ?? {}) };
      const existing = current[key];
      const nextQty = (existing?.quantity ?? 0) + delta;
      if (nextQty <= 0) {
        delete current[key];
      } else {
        current[key] = {
          product,
          quantity: Math.min(50, nextQty),
          notes: existing?.notes ?? '',
          isReward,
          modifiers: modifiers ?? existing?.modifiers,
        };
      }
      return { ...prev, [cartKey]: current };
    });
  };

  const updateCartEntryQty = (entryKey: string, delta: number) => {
    const existingEntry = cart[entryKey];
    if (!existingEntry) return;
    if (existingEntry.isReward && delta > 0) {
      const cost = existingEntry.product.rewardPointsCost ?? 0;
      if (!loyaltyAccount || cost <= 0 || pointsAvailableAfterCart < cost * delta) {
        setError('Not enough available loyalty points for another reward item.');
        return;
      }
    }
    setError(null);
    setPendingIdempKey(null);
    setCartsBySession((prev) => {
      const current = { ...(prev[cartKey] ?? {}) };
      const existing = current[entryKey];
      if (!existing) return prev;
      const nextQty = existing.quantity + delta;
      if (nextQty <= 0) {
        delete current[entryKey];
      } else {
        current[entryKey] = {
          ...existing,
          quantity: Math.min(50, nextQty),
        };
      }
      return { ...prev, [cartKey]: current };
    });
  };

  const editCartEntryModifiers = (entryKey: string, nextModifiers: SelectedModifiersState) => {
    setError(null);
    setPendingIdempKey(null);
    setCartsBySession((prev) => {
      const current = { ...(prev[cartKey] ?? {}) };
      const existing = current[entryKey];
      if (!existing) return prev;
      const nextKey = makeCartItemKey(existing.product.id, existing.isReward, nextModifiers);
      delete current[entryKey];
      const target = current[nextKey];
      if (nextKey !== entryKey && target) {
        const mergedNotes =
          target.notes && existing.notes && target.notes !== existing.notes
            ? `${target.notes}; ${existing.notes}`
            : target.notes || existing.notes;
        current[nextKey] = {
          ...target,
          quantity: Math.min(50, target.quantity + existing.quantity),
          notes: mergedNotes,
        };
      } else {
        current[nextKey] = {
          ...existing,
          modifiers: nextModifiers,
        };
      }
      return { ...prev, [cartKey]: current };
    });
  };

  const updateItemNotes = (entryKey: string, notes: string) => {
    setPendingIdempKey(null);
    setCartsBySession((prev) => {
      const current = { ...(prev[cartKey] ?? {}) };
      const existing = current[entryKey];
      if (!existing) return prev;
      current[entryKey] = { ...existing, notes };
      return { ...prev, [cartKey]: current };
    });
  };

  const handleSignOutMember = () => {
    setLoyaltyAccount(null);
    setLoyaltyTransactions([]);
    setPendingIdempKey(null);
    setCartsBySession((prev) => {
      const current = prev[cartKey];
      if (!current) return prev;
      const next: Record<string, CustomerCartEntry> = {};
      for (const [entryKey, entry] of Object.entries(current)) {
        if (!entry.isReward) {
          next[entryKey] = entry;
        }
      }
      return { ...prev, [cartKey]: next };
    });
  };

  const handleSubmitOrder = async (info: CustomerOrderSubmissionInput) => {
    if (!tableToken || cartEntries.length === 0) return;
    setError(null);
    setSubmitMessage(null);
    setSubmitting(true);

    // Preserve same Idempotency-Key across double-submit / retry of same cart snapshot
    const key = pendingIdempKey || `ord_${crypto.randomUUID()}`;
    setPendingIdempKey(key);

    try {
      const res = await api.submitCustomerOrder(tableToken, key, {
        items: cartEntries.map(([, entry]) => ({
          productId: entry.product.id,
          quantity: entry.quantity,
          notes: entry.notes || undefined,
          isReward: entry.isReward || undefined,
          modifiers: entry.modifiers as Record<string, unknown> | undefined,
        })),
        customerNotes: customerNotes.trim() || undefined,
        orderingMode: info.orderingMode,
        customerName: info.customerName || undefined,
        customerPhone: info.customerPhone || undefined,
        pickupInfo: info.pickupInfo || undefined,
        paymentMethod: info.paymentMethod,
        loyaltyAccountId:
          restaurant?.ordering.loyaltyEnabled && loyaltyAccount ? loyaltyAccount.id : undefined,
      });

      setOrders((prev) => {
        if (prev.some((o) => o.id === res.order.id)) return prev;
        return [res.order, ...prev];
      });
      if (res.loyaltyAccount) {
        setLoyaltyAccount(res.loyaltyAccount);
        api
          .getCustomerLoyalty(tableToken, res.loyaltyAccount.id)
          .then((loyRes) => {
            setLoyaltyAccount(loyRes.account);
            setLoyaltyTransactions(loyRes.transactions);
          })
          .catch(() => undefined);
      }
      setCartsBySession((prev) => ({ ...prev, [cartKey]: {} }));
      setCustomerNotes('');
      setPendingIdempKey(null);

      if (res.paymentSession?.checkoutUrl && session && restaurant) {
        setSubmitMessage(t.redirectingToGateway);
        persistSessionForPaymentRedirect({
          sessionToken: tableToken,
          session,
          restaurant,
        });
        window.location.assign(res.paymentSession.checkoutUrl);
        return;
      }

      const loyaltyParts: string[] = [];
      if (res.order.loyaltyPointsEarned && res.order.loyaltyPointsEarned > 0) {
        loyaltyParts.push(`+${res.order.loyaltyPointsEarned} ${t.ptsUnit}`);
      }
      if (res.order.loyaltyPointsRedeemed && res.order.loyaltyPointsRedeemed > 0) {
        loyaltyParts.push(`-${res.order.loyaltyPointsRedeemed} ${t.ptsUnit}`);
      }
      const loyaltyNote = loyaltyParts.length > 0 ? ` (${loyaltyParts.join(', ')})` : '';

      setSubmitMessage(`${t.orderNumberLabel(res.order.orderNumber)} · ${t.stepOrderReceived}${loyaltyNote}.`);
      setActiveTab('tracker');
    } catch (err) {
      if (err instanceof ApiError && err.status === 0) {
        setSubmitMessage('Connection interrupted — verifying order status...');
        await loadMenuAndOrders();
      } else {
        setError(err instanceof ApiError ? err.message : 'Unable to place order');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetryCardPayment = async (orderId: string) => {
    if (!tableToken || !session || !restaurant) return;
    setError(null);
    setSubmitMessage(t.redirectingToGateway);
    try {
      const res = await api.initOrderPayment(tableToken, orderId);
      if (res.order) {
        setOrders((prev) => prev.map((o) => (o.id === res.order!.id ? res.order! : o)));
      }
      if (res.paymentSession?.checkoutUrl) {
        persistSessionForPaymentRedirect({
          sessionToken: tableToken,
          session,
          restaurant,
        });
        window.location.assign(res.paymentSession.checkoutUrl);
      }
    } catch (err) {
      setSubmitMessage(null);
      setError(err instanceof ApiError ? err.message : 'Unable to start card payment.');
    }
  };

  const handleSwitchToCash = async (orderId: string) => {
    if (!tableToken) return;
    setError(null);
    setSubmitMessage(null);
    try {
      const res = await api.switchOrderToCash(tableToken, orderId);
      setOrders((prev) => prev.map((o) => (o.id === res.order.id ? res.order : o)));
      setSubmitMessage(`${t.orderNumberLabel(res.order.orderNumber)} · ${t.payCash}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to switch payment method.');
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    if (!tableToken) return;
    setError(null);
    setSubmitMessage(null);
    try {
      const res = await api.cancelCustomerOrder(tableToken, orderId);
      setOrders((prev) => prev.map((o) => (o.id === res.order.id ? res.order : o)));
      setSubmitMessage(`Order #${res.order.orderNumber} was cancelled.`);
      if (loyaltyAccount && restaurant?.ordering.loyaltyEnabled) {
        api
          .getCustomerLoyalty(tableToken, loyaltyAccount.id)
          .then((loyRes) => {
            setLoyaltyAccount(loyRes.account);
            setLoyaltyTransactions(loyRes.transactions);
          })
          .catch(() => undefined);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to cancel this order.');
    }
  };

  const handleModifyOrder = async (
    orderId: string,
    payload: { customerNotes?: string; pickupInfo?: string }
  ) => {
    if (!tableToken) return;
    setError(null);
    setSubmitMessage(null);
    try {
      const res = await api.modifyCustomerOrder(tableToken, orderId, payload);
      setOrders((prev) => prev.map((o) => (o.id === res.order.id ? res.order : o)));
      setSubmitMessage(`Order #${res.order.orderNumber} updated.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update this order.');
    }
  };

  const handleRenewSession = async () => {
    if (!tableToken) return;
    try {
      const res = await api.renewTableSession(tableToken);
      onSessionRenewed(res.sessionToken, res.expiresAt);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to extend table session');
    }
  };

  const handleManualQrSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onExchangeQrToken || !qrInput.trim()) return;
    setError(null);
    setExchangingQr(true);
    try {
      const token = extractQrToken(qrInput);
      if (!token) {
        setError('Please enter a valid table QR link or token.');
        return;
      }
      await onExchangeQrToken(token);
      setQrInput('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Invalid or rotated QR token');
    } finally {
      setExchangingQr(false);
    }
  };

  if (!tableToken || !session || !restaurant) {
    const checkInError = error || initialQrError;
    const activeCafe =
      publicCafes.find((c) => c.id === selectedCafeId) ?? publicCafes[0] ?? null;
    const cafeTables = activeCafe?.tables ?? [];
    const activeTable =
      cafeTables.find((tb) => tb.id === selectedTableId) ?? cafeTables[0] ?? null;

    const handleLaunchPickedCafe = async () => {
      if (!activeCafe || !onStartCafeSession) {
        onStartDemoSession();
        return;
      }
      setError(null);
      setOpeningCafe(true);
      try {
        await onStartCafeSession(activeCafe.id, activeTable?.id);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Unable to open café menu');
      } finally {
        setOpeningCafe(false);
      }
    };

    return (
      <main dir={getTextDir(lang)} lang={lang} className="mx-auto max-w-2xl px-4 py-14">
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-8 text-center">
          <Coffee className="mx-auto h-8 w-8 text-[#14532D]" />
          <p className="mt-3 text-xs font-semibold uppercase tracking-widest text-[#14532D]">
            {t.guestSpaceLabel}
          </p>
          <h1 className="mt-2 text-2xl font-bold text-[#18181B]">{t.checkInHeading}</h1>
          {initialQrLoading ? (
            <div className="mt-4 space-y-2">
              <p className="text-sm font-medium text-[#14532D]">{t.validatingQr}</p>
              <div className="mx-auto h-2 w-48 animate-pulse rounded-full bg-[#EFECE6]" />
            </div>
          ) : (
            <p className="mt-2 text-sm text-[#57534E]">{t.checkInSubtitle}</p>
          )}
          {checkInError && (
            <div
              role="alert"
              className="mt-4 rounded-lg border border-[#DC2626]/25 bg-[#DC2626]/5 px-4 py-3 text-sm font-medium text-[#B91C1C]"
            >
              {checkInError}
            </div>
          )}

          {publicCafes.length > 0 ? (
            <div className="mt-6 rounded-xl border border-[#E6E3DC] bg-[#F8F7F4] p-4 text-start">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="client-cafe-picker"
                    className="block text-xs font-semibold text-[#18181B]"
                  >
                    {t.selectedCafeLabel}
                  </label>
                  <select
                    id="client-cafe-picker"
                    data-testid="client-cafe-picker"
                    value={activeCafe?.id || ''}
                    onChange={(e) => onSelectCafeId?.(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-[#D6D3CB] bg-white px-3 py-2 text-xs font-semibold text-[#18181B] focus:border-[#14532D] focus:outline-none"
                  >
                    {publicCafes.map((cafe) => (
                      <option key={cafe.id} value={cafe.id}>
                        {cafe.name} ({cafe.currency})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="client-table-picker"
                    className="block text-xs font-semibold text-[#18181B]"
                  >
                    {t.selectedTableLabel}
                  </label>
                  <select
                    id="client-table-picker"
                    data-testid="client-table-picker"
                    value={activeTable?.id || ''}
                    disabled={cafeTables.length === 0}
                    onChange={(e) => onSelectTableId?.(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-[#D6D3CB] bg-white px-3 py-2 text-xs font-semibold text-[#18181B] focus:border-[#14532D] focus:outline-none disabled:opacity-60"
                  >
                    {cafeTables.length === 0 ? (
                      <option value="">{t.noTablesAvailable}</option>
                    ) : (
                      cafeTables.map((tb) => (
                        <option key={tb.id} value={tb.id}>
                          {tb.label} · {tb.area}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>

              <button
                type="button"
                data-testid="client-open-selected-cafe-btn"
                disabled={initialQrLoading || openingCafe || !activeCafe || cafeTables.length === 0}
                onClick={handleLaunchPickedCafe}
                className="mt-4 w-full rounded-lg bg-[#14532D] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0F3F22] disabled:opacity-60"
              >
                {activeCafe ? t.openSelectedCafeMenu(activeCafe.name) : t.openDemoMenu}
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={initialQrLoading}
              onClick={onStartDemoSession}
              className="mt-6 rounded-lg bg-[#14532D] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0F3F22] disabled:opacity-60"
            >
              {t.openDemoMenu}
            </button>
          )}

          {onExchangeQrToken && (
            <form
              onSubmit={handleManualQrSubmit}
              className="mt-8 border-t border-[#E6E3DC] pt-6 text-start"
            >
              <label htmlFor="client-qr-input" className="block text-xs font-semibold text-[#18181B]">
                {t.pasteQrLabel}
              </label>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                <input
                  id="client-qr-input"
                  type="text"
                  dir="ltr"
                  value={qrInput}
                  onChange={(e) => setQrInput(e.target.value)}
                  placeholder={t.pasteQrPlaceholder}
                  className="flex-1 rounded-lg border border-[#D6D3CB] bg-[#F8F7F4] px-3.5 py-2 font-mono text-xs text-[#18181B] focus:border-[#14532D] focus:bg-white focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={exchangingQr || !qrInput.trim()}
                  className="rounded-lg bg-[#18181B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#27272A] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {exchangingQr ? t.validatingBtn : t.startSession}
                </button>
              </div>
            </form>
          )}
        </div>
      </main>
    );
  }

  const activeCafeForSwitch =
    publicCafes.find((c) => c.id === session.restaurantId) ?? null;
  const currentCafeTables = activeCafeForSwitch?.tables ?? [];
  const activeTableMeta =
    currentCafeTables.find((tb) => tb.id === session.tableId) ?? null;
  const canQuickSwitch = Boolean(onStartCafeSession && currentCafeTables.length > 1);
  const hasCartItems = Object.keys(cart).length > 0;

  const switcherCopy =
    lang === 'fr'
      ? {
          activeTable: 'Table active',
          switchTable: 'Changer de table',
          switching: 'Changement…',
          chooseTable: 'Choisir une table',
          traySeparateNote: 'Chaque table garde son propre panier.',
          changeCafeOrQr: 'Changer de café / Scanner QR',
          switchFailed: 'Impossible de changer de table.',
        }
      : lang === 'ar'
        ? {
            activeTable: 'الطاولة الحالية',
            switchTable: 'تغيير الطاولة',
            switching: 'جارٍ التبديل…',
            chooseTable: 'اختر طاولة',
            traySeparateNote: 'تحتفظ كل طاولة بسلة طلبات مستقلة.',
            changeCafeOrQr: 'تغيير المقهى / مسح رمز QR',
            switchFailed: 'تعذر تغيير الطاولة.',
          }
        : {
            activeTable: 'Active table',
            switchTable: 'Switch table',
            switching: 'Switching…',
            chooseTable: 'Choose a table',
            traySeparateNote: 'Each table keeps its own separate tray.',
            changeCafeOrQr: 'Change café / Scan QR',
            switchFailed: 'Unable to switch table.',
          };

  const handleQuickSwitchTable = async (nextTableId: string) => {
    if (!onStartCafeSession) return;
    if (nextTableId === session.tableId) {
      setTableSwitcherOpen(false);
      return;
    }
    setSwitchTableError(null);
    setSwitchingTableId(nextTableId);
    try {
      await onStartCafeSession(session.restaurantId, nextTableId);
      setTableSwitcherOpen(false);
    } catch (err) {
      setSwitchTableError(err instanceof ApiError ? err.message : switcherCopy.switchFailed);
    } finally {
      setSwitchingTableId(null);
    }
  };

  return (
    <div className="min-w-0">
      <div
        dir={getTextDir(lang)}
        lang={lang}
        data-testid="active-table-bar"
        className={`sticky z-20 border-b border-[#D6D3CB] bg-white/95 backdrop-blur-sm ${
          stickyBarOffset === 'pane' ? 'top-0' : 'top-[65px]'
        }`}
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 sm:px-6">
          <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-2.5">
            <span
              data-testid="active-table-badge"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#14532D] px-3 py-1.5 text-sm font-bold tracking-tight text-white shadow-xs"
            >
              <MapPin className="h-4 w-4 shrink-0 text-[#BBF7D0]" aria-hidden="true" />
              <span>{session.tableLabel}</span>
            </span>

            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#57534E]">
              <span className="font-semibold uppercase tracking-wide text-[10px] text-[#14532D]">
                {switcherCopy.activeTable}
              </span>
              {activeTableMeta?.area && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-[#18181B]">{activeTableMeta.area}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>{t.seatsLabel(session.seats)}</span>
              {restaurant.name && (
                <>
                  <span aria-hidden="true" className="hidden sm:inline">
                    ·
                  </span>
                  <span className="hidden truncate font-medium text-[#18181B] sm:inline">
                    {restaurant.name}
                  </span>
                </>
              )}
            </div>
          </div>

          {(canQuickSwitch || onOpenTablePicker) && (
            <div ref={tableSwitcherRef} className="relative shrink-0">
              {canQuickSwitch ? (
                <button
                  type="button"
                  data-testid="quick-table-switcher-btn"
                  aria-haspopup="listbox"
                  aria-expanded={tableSwitcherOpen}
                  disabled={switchingTableId !== null}
                  onClick={() => {
                    setSwitchTableError(null);
                    setTableSwitcherOpen((prev) => !prev);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6D3CB] bg-[#F8F7F4] px-3 py-1.5 text-xs font-semibold text-[#18181B] transition-colors hover:border-[#14532D]/40 hover:bg-[#EFECE6] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14532D]"
                >
                  {switchingTableId !== null ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#14532D]" aria-hidden="true" />
                  ) : (
                    <ArrowLeftRight className="h-3.5 w-3.5 text-[#14532D]" aria-hidden="true" />
                  )}
                  <span className="whitespace-nowrap">
                    {switchingTableId !== null ? switcherCopy.switching : switcherCopy.switchTable}
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-[#57534E] transition-transform ${
                      tableSwitcherOpen ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>
              ) : (
                onOpenTablePicker && (
                  <button
                    type="button"
                    data-testid="quick-table-picker-btn"
                    onClick={onOpenTablePicker}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6D3CB] bg-[#F8F7F4] px-3 py-1.5 text-xs font-semibold text-[#18181B] transition-colors hover:bg-[#EFECE6]"
                  >
                    <QrCode className="h-3.5 w-3.5 text-[#14532D]" aria-hidden="true" />
                    <span className="whitespace-nowrap">{switcherCopy.switchTable}</span>
                  </button>
                )
              )}

              {canQuickSwitch && tableSwitcherOpen && (
                <div
                  role="listbox"
                  aria-label={switcherCopy.chooseTable}
                  data-testid="quick-table-switcher-menu"
                  className="absolute end-0 top-full z-40 mt-1.5 w-64 overflow-hidden rounded-xl border border-[#D6D3CB] bg-white shadow-lg"
                >
                  <div className="border-b border-[#EFECE6] bg-[#F8F7F4] px-3 py-2">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-[#57534E]">
                      {switcherCopy.chooseTable}
                    </p>
                    {hasCartItems && (
                      <p className="mt-0.5 text-[11px] text-[#57534E]">
                        {switcherCopy.traySeparateNote}
                      </p>
                    )}
                  </div>

                  {switchTableError && (
                    <div
                      role="alert"
                      className="border-b border-[#DC2626]/20 bg-[#DC2626]/5 px-3 py-2 text-[11px] font-medium text-[#B91C1C]"
                    >
                      {switchTableError}
                    </div>
                  )}

                  <ul className="max-h-64 divide-y divide-[#F0EDE6] overflow-y-auto py-1">
                    {currentCafeTables.map((tb) => {
                      const isCurrent = tb.id === session.tableId;
                      const isLoadingThis = switchingTableId === tb.id;
                      return (
                        <li key={tb.id}>
                          <button
                            type="button"
                            role="option"
                            aria-selected={isCurrent}
                            data-testid={`quick-table-option-${tb.id}`}
                            disabled={switchingTableId !== null}
                            onClick={() => void handleQuickSwitchTable(tb.id)}
                            className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-start text-xs transition-colors disabled:opacity-60 ${
                              isCurrent
                                ? 'bg-[#14532D]/8 font-bold text-[#14532D]'
                                : 'text-[#18181B] hover:bg-[#F8F7F4]'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="truncate font-semibold">{tb.label}</div>
                              <div className="truncate text-[11px] font-normal text-[#57534E]">
                                {tb.area} · {t.seatsLabel(tb.seats)}
                              </div>
                            </div>
                            {isLoadingThis ? (
                              <Loader2
                                className="h-3.5 w-3.5 shrink-0 animate-spin text-[#14532D]"
                                aria-hidden="true"
                              />
                            ) : isCurrent ? (
                              <Check
                                className="h-4 w-4 shrink-0 text-[#14532D]"
                                aria-hidden="true"
                              />
                            ) : null}
                          </button>
                        </li>
                      );
                    })}
                  </ul>

                  {onOpenTablePicker && (
                    <div className="border-t border-[#EFECE6] bg-[#F8F7F4] p-1.5">
                      <button
                        type="button"
                        data-testid="quick-table-open-picker-btn"
                        onClick={() => {
                          setTableSwitcherOpen(false);
                          onOpenTablePicker();
                        }}
                        className="flex w-full items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-[#18181B] hover:bg-[#EFECE6]"
                      >
                        <QrCode className="h-3.5 w-3.5 text-[#14532D]" aria-hidden="true" />
                        <span>{switcherCopy.changeCafeOrQr}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <CustomerMenuContent
        restaurant={restaurant}
        session={session}
        tableToken={tableToken}
        categories={categories}
        products={products}
        orders={orders}
        loadingMenu={loadingMenu}
        socketConnected={socketConnected}
        nowMs={nowMs}
        error={error}
        submitMessage={submitMessage}
        cart={cart}
        customerNotes={customerNotes}
        submitting={submitting}
        activeTab={activeTab}
        loyaltyAccount={loyaltyAccount}
        loyaltyTransactions={loyaltyTransactions}
        reservedRewardPoints={reservedRewardPoints}
        pointsAvailableAfterCart={pointsAvailableAfterCart}
        previewMode={false}
        lang={lang}
        onChangeLang={onChangeLang}
        onTabChange={setActiveTab}
        onRenewSession={handleRenewSession}
        onRefreshOrders={() => loadMenuAndOrders()}
        onUpdateCartQty={updateCartQty}
        onUpdateCartEntryQty={updateCartEntryQty}
        onEditCartEntryModifiers={editCartEntryModifiers}
        onUpdateItemNotes={updateItemNotes}
        onChangeCustomerNotes={setCustomerNotes}
        onSubmitOrder={handleSubmitOrder}
        onRetryCardPayment={handleRetryCardPayment}
        onSwitchToCash={handleSwitchToCash}
        onCancelOrder={handleCancelOrder}
        onModifyOrder={handleModifyOrder}
        onAccountLoaded={(acc, txs) => {
          setLoyaltyAccount(acc);
          setLoyaltyTransactions(txs);
          setError(null);
        }}
        onSignOutMember={handleSignOutMember}
      />
    </div>
  );
};
