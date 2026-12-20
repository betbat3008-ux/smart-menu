import type { Server as HttpServer } from 'node:http';
import type Database from 'better-sqlite3';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import type { StaffRole } from '../shared/orderRules.ts';
import { verifyStaffToken, verifyTableToken } from './auth.ts';
import { logWarn } from './logger.ts';
import { resolveUserRestaurantAccess } from './tenantAccess.ts';

export interface SocketIdentity {
  tokenType: 'staff' | 'table';
  restaurantId: string;
  userId?: string;
  role?: StaffRole;
  tokenVersion?: number;
  sessionId?: string;
  tableId?: string;
}

export interface OrderBroadcastDto {
  id: string;
  restaurantId: string;
  tableId: string;
  tableLabel: string;
  tableSessionId: string;
  orderNumber: number;
  status: string;
  paymentMethod?: 'CASH_ON_DELIVERY' | 'CARD_ON_DELIVERY' | 'DEMO_CARD' | 'ONLINE_CARD';
  paymentStatus?: 'UNPAID' | 'PENDING' | 'PAID' | 'FAILED';
  paymentGateway?: 'KONNECT' | 'STRIPE' | null;
  paymentReference?: string | null;
  paymentUpdatedAt?: string | null;
  totalCents: number;
  customerNotes: string;
  orderingMode?: 'DINE_IN' | 'TAKEAWAY' | 'PICKUP' | 'DELIVERY';
  customerName?: string;
  customerPhone?: string;
  pickupInfo?: string;
  currencySnapshot?: string;
  vatRatePercent?: number;
  serviceFeeRatePercent?: number;
  taxCents?: number;
  serviceFeeCents?: number;
  preTaxCents?: number;
  estimatedPrepMinutes: number;
  loyaltyAccountId?: string | null;
  loyaltyPointsEarned?: number;
  loyaltyPointsRedeemed?: number;
  createdAt: string;
  updatedAt: string;
  readyAt: string | null;
  items: Array<{
    id: string;
    productId: string;
    productName: string;
    unitPriceCents: number;
    quantity: number;
    notes: string;
    lineTotalCents: number;
    prepMinutes: number;
    isLoyaltyReward?: boolean;
    modifiers?: Array<{
      group: 'size' | 'milk' | 'temperature' | 'extraShot' | 'extraSyrup';
      optionId: string;
      name: string;
      priceCents: number;
    }>;
  }>;
}

export interface RealtimeHub {
  io: SocketIOServer;
  emitOrderCreated: (order: OrderBroadcastDto) => void;
  emitOrderUpdated: (order: OrderBroadcastDto) => void;
  emitMenuUpdated: (restaurantId: string) => void;
  emitSettingsUpdated: (restaurantId: string) => void;
  disconnectStaffUser: (userId: string) => void;
  disconnectTableSession: (sessionId: string) => void;
  close: () => Promise<void>;
}

