import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { KeyRound, Check, Copy, Download, ExternalLink, Pencil, Plus, Printer, QrCode, RefreshCw, Shield, X } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { downloadDashboardMetricsPdf } from '../lib/exportMetricsPdf';
import type {
  AccessibleCafeDto,
  AdminLoyaltyResponseDto,
  AuditLogDto,
  CategoryDto,
  FullRestaurantSettingsDto,
  HandoverCredentials,
  OrderDto,
  ProductAvailabilityStatus,
  ProductDto,
  QrProvisionDto,
  RestaurantDto,
  StaffUser,
  StatsDto,
  TableDto,
  TableSessionInfo,
} from '../lib/types';
import {
  computeDailyDashboardMetrics,
  resolveDateRangeSelection,
  type DateRangeSelection,
} from '../shared/dashboardMetrics';
import { formatCents } from '../shared/orderRules';
import {
  getTextDir,
  ONBOARDING_I18N,
  resolveLocalizedProductName,
  STAFF_AUTH_I18N,
  STAFF_SHARED_I18N,
  type LangCode,
} from '../shared/i18n';
import type { StaffSubView } from '../shared/spaceRouting';
import { AdminCafesPanel } from './AdminCafesPanel';
import { AdminDateRangePicker } from './AdminDateRangePicker';
import { AdminLoyaltyPanel } from './AdminLoyaltyPanel';
import { AdminMenuManagement } from './AdminMenuManagement';
import { AdminRealtimeMetricsWidget } from './AdminRealtimeMetricsWidget';
import { AdminSettingsView } from './AdminSettingsView';
import { AdminStaffPanel } from './AdminStaffPanel';
import { AdminThirtyDayDashboard } from './AdminThirtyDayDashboard';
import { RoleBlockedNotice } from './RoleBlockedNotice';

interface AdminConsoleViewProps {
  lang?: LangCode;
  staffToken: string | null;
  staffUser: StaffUser | null;
  accessibleCafes?: AccessibleCafeDto[];
  switchingCafe?: boolean;
  onSwitchStaffCafe?: (restaurantId: string) => Promise<void> | void;
  onOpenCreateCafe?: () => void;
  cafesRefreshKey?: number;
  onCafesChanged?: () => Promise<void> | void;
  initialTab?: AdminTab | null;
  onInitialTabConsumed?: () => void;
  onOpenSignIn: () => void;
  onOpenChangePassword?: () => void;
  onNavigateStaffView?: (target: StaffSubView) => void;
  onSessionRevoked?: () => void;
  onOpenTableSession: (payload: {
    sessionToken: string;
    session: TableSessionInfo;
    restaurant: RestaurantDto;
  }) => void;
  onStaffUserUpdated?: (patch: Partial<StaffUser>) => void;
  handoverCredentials?: HandoverCredentials | null;
  onShowHandoverCredentials?: (creds: HandoverCredentials) => void;
  onDismissHandoverCredentials?: () => void;
}

type AdminTab =
  | 'overview'
  | 'menu'
  | 'tables'
  | 'loyalty'
  | 'orders'
  | 'settings'
  | 'staff'
  | 'cafes'
  | 'audit';

