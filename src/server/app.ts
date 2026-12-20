import fs from 'node:fs';
import http from 'node:http';
import type Database from 'better-sqlite3';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { createDatabase, exportDatabaseState, restoreDatabaseState } from './db.ts';
import { loadConfig, type AppConfig } from './env.ts';
import { AppError, errorMiddleware } from './errors.ts';
import { createRateLimiters } from './rateLimit.ts';
import { ensureAllRestaurantsHaveSettings } from './restaurantConfig.ts';
import { createAdminRouter } from './routes/adminRoutes.ts';
import { createAuthRouter } from './routes/authRoutes.ts';
import { createCustomerRouter } from './routes/customerRoutes.ts';
import {
  ensureBrokenProductImagesFixed,
  ensureExistingCafeAdminsHandover,
  ensureLanguageTranslationsBackfill,
  ensureLoyaltyBackfill,
  ensurePlatformOwnerSeeded,
  ensureStep3CatalogExpansion,
  ensureTableQrTokensBackfilled,
  seedDemoDataIfEmpty,
  type SeededArtifacts,
} from './seed.ts';
import { createRealtimeHub, type RealtimeHub } from './socket.ts';

export interface SmartMenuRuntime {
  app: Express;
  httpServer: http.Server;
  db: Database.Database;
  hub: RealtimeHub;
  config: AppConfig;
  limiters: ReturnType<typeof createRateLimiters>;
  seeded: SeededArtifacts | null;
  close: () => Promise<void>;
}

export function createSmartMenuServer(options?: {
  configOverrides?: Record<string, string | undefined>;
  limiterOverrides?: Parameters<typeof createRateLimiters>[0];
  seed?: boolean;
  applyCafeAdminHandover?: boolean;
  initialOwnerPassword?: string;
}): SmartMenuRuntime {
  const config = loadConfig(options?.configOverrides);
  const db = createDatabase(config.dbPath, config.nodeEnv);
  const resolvedInitialOwnerPassword =
    options?.initialOwnerPassword ??
    (config.nodeEnv === 'test' ? undefined : process.env.INITIAL_OWNER_PASSWORD?.trim() || undefined);
  const seeded =
    options?.seed === false ? null : seedDemoDataIfEmpty(db, resolvedInitialOwnerPassword);
  if (options?.seed !== false) {
    ensureLoyaltyBackfill(db);
    ensurePlatformOwnerSeeded(db, resolvedInitialOwnerPassword);
  }
  const shouldApplyHandover = options?.applyCafeAdminHandover ?? config.nodeEnv !== 'test';
  if (shouldApplyHandover) {
    ensureExistingCafeAdminsHandover(db);
  }
  ensureAllRestaurantsHaveSettings(db);
  ensureLanguageTranslationsBackfill(db);
  ensureStep3CatalogExpansion(db);
  ensureTableQrTokensBackfilled(db);
  const limiters = createRateLimiters(options?.limiterOverrides);

  const uploadsDir = config.uploadsDir;
  fs.mkdirSync(uploadsDir, { recursive: true });
  ensureBrokenProductImagesFixed(db, uploadsDir);

  const app = express();
  app.set('trust proxy', 1);

  // Security headers (CSP configured compatibly for Vite/React preview & fonts)
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    })
  );

  // Explicit CORS allowlist (never wildcard with credentials, never reflect arbitrary Origin)
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      if (config.allowedOrigins.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader(
          'Access-Control-Allow-Methods',
          'GET, POST, PATCH, PUT, DELETE, OPTIONS'
        );
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Content-Type, Authorization, Idempotency-Key'
        );
      } else if (req.method === 'OPTIONS') {
        res.status(403).json({
          error: { code: 'CORS_FORBIDDEN', message: 'Origin not allowed' },
        });
        return;
      }
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '6mb' }));
  app.use('/uploads', express.static(uploadsDir));

  const httpServer = http.createServer(app);
  const hub = createRealtimeHub(httpServer, db, config.jwtSecret, config.allowedOrigins);

  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok', uptimeSeconds: Math.floor(process.uptime()) });
  });

  app.get('/ready', (_req, res) => {
    try {
      db.prepare('SELECT 1').get();
      res.status(200).json({ status: 'ready', database: 'connected' });
    } catch {
      res.status(503).json({ status: 'unavailable', database: 'error' });
    }
  });

  app.get('/api/persistence/export', (_req, res) => {
    try {
      const state = exportDatabaseState(db);
      const ordersCount = (state.orders as any[]).length;
      const cafesCount = (state.restaurants as any[]).length;
      const productsCount = (state.products as any[]).length;
      const staffCount = (state.users as any[]).length;
      res.status(200).json({
        state,
        counts: { orders: ordersCount, cafes: cafesCount, products: productsCount, staff: staffCount },
        lastSavedAt: new Date().toISOString(),
      });
    } catch (err) {
      res.status(500).json({ error: { code: 'EXPORT_FAILED', message: err instanceof Error ? err.message : 'Failed to export state' } });
    }
  });

  app.post('/api/persistence/restore', (req, res) => {
    try {
      const { state } = req.body;
      const restored = restoreDatabaseState(db, state);
      if (restored && options?.seed !== false) {
        ensurePlatformOwnerSeeded(db, resolvedInitialOwnerPassword);
      }
      if (restored && shouldApplyHandover) {
        ensureExistingCafeAdminsHandover(db);
      }
      res.status(200).json({ restored });
    } catch (err) {
      res.status(500).json({ error: { code: 'RESTORE_FAILED', message: err instanceof Error ? err.message : 'Failed to restore state' } });
    }
  });

  app.use('/api/auth', createAuthRouter(db, config.jwtSecret, limiters, () => hub));
  app.use('/api', createCustomerRouter(db, config.jwtSecret, limiters, () => hub));
  app.use(
    '/api/admin',
    createAdminRouter(
      db,
      config.jwtSecret,
      limiters,
      () => hub,
      uploadsDir
    )
  );

  app.use('/api', (_req, _res, next) => {
    next(new AppError(404, 'ROUTE_NOT_FOUND', 'API endpoint not found'));
  });

  app.use(errorMiddleware);

  return {
    app,
    httpServer,
    db,
    hub,
    config,
    limiters,
    seeded,
    async close() {
      await hub.close();
      await new Promise<void>((resolve) => {
        if (httpServer.listening) {
          httpServer.close(() => resolve());
        } else {
          resolve();
        }
      });
      try {
        if (config.dbPath !== ':memory:') {
          db.pragma('wal_checkpoint(TRUNCATE)');
        }
      } catch {
        // Best-effort checkpoint during shutdown
      }
      db.close();
    },
  };
}