export function createRealtimeHub(
  httpServer: HttpServer,
  db: Database.Database,
  jwtSecret: string,
  allowedOrigins: string[]
): RealtimeHub {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error('Origin not allowed by Socket.IO CORS policy'));
      },
      methods: ['GET', 'POST'],
      credentials: false,
    },
    transports: ['websocket', 'polling'],
  });

  const validateSocketToken = (token: unknown): SocketIdentity | null => {
    if (typeof token !== 'string' || !token.trim()) return null;

    const staff = verifyStaffToken(jwtSecret, token);
    if (staff && staff.restaurantId) {
      const user = db
        .prepare(
          `SELECT id, restaurant_id, role, is_active, token_version, must_change_password FROM users WHERE id = ?`
        )
        .get(staff.sub) as
        | {
            id: string;
            restaurant_id: string | null;
            role: StaffRole;
            is_active: number;
            token_version: number;
            must_change_password: number;
          }
        | undefined;
      if (
        !user ||
        user.is_active !== 1 ||
        user.token_version !== staff.tokenVersion ||
        user.must_change_password === 1
      ) {
        return null;
      }
      const access = resolveUserRestaurantAccess(db, user, staff.restaurantId);
      if (!access.allowed || !access.restaurantId || access.role !== staff.role) {
        return null;
      }
      return {
        tokenType: 'staff',
        restaurantId: access.restaurantId,
        userId: user.id,
        role: access.role,
        tokenVersion: user.token_version,
      };
    }

    const table = verifyTableToken(jwtSecret, token);
    if (table) {
      const session = db
        .prepare(
          `SELECT ts.id, ts.restaurant_id, ts.table_id, ts.expires_at, ts.ended_at, t.is_active AS table_active
           FROM table_sessions ts
           JOIN tables t ON t.id = ts.table_id AND t.restaurant_id = ts.restaurant_id
           WHERE ts.id = ? AND ts.restaurant_id = ? AND ts.table_id = ?`
        )
        .get(table.sub, table.restaurantId, table.tableId) as
        | {
            id: string;
            restaurant_id: string;
            table_id: string;
            expires_at: string;
            ended_at: string | null;
            table_active: number;
          }
        | undefined;

      if (
        !session ||
        session.ended_at !== null ||
        session.table_active !== 1 ||
        new Date(session.expires_at).getTime() <= Date.now()
      ) {
        return null;
      }

      return {
        tokenType: 'table',
        restaurantId: session.restaurant_id,
        sessionId: session.id,
        tableId: session.table_id,
      };
    }

    return null;
  };

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    const identity = validateSocketToken(token);
    if (!identity) {
      next(new Error('UNAUTHORIZED'));
      return;
    }
    socket.data.identity = identity;
    next();
  });

  const revalidateSocket = (socket: Socket): boolean => {
    const id = socket.data.identity as SocketIdentity | undefined;
    if (!id) return false;
    if (id.tokenType === 'staff' && id.userId) {
      const user = db
        .prepare(`SELECT is_active, token_version, must_change_password FROM users WHERE id = ?`)
        .get(id.userId) as
        | { is_active: number; token_version: number; must_change_password: number }
        | undefined;
      if (
        !user ||
        user.is_active !== 1 ||
        user.token_version !== id.tokenVersion ||
        user.must_change_password === 1
      ) {
        return false;
      }
      return true;
    }
    if (id.tokenType === 'table' && id.sessionId) {
      const session = db
        .prepare(`SELECT ended_at, expires_at FROM table_sessions WHERE id = ?`)
        .get(id.sessionId) as { ended_at: string | null; expires_at: string } | undefined;
      if (
        !session ||
        session.ended_at !== null ||
        new Date(session.expires_at).getTime() <= Date.now()
      ) {
        return false;
      }
      return true;
    }
    return false;
  };

  io.on('connection', (socket) => {
    const identity = socket.data.identity as SocketIdentity;

    // Rooms are ALWAYS derived server-side from verified identity
    if (identity.tokenType === 'staff') {
      socket.join(`r:${identity.restaurantId}`);
    } else if (identity.tokenType === 'table' && identity.sessionId) {
      socket.join(`t:${identity.sessionId}`);
      socket.join(`menu:${identity.restaurantId}`);
    }

    // Explicitly reject any client attempt to join arbitrary rooms
    socket.on('join', (...args: unknown[]) => {
      if (args.length > 0) {
        logWarn('socket_arbitrary_room_join_rejected', {
          tokenType: identity.tokenType,
          restaurantId: identity.restaurantId,
        });
        socket.emit('error:rejected', {
          code: 'FORBIDDEN_ROOM',
          message: 'Room selection is controlled by the server',
        });
      }
    });

    socket.on('resync', () => {
      if (!revalidateSocket(socket)) {
        socket.emit('error:rejected', {
          code: 'UNAUTHORIZED',
          message: 'Session revoked or expired',
        });
        socket.disconnect(true);
        return;
      }
      socket.emit('resync:ack', {
        tokenType: identity.tokenType,
        restaurantId: identity.restaurantId,
      });
    });
  });

  // Periodic revalidation so revoked staff or closed/expired table sessions cannot linger
  const revalidationTimer = setInterval(() => {
    for (const [, socket] of io.sockets.sockets) {
      if (!revalidateSocket(socket)) {
        socket.emit('session:revoked', { code: 'SESSION_REVOKED' });
        socket.disconnect(true);
      }
    }
  }, 15_000);
  revalidationTimer.unref();

  return {
    io,
    emitOrderCreated(order) {
      io.to(`r:${order.restaurantId}`).emit('order:created', order);
      io.to(`t:${order.tableSessionId}`).emit('order:created', order);
    },
    emitOrderUpdated(order) {
      io.to(`r:${order.restaurantId}`).emit('order:updated', order);
      io.to(`t:${order.tableSessionId}`).emit('order:updated', order);
    },
    emitMenuUpdated(restaurantId) {
      const payload = { restaurantId, updatedAt: new Date().toISOString() };
      io.to(`r:${restaurantId}`).emit('menu:updated', payload);
      io.to(`menu:${restaurantId}`).emit('menu:updated', payload);
    },
    emitSettingsUpdated(restaurantId) {
      const payload = { restaurantId, updatedAt: new Date().toISOString() };
      io.to(`r:${restaurantId}`).emit('settings:updated', payload);
      io.to(`menu:${restaurantId}`).emit('settings:updated', payload);
    },
    disconnectStaffUser(userId) {
      for (const [, socket] of io.sockets.sockets) {
        const id = socket.data.identity as SocketIdentity | undefined;
        if (id?.tokenType === 'staff' && id.userId === userId) {
          socket.emit('session:revoked', { code: 'TOKEN_REVOKED' });
          socket.disconnect(true);
        }
      }
    },
    disconnectTableSession(sessionId) {
      for (const [, socket] of io.sockets.sockets) {
        const id = socket.data.identity as SocketIdentity | undefined;
        if (id?.tokenType === 'table' && id.sessionId === sessionId) {
          socket.emit('session:revoked', { code: 'SESSION_CLOSED' });
          socket.disconnect(true);
        }
      }
    },
    close() {
      clearInterval(revalidationTimer);
      return new Promise((resolve) => {
        io.close(() => resolve());
      });
    },
  };
}