export const AdminConsoleView: React.FC<AdminConsoleViewProps> = ({
  lang = 'en',
  staffToken,
  staffUser,
  accessibleCafes = [],
  switchingCafe = false,
  onSwitchStaffCafe,
  onOpenCreateCafe,
  cafesRefreshKey = 0,
  onCafesChanged,
  initialTab = null,
  onInitialTabConsumed,
  onOpenSignIn,
  onOpenChangePassword,
  onNavigateStaffView,
  onSessionRevoked,
  onOpenTableSession,
  onStaffUserUpdated,
  handoverCredentials = null,
  onShowHandoverCredentials,
  onDismissHandoverCredentials,
}) => {
  const st = STAFF_SHARED_I18N[lang];
  const ot = ONBOARDING_I18N[lang] ?? ONBOARDING_I18N.en;
  const at = STAFF_AUTH_I18N[lang] ?? STAFF_AUTH_I18N.en;
  const textDir = getTextDir(lang);
  const [tab, setTab] = useState<AdminTab>(initialTab ?? 'overview');
  const [stats, setStats] = useState<StatsDto | null>(null);
  const [thirtyDayStats, setThirtyDayStats] = useState<StatsDto | null>(null);
  const [thirtyDayLoading, setThirtyDayLoading] = useState(false);
  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [products, setProducts] = useState<ProductDto[]>([]);
  const [tables, setTables] = useState<TableDto[]>([]);
  const [orders, setOrders] = useState<OrderDto[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogDto[]>([]);
  const [auditCursor, setAuditCursor] = useState<string | null>(null);
  const [loyaltyData, setLoyaltyData] = useState<AdminLoyaltyResponseDto | null>(null);
  const [qrProvision, setQrProvision] = useState<QrProvisionDto | null>(null);
  const [bulkQrItems, setBulkQrItems] = useState<QrProvisionDto[] | null>(null);
  const [loadingBulkQr, setLoadingBulkQr] = useState(false);
  const [copiedQrLink, setCopiedQrLink] = useState(false);
  const [copiedSheetField, setCopiedSheetField] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Forms & Menu Management State
  const [newTableLabel, setNewTableLabel] = useState('');
  const [newTableSeats, setNewTableSeats] = useState(4);
  const [newTableArea, setNewTableArea] = useState('Main Room');
  const [editingTableId, setEditingTableId] = useState<string | null>(null);
  const [editTableLabel, setEditTableLabel] = useState('');
  const [editTableSeats, setEditTableSeats] = useState(4);
  const [editTableArea, setEditTableArea] = useState('');
  const [hideOutOfStockFromGuests, setHideOutOfStockFromGuests] = useState(false);
  const [savingProductId, setSavingProductId] = useState<string | null>(null);
  const [savingMenuSettings, setSavingMenuSettings] = useState(false);

  const [totpSecret, setTotpSecret] = useState<string | null>(null);
  const [totpVerifyCode, setTotpVerifyCode] = useState('');
  const [socketConnected, setSocketConnected] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const [dateRange, setDateRange] = useState<DateRangeSelection>(() =>
    resolveDateRangeSelection('today')
  );
  const [statsLoading, setStatsLoading] = useState(false);
  const statsRequestSeqRef = useRef(0);
  const thirtyDayRequestSeqRef = useRef(0);
  const dateRangeRef = useRef(dateRange);
  dateRangeRef.current = dateRange;

  const isManager =
    staffUser !== null && ['ADMIN', 'MANAGER', 'SUPER_ADMIN'].includes(staffUser.role);

  const fetchThirtyDayStats = useCallback(async () => {
    if (!staffToken || !isManager) return;
    const reqId = ++thirtyDayRequestSeqRef.current;
    setThirtyDayLoading(true);
    try {
      const res = await api.getStats(staffToken, resolveDateRangeSelection('last30'));
      if (reqId === thirtyDayRequestSeqRef.current) {
        setThirtyDayStats(res.stats);
      }
    } catch {
      // Non-fatal; primary overview remains interactive
    } finally {
      if (reqId === thirtyDayRequestSeqRef.current) {
        setThirtyDayLoading(false);
      }
    }
  }, [staffToken, isManager]);

  const fetchStatsForRange = useCallback(
    async (range: DateRangeSelection, showSpinner = false) => {
      if (!staffToken || !isManager) return;
      const reqId = ++statsRequestSeqRef.current;
      if (showSpinner) setStatsLoading(true);
      try {
        const statsRes = await api.getStats(staffToken, range);
        if (reqId === statsRequestSeqRef.current) {
          setStats(statsRes.stats);
          if (range.preset === 'last30') {
            thirtyDayRequestSeqRef.current += 1;
            setThirtyDayStats(statsRes.stats);
          }
        }
      } catch (err) {
        if (showSpinner && reqId === statsRequestSeqRef.current) {
          setError(err instanceof ApiError ? err.message : 'Failed to load range metrics');
        }
      } finally {
        if (showSpinner && reqId === statsRequestSeqRef.current) {
          setStatsLoading(false);
        }
      }
    },
    [staffToken, isManager]
  );

  const refreshLoyaltyOnly = useCallback(async () => {
    if (!staffToken || !isManager) return;
    try {
      const res = await api.getAdminLoyalty(staffToken);
      setLoyaltyData(res);
    } catch {
      // Non-fatal background refresh error
    }
  }, [staffToken, isManager]);

  const lastLoadedAtRef = useRef<number>(0);

  const loadAll = useCallback(async () => {
    if (!staffToken || !isManager) return;
    const activeRange = dateRangeRef.current;
    const reqId = ++statsRequestSeqRef.current;
    const thirtyReqId = ++thirtyDayRequestSeqRef.current;
    setLoading(true);
    if (activeRange.preset !== 'last30') {
      setThirtyDayLoading(true);
    }
    setError(null);
    try {
      const last30Promise =
        activeRange.preset === 'last30'
          ? Promise.resolve(null)
          : api.getStats(staffToken, resolveDateRangeSelection('last30'));

      const [statsRes, last30Res, catRes, prodRes, tblRes, ordRes, audRes, loyRes] =
        await Promise.all([
          api.getStats(staffToken, activeRange),
          last30Promise,
          api.getCategories(staffToken),
          api.getProducts(staffToken),
          api.getTables(staffToken),
          api.getOrders(staffToken),
          api.getAuditLogs(staffToken),
          api.getAdminLoyalty(staffToken),
        ]);
      lastLoadedAtRef.current = Date.now();
      if (reqId === statsRequestSeqRef.current) {
        setStats(statsRes.stats);
      }
      if (thirtyReqId === thirtyDayRequestSeqRef.current) {
        setThirtyDayStats(last30Res ? last30Res.stats : statsRes.stats);
      }
      setCategories(catRes.categories);
      setProducts(prodRes.products);
      setHideOutOfStockFromGuests(prodRes.menuSettings?.hideOutOfStock ?? false);
      setTables(tblRes.tables);
      setOrders(ordRes.orders);
      setAuditLogs(audRes.logs);
      setAuditCursor(audRes.nextCursor);
      setLoyaltyData(loyRes);
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.status === 401 &&
        (err.code === 'TOKEN_REVOKED' || err.code === 'ACCOUNT_DISABLED')
      ) {
        onSessionRevoked?.();
        return;
      }
      setError(err instanceof ApiError ? err.message : 'Failed to load admin workspace');
    } finally {
      setLoading(false);
      setThirtyDayLoading(false);
    }
  }, [staffToken, isManager, onSessionRevoked]);

  const refreshMenuOnly = useCallback(async () => {
    if (!staffToken || !isManager) return;
    try {
      const [catRes, prodRes] = await Promise.all([
        api.getCategories(staffToken),
        api.getProducts(staffToken),
      ]);
      setCategories(catRes.categories);
      setProducts(prodRes.products);
      if (prodRes.menuSettings) {
        setHideOutOfStockFromGuests(prodRes.menuSettings.hideOutOfStock);
      }
    } catch {
      // Non-fatal background refresh error
    }
  }, [staffToken, isManager]);

  useEffect(() => {
    lastLoadedAtRef.current = 0;
    setQrProvision(null);
    setBulkQrItems(null);
    setEditingTableId(null);
    setNotice(null);
    loadAll();
  }, [loadAll, staffUser?.restaurantId]);

  useEffect(() => {
    if (!initialTab) return;
    setTab(initialTab);
    onInitialTabConsumed?.();
  }, [initialTab, onInitialTabConsumed]);

  const loadAllRef = useRef(loadAll);
  loadAllRef.current = loadAll;
  const fetchStatsRef = useRef(fetchStatsForRange);
  fetchStatsRef.current = fetchStatsForRange;
  const fetchThirtyDayRef = useRef(fetchThirtyDayStats);
  fetchThirtyDayRef.current = fetchThirtyDayStats;
  const refreshMenuRef = useRef(refreshMenuOnly);
  refreshMenuRef.current = refreshMenuOnly;
  const refreshLoyaltyRef = useRef(refreshLoyaltyOnly);
  refreshLoyaltyRef.current = refreshLoyaltyOnly;

  // Tenant-isolated real-time Socket.IO stream for live metrics, orders & menu updates
  useEffect(() => {
    if (!staffToken || !isManager) {
      setSocketConnected(false);
      return;
    }

    let statsRefreshTimer: number | null = null;
    const scheduleStatsRefresh = () => {
      if (statsRefreshTimer !== null) {
        window.clearTimeout(statsRefreshTimer);
      }
      statsRefreshTimer = window.setTimeout(() => {
        statsRefreshTimer = null;
        fetchStatsRef.current(dateRangeRef.current);
        if (dateRangeRef.current.preset !== 'last30') {
          fetchThirtyDayRef.current();
        }
      }, 150);
    };

    const socket: Socket = io({
      auth: { token: staffToken },
      reconnection: true,
      reconnectionAttempts: 20,
      reconnectionDelay: 1000,
    });

    socket.on('connect', () => {
      setSocketConnected(true);
      if (Date.now() - lastLoadedAtRef.current > 3000) {
        loadAllRef.current();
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
      scheduleStatsRefresh();
      if (incoming.loyaltyAccountId) {
        refreshLoyaltyRef.current();
      }
    });

    socket.on('order:updated', (incoming: OrderDto) => {
      setOrders((prev) => {
        const exists = prev.some((o) => o.id === incoming.id);
        if (!exists) return [incoming, ...prev];
        return prev.map((o) => (o.id === incoming.id ? incoming : o));
      });
      scheduleStatsRefresh();
    });

    socket.on('menu:updated', () => {
      refreshMenuRef.current();
    });

    socket.on('settings:updated', () => {
      refreshMenuRef.current();
      scheduleStatsRefresh();
    });

    socket.on('session:revoked', () => {
      onSessionRevoked?.();
    });

    return () => {
      if (statsRefreshTimer !== null) {
        window.clearTimeout(statsRefreshTimer);
      }
      socket.disconnect();
    };
  }, [staffToken, isManager, onSessionRevoked]);

  const handleDateRangeChange = (nextRange: DateRangeSelection) => {
    setDateRange(nextRange);
    setError(null);
    fetchStatsForRange(nextRange, true);
  };

  const liveDailyMetrics = useMemo(() => {
    // Authoritative server-side aggregation for any range when available & matching selected bounds
    const serverMetrics = stats?.dailyMetrics;
    if (
      dateRange.preset === 'today' &&
      orders.length > 0 &&
      orders.length < 100
    ) {
      return computeDailyDashboardMetrics(orders, {
        dayStartMs: Date.parse(dateRange.dayStartIso),
        dayEndMs: Date.parse(dateRange.dayEndIso),
        nowMs: Date.now(),
        tzOffsetMinutes: dateRange.tzOffsetMinutes,
        rangeLabel: dateRange.label,
      });
    }
    if (
      serverMetrics &&
      serverMetrics.dayStartIso === dateRange.dayStartIso &&
      serverMetrics.dayEndIso === dateRange.dayEndIso
    ) {
      return serverMetrics;
    }
    return computeDailyDashboardMetrics(orders, {
      dayStartMs: Date.parse(dateRange.dayStartIso),
      dayEndMs: Date.parse(dateRange.dayEndIso),
      nowMs: Date.now(),
      tzOffsetMinutes: dateRange.tzOffsetMinutes,
      rangeLabel: dateRange.label,
    });
  }, [orders, stats, dateRange]);

  const productsById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const currency = staffUser?.currency || stats?.currency || 'TND';
  const currencyDecimals = stats?.currencyDecimals ?? staffUser?.currencyDecimals;

  if (!staffToken || !staffUser) {
    return (
      <main dir={textDir} lang={lang} className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-8">
          <h1 className="text-2xl font-bold text-[#18181B]">{st.adminConsoleTitle}</h1>
          <p className="mt-2 text-sm text-[#57534E]">
            {lang === 'fr'
              ? 'Connectez-vous avec un compte Admin ou Manager pour gérer les boissons, pâtisseries, tables, QR et analyses.'
              : lang === 'ar'
                ? 'سجّل الدخول بحساب مدير أو مشرف لإدارة المشروبات والمعجنات والطاولات ورموز QR والتحليلات.'
                : 'Sign in with an Admin or Manager account to manage drinks, pastries, tables, QR tokens, and sales analytics.'}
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

  if (!isManager) {
    return (
      <RoleBlockedNotice
        lang={lang}
        staffUser={staffUser}
        blockedScreen="admin"
        onGoToAllowedScreen={(target) => onNavigateStaffView?.(target)}
      />
    );
  }

  const handleCreateCategory = async (name: string) => {
    setError(null);
    setNotice(null);
    try {
      await api.createCategory(staffToken, {
        name,
        sortOrder: categories.length + 1,
      });
      setNotice(`Category "${name}" created.`);
      await refreshMenuOnly();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create category');
    }
  };

  const handleUpdateCategory = async (
    id: string,
    data: Partial<{
      name: string;
      description: string;
      imageUrl: string | null;
      isActive: boolean;
    }>
  ) => {
    setError(null);
    setNotice(null);
    try {
      const res = await api.updateCategory(staffToken, id, data);
      setCategories((prev) => prev.map((c) => (c.id === id ? res.category : c)));
      setNotice(`Updated category "${res.category.name}".`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update category');
    }
  };

  const handleReorderCategories = async (orderedIds: string[]) => {
    setError(null);
    setNotice(null);
    try {
      const res = await api.reorderCategories(staffToken, orderedIds);
      setCategories(res.categories);
      setNotice('Category order updated.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to reorder categories');
    }
  };

  const handleCreateProduct = async (payload: {
    categoryId: string;
    name: string;
    description: string;
    priceCents: number;
    imageUrl?: string | null;
    prepMinutes: number;
    dietaryTags: string;
    rewardPointsCost?: number | null;
  }) => {
    setError(null);
    setNotice(null);
    try {
      await api.createProduct(staffToken, {
        ...payload,
        isAvailable: true,
      });
      setNotice(`Added "${payload.name}" to the live coffee shop menu.`);
      await Promise.all([refreshMenuOnly(), refreshLoyaltyOnly()]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create menu item');
    }
  };

  const handleUploadProductImage = async (file: File): Promise<string> => {
    const res = await api.uploadProductImage(staffToken, file);
    return res.imageUrl;
  };

  const handleUpdateProductImage = async (product: ProductDto, imageUrl: string | null) => {
    setError(null);
    setNotice(null);
    setSavingProductId(product.id);
    try {
      const res = await api.updateProduct(staffToken, product.id, { imageUrl });
      setProducts((prev) =>
        prev.map((item) => (item.id === product.id ? res.product : item))
      );
      setNotice(
        imageUrl
          ? `Updated picture for ${product.name} in real time.`
          : `Removed picture for ${product.name}.`
      );
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'Failed to update product picture';
      setError(message);
      throw new Error(message);
    } finally {
      setSavingProductId(null);
    }
  };

  const handleToggleProductAvailability = async (product: ProductDto) => {
    setError(null);
    setNotice(null);
    setSavingProductId(product.id);
    const nextAvailable = !product.isAvailable;
    const nextStatus: ProductAvailabilityStatus = nextAvailable ? 'AVAILABLE' : 'OUT_OF_STOCK';
    try {
      const res = await api.updateProduct(staffToken, product.id, {
        isAvailable: nextAvailable,
        availabilityStatus: nextStatus,
      });
      setProducts((prev) =>
        prev.map((item) => (item.id === product.id ? res.product : item))
      );
      setNotice(
        `${product.name} marked ${nextAvailable ? 'Available' : 'Out of Stock'} in real time.`
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update item availability');
    } finally {
      setSavingProductId(null);
    }
  };

  const handleUpdateProductAvailabilityStatus = async (
    product: ProductDto,
    availabilityStatus: ProductAvailabilityStatus
  ) => {
    setError(null);
    setNotice(null);
    setSavingProductId(product.id);
    try {
      const res = await api.updateProduct(staffToken, product.id, { availabilityStatus });
      setProducts((prev) =>
        prev.map((item) => (item.id === product.id ? res.product : item))
      );
      setNotice(`${product.name} status updated to ${availabilityStatus.replace(/_/g, ' ')}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update item status');
    } finally {
      setSavingProductId(null);
    }
  };

  const handleToggleProductFeatured = async (product: ProductDto, isFeatured: boolean) => {
    setError(null);
    setNotice(null);
    setSavingProductId(product.id);
    try {
      const res = await api.updateProduct(staffToken, product.id, { isFeatured });
      setProducts((prev) =>
        prev.map((item) => (item.id === product.id ? res.product : item))
      );
      setNotice(
        isFeatured
          ? `${product.name} highlighted as Featured.`
          : `Removed Featured highlight from ${product.name}.`
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update featured flag');
    } finally {
      setSavingProductId(null);
    }
  };

  const handleUpdateProductPrice = async (product: ProductDto, priceCents: number) => {
    setError(null);
    setNotice(null);
    setSavingProductId(product.id);
    try {
      await api.updateProduct(staffToken, product.id, { priceCents });
      setProducts((prev) =>
        prev.map((item) => (item.id === product.id ? { ...item, priceCents } : item))
      );
      setNotice(
        `Updated ${product.name} price to ${formatCents(priceCents, currency, currencyDecimals)} in real time.`
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update item price');
    } finally {
      setSavingProductId(null);
    }
  };

  const handleUpdateProductRewardPoints = async (
    product: ProductDto,
    rewardPointsCost: number | null
  ) => {
    setError(null);
    setNotice(null);
    setSavingProductId(product.id);
    try {
      await api.updateProduct(staffToken, product.id, { rewardPointsCost });
      setProducts((prev) =>
        prev.map((item) => (item.id === product.id ? { ...item, rewardPointsCost } : item))
      );
      setNotice(
        rewardPointsCost
          ? `Set loyalty reward cost for ${product.name} to ${rewardPointsCost} pts.`
          : `Removed ${product.name} from loyalty rewards.`
      );
      await refreshLoyaltyOnly();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update reward points cost');
    } finally {
      setSavingProductId(null);
    }
  };

  const handleAdjustLoyaltyPoints = async (
    accountId: string,
    pointsDelta: number,
    reason: string
  ) => {
    setError(null);
    setNotice(null);
    const res = await api.adjustLoyaltyPoints(staffToken, accountId, { pointsDelta, reason });
    setNotice(
      `Adjusted ${res.member.customerName} by ${pointsDelta >= 0 ? `+${pointsDelta}` : pointsDelta} pts (balance: ${res.member.pointsBalance} pts).`
    );
    await refreshLoyaltyOnly();
  };

  const handleToggleHideOutOfStockGuests = async (nextValue: boolean) => {
    setError(null);
    setNotice(null);
    setSavingMenuSettings(true);
    try {
      const res = await api.updateMenuSettings(staffToken, nextValue);
      setHideOutOfStockFromGuests(res.menuSettings.hideOutOfStock);
      setNotice(
        res.menuSettings.hideOutOfStock
          ? 'Out-of-stock items are now hidden on guest menus in real time.'
          : 'Out-of-stock items are now visible as sold out on guest menus.'
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update guest menu visibility');
    } finally {
      setSavingMenuSettings(false);
    }
  };

  const handleDeleteProduct = async (id: string) => {
    setError(null);
    setNotice(null);
    setSavingProductId(id);
    try {
      await api.deleteProduct(staffToken, id);
      setProducts((prev) => prev.filter((item) => item.id !== id));
      setNotice('Menu item removed.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to delete menu item');
    } finally {
      setSavingProductId(null);
    }
  };

  const handleCreateTable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTableLabel.trim()) return;
    setError(null);
    setNotice(null);
    try {
      const res = await api.createTable(staffToken, {
        label: newTableLabel.trim(),
        seats: newTableSeats,
        area: newTableArea.trim() || 'Main Room',
      });
      setNewTableLabel('');
      setQrProvision(res.qrProvision);
      setNotice(`Created ${res.table.label} with a fresh cryptographic QR token.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create table');
    }
  };

  const handleSaveTableEdit = async (tableId: string) => {
    if (!editTableLabel.trim()) return;
    setError(null);
    setNotice(null);
    try {
      const res = await api.updateTable(staffToken, tableId, {
        label: editTableLabel.trim(),
        seats: editTableSeats,
        area: editTableArea.trim() || 'Main Room',
      });
      setTables((prev) => prev.map((t) => (t.id === tableId ? res.table : t)));
      setEditingTableId(null);
      setNotice(`Updated ${res.table.label}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update table');
    }
  };

  const handleToggleTableActive = async (table: TableDto) => {
    setError(null);
    setNotice(null);
    try {
      const res = await api.updateTable(staffToken, table.id, { isActive: !table.isActive });
      setTables((prev) => prev.map((t) => (t.id === table.id ? res.table : t)));
      setNotice(
        `${res.table.label} marked ${res.table.isActive ? 'Active' : 'Disabled'}.`
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to toggle table status');
    }
  };

  const handleOpenBulkQrSheet = async () => {
    setError(null);
    setLoadingBulkQr(true);
    setCopiedSheetField(null);
    try {
      const res = await api.getTableQrSheet(staffToken);
      setBulkQrItems(res.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load Printable QR Sheet');
    } finally {
      setLoadingBulkQr(false);
    }
  };

  const handleCopySheetValue = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedSheetField(key);
      window.setTimeout(() => {
        setCopiedSheetField((curr) => (curr === key ? null : curr));
      }, 2500);
    } catch {
      setNotice(value);
    }
  };

  const handleSettingsSaved = async (updated: FullRestaurantSettingsDto) => {
    await Promise.all([
      refreshMenuOnly(),
      fetchStatsForRange(dateRangeRef.current),
      dateRangeRef.current.preset !== 'last30' ? fetchThirtyDayStats() : Promise.resolve(),
    ]);
    onStaffUserUpdated?.({
      restaurantName: updated.profile.name,
      currency: updated.regional.currency,
      currencyDecimals: updated.regional.currencyDecimals,
    });
  };

  const handleRotateQr = async (tableId: string) => {
    setError(null);
    setNotice(null);
    setCopiedQrLink(false);
    try {
      const res = await api.rotateTableQr(staffToken, tableId);
      setQrProvision(res);
      setNotice(`Generated fresh QR for ${res.label}. Any previous QR code for this table is now invalid.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to rotate QR');
    }
  };

  const handleRevokeQr = async (tableId: string) => {
    setError(null);
    setCopiedQrLink(false);
    try {
      const res = await api.revokeTableQr(staffToken, tableId);
      setQrProvision(null);
      setNotice(`QR revoked. Terminated ${res.terminatedSessions} active table session(s).`);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to revoke QR');
    }
  };

  const handleCopyQrLink = async (urlToCopy: string) => {
    try {
      await navigator.clipboard.writeText(urlToCopy);
      setCopiedQrLink(true);
      window.setTimeout(() => setCopiedQrLink(false), 2500);
    } catch {
      setNotice(`Shareable link: ${urlToCopy}`);
    }
  };

  const handleDownloadQrSvg = (provision: QrProvisionDto) => {
    const blob = new Blob([provision.qrSvg], { type: 'image/svg+xml;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeLabel = (provision.label || 'table')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    link.href = objectUrl;
    link.download = `${safeLabel || 'table'}-qr-v${provision.qrTokenVersion ?? 1}.svg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(objectUrl);
  };

  const handleTestQrSession = async (qrToken: string) => {
    setError(null);
    try {
      const res = await api.exchangeQrToken(qrToken);
      onOpenTableSession(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to open guest session');
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    setError(null);
    try {
      await api.updateOrderStatus(staffToken, orderId, 'CANCELLED');
      setNotice('Order cancelled.');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Cannot cancel order');
    }
  };

  const handleLoadMoreLogs = async () => {
    if (!auditCursor) return;
    try {
      const res = await api.getAuditLogs(staffToken, auditCursor);
      setAuditLogs((prev) => [...prev, ...res.logs]);
      setAuditCursor(res.nextCursor);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to paginate audit logs');
    }
  };

  const handleInitTotp = async () => {
    setError(null);
    try {
      const res = await api.setupTwoFactor(staffToken);
      setTotpSecret(res.secret);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to initialize 2FA');
    }
  };

  const handleEnableTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api.enableTwoFactor(staffToken, totpVerifyCode);
      setTotpSecret(null);
      setTotpVerifyCode('');
      setNotice('Two-factor authentication is now enabled for your account.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Invalid authenticator code');
    }
  };

  const handleExportPdf = () => {
    if (!stats) return;
    setError(null);
    setNotice(null);
    setExportingPdf(true);
    try {
      const filename = downloadDashboardMetricsPdf({
        restaurantName: staffUser.restaurantName || 'Smart Menu Coffee Shop',
        exportedBy: staffUser.name,
        currency,
        stats,
        metrics: liveDailyMetrics,
      });
      setNotice(`Exported dashboard metrics PDF (${filename}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate PDF report');
    } finally {
      setExportingPdf(false);
    }
  };

  const modeLabels = {
    DINE_IN: st.modeDineIn,
    TAKEAWAY: st.modeTakeaway,
    PICKUP: st.modePickup,
    DELIVERY: lang === 'fr' ? 'Livraison' : lang === 'ar' ? 'توصيل' : 'Delivery',
  } as const;

  const isPlatformOwner = staffUser.role === 'SUPER_ADMIN';
  const canManageStaff = staffUser.role === 'ADMIN' || staffUser.role === 'SUPER_ADMIN';
  const tabsList = (
    [
      ['overview', st.tabOverview],
      ['menu', st.tabMenu],
      ['tables', st.tabTables],
      ['loyalty', st.tabLoyalty],
      ['orders', st.tabOrders],
      ['settings', st.tabSettings],
      ...(canManageStaff ? ([['staff', st.tabStaff]] as const) : []),
      ...(isPlatformOwner ? ([['cafes', st.tabCafes]] as const) : []),
      ['audit', st.tabAudit],
    ] as ReadonlyArray<readonly [AdminTab, string]>
  );

  return (
    <>
      <main
        dir={textDir}
        lang={lang}
        className={`mx-auto max-w-7xl px-4 py-8 sm:px-6 ${bulkQrItems ? 'print:hidden' : ''}`}
      >
        <div className="flex flex-col justify-between gap-4 border-b border-[#E6E3DC] pb-5 xl:flex-row xl:items-end">
          <div>
            <p className="text-xs font-semibold text-[#14532D]">
              {staffUser.restaurantName} · {staffUser.name} (
              {at.roleLabels[staffUser.role as keyof typeof at.roleLabels] ?? staffUser.role})
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#18181B]">
              {st.adminConsoleTitle}
            </h1>
          </div>

          <div className="flex w-full min-w-0 flex-col items-start gap-2.5 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center xl:justify-end">
            {onOpenChangePassword && (
              <button
                type="button"
                data-testid="admin-change-password-btn"
                onClick={onOpenChangePassword}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6D3CB] bg-white px-3 py-2 text-xs font-semibold text-[#18181B] transition-colors hover:bg-[#EFECE6] whitespace-nowrap shrink-0"
              >
                <KeyRound className="h-3.5 w-3.5 text-[#14532D]" />
                {at.changePasswordBtn}
              </button>
            )}

            {isPlatformOwner && onOpenCreateCafe && (
              <button
                type="button"
                data-testid="admin-header-create-cafe-btn"
                onClick={onOpenCreateCafe}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#14532D] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0F3F22] whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                {ot.createCafeBtn}
              </button>
            )}

            <AdminDateRangePicker value={dateRange} onChange={handleDateRangeChange} />

            <div className="flex max-w-full items-center gap-1 overflow-x-auto rounded-lg bg-[#EFECE6] p-1">
              {tabsList.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  data-testid={`admin-tab-${id}`}
                  onClick={() => setTab(id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    tab === id
                      ? 'bg-white text-[#18181B] shadow-sm'
                      : 'text-[#57534E] hover:text-[#18181B]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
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
      {notice && (
        <div
          role="status"
          className="mt-5 rounded-lg border border-[#14532D]/25 bg-[#14532D]/5 px-4 py-3 text-sm font-medium text-[#14532D]"
        >
          {notice}
        </div>
      )}

      {tab === 'overview' && !stats && loading && (
        <div className="mt-6 rounded-xl border border-[#E6E3DC] bg-white p-8">
          <div className="h-5 w-48 animate-pulse rounded bg-[#EFECE6]" />
          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="h-20 animate-pulse rounded-lg bg-[#F8F7F4]" />
            <div className="h-20 animate-pulse rounded-lg bg-[#F8F7F4]" />
            <div className="h-20 animate-pulse rounded-lg bg-[#F8F7F4]" />
          </div>
          <div className="mt-6 h-56 animate-pulse rounded-lg bg-[#F8F7F4]" />
        </div>
      )}

      {tab === 'overview' && stats && (
        <div className="mt-6 space-y-8">
          <AdminRealtimeMetricsWidget
            metrics={liveDailyMetrics}
            topProducts={stats.topDishes}
            lang={lang}
            productsById={productsById}
            currency={currency}
            currencyDecimals={currencyDecimals}
            socketConnected={socketConnected}
            refreshing={loading || statsLoading}
            exporting={exportingPdf}
            onRefresh={loadAll}
            onExportPdf={handleExportPdf}
          />

          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-xl border border-[#E6E3DC] bg-white p-5">
              <p className="text-xs font-medium text-[#57534E]">Orders ({dateRange.label})</p>
              <p
                data-testid="summary-orders-count"
                className="mt-2 font-mono text-2xl font-bold text-[#18181B] tabular-nums"
              >
                {stats.totalOrders}
              </p>
            </div>
            <div className="rounded-xl border border-[#E6E3DC] bg-white p-5">
              <p className="text-xs font-medium text-[#57534E]">Gross Revenue ({dateRange.label})</p>
              <p
                data-testid="summary-revenue"
                className="mt-2 font-mono text-2xl font-bold text-[#18181B] tabular-nums"
              >
                {formatCents(stats.revenueCents, currency, currencyDecimals)}
              </p>
            </div>
            <div className="rounded-xl border border-[#E6E3DC] bg-white p-5">
              <p className="text-xs font-medium text-[#57534E]">Active Bar Tickets</p>
              <p className="mt-2 font-mono text-2xl font-bold text-[#B45309] tabular-nums">
                {liveDailyMetrics.activeOrders}
              </p>
            </div>
            <div className="rounded-xl border border-[#E6E3DC] bg-white p-5">
              <p className="text-xs font-medium text-[#57534E]">Served ({dateRange.label})</p>
              <p
                data-testid="summary-served-count"
                className="mt-2 font-mono text-2xl font-bold text-[#14532D] tabular-nums"
              >
                {stats.servedOrders}
              </p>
            </div>
          </div>

          <AdminThirtyDayDashboard
            metrics={thirtyDayStats?.dailyMetrics ?? null}
            currency={currency}
            currencyDecimals={currencyDecimals}
            loading={thirtyDayLoading || loading}
          />

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <section className="rounded-xl border border-[#E6E3DC] bg-white p-5 lg:col-span-7">
              <h2 className="text-sm font-bold text-[#18181B]">
                Top Ordered Products · {dateRange.label}
              </h2>
              {stats.topDishes.length === 0 ? (
                <p className="py-8 text-sm text-[#57534E]">
                  No product sales recorded for {dateRange.label}.
                </p>
              ) : (
                <table className="mt-3 w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#E6E3DC] text-xs text-[#57534E]">
                      <th className="py-2 font-medium">Product</th>
                      <th className="py-2 text-right font-medium">Units</th>
                      <th className="py-2 text-right font-medium">Revenue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0EDE6]">
                    {stats.topDishes.map((d) => (
                      <tr key={d.productId}>
                        <td className="py-2.5 font-medium text-[#18181B]">
                          <div className="flex items-center gap-2.5">
                            {d.imageUrl && (
                              <img
                                src={d.imageUrl}
                                alt=""
                                className="h-7 w-7 rounded object-cover border border-[#E6E3DC]"
                              />
                            )}
                            <span>
                              {resolveLocalizedProductName(d.productId, d.name, lang, productsById)}
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 text-end font-mono tabular-nums">{d.unitsSold}</td>
                        <td dir="ltr" className="py-2.5 text-end font-mono tabular-nums">
                          {formatCents(d.revenueCents, currency, currencyDecimals)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="rounded-xl border border-[#E6E3DC] bg-white p-5 lg:col-span-5">
              <div className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-[#14532D]" />
                <h2 className="text-sm font-bold text-[#18181B]">Staff Two-Factor Security</h2>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-[#57534E]">
                Protect your admin session with RFC 6238 TOTP codes verified via scoped 2FA tokens.
              </p>
              {!totpSecret ? (
                <button
                  type="button"
                  onClick={handleInitTotp}
                  className="mt-4 rounded-lg border border-[#D6D3CB] px-4 py-2 text-xs font-semibold text-[#18181B] hover:bg-[#EFECE6]"
                >
                  Configure Authenticator Secret
                </button>
              ) : (
                <form onSubmit={handleEnableTotp} className="mt-4 space-y-3">
                  <div className="rounded-lg bg-[#F8F7F4] p-3">
                    <p className="text-xs font-medium text-[#57534E]">Secret Key (Base32):</p>
                    <p className="mt-1 break-all font-mono text-xs font-semibold text-[#18181B]">
                      {totpSecret}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      pattern="\d{6}"
                      value={totpVerifyCode}
                      onChange={(e) => setTotpVerifyCode(e.target.value)}
                      placeholder="Enter 6-digit code"
                      className="flex-1 rounded-lg border border-[#D6D3CB] px-3 py-2 font-mono text-xs"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-[#14532D] px-4 py-2 text-xs font-semibold text-white"
                    >
                      Enable
                    </button>
                  </div>
                </form>
              )}
            </section>
          </div>
        </div>
      )}

      {tab === 'menu' && (
        <AdminMenuManagement
          lang={lang}
          categories={categories}
          products={products}
          currency={currency}
          currencyDecimals={currencyDecimals}
          hideOutOfStockFromGuests={hideOutOfStockFromGuests}
          loading={loading}
          savingProductId={savingProductId}
          savingMenuSettings={savingMenuSettings}
          onCreateCategory={handleCreateCategory}
          onUpdateCategory={handleUpdateCategory}
          onReorderCategories={handleReorderCategories}
          onCreateProduct={handleCreateProduct}
          onUploadImage={handleUploadProductImage}
          onUpdateImage={handleUpdateProductImage}
          onToggleAvailability={handleToggleProductAvailability}
          onUpdateAvailabilityStatus={handleUpdateProductAvailabilityStatus}
          onToggleFeatured={handleToggleProductFeatured}
          onUpdatePrice={handleUpdateProductPrice}
          onUpdateRewardPoints={handleUpdateProductRewardPoints}
          onToggleHideOutOfStockGuests={handleToggleHideOutOfStockGuests}
          onDeleteProduct={handleDeleteProduct}
        />
      )}

      {tab === 'loyalty' && (
        <AdminLoyaltyPanel
          data={loyaltyData}
          loading={loading}
          onAdjustPoints={handleAdjustLoyaltyPoints}
        />
      )}

      {tab === 'tables' && (
        <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-5">
            <form
              onSubmit={handleCreateTable}
              className="space-y-3 rounded-xl border border-[#E6E3DC] bg-white p-5"
            >
              <h2 className="text-sm font-bold text-[#18181B]">Create Café Table</h2>
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label htmlFor="table-label" className="block text-xs font-medium text-[#57534E]">
                    Table Label
                  </label>
                  <input
                    id="table-label"
                    type="text"
                    required
                    value={newTableLabel}
                    onChange={(e) => setNewTableLabel(e.target.value)}
                    placeholder="Table 8"
                    className="mt-1 w-full rounded-lg border border-[#D6D3CB] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="table-seats" className="block text-xs font-medium text-[#57534E]">
                    Seats
                  </label>
                  <input
                    id="table-seats"
                    type="number"
                    min={1}
                    max={24}
                    value={newTableSeats}
                    onChange={(e) => setNewTableSeats(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-[#D6D3CB] px-3 py-2 font-mono text-sm"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="table-area" className="block text-xs font-medium text-[#57534E]">
                  Area / Zone
                </label>
                <input
                  id="table-area"
                  type="text"
                  value={newTableArea}
                  onChange={(e) => setNewTableArea(e.target.value)}
                  placeholder="Main Room, Terrace, Window Bar..."
                  className="mt-1 w-full rounded-lg border border-[#D6D3CB] px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-lg bg-[#14532D] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0F3F22]"
              >
                Create Table &amp; Generate QR
              </button>
            </form>

            {qrProvision ? (
              <div
                data-testid="active-qr-provision"
                className="rounded-xl border border-[#14532D]/30 bg-white p-5"
              >
                <div className="flex items-center gap-2 text-sm font-bold text-[#18181B]">
                  <QrCode className="h-4 w-4 text-[#14532D]" />
                  <span>Active QR Code {qrProvision.label ? `· ${qrProvision.label}` : ''}</span>
                </div>
                <p className="mt-1 text-xs text-[#57534E]">
                  Token v{qrProvision.qrTokenVersion ?? 1} · Ready to scan on mobile or copy link.
                </p>
                <div className="mt-4 flex justify-center rounded-lg border border-[#E6E3DC] bg-[#F8F7F4] p-4">
                  <img
                    src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrProvision.qrSvg)}`}
                    alt={`QR code for ${qrProvision.label || 'table'}`}
                    className="h-44 w-44"
                  />
                </div>
                <div className="mt-3 space-y-1.5">
                  <p className="text-[11px] font-semibold text-[#57534E]">Scannable Table URL</p>
                  <div
                    data-testid="active-qr-url"
                    className="rounded-md border border-[#E6E3DC] bg-[#F8F7F4] p-2.5 font-mono text-[11px] break-all text-[#18181B]"
                  >
                    {qrProvision.qrUrl}
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopyQrLink(qrProvision.qrUrl)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#D6D3CB] bg-white px-3 py-2 text-xs font-semibold text-[#18181B] hover:bg-[#EFECE6]"
                  >
                    {copiedQrLink ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#14532D]" />
                        Copied!
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy QR Link
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadQrSvg(qrProvision)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#D6D3CB] bg-white px-3 py-2 text-xs font-semibold text-[#18181B] hover:bg-[#EFECE6]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download SVG
                  </button>
                </div>
                <div className="mt-2 flex flex-col gap-2">
                  <a
                    href={`/client?qr=${encodeURIComponent(qrProvision.qrToken)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#14532D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F3F22]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open Guest Window with This QR
                  </a>
                  <button
                    type="button"
                    onClick={() => handleTestQrSession(qrProvision.qrToken)}
                    className="w-full rounded-lg border border-[#D6D3CB] bg-white px-4 py-2 text-xs font-semibold text-[#18181B] hover:bg-[#EFECE6]"
                  >
                    Switch Current Window to Guest Menu
                  </button>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-[#D6D3CB] bg-white/80 p-5 text-xs leading-relaxed text-[#57534E]">
                Active table QR tokens are validated via SHA-256 hashes on the server. Click{' '}
                <span className="font-semibold text-[#18181B]">Printable QR Sheet</span> to view or
                print current table QR codes without rotating them, or click{' '}
                <span className="font-semibold text-[#18181B]">Generate / Rotate QR</span> next to
                any table to issue a new token and invalidate the previous one.
              </div>
            )}
          </div>

          <section className="rounded-xl border border-[#E6E3DC] bg-white p-5 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E6E3DC] pb-3">
              <h2 className="text-sm font-bold text-[#18181B]">
                Tables &amp; Cryptographic QR Tokens ({tables.length})
              </h2>
              <button
                type="button"
                data-testid="bulk-qr-sheet-btn"
                disabled={loadingBulkQr || tables.length === 0}
                onClick={handleOpenBulkQrSheet}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#14532D]/40 bg-[#14532D]/5 px-3 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#14532D]/10 disabled:opacity-50"
              >
                <Printer className="h-3.5 w-3.5" />
                {loadingBulkQr ? 'Preparing QR Sheet...' : 'Printable QR Sheet'}
              </button>
            </div>
            <div className="divide-y divide-[#F0EDE6]">
              {tables.map((t) => {
                const isEditingTbl = editingTableId === t.id;
                return (
                  <div key={t.id} className="py-3.5">
                    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-semibold text-[#18181B]">{t.label}</p>
                          {t.area && (
                            <span className="text-xs font-medium text-[#57534E]">· {t.area}</span>
                          )}
                        </div>
                        <p className="text-xs text-[#57534E]">
                          {t.seats} seats · QR v{t.qrTokenVersion} ·{' '}
                          {t.isActive ? 'Active' : 'Disabled'}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditingTbl) {
                              setEditingTableId(null);
                            } else {
                              setEditingTableId(t.id);
                              setEditTableLabel(t.label);
                              setEditTableSeats(t.seats);
                              setEditTableArea(t.area || 'Main Room');
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-[#D6D3CB] px-2.5 py-1.5 text-xs font-semibold text-[#18181B] hover:bg-[#EFECE6]"
                        >
                          <Pencil className="h-3 w-3" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleTableActive(t)}
                          className="rounded-md border border-[#D6D3CB] px-2.5 py-1.5 text-xs font-semibold text-[#57534E] hover:bg-[#EFECE6]"
                        >
                          {t.isActive ? 'Disable' : 'Enable'}
                        </button>
                        <button
                          type="button"
                          data-testid={`rotate-qr-${t.id}`}
                          onClick={() => handleRotateQr(t.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#D6D3CB] px-3 py-1.5 text-xs font-semibold text-[#18181B] hover:bg-[#EFECE6]"
                        >
                          <RefreshCw className="h-3 w-3" />
                          Generate / Rotate QR
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRevokeQr(t.id)}
                          className="rounded-md border border-[#DC2626]/30 px-3 py-1.5 text-xs font-semibold text-[#B91C1C] hover:bg-[#DC2626]/5"
                        >
                          Revoke
                        </button>
                      </div>
                    </div>

                    {isEditingTbl && (
                      <div className="mt-3 grid grid-cols-1 gap-2 rounded-lg border border-[#E6E3DC] bg-[#F8F7F4] p-3 sm:grid-cols-4">
                        <input
                          type="text"
                          aria-label="Edit table label"
                          value={editTableLabel}
                          onChange={(e) => setEditTableLabel(e.target.value)}
                          className="rounded border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="number"
                          aria-label="Edit table seats"
                          min={1}
                          max={24}
                          value={editTableSeats}
                          onChange={(e) => setEditTableSeats(Number(e.target.value))}
                          className="rounded border border-[#D6D3CB] bg-white px-2.5 py-1.5 font-mono text-xs"
                        />
                        <input
                          type="text"
                          aria-label="Edit table area"
                          value={editTableArea}
                          onChange={(e) => setEditTableArea(e.target.value)}
                          placeholder="Area"
                          className="rounded border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs"
                        />
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleSaveTableEdit(t.id)}
                            className="flex-1 rounded bg-[#14532D] px-2.5 py-1.5 text-xs font-semibold text-white"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingTableId(null)}
                            className="rounded border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs text-[#57534E]"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {tab === 'settings' && (
        <AdminSettingsView
          key={staffUser.restaurantId || 'none'}
          lang={lang}
          staffToken={staffToken}
          categories={categories}
          products={products}
          onSettingsSaved={handleSettingsSaved}
          onOpenChangePassword={onOpenChangePassword}
        />
      )}

      {tab === 'staff' && canManageStaff && (
        <AdminStaffPanel
          lang={lang}
          staffToken={staffToken}
          currentUser={staffUser}
          accessibleCafes={accessibleCafes}
          onSessionRevoked={onSessionRevoked}
          handoverCredentials={handoverCredentials}
          onShowHandoverCredentials={onShowHandoverCredentials}
          onDismissHandoverCredentials={onDismissHandoverCredentials}
        />
      )}

      {tab === 'cafes' && isPlatformOwner && (
        <AdminCafesPanel
          lang={lang}
          staffToken={staffToken}
          activeRestaurantId={staffUser.restaurantId}
          refreshKey={cafesRefreshKey}
          onOpenCreateCafe={() => onOpenCreateCafe?.()}
          onSwitchCafe={async (cafeId) => {
            if (!onSwitchStaffCafe || switchingCafe) return;
            await onSwitchStaffCafe(cafeId);
          }}
          onCafesChanged={async () => {
            await onCafesChanged?.();
            await loadAll();
          }}
          handoverCredentials={handoverCredentials}
          onShowHandoverCredentials={onShowHandoverCredentials}
          onDismissHandoverCredentials={onDismissHandoverCredentials}
        />
      )}

      {tab === 'orders' && (
        <section className="mt-6 rounded-xl border border-[#E6E3DC] bg-white p-5">
          <h2 className="border-b border-[#E6E3DC] pb-3 text-sm font-bold text-[#18181B]">
            {st.orderLedgerTitle} ({orders.length})
          </h2>
          {orders.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#57534E]">{st.noOrdersYet}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="mt-3 w-full text-start text-sm">
                <thead>
                  <tr className="border-b border-[#E6E3DC] text-xs text-[#57534E]">
                    <th className="py-2 font-medium">{st.colOrder}</th>
                    <th className="py-2 font-medium">{st.colTableMode}</th>
                    <th className="py-2 font-medium">{st.colItems}</th>
                    <th className="py-2 font-medium">{st.colPayment}</th>
                    <th className="py-2 font-medium">{st.colStatus}</th>
                    <th className="py-2 text-end font-medium">{st.colTotal}</th>
                    <th className="py-2 text-end font-medium">{st.colAction}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0EDE6]">
                  {orders.map((o) => (
                    <tr key={o.id}>
                      <td className="py-3 font-mono font-semibold tabular-nums">
                        #{o.orderNumber}
                      </td>
                      <td className="py-3 text-[#18181B]">
                        <div>{o.tableLabel}</div>
                        <div className="text-[11px] text-[#57534E]">
                          {modeLabels[o.orderingMode ?? 'DINE_IN']}
                          {o.customerName ? ` · ${o.customerName}` : ''}
                          {o.pickupInfo ? ` · ${o.pickupInfo}` : ''}
                        </div>
                      </td>
                      <td className="py-3 text-xs text-[#57534E]">
                        {o.items
                          .map((i) => {
                            const prodName = resolveLocalizedProductName(i.productId, i.productName, lang, productsById);
                            const mods = i.modifiers?.length ? ` (${i.modifiers.map(m => m.name).join(' · ')})` : '';
                            return `${i.quantity}× ${prodName}${mods}`;
                          })
                          .join(', ')}
                      </td>
                      <td className="py-3 text-xs">
                        <div className="flex flex-col items-start gap-1">
                          <span
                            className={`inline-block rounded px-2 py-0.5 text-[11px] font-bold ${
                              o.paymentMethod === 'ONLINE_CARD'
                                ? 'bg-[#7C3AED]/10 text-[#6D28D9]'
                                : o.paymentMethod === 'DEMO_CARD'
                                  ? 'bg-[#B45309]/15 text-[#B45309]'
                                  : o.paymentMethod === 'CARD_ON_DELIVERY'
                                    ? 'bg-[#1D4ED8]/10 text-[#1D4ED8]'
                                    : 'bg-[#14532D]/10 text-[#14532D]'
                            }`}
                          >
                            {o.paymentMethod === 'ONLINE_CARD'
                              ? st.payOnlineCard
                              : o.paymentMethod === 'DEMO_CARD'
                                ? st.payDemoCard
                                : o.paymentMethod === 'CARD_ON_DELIVERY'
                                  ? st.payCard
                                  : st.payCash}
                          </span>
                          {(o.paymentMethod === 'ONLINE_CARD' || o.paymentReference) &&
                            o.paymentStatus && (
                              <span
                                className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                  o.paymentStatus === 'PAID'
                                    ? 'bg-[#15803D]/15 text-[#15803D]'
                                    : o.paymentStatus === 'FAILED'
                                      ? 'bg-[#DC2626]/15 text-[#B91C1C]'
                                      : o.paymentStatus === 'PENDING'
                                        ? 'bg-[#FEF3C7] text-[#92400E]'
                                        : 'bg-[#F3F1EC] text-[#57534E]'
                                }`}
                              >
                                {o.paymentStatus === 'PAID'
                                  ? st.paymentStatusPaid
                                  : o.paymentStatus === 'FAILED'
                                    ? st.paymentStatusFailed
                                    : o.paymentStatus === 'PENDING'
                                      ? st.paymentStatusPending
                                      : st.paymentStatusUnpaid}
                                {o.paymentGateway ? ` · ${o.paymentGateway}` : ''}
                              </span>
                            )}
                          {o.paymentReference && (
                            <span dir="ltr" className="font-mono text-[10px] text-[#57534E]">
                              {st.gatewayRefLabel}: {o.paymentReference}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 text-xs font-semibold text-[#18181B]">
                        {st.statuses[o.status]}
                      </td>
                      <td dir="ltr" className="py-3 text-end font-mono tabular-nums">
                        {formatCents(
                          o.totalCents,
                          o.currencySnapshot || currency,
                          currencyDecimals
                        )}
                      </td>
                      <td className="py-3 text-end">
                        {(o.status === 'PENDING' || o.status === 'CONFIRMED') && (
                          <button
                            type="button"
                            onClick={() => handleCancelOrder(o.id)}
                            className="rounded border border-[#DC2626]/30 px-2.5 py-1 text-xs font-semibold text-[#B91C1C] hover:bg-[#DC2626]/5"
                          >
                            {st.cancelBtn}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === 'audit' && (
        <section className="mt-6 rounded-xl border border-[#E6E3DC] bg-white p-5">
          <h2 className="border-b border-[#E6E3DC] pb-3 text-sm font-bold text-[#18181B]">
            Tenant Security & Operations Audit Log
          </h2>
          {auditLogs.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#57534E]">No audit events recorded yet.</p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="mt-3 w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E6E3DC] text-[#57534E]">
                      <th className="py-2 font-medium">Timestamp</th>
                      <th className="py-2 font-medium">Action</th>
                      <th className="py-2 font-medium">Actor</th>
                      <th className="py-2 font-medium">Resource</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0EDE6]">
                    {auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="py-2.5 font-mono text-[#57534E] tabular-nums">
                          {(() => {
                            const d = new Date(log.createdAt);
                            if (isNaN(d.getTime())) return log.createdAt;
                            const dd = String(d.getDate()).padStart(2, '0');
                            const mm = String(d.getMonth() + 1).padStart(2, '0');
                            const yyyy = d.getFullYear();
                            const hh = String(d.getHours()).padStart(2, '0');
                            const min = String(d.getMinutes()).padStart(2, '0');
                            return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
                          })()}
                        </td>
                        <td className="py-2.5 font-semibold text-[#18181B]">{log.action}</td>
                        <td className="py-2.5 text-[#57534E]">
                          {log.actorType} {log.actorId ? `(${log.actorId.slice(0, 12)})` : ''}
                        </td>
                        <td className="py-2.5 font-mono text-[#57534E]">
                          {log.resourceType} {log.resourceId ? `· ${log.resourceId.slice(0, 14)}` : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {auditCursor && (
                <button
                  type="button"
                  onClick={handleLoadMoreLogs}
                  className="mt-4 rounded-lg border border-[#D6D3CB] px-4 py-2 text-xs font-semibold text-[#18181B] hover:bg-[#EFECE6]"
                >
                  Load Older Entries
                </button>
              )}
            </>
          )}
        </section>
      )}
    </main>

    {bulkQrItems && (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Printable Table QR Sheet"
        data-testid="bulk-qr-sheet-modal"
        className="fixed inset-0 z-50 overflow-y-auto bg-[#18181B]/50 p-4 print:static print:bg-white print:p-0"
      >
        <div className="mx-auto max-w-5xl rounded-xl border border-[#E6E3DC] bg-white p-6 shadow-xl print:border-0 print:p-0 print:shadow-none">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E6E3DC] pb-4 print:border-b-2 print:border-[#18181B]">
            <div>
              <h2 className="text-lg font-bold text-[#18181B]">
                {staffUser.restaurantName} · Table QR Cards
              </h2>
              <p className="text-xs text-[#57534E]">
                Active table QR codes ready for tabletop printing ({bulkQrItems.length} tables) · Read-only view (versions unchanged)
              </p>
            </div>
            <div className="flex items-center gap-2 print:hidden">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#14532D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F3F22]"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Sheet
              </button>
              <button
                type="button"
                onClick={() => setBulkQrItems(null)}
                className="inline-flex items-center gap-1 rounded-lg border border-[#D6D3CB] px-3 py-2 text-xs font-semibold text-[#18181B] hover:bg-[#EFECE6]"
              >
                <X className="h-3.5 w-3.5" />
                Close
              </button>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-2 print:grid-cols-2">
            {bulkQrItems.map((item) => {
              const cardId = item.tableId || item.label;
              const linkCopyKey = `link:${cardId}`;
              const tokenCopyKey = `token:${cardId}`;
              return (
                <div
                  key={cardId}
                  data-testid={`bulk-qr-card-${cardId}`}
                  className="print-break-inside-avoid flex flex-col items-center rounded-xl border border-[#D6D3CB] bg-[#F8F7F4] p-4 text-center print:bg-white"
                >
                  <p className="text-sm font-bold text-[#18181B]">{item.label}</p>
                  <p className="text-[11px] text-[#57534E]">
                    {item.area || 'Main Room'} · {item.seats ?? 4} seats · v{item.qrTokenVersion ?? 1}
                  </p>
                  <img
                    src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(item.qrSvg)}`}
                    alt={`QR for ${item.label}`}
                    className="my-3 h-36 w-36 rounded bg-white p-2"
                  />
                  <div className="w-full space-y-1 text-left">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-[#57534E]">
                      Token ({item.qrToken.length} chars)
                    </p>
                    <p
                      data-testid={`bulk-qr-token-${cardId}`}
                      className="w-full select-all break-all rounded border border-[#E6E3DC] bg-white px-2.5 py-1.5 font-mono text-[10px] leading-relaxed text-[#18181B]"
                    >
                      {item.qrToken}
                    </p>
                  </div>
                  <div className="mt-2 w-full space-y-1 text-left">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-[#57534E]">
                      Scannable QR Link
                    </p>
                    <p
                      data-testid={`bulk-qr-url-${cardId}`}
                      className="w-full select-all break-all rounded border border-[#E6E3DC] bg-white px-2.5 py-1.5 font-mono text-[10px] leading-relaxed text-[#18181B]"
                    >
                      {item.qrUrl}
                    </p>
                  </div>
                  <div className="mt-2.5 grid w-full grid-cols-2 gap-2 print:hidden">
                    <button
                      type="button"
                      onClick={() => handleCopySheetValue(linkCopyKey, item.qrUrl)}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#18181B] hover:bg-[#EFECE6]"
                    >
                      {copiedSheetField === linkCopyKey ? (
                        <>
                          <Check className="h-3 w-3 text-[#14532D]" />
                          Copied Link
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          Copy Link
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopySheetValue(tokenCopyKey, item.qrToken)}
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#18181B] hover:bg-[#EFECE6]"
                    >
                      {copiedSheetField === tokenCopyKey ? (
                        <>
                          <Check className="h-3 w-3 text-[#14532D]" />
                          Copied Token
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          Copy Token
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    )}
    </>
  );
};
