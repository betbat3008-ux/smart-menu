import { useCallback, useEffect, useState } from 'react';
import { AdminConsoleView } from './components/AdminConsoleView';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { CreateCafeModal } from './components/CreateCafeModal';
import { CustomerMenuView } from './components/CustomerMenuView';
import { KitchenView } from './components/KitchenView';
import { SetInitialPasswordView } from './components/SetInitialPasswordView';
import { SplitWorkspaceView } from './components/SplitWorkspaceView';
import { StaffLoginModal } from './components/StaffLoginModal';
import { TopBar } from './components/TopBar';
import { WorkspaceHub } from './components/WorkspaceHub';
import { api, syncStateToLocalStorage } from './lib/api';
import type {
  AccessibleCafeDto,
  HandoverCredentials,
  PublicCafeDto,
  RestaurantDto,
  StaffUser,
  TableSessionInfo,
} from './lib/types';
import { isLangCode, ONBOARDING_I18N, STAFF_AUTH_I18N, type LangCode } from './shared/i18n';
import {
  buildPathForSpace,
  getDefaultStaffSubView,
  resolveLocationState,
  type AppSpace,
  type StaffSubView,
} from './shared/spaceRouting';

const GUEST_LANG_STORAGE_PREFIX = 'smartmenu_guest_lang_';
const STAFF_LANG_STORAGE_KEY = 'smartmenu_staff_lang';
const STAFF_SESSION_STORAGE_KEY = 'smartmenu_staff_session';
const PAYMENT_RETURN_STORAGE_KEY = 'smartmenu_payment_return_session';
const TAB_TABLE_SESSION_STORAGE_KEY = 'smartmenu_tab_table_session_v1';

const PERSISTENT_STATE_STORAGE_KEY = 'smartmenu_persistent_state_v1';
const SESSION_DURATION_MS = 24 * 60 * 60 * 1000;

