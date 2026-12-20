import type Database from 'better-sqlite3';
import type { NextFunction, Request, Response } from 'express';
import type { StaffRole } from '../shared/orderRules.ts';
import { verifyStaffToken, verifyTableToken } from './auth.ts';
import { AppError } from './errors.ts';
import { resolveUserRestaurantAccess } from './tenantAccess.ts';

export interface VerifiedStaffContext {
  userId: string;
  email: string;
  name: string;
  role: StaffRole;
  restaurantId: string | null;
  tokenVersion: number;
  mustChangePassword: boolean;
}

export interface VerifiedTableContext {
  sessionId: string;
  restaurantId: string;
  tableId: string;
  tableLabel: string;
}

declare global {
  namespace Express {
    interface Request {
      staff?: VerifiedStaffContext;
      tableSession?: VerifiedTableContext;
    }
  }
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

export function createAuthMiddleware(db: Database.Database, jwtSecret: string) {
  const requireStaffAuth = (req: Request, _res: Response, next: NextFunction) => {
    const token = extractBearerToken(req);
    if (!token) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    const payload = verifyStaffToken(jwtSecret, token);
    if (!payload) {
      next(new AppError(401, 'INVALID_TOKEN', 'Invalid or expired staff token'));
      return;
    }

    const user = db
      .prepare(
        `SELECT id, restaurant_id, email, name, role, is_active, token_version, must_change_password
         FROM users WHERE id = ?`
      )
      .get(payload.sub) as
      | {
          id: string;
          restaurant_id: string | null;
          email: string;
          name: string;
          role: StaffRole;
          is_active: number;
          token_version: number;
          must_change_password: number;
        }
      | undefined;

    if (!user || user.is_active !== 1 || user.token_version !== payload.tokenVersion) {
      next(new AppError(401, 'TOKEN_REVOKED', 'Session is disabled or revoked'));
      return;
    }

    const access = resolveUserRestaurantAccess(db, user, payload.restaurantId);
    if (!access.allowed || access.role !== payload.role) {
      next(new AppError(401, 'TOKEN_MISMATCH', 'Token claims no longer match account'));
      return;
    }

    req.staff = {
      userId: user.id,
      email: user.email,
      name: user.name,
      role: access.role,
      restaurantId: access.restaurantId,
      tokenVersion: user.token_version,
      mustChangePassword: user.must_change_password === 1,
    };
    next();
  };

  const requirePasswordChanged = (req: Request, _res: Response, next: NextFunction) => {
    if (!req.staff) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }
    if (req.staff.mustChangePassword) {
      next(
        new AppError(
          403,
          'PASSWORD_CHANGE_REQUIRED',
          'You must set a new password before accessing this resource'
        )
      );
      return;
    }
    next();
  };

  const requireRestaurantScope = (req: Request, _res: Response, next: NextFunction) => {
    if (!req.staff) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }
    if (!req.staff.restaurantId) {
      next(
        new AppError(
          403,
          'TENANT_SCOPE_REQUIRED',
          'A restaurant tenant context is required for this operation'
        )
      );
      return;
    }
    next();
  };

  const requireRole = (...allowedRoles: StaffRole[]) => {
    return (req: Request, _res: Response, next: NextFunction) => {
      if (!req.staff) {
        next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
        return;
      }
      if (!allowedRoles.includes(req.staff.role)) {
        next(new AppError(403, 'FORBIDDEN', 'Insufficient permissions for this action'));
        return;
      }
      next();
    };
  };

  const requireTableSession = (req: Request, _res: Response, next: NextFunction) => {
    const token = extractBearerToken(req);
    if (!token) {
      next(new AppError(401, 'UNAUTHORIZED', 'Table session token required'));
      return;
    }

    const payload = verifyTableToken(jwtSecret, token);
    if (!payload) {
      next(new AppError(401, 'INVALID_TABLE_TOKEN', 'Invalid or expired table session token'));
      return;
    }

    const session = db
      .prepare(
        `SELECT ts.id, ts.restaurant_id, ts.table_id, ts.expires_at, ts.ended_at, ts.ended_reason,
                t.label AS table_label, t.is_active AS table_active
         FROM table_sessions ts
         JOIN tables t ON t.id = ts.table_id AND t.restaurant_id = ts.restaurant_id
         WHERE ts.id = ? AND ts.restaurant_id = ? AND ts.table_id = ?`
      )
      .get(payload.sub, payload.restaurantId, payload.tableId) as
      | {
          id: string;
          restaurant_id: string;
          table_id: string;
          expires_at: string;
          ended_at: string | null;
          ended_reason: string | null;
          table_label: string;
          table_active: number;
        }
      | undefined;

    if (!session) {
      next(new AppError(401, 'INVALID_SESSION', 'Table session not found'));
      return;
    }

    if (session.ended_at !== null) {
      next(
        new AppError(
          409,
          'SESSION_CLOSED',
          `Table session is closed (${session.ended_reason || 'ENDED'})`
        )
      );
      return;
    }

    if (new Date(session.expires_at).getTime() <= Date.now()) {
      next(new AppError(401, 'SESSION_EXPIRED', 'Table session has expired'));
      return;
    }

    if (session.table_active !== 1) {
      next(new AppError(409, 'TABLE_INACTIVE', 'Table is currently inactive'));
      return;
    }

    req.tableSession = {
      sessionId: session.id,
      restaurantId: session.restaurant_id,
      tableId: session.table_id,
      tableLabel: session.table_label,
    };
    next();
  };

  return {
    requireStaffAuth,
    requirePasswordChanged,
    requireRestaurantScope,
    requireRole,
    requireTableSession,
  };
}