function readTabTableSession(): StoredPaymentReturnSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(TAB_TABLE_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredPaymentReturnSession;
    if (!parsed?.sessionToken || !parsed?.session?.id || !parsed?.restaurant?.id) {
      return null;
    }
    if (parsed.session.expiresAt && new Date(parsed.session.expiresAt).getTime() <= Date.now()) {
      window.sessionStorage.removeItem(TAB_TABLE_SESSION_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeTabTableSession(payload: StoredPaymentReturnSession | null) {
  if (typeof window === 'undefined') return;
  try {
    if (!payload) {
      window.sessionStorage.removeItem(TAB_TABLE_SESSION_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(TAB_TABLE_SESSION_STORAGE_KEY, JSON.stringify(payload));
    }
  } catch {
    // Ignore storage quota errors
  }
}

interface StoredStaffSession {
  accessToken: string;
  refreshToken: string;
  user: StaffUser;
  accessibleCafes: AccessibleCafeDto[];
  expiresAt?: number;
}

function readStoredStaffSession(): StoredStaffSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STAFF_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredStaffSession;
    if (!parsed?.accessToken || !parsed?.refreshToken || !parsed?.user?.id || !parsed?.user?.role) {
      return null;
    }
    if (parsed.expiresAt && Date.now() > parsed.expiresAt) {
      window.localStorage.removeItem(STAFF_SESSION_STORAGE_KEY);
      return null;
    }
    if ((parsed.user as any).is_active === 0) {
      window.localStorage.removeItem(STAFF_SESSION_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeStoredStaffSession(session: StoredStaffSession | null) {
  if (typeof window === 'undefined') return;
  try {
    if (!session) {
      window.localStorage.removeItem(STAFF_SESSION_STORAGE_KEY);
    } else {
      const payload = {
        ...session,
        expiresAt: session.expiresAt || (Date.now() + SESSION_DURATION_MS),
      };
      window.localStorage.setItem(STAFF_SESSION_STORAGE_KEY, JSON.stringify(payload));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export interface PendingPaymentReturn {
  orderId: string;
  paymentRef?: string;
}

interface StoredPaymentReturnSession {
  sessionToken: string;
  session: TableSessionInfo;
  restaurant: RestaurantDto;
}

export function persistSessionForPaymentRedirect(payload: StoredPaymentReturnSession) {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(PAYMENT_RETURN_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

function readStoredPaymentReturnSession(): StoredPaymentReturnSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(PAYMENT_RETURN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredPaymentReturnSession;
    if (!parsed?.sessionToken || !parsed?.session?.id || !parsed?.restaurant?.id) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function clearStoredPaymentReturnSession() {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(PAYMENT_RETURN_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

function readInitialPaymentReturn(): {
  pending: PendingPaymentReturn | null;
  restored: StoredPaymentReturnSession | null;
} {
  if (typeof window === 'undefined') return { pending: null, restored: null };
  const params = new URLSearchParams(window.location.search);
  const isReturn = params.get('payment_return') === '1';
  const orderId = params.get('orderId')?.trim() || '';
  if (!isReturn || !orderId) {
    return { pending: null, restored: null };
  }
  const paymentRef =
    params.get('paymentRef')?.trim() || params.get('payment_ref')?.trim() || undefined;
  return {
    pending: { orderId, paymentRef },
    restored: readStoredPaymentReturnSession(),
  };
}

function readStoredGuestLang(sessionId: string | undefined): LangCode | null {
  if (!sessionId || typeof window === 'undefined') return null;
  try {
    const val = window.sessionStorage.getItem(`${GUEST_LANG_STORAGE_PREFIX}${sessionId}`);
    return isLangCode(val) ? val : null;
  } catch {
    return null;
  }
}

function writeStoredGuestLang(sessionId: string | undefined, lang: LangCode) {
  if (!sessionId || typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(`${GUEST_LANG_STORAGE_PREFIX}${sessionId}`, lang);
  } catch {
    // Ignore storage quota errors
  }
}

function readStoredStaffLang(): LangCode {
  if (typeof window === 'undefined') return 'en';
  try {
    const val = window.sessionStorage.getItem(STAFF_LANG_STORAGE_KEY);
    return isLangCode(val) ? val : 'en';
  } catch {
    return 'en';
  }
}

export default function App() {
  const initialLocation = resolveLocationState(window.location.pathname, window.location.search);
  const [initialPaymentState] = useState(readInitialPaymentReturn);

  const [space, setSpace] = useState<AppSpace>(
    initialPaymentState.pending ? 'client' : initialLocation.space
  );
  const [staffView, setStaffView] = useState<StaffSubView>(initialLocation.staffView);
  const [loginOpen, setLoginOpen] = useState(false);
  const [loginContextHint, setLoginContextHint] = useState<string | null>(null);
  const [pendingCreateCafeAfterAuth, setPendingCreateCafeAfterAuth] = useState(false);
  const [createCafeOpen, setCreateCafeOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [staffAuthNotice, setStaffAuthNotice] = useState<string | null>(null);
  const [requestedAdminTab, setRequestedAdminTab] = useState<'cafes' | null>(null);
  const [cafesRefreshKey, setCafesRefreshKey] = useState(0);
  // In-memory only: shown once to Platform Owner on create/reset, never stored in localStorage
  const [handoverCredentials, setHandoverCredentials] = useState<HandoverCredentials | null>(null);

  const [initialStaffSession] = useState<StoredStaffSession | null>(readStoredStaffSession);
  const [staffToken, setStaffToken] = useState<string | null>(
    initialStaffSession?.accessToken ?? null
  );
  const [staffRefreshToken, setStaffRefreshToken] = useState<string | null>(
    initialStaffSession?.refreshToken ?? null
  );
  const [staffUser, setStaffUser] = useState<StaffUser | null>(initialStaffSession?.user ?? null);
  const [accessibleCafes, setAccessibleCafes] = useState<AccessibleCafeDto[]>(
    initialStaffSession?.accessibleCafes ?? []
  );
  const [switchingCafe, setSwitchingCafe] = useState(false);
  const [staffLang, setStaffLang] = useState<LangCode>(readStoredStaffLang);

  // Public café picker state for Portal & Client Space
  const [publicCafes, setPublicCafes] = useState<PublicCafeDto[]>([]);
  const [selectedClientCafeId, setSelectedClientCafeId] = useState<string>('');
  const [selectedClientTableId, setSelectedClientTableId] = useState<string>('');

  // Table session credentials scoped per browser tab (sessionStorage, never in URLs or shared localStorage)
  const [initialTabTableSession] = useState<StoredPaymentReturnSession | null>(() =>
    initialLocation.qrToken || initialLocation.autostart ? null : readTabTableSession()
  );
  const [tableToken, setTableToken] = useState<string | null>(
    initialPaymentState.restored?.sessionToken ?? initialTabTableSession?.sessionToken ?? null
  );
  const [tableSession, setTableSession] = useState<TableSessionInfo | null>(
    initialPaymentState.restored?.session ?? initialTabTableSession?.session ?? null
  );
  const [tableRestaurant, setTableRestaurant] = useState<RestaurantDto | null>(
    initialPaymentState.restored?.restaurant ?? initialTabTableSession?.restaurant ?? null
  );
  const [pendingPaymentReturn, setPendingPaymentReturn] = useState<PendingPaymentReturn | null>(
    initialPaymentState.pending
  );
  const [guestLangBySession, setGuestLangBySession] = useState<Record<string, LangCode>>({});
  const [qrExchangeLoading, setQrExchangeLoading] = useState<boolean>(
    Boolean(initialLocation.qrToken || initialLocation.autostart)
  );
  const [qrExchangeError, setQrExchangeError] = useState<string | null>(null);

  const navigateSpace = useCallback((nextSpace: AppSpace, nextStaffView: StaffSubView = 'admin') => {
    setSpace(nextSpace);
    if (nextSpace === 'staff' || nextSpace === 'split') {
      setStaffView(nextStaffView);
    }
    const targetPath = buildPathForSpace(nextSpace, nextStaffView);
    if (window.location.pathname !== targetPath || window.location.search) {
      window.history.pushState({}, document.title, targetPath);
    }
  }, []);

  const refreshPublicCafes = useCallback(async () => {
    try {
      const res = await api.getPublicCafes();
      setPublicCafes(res.cafes);
      setSelectedClientCafeId((prev) => {
        if (prev && res.cafes.some((c) => c.id === prev)) return prev;
        return res.cafes[0]?.id ?? '';
      });
    } catch {
      // Non-fatal
    }
  }, []);

  // Initial refreshPublicCafes is sequenced after localStorage state restore below

  useEffect(() => {
    if (!selectedClientCafeId) {
      setSelectedClientTableId('');
      return;
    }
    const cafe = publicCafes.find((c) => c.id === selectedClientCafeId);
    if (!cafe) return;
    setSelectedClientTableId((prev) => {
      if (prev && cafe.tables.some((t) => t.id === prev)) return prev;
      return cafe.tables[0]?.id ?? '';
    });
  }, [publicCafes, selectedClientCafeId]);

  const applyTableSession = useCallback(
    (payload: {
      sessionToken: string;
      session: TableSessionInfo;
      restaurant: RestaurantDto;
    }) => {
      setTableToken(payload.sessionToken);
      setTableSession(payload.session);
      setTableRestaurant(payload.restaurant);
      writeTabTableSession(payload);
      setQrExchangeError(null);

      const stored = readStoredGuestLang(payload.session.id);
      const fallback = payload.restaurant.defaultLanguage ?? 'en';
      const resolved =
        stored && payload.restaurant.enabledLanguages.includes(stored) ? stored : fallback;
      setGuestLangBySession((prev) => ({
        ...prev,
        [payload.session.id]: prev[payload.session.id] ?? resolved,
      }));
    },
    []
  );

  const activeGuestLang: LangCode = (() => {
    const sessionId = tableSession?.id;
    const candidate =
      (sessionId ? guestLangBySession[sessionId] ?? readStoredGuestLang(sessionId) : null) ??
      tableRestaurant?.defaultLanguage ??
      'en';
    if (tableRestaurant && !tableRestaurant.enabledLanguages.includes(candidate)) {
      return tableRestaurant.defaultLanguage ?? 'en';
    }
    return candidate;
  })();

  const handleChangeGuestLang = useCallback(
    (nextLang: LangCode) => {
      if (!tableSession) return;
      setGuestLangBySession((prev) => ({ ...prev, [tableSession.id]: nextLang }));
      writeStoredGuestLang(tableSession.id, nextLang);
    },
    [tableSession]
  );

  const handleChangeStaffLang = useCallback((nextLang: LangCode) => {
    setStaffLang(nextLang);
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.setItem(STAFF_LANG_STORAGE_KEY, nextLang);
      } catch {
        // Ignore storage quota errors
      }
    }
  }, []);

  // Sync browser back/forward navigation across /, /client, and /staff/*
  useEffect(() => {
    const onPopState = () => {
      const resolved = resolveLocationState(window.location.pathname, window.location.search);
      setSpace(resolved.space);
      setStaffView(resolved.staffView);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Exchange ?qr=<token> or scrub ?payment_return=1 on first load
  useEffect(() => {
    if (initialPaymentState.pending) {
      window.history.replaceState({}, document.title, '/client');
      setSpace('client');
      setQrExchangeLoading(false);
      return;
    }

    const resolved = resolveLocationState(window.location.pathname, window.location.search);
    if (resolved.qrToken) {
      window.history.replaceState({}, document.title, '/client');
      setSpace('client');
      setQrExchangeLoading(true);
      setQrExchangeError(null);
      api
        .exchangeQrToken(resolved.qrToken)
        .then((res) => {
          applyTableSession(res);
        })
        .catch((err) => {
          setQrExchangeError(
            err instanceof Error
              ? err.message
              : 'This QR code is invalid, revoked, or has been rotated.'
          );
        })
        .finally(() => {
          setQrExchangeLoading(false);
        });
    } else if (resolved.autostart) {
      window.history.replaceState({}, document.title, '/client');
      setSpace('client');
      setQrExchangeLoading(true);
      setQrExchangeError(null);
      api
        .openDemoShowcaseSession()
        .then((res) => {
          applyTableSession(res);
        })
        .catch(() => {
          setSpace('portal');
        })
        .finally(() => {
          setQrExchangeLoading(false);
        });
    } else {
      setQrExchangeLoading(false);
    }
  }, [applyTableSession, initialPaymentState.pending]);

  useEffect(() => {
    if (staffToken && staffRefreshToken && staffUser) {
      writeStoredStaffSession({
        accessToken: staffToken,
        refreshToken: staffRefreshToken,
        user: staffUser,
        accessibleCafes,
      });
    } else {
      writeStoredStaffSession(null);
    }
  }, [staffToken, staffRefreshToken, staffUser, accessibleCafes]);

  // Restore persisted localStorage state BEFORE refreshing public cafés or verifying staff session
  useEffect(() => {
    let cancelled = false;
    const bootstrap = async () => {
      const rawState = window.localStorage.getItem(PERSISTENT_STATE_STORAGE_KEY);
      if (rawState) {
        try {
          const parsed = JSON.parse(rawState);
          if (parsed?.state) {
            const res = await api.restoreState(parsed.state).catch(() => null);
            if (!cancelled && res?.restored) {
              // Persist back any schema migrations applied during restore (e.g. one-time handover)
              await syncStateToLocalStorage();
            }
          }
        } catch {
          // Ignore malformed local snapshot
        }
      } else {
        await syncStateToLocalStorage();
      }

      if (cancelled) return;
      await refreshPublicCafes();

      if (cancelled || !initialStaffSession?.accessToken) return;
      try {
        const res = await api.getMe(initialStaffSession.accessToken);
        if (cancelled) return;
        if ((res.user as any).is_active === 0) {
          writeStoredStaffSession(null);
          setStaffToken(null);
          setStaffRefreshToken(null);
          setStaffUser(null);
          setAccessibleCafes([]);
          setHandoverCredentials(null);
          const curLang = readStoredStaffLang();
          setStaffAuthNotice((STAFF_AUTH_I18N[curLang] ?? STAFF_AUTH_I18N.en).sessionRevokedNotice);
          return;
        }
        setStaffUser(res.user);
        setAccessibleCafes(res.accessibleCafes);
      } catch {
        if (cancelled) return;
        writeStoredStaffSession(null);
        setStaffToken(null);
        setStaffRefreshToken(null);
        setStaffUser(null);
        setAccessibleCafes([]);
        setHandoverCredentials(null);
        const curLang = readStoredStaffLang();
        setStaffAuthNotice((STAFF_AUTH_I18N[curLang] ?? STAFF_AUTH_I18N.en).sessionRevokedNotice);
      }
    };
    bootstrap();
    return () => {
      cancelled = true;
    };
  }, [initialStaffSession, refreshPublicCafes]);

  // Automatic token refresh timer while staff is signed in
  useEffect(() => {
    if (!staffRefreshToken) return;
    const timer = window.setInterval(async () => {
      try {
        const refreshed = await api.refreshSession(staffRefreshToken);
        setStaffToken(refreshed.accessToken);
        setStaffRefreshToken(refreshed.refreshToken);
      } catch {
        writeStoredStaffSession(null);
        setStaffToken(null);
        setStaffRefreshToken(null);
        setStaffUser(null);
        setAccessibleCafes([]);
      }
    }, 10 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [staffRefreshToken]);

  const handleSessionRevoked = useCallback(() => {
    writeStoredStaffSession(null);
    setStaffToken(null);
    setStaffRefreshToken(null);
    setStaffUser(null);
    setAccessibleCafes([]);
    setCreateCafeOpen(false);
    setChangePasswordOpen(false);
    setHandoverCredentials(null);
    setStaffAuthNotice((STAFF_AUTH_I18N[staffLang] ?? STAFF_AUTH_I18N.en).sessionRevokedNotice);
  }, [staffLang]);

  const handleSignOut = async () => {
    if (staffToken) {
      await api.logout(staffToken).catch(() => undefined);
    }
    writeStoredStaffSession(null);
    setStaffToken(null);
    setStaffRefreshToken(null);
    setStaffUser(null);
    setAccessibleCafes([]);
    setCreateCafeOpen(false);
    setChangePasswordOpen(false);
    setHandoverCredentials(null);
    setStaffAuthNotice(null);
    if (space === 'staff') {
      navigateSpace('staff', 'admin');
    }
  };

  const handleSwitchStaffCafe = useCallback(
    async (restaurantId: string) => {
      if (!staffToken || switchingCafe) return;
      if (staffUser?.restaurantId === restaurantId) return;
      setSwitchingCafe(true);
      try {
        const res = await api.switchStaffCafe(staffToken, restaurantId);
        setStaffToken(res.accessToken);
        setStaffRefreshToken(res.refreshToken);
        setStaffUser(res.user);
        setAccessibleCafes(res.accessibleCafes);
      } finally {
        setSwitchingCafe(false);
      }
    },
    [staffToken, staffUser?.restaurantId, switchingCafe]
  );

  const handleStartCafeSession = useCallback(
    async (cafeId: string, tableId?: string) => {
      setQrExchangeError(null);
      const res = await api.openCafeGuestSession(cafeId, tableId);
      setSelectedClientCafeId(cafeId);
      setSelectedClientTableId(res.session.tableId);
      applyTableSession(res);
      if (space !== 'split') {
        navigateSpace('client');
      }
    },
    [applyTableSession, navigateSpace, space]
  );

  const handleStartSelectedOrDemoSession = async () => {
    setQrExchangeError(null);
    const chosenCafe =
      publicCafes.find((c) => c.id === selectedClientCafeId) ?? publicCafes[0] ?? null;
    if (chosenCafe) {
      const chosenTable =
        chosenCafe.tables.find((t) => t.id === selectedClientTableId) ?? chosenCafe.tables[0];
      await handleStartCafeSession(chosenCafe.id, chosenTable?.id);
      return;
    }
    const res = await api.openDemoShowcaseSession();
    applyTableSession(res);
    if (space !== 'split') {
      navigateSpace('client');
    }
  };

  const handleExchangeQrToken = async (qrToken: string) => {
    setQrExchangeError(null);
    const res = await api.exchangeQrToken(qrToken);
    applyTableSession(res);
    if (space !== 'split') {
      navigateSpace('client');
    }
  };

  const handleResetTableSession = useCallback(() => {
    setTableToken(null);
    setTableSession(null);
    setTableRestaurant(null);
    writeTabTableSession(null);
    setQrExchangeError(null);
  }, []);

  const handleSessionRenewed = useCallback((newToken: string, newExpiresAt: string) => {
    setTableToken(newToken);
    setTableSession((prev) => {
      const next = prev ? { ...prev, expiresAt: newExpiresAt } : null;
      if (next && tableRestaurant) {
        writeTabTableSession({ sessionToken: newToken, session: next, restaurant: tableRestaurant });
      }
      return next;
    });
  }, [tableRestaurant]);

  const handleSessionInvalidated = useCallback(() => {
    setTableToken(null);
    setTableSession(null);
    writeTabTableSession(null);
  }, []);

  const handleStaffUserUpdated = useCallback(
    (patch: Partial<StaffUser>) => {
      setStaffUser((prev) => (prev ? { ...prev, ...patch } : prev));
      if (staffToken && !staffUser?.mustChangePassword) {
        api
          .getAccessibleCafes(staffToken)
          .then((res) => setAccessibleCafes(res.cafes))
          .catch(() => undefined);
      }
    },
    [staffToken, staffUser?.mustChangePassword]
  );

  const handlePaymentReturnHandled = useCallback(() => {
    clearStoredPaymentReturnSession();
    setPendingPaymentReturn(null);
  }, []);

  const openSignInDefault = () => {
    setLoginContextHint(null);
    setPendingCreateCafeAfterAuth(false);
    setLoginOpen(true);
  };

  const handleRequestCreateCafe = () => {
    if (staffUser?.role === 'SUPER_ADMIN' && staffToken) {
      setCreateCafeOpen(true);
      return;
    }
    setLoginContextHint(null);
    setPendingCreateCafeAfterAuth(true);
    setLoginOpen(true);
  };

  const selectedGuestCafeName =
    (publicCafes.find((c) => c.id === selectedClientCafeId) ?? publicCafes[0])?.name ?? null;
  const mustSetInitialPassword = Boolean(staffToken && staffUser?.mustChangePassword);
  const showPasswordChangeGate = mustSetInitialPassword && space === 'staff';
  const showSplitPasswordGate = mustSetInitialPassword && space === 'split';

  const handleEnterSplitSpace = useCallback(() => {
    refreshPublicCafes();
    const targetStaffView: StaffSubView = staffUser
      ? getDefaultStaffSubView(staffUser.role)
      : 'kitchen';
    navigateSpace('split', targetStaffView);
  }, [navigateSpace, refreshPublicCafes, staffUser]);

  const handleStaffSubViewChange = useCallback(
    (target: StaffSubView) => {
      if (space === 'split') {
        setStaffView(target);
      } else {
        navigateSpace('staff', target);
      }
    },
    [navigateSpace, space]
  );

  const renderClientMenu = () => (
    <CustomerMenuView
      tableToken={tableToken}
      session={tableSession}
      restaurant={tableRestaurant}
      publicCafes={publicCafes}
      selectedCafeId={selectedClientCafeId}
      selectedTableId={selectedClientTableId}
      onSelectCafeId={(cafeId) => {
        setSelectedClientCafeId(cafeId);
        const nextCafe = publicCafes.find((c) => c.id === cafeId);
        setSelectedClientTableId(nextCafe?.tables[0]?.id ?? '');
      }}
      onSelectTableId={setSelectedClientTableId}
      onStartCafeSession={handleStartCafeSession}
      lang={activeGuestLang}
      onChangeLang={handleChangeGuestLang}
      initialQrLoading={qrExchangeLoading}
      initialQrError={qrExchangeError}
      pendingPaymentReturn={pendingPaymentReturn}
      onPaymentReturnHandled={handlePaymentReturnHandled}
      onSessionRenewed={handleSessionRenewed}
      onSessionInvalidated={handleSessionInvalidated}
      onRestaurantUpdated={(nextRest) => {
        setTableRestaurant(nextRest);
        if (tableToken && tableSession) {
          writeTabTableSession({
            sessionToken: tableToken,
            session: tableSession,
            restaurant: nextRest,
          });
        }
      }}
      onStartDemoSession={handleStartSelectedOrDemoSession}
      onExchangeQrToken={handleExchangeQrToken}
      onOpenTablePicker={handleResetTableSession}
      stickyBarOffset={space === 'split' ? 'pane' : 'page'}
    />
  );

  const renderStaffActiveView = () => {
    if (showSplitPasswordGate && staffToken && staffUser) {
      return (
        <SetInitialPasswordView
          lang={staffLang}
          staffToken={staffToken}
          staffUser={staffUser}
          onPasswordSet={(payload) => {
            setStaffToken(payload.accessToken);
            setStaffRefreshToken(payload.refreshToken);
            setStaffUser(payload.user);
            setAccessibleCafes(payload.accessibleCafes);
            setStaffAuthNotice(null);
            setStaffView(getDefaultStaffSubView(payload.user.role));
          }}
          onSignOut={handleSignOut}
        />
      );
    }

    if (staffView === 'kitchen') {
      return (
        <KitchenView
          mode="kitchen"
          lang={staffLang}
          staffToken={staffToken}
          staffUser={staffUser}
          onOpenSignIn={openSignInDefault}
          onOpenChangePassword={() => setChangePasswordOpen(true)}
          onNavigateStaffView={handleStaffSubViewChange}
          onSessionRevoked={handleSessionRevoked}
        />
      );
    }

    if (staffView === 'floor') {
      return (
        <KitchenView
          mode="floor"
          lang={staffLang}
          staffToken={staffToken}
          staffUser={staffUser}
          onOpenSignIn={openSignInDefault}
          onOpenChangePassword={() => setChangePasswordOpen(true)}
          onNavigateStaffView={handleStaffSubViewChange}
          onSessionRevoked={handleSessionRevoked}
        />
      );
    }

    return (
      <AdminConsoleView
        lang={staffLang}
        staffToken={staffToken}
        staffUser={staffUser}
        accessibleCafes={accessibleCafes}
        switchingCafe={switchingCafe}
        onSwitchStaffCafe={handleSwitchStaffCafe}
        onOpenCreateCafe={handleRequestCreateCafe}
        cafesRefreshKey={cafesRefreshKey}
        onCafesChanged={async () => {
          await refreshPublicCafes();
          if (staffToken) {
            const res = await api.getAccessibleCafes(staffToken).catch(() => null);
            if (res) setAccessibleCafes(res.cafes);
          }
        }}
        initialTab={requestedAdminTab}
        onInitialTabConsumed={() => setRequestedAdminTab(null)}
        onOpenSignIn={openSignInDefault}
        onOpenChangePassword={() => setChangePasswordOpen(true)}
        onNavigateStaffView={handleStaffSubViewChange}
        onSessionRevoked={handleSessionRevoked}
        onOpenTableSession={(payload) => {
          applyTableSession(payload);
          if (space !== 'split') {
            navigateSpace('client');
          }
        }}
        onStaffUserUpdated={handleStaffUserUpdated}
        handoverCredentials={handoverCredentials}
        onShowHandoverCredentials={setHandoverCredentials}
        onDismissHandoverCredentials={() => setHandoverCredentials(null)}
      />
    );
  };

  return (
    <div className="min-h-screen bg-[#F8F7F4] text-[#18181B]">
      <TopBar
        space={space}
        staffView={staffView}
        lockedForPasswordChange={showPasswordChangeGate}
        onEnterPortal={() => {
          refreshPublicCafes();
          navigateSpace('portal');
        }}
        onEnterClientSpace={() => {
          refreshPublicCafes();
          navigateSpace('client');
        }}
        onEnterStaffSpace={(subView) => navigateSpace('staff', subView)}
        onEnterSplitSpace={handleEnterSplitSpace}
        onResetTableSession={handleResetTableSession}
        onStartDemoSession={handleStartSelectedOrDemoSession}
        staffUser={staffUser}
        accessibleCafes={accessibleCafes}
        switchingCafe={switchingCafe}
        onSwitchStaffCafe={handleSwitchStaffCafe}
        selectedGuestCafeName={selectedGuestCafeName}
        hasTableSession={Boolean(tableSession)}
        guestLang={activeGuestLang}
        staffLang={staffLang}
        onChangeStaffLang={handleChangeStaffLang}
        onOpenSignIn={openSignInDefault}
        onSignOut={handleSignOut}
      />

      {showPasswordChangeGate && staffToken && staffUser && (
        <SetInitialPasswordView
          lang={staffLang}
          staffToken={staffToken}
          staffUser={staffUser}
          onPasswordSet={(payload) => {
            setStaffToken(payload.accessToken);
            setStaffRefreshToken(payload.refreshToken);
            setStaffUser(payload.user);
            setAccessibleCafes(payload.accessibleCafes);
            setStaffAuthNotice(null);
            navigateSpace('staff', getDefaultStaffSubView(payload.user.role));
          }}
          onSignOut={handleSignOut}
        />
      )}

      {!showPasswordChangeGate && space === 'portal' && (
        <WorkspaceHub
          staffUser={staffUser}
          accessibleCafes={accessibleCafes}
          switchingCafe={switchingCafe}
          onSwitchStaffCafe={handleSwitchStaffCafe}
          publicCafes={publicCafes}
          selectedClientCafeId={selectedClientCafeId}
          selectedClientTableId={selectedClientTableId}
          onSelectClientCafeId={(cafeId) => {
            setSelectedClientCafeId(cafeId);
            const nextCafe = publicCafes.find((c) => c.id === cafeId);
            setSelectedClientTableId(nextCafe?.tables[0]?.id ?? '');
          }}
          onSelectClientTableId={setSelectedClientTableId}
          onStartCafeSession={handleStartCafeSession}
          onRequestCreateCafe={handleRequestCreateCafe}
          onOpenManageCafes={() => {
            setRequestedAdminTab('cafes');
            navigateSpace('staff', 'admin');
          }}
          tableSession={tableSession}
          onStartTableSession={applyTableSession}
          onOpenSignIn={openSignInDefault}
          onEnterClientSpace={() => navigateSpace('client')}
          onEnterStaffSpace={(subView) => navigateSpace('staff', subView)}
          onEnterSplitSpace={handleEnterSplitSpace}
        />
      )}

      {space === 'client' && renderClientMenu()}

      {space === 'split' && (
        <SplitWorkspaceView
          staffLang={staffLang}
          staffUser={staffUser}
          staffView={staffView}
          onChangeStaffView={handleStaffSubViewChange}
          tableSession={tableSession}
          tableRestaurant={tableRestaurant}
          clientPane={renderClientMenu()}
          staffPane={
            <>
              {staffAuthNotice && (
                <div className="mx-auto mt-3 max-w-7xl px-3 sm:px-4">
                  <div
                    role="alert"
                    data-testid="staff-auth-notice"
                    className="flex items-center justify-between gap-3 rounded-lg border border-[#DC2626]/25 bg-[#DC2626]/5 px-4 py-2.5 text-sm text-[#B91C1C]"
                  >
                    <span>{staffAuthNotice}</span>
                    <button
                      type="button"
                      onClick={() => setStaffAuthNotice(null)}
                      className="text-xs font-semibold underline"
                    >
                      ×
                    </button>
                  </div>
                </div>
              )}
              {renderStaffActiveView()}
            </>
          }
        />
      )}

      {!showPasswordChangeGate && staffAuthNotice && space === 'staff' && (
        <div className="mx-auto mt-4 max-w-7xl px-4 sm:px-6">
          <div
            role="alert"
            data-testid="staff-auth-notice"
            className="flex items-center justify-between gap-3 rounded-lg border border-[#DC2626]/25 bg-[#DC2626]/5 px-4 py-2.5 text-sm text-[#B91C1C]"
          >
            <span>{staffAuthNotice}</span>
            <button
              type="button"
              onClick={() => setStaffAuthNotice(null)}
              className="text-xs font-semibold underline"
            >
              ×
            </button>
          </div>
        </div>
      )}

      {!showPasswordChangeGate && space === 'staff' && renderStaffActiveView()}

      <StaffLoginModal
        open={loginOpen}
        lang={staffLang}
        contextHint={loginContextHint}
        onClose={() => {
          setLoginOpen(false);
          setLoginContextHint(null);
          setPendingCreateCafeAfterAuth(false);
        }}
        onAuthenticated={async (payload) => {
          setStaffAuthNotice(null);
          setStaffToken(payload.accessToken);
          setStaffRefreshToken(payload.refreshToken);
          setStaffUser(payload.user);
          if (payload.accessibleCafes) {
            setAccessibleCafes(payload.accessibleCafes);
          } else if (!payload.user.mustChangePassword) {
            const res = await api.getAccessibleCafes(payload.accessToken).catch(() => null);
            if (res) setAccessibleCafes(res.cafes);
          }
          const roleTarget: StaffSubView = getDefaultStaffSubView(payload.user.role);
          if (space === 'split') {
            setStaffView(roleTarget);
          } else {
            navigateSpace('staff', roleTarget);
          }
          if (
            pendingCreateCafeAfterAuth &&
            payload.user.role === 'SUPER_ADMIN' &&
            !payload.user.mustChangePassword
          ) {
            setRequestedAdminTab('cafes');
            setCreateCafeOpen(true);
          }
          setPendingCreateCafeAfterAuth(false);
          setLoginContextHint(null);
        }}
      />

      <ChangePasswordModal
        open={changePasswordOpen}
        lang={staffLang}
        staffToken={staffToken}
        onClose={() => setChangePasswordOpen(false)}
        onPasswordChanged={(payload) => {
          setStaffToken(payload.accessToken);
          setStaffRefreshToken(payload.refreshToken);
          setStaffUser(payload.user);
          setAccessibleCafes(payload.accessibleCafes);
        }}
      />

      <CreateCafeModal
        open={createCafeOpen}
        lang={staffLang}
        staffToken={staffToken}
        onClose={() => setCreateCafeOpen(false)}
        onCreated={async (
          createdCafe,
          createdStaffEmail,
          createdStaffName,
          temporaryAdminPassword
        ) => {
          if (temporaryAdminPassword && createdStaffEmail) {
            setHandoverCredentials({
              cafeName: createdCafe.name,
              adminName: createdStaffName,
              adminEmail: createdStaffEmail,
              temporaryPassword: temporaryAdminPassword,
            });
          }
          setCafesRefreshKey((k) => k + 1);
          await refreshPublicCafes();
          setSelectedClientCafeId(createdCafe.id);
          await handleSwitchStaffCafe(createdCafe.id);
          setRequestedAdminTab('cafes');
          navigateSpace('staff', 'admin');
        }}
      />
    </div>
  );
}

