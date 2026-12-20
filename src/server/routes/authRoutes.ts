import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { Router } from 'express';
import { z } from 'zod';
import type { StaffRole } from '../../shared/orderRules.ts';
import {
  generateCryptographicToken,
  hashOpaqueToken,
  hashPassword,
  signStaffToken,
  signTwoFactorPendingToken,
  verifyPassword,
  verifyTwoFactorPendingToken,
} from '../auth.ts';
import { writeAuditLog } from '../db.ts';
import { AppError, asyncHandler } from '../errors.ts';
import { createAuthMiddleware } from '../middleware.ts';
import { getClientIp, type createRateLimiters } from '../rateLimit.ts';
import type { RealtimeHub } from '../socket.ts';
import {
  getDefaultRestaurantIdForUser,
  listAccessibleCafesForUser,
  resolveUserRestaurantAccess,
} from '../tenantAccess.ts';
import { buildOtpAuthUri, generateTotpSecret, verifyTotpCode } from '../totp.ts';

const loginSchema = z
  .object({
    email: z.string().email().max(200),
    password: z.string().min(1).max(200),
  })
  .strict();

const twoFactorVerifySchema = z
  .object({
    pendingToken: z.string().min(10),
    code: z.string().regex(/^\d{6}$/, 'TOTP code must be 6 digits'),
  })
  .strict();

const twoFactorEnableSchema = z
  .object({
    code: z.string().regex(/^\d{6}$/, 'TOTP code must be 6 digits'),
  })
  .strict();

const refreshSchema = z
  .object({
    refreshToken: z.string().min(20),
  })
  .strict();

const forgotPasswordSchema = z
  .object({
    email: z.string().email().max(200),
  })
  .strict();

const resetPasswordSchema = z
  .object({
    token: z.string().min(20),
    newPassword: z.string().min(10).max(200),
  })
  .strict();

const switchCafeSchema = z
  .object({
    restaurantId: z.string().trim().min(1).max(80),
  })
  .strict();

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(200),
    newPassword: z.string().min(8).max(200),
  })
  .strict();

const setInitialPasswordSchema = z
  .object({
    newPassword: z.string().min(8).max(200),
  })
  .strict();

export function createAuthRouter(
  db: Database.Database,
  jwtSecret: string,
  limiters: ReturnType<typeof createRateLimiters>,
  getHub: () => RealtimeHub | null
): Router {
  const router = Router();
  const { requireStaffAuth, requirePasswordChanged } = createAuthMiddleware(db, jwtSecret);

  const issueSessionTokens = (
    user: {
      id: string;
      email: string;
      name: string;
      role: StaffRole;
      restaurant_id: string | null;
      token_version: number;
      totp_enabled: number;
      must_change_password?: number;
    },
    override?: { restaurantId: string | null; role: StaffRole }
  ) => {
    const activeRestaurantId =
      override !== undefined
        ? override.restaurantId
        : (user.restaurant_id ?? getDefaultRestaurantIdForUser(db, user));
    const effectiveRole = override?.role ?? user.role;

    const accessToken = signStaffToken(jwtSecret, {
      userId: user.id,
      role: effectiveRole,
      restaurantId: activeRestaurantId,
      tokenVersion: user.token_version,
    });
    const rawRefresh = generateCryptographicToken(32);
    const refreshId = `rt_${crypto.randomUUID()}`;
    const familyId = `fam_${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    const expiresAtIso = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    db.prepare(
      `INSERT INTO refresh_tokens (id, user_id, restaurant_id, token_hash, family_id, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      refreshId,
      user.id,
      activeRestaurantId,
      hashOpaqueToken(rawRefresh),
      familyId,
      expiresAtIso,
      nowIso
    );

    const restaurant = activeRestaurantId
      ? (db
          .prepare(
            `SELECT r.id, r.name, r.slug, r.currency, COALESCE(rs.currency_decimals, 3) AS currency_decimals
             FROM restaurants r
             LEFT JOIN restaurant_settings rs ON rs.restaurant_id = r.id
             WHERE r.id = ?`
          )
          .get(activeRestaurantId) as
          | {
              id: string;
              name: string;
              slug: string;
              currency: string;
              currency_decimals: number;
            }
          | undefined)
      : undefined;

    return {
      accessToken,
      refreshToken: rawRefresh,
      accessibleCafes: listAccessibleCafesForUser(db, user),
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: effectiveRole,
        restaurantId: activeRestaurantId,
        restaurantName: restaurant?.name ?? null,
        currency: restaurant?.currency ?? 'TND',
        currencyDecimals: (restaurant?.currency_decimals === 2 ? 2 : 3) as 2 | 3,
        totpEnabled: user.totp_enabled === 1,
        mustChangePassword: user.must_change_password === 1,
      },
    };
  };

  router.post(
    '/login',
    limiters.login.middleware((req) => {
      const email = typeof req.body?.email === 'string' ? req.body.email.toLowerCase() : '';
      return `${getClientIp(req)}:${email}`;
    }),
    asyncHandler((req, res) => {
      const parsed = loginSchema.parse(req.body);
      const email = parsed.email.toLowerCase().trim();
      const ip = getClientIp(req);

      const user = db
        .prepare(
          `SELECT id, restaurant_id, email, name, role, password_hash, is_active, token_version, totp_enabled, must_change_password
           FROM users WHERE LOWER(email) = ?`
        )
        .get(email) as
        | {
            id: string;
            restaurant_id: string | null;
            email: string;
            name: string;
            role: StaffRole;
            password_hash: string;
            is_active: number;
            token_version: number;
            totp_enabled: number;
            must_change_password: number;
          }
        | undefined;

      if (!user || !verifyPassword(parsed.password, user.password_hash)) {
        writeAuditLog(db, {
          restaurantId: user?.restaurant_id ?? null,
          actorType: 'SYSTEM',
          actorId: user?.id ?? null,
          action: 'STAFF_LOGIN_FAILED',
          resourceType: 'AUTH',
          ipAddress: ip,
          metadata: { email },
        });
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
      }

      if (user.is_active !== 1) {
        writeAuditLog(db, {
          restaurantId: user.restaurant_id,
          actorType: 'SYSTEM',
          actorId: user.id,
          action: 'STAFF_LOGIN_DISABLED',
          resourceType: 'AUTH',
          ipAddress: ip,
        });
        throw new AppError(401, 'ACCOUNT_DISABLED', 'This account is disabled');
      }

      if (user.totp_enabled === 1) {
        const pendingToken = signTwoFactorPendingToken(jwtSecret, user.id);
        res.status(200).json({
          requiresTwoFactor: true,
          pendingToken,
        });
        return;
      }

      const session = issueSessionTokens(user);
      writeAuditLog(db, {
        restaurantId: user.restaurant_id,
        actorType: 'STAFF',
        actorId: user.id,
        action: 'STAFF_LOGIN_SUCCESS',
        resourceType: 'AUTH',
        ipAddress: ip,
      });

      res.status(200).json({
        requiresTwoFactor: false,
        ...session,
      });
    })
  );

  router.post(
    '/2fa/verify',
    limiters.twoFactor.middleware((req) => getClientIp(req)),
    asyncHandler((req, res) => {
      const parsed = twoFactorVerifySchema.parse(req.body);
      const pending = verifyTwoFactorPendingToken(jwtSecret, parsed.pendingToken);
      if (!pending) {
        throw new AppError(401, 'INVALID_2FA_TOKEN', 'Invalid or expired 2FA session');
      }

      const user = db
        .prepare(
          `SELECT id, restaurant_id, email, name, role, is_active, token_version, totp_secret, totp_enabled, must_change_password
           FROM users WHERE id = ?`
        )
        .get(pending.sub) as
        | {
            id: string;
            restaurant_id: string | null;
            email: string;
            name: string;
            role: StaffRole;
            is_active: number;
            token_version: number;
            totp_secret: string | null;
            totp_enabled: number;
            must_change_password: number;
          }
        | undefined;

      if (!user || user.is_active !== 1 || user.totp_enabled !== 1 || !user.totp_secret) {
        throw new AppError(401, 'INVALID_2FA_SESSION', 'Two-factor verification unavailable');
      }

      if (!verifyTotpCode(user.totp_secret, parsed.code)) {
        writeAuditLog(db, {
          restaurantId: user.restaurant_id,
          actorType: 'STAFF',
          actorId: user.id,
          action: 'STAFF_2FA_FAILED',
          resourceType: 'AUTH',
          ipAddress: getClientIp(req),
        });
        throw new AppError(401, 'INVALID_TOTP_CODE', 'Invalid authenticator code');
      }

      const session = issueSessionTokens(user);
      writeAuditLog(db, {
        restaurantId: user.restaurant_id,
        actorType: 'STAFF',
        actorId: user.id,
        action: 'STAFF_LOGIN_SUCCESS',
        resourceType: 'AUTH',
        ipAddress: getClientIp(req),
        metadata: { twoFactor: true },
      });
      res.status(200).json({ requiresTwoFactor: false, ...session });
    })
  );

  router.post(
    '/2fa/setup',
    requireStaffAuth,
    requirePasswordChanged,
    asyncHandler((req, res) => {
      const secret = generateTotpSecret();
      db.prepare(`UPDATE users SET totp_secret = ?, totp_enabled = 0 WHERE id = ?`).run(
        secret,
        req.staff!.userId
      );
      const otpauthUri = buildOtpAuthUri(req.staff!.email, 'Smart Menu', secret);
      res.status(200).json({ secret, otpauthUri });
    })
  );

  router.post(
    '/2fa/enable',
    requireStaffAuth,
    requirePasswordChanged,
    asyncHandler((req, res) => {
      const parsed = twoFactorEnableSchema.parse(req.body);
      const user = db
        .prepare(`SELECT totp_secret FROM users WHERE id = ?`)
        .get(req.staff!.userId) as { totp_secret: string | null } | undefined;

      if (!user?.totp_secret) {
        throw new AppError(400, 'TOTP_NOT_INITIALIZED', 'Run 2FA setup first');
      }
      if (!verifyTotpCode(user.totp_secret, parsed.code)) {
        throw new AppError(401, 'INVALID_TOTP_CODE', 'Invalid authenticator code');
      }

      db.prepare(`UPDATE users SET totp_enabled = 1 WHERE id = ?`).run(req.staff!.userId);
      writeAuditLog(db, {
        restaurantId: req.staff!.restaurantId,
        actorType: 'STAFF',
        actorId: req.staff!.userId,
        action: 'STAFF_2FA_ENABLED',
        resourceType: 'USER',
        resourceId: req.staff!.userId,
        ipAddress: getClientIp(req),
      });
      res.status(200).json({ totpEnabled: true });
    })
  );

  router.post(
    '/refresh',
    asyncHandler((req, res) => {
      const parsed = refreshSchema.parse(req.body);
      const tokenHash = hashOpaqueToken(parsed.refreshToken);

      const rotated = db.transaction(() => {
        const existing = db
          .prepare(
            `SELECT id, user_id, restaurant_id, family_id, expires_at, revoked_at
             FROM refresh_tokens WHERE token_hash = ?`
          )
          .get(tokenHash) as
          | {
              id: string;
              user_id: string;
              restaurant_id: string | null;
              family_id: string;
              expires_at: string;
              revoked_at: string | null;
            }
          | undefined;

        if (!existing) {
          throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Invalid refresh token');
        }

        const nowIso = new Date().toISOString();
        if (existing.revoked_at !== null) {
          // Reuse detection: revoke entire token family and bump user's token_version
          db.prepare(
            `UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, ?) WHERE family_id = ?`
          ).run(nowIso, existing.family_id);
          db.prepare(
            `UPDATE users SET token_version = token_version + 1 WHERE id = ?`
          ).run(existing.user_id);
          return { reuseDetected: true as const, userId: existing.user_id };
        }

        if (new Date(existing.expires_at).getTime() <= Date.now()) {
          throw new AppError(401, 'REFRESH_EXPIRED', 'Refresh token expired');
        }

        const user = db
          .prepare(
            `SELECT id, restaurant_id, email, name, role, is_active, token_version, totp_enabled
             FROM users WHERE id = ?`
          )
          .get(existing.user_id) as
          | {
              id: string;
              restaurant_id: string | null;
              email: string;
              name: string;
              role: StaffRole;
              is_active: number;
              token_version: number;
              totp_enabled: number;
            }
          | undefined;

        if (!user || user.is_active !== 1) {
          throw new AppError(401, 'ACCOUNT_DISABLED', 'Account is disabled');
        }

        const candidateRestId =
          existing.restaurant_id ?? user.restaurant_id ?? getDefaultRestaurantIdForUser(db, user);
        const access = resolveUserRestaurantAccess(db, user, candidateRestId);
        const activeRestId = access.allowed
          ? access.restaurantId
          : (user.restaurant_id ?? getDefaultRestaurantIdForUser(db, user));
        const effectiveRole = access.allowed ? access.role : user.role;

        const nextRaw = generateCryptographicToken(32);
        const nextId = `rt_${crypto.randomUUID()}`;
        const nextExpires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

        db.prepare(
          `UPDATE refresh_tokens SET revoked_at = ?, replaced_by_id = ? WHERE id = ?`
        ).run(nowIso, nextId, existing.id);

        db.prepare(
          `INSERT INTO refresh_tokens (id, user_id, restaurant_id, token_hash, family_id, expires_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(
          nextId,
          user.id,
          activeRestId,
          hashOpaqueToken(nextRaw),
          existing.family_id,
          nextExpires,
          nowIso
        );

        const accessToken = signStaffToken(jwtSecret, {
          userId: user.id,
          role: effectiveRole,
          restaurantId: activeRestId,
          tokenVersion: user.token_version,
        });

        return {
          reuseDetected: false as const,
          accessToken,
          refreshToken: nextRaw,
        };
      }).immediate();

      if (rotated.reuseDetected) {
        getHub()?.disconnectStaffUser(rotated.userId);
        throw new AppError(
          401,
          'REFRESH_REUSE_DETECTED',
          'Session revoked due to refresh token reuse'
        );
      }

      res.status(200).json({
        accessToken: rotated.accessToken,
        refreshToken: rotated.refreshToken,
      });
    })
  );

  router.post(
    '/logout',
    requireStaffAuth,
    asyncHandler((req, res) => {
      const nowIso = new Date().toISOString();
      db.transaction(() => {
        db.prepare(`UPDATE users SET token_version = token_version + 1 WHERE id = ?`).run(
          req.staff!.userId
        );
        db.prepare(
          `UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, ?) WHERE user_id = ?`
        ).run(nowIso, req.staff!.userId);
        writeAuditLog(db, {
          restaurantId: req.staff!.restaurantId,
          actorType: 'STAFF',
          actorId: req.staff!.userId,
          action: 'STAFF_LOGOUT',
          resourceType: 'AUTH',
          ipAddress: getClientIp(req),
        });
      }).immediate();

      getHub()?.disconnectStaffUser(req.staff!.userId);
      res.status(200).json({ loggedOut: true });
    })
  );

  router.post(
    '/forgot-password',
    limiters.forgotPassword.middleware((req) => {
      const email = typeof req.body?.email === 'string' ? req.body.email.toLowerCase() : '';
      return `${getClientIp(req)}:${email}`;
    }),
    asyncHandler((req, res) => {
      const parsed = forgotPasswordSchema.parse(req.body);
      const email = parsed.email.toLowerCase().trim();
      const user = db
        .prepare(`SELECT id, restaurant_id, is_active FROM users WHERE email = ?`)
        .get(email) as { id: string; restaurant_id: string | null; is_active: number } | undefined;

      if (user && user.is_active === 1) {
        const rawResetToken = generateCryptographicToken(32);
        const nowIso = new Date().toISOString();
        const expiresIso = new Date(Date.now() + 60 * 60 * 1000).toISOString();
        db.prepare(
          `INSERT INTO password_resets (id, user_id, token_hash, expires_at, created_at)
           VALUES (?, ?, ?, ?, ?)`
        ).run(
          `pwr_${crypto.randomUUID()}`,
          user.id,
          hashOpaqueToken(rawResetToken),
          expiresIso,
          nowIso
        );
        writeAuditLog(db, {
          restaurantId: user.restaurant_id,
          actorType: 'SYSTEM',
          actorId: user.id,
          action: 'PASSWORD_RESET_REQUESTED',
          resourceType: 'AUTH',
          ipAddress: getClientIp(req),
        });
      }

      // Generic 202 response so email existence is never leaked
      res.status(202).json({
        accepted: true,
        message: 'If an account matches that email, a reset link has been queued.',
      });
    })
  );

  router.post(
    '/reset-password',
    asyncHandler((req, res) => {
      const parsed = resetPasswordSchema.parse(req.body);
      const tokenHash = hashOpaqueToken(parsed.token);
      const nowIso = new Date().toISOString();

      const resetUserId = db.transaction(() => {
        const resetRow = db
          .prepare(
            `SELECT id, user_id, expires_at, used_at
             FROM password_resets WHERE token_hash = ?`
          )
          .get(tokenHash) as
          | { id: string; user_id: string; expires_at: string; used_at: string | null }
          | undefined;

        if (
          !resetRow ||
          resetRow.used_at !== null ||
          new Date(resetRow.expires_at).getTime() <= Date.now()
        ) {
          throw new AppError(400, 'INVALID_RESET_TOKEN', 'Invalid or expired reset token');
        }

        const markUsed = db
          .prepare(`UPDATE password_resets SET used_at = ? WHERE id = ? AND used_at IS NULL`)
          .run(nowIso, resetRow.id);
        if (markUsed.changes !== 1) {
          throw new AppError(400, 'INVALID_RESET_TOKEN', 'Reset token already used');
        }

        db.prepare(
          `UPDATE users SET password_hash = ?, must_change_password = 0, token_version = token_version + 1 WHERE id = ?`
        ).run(hashPassword(parsed.newPassword), resetRow.user_id);

        db.prepare(
          `UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, ?) WHERE user_id = ?`
        ).run(nowIso, resetRow.user_id);

        writeAuditLog(db, {
          restaurantId: null,
          actorType: 'SYSTEM',
          actorId: resetRow.user_id,
          action: 'PASSWORD_RESET_COMPLETED',
          resourceType: 'USER',
          resourceId: resetRow.user_id,
          ipAddress: getClientIp(req),
        });

        return resetRow.user_id;
      }).immediate();

      getHub()?.disconnectStaffUser(resetUserId);
      res.status(200).json({ passwordReset: true });
    })
  );

  router.post(
    '/set-initial-password',
    requireStaffAuth,
    limiters.login.middleware((req) => `${getClientIp(req)}:set-init:${req.staff!.userId}`),
    asyncHandler((req, res) => {
      const parsed = setInitialPasswordSchema.parse(req.body);
      const nowIso = new Date().toISOString();

      const updatedUser = db.transaction(() => {
        const user = db
          .prepare(
            `SELECT id, restaurant_id, email, name, role, password_hash, is_active, token_version, totp_enabled, must_change_password
             FROM users WHERE id = ?`
          )
          .get(req.staff!.userId) as
          | {
              id: string;
              restaurant_id: string | null;
              email: string;
              name: string;
              role: StaffRole;
              password_hash: string;
              is_active: number;
              token_version: number;
              totp_enabled: number;
              must_change_password: number;
            }
          | undefined;

        if (!user || user.is_active !== 1) {
          throw new AppError(401, 'ACCOUNT_DISABLED', 'This account is disabled');
        }

        if (user.must_change_password !== 1) {
          throw new AppError(
            400,
            'PASSWORD_CHANGE_NOT_REQUIRED',
            'Your password has already been set. Use Change Password in Settings instead.'
          );
        }

        if (verifyPassword(parsed.newPassword, user.password_hash)) {
          throw new AppError(
            400,
            'PASSWORD_UNCHANGED',
            'Please choose a new password different from the temporary password.'
          );
        }

        const nextTokenVersion = user.token_version + 1;
        db.prepare(
          `UPDATE users SET password_hash = ?, must_change_password = 0, token_version = ? WHERE id = ?`
        ).run(hashPassword(parsed.newPassword), nextTokenVersion, user.id);

        db.prepare(
          `UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, ?) WHERE user_id = ?`
        ).run(nowIso, user.id);

        writeAuditLog(db, {
          restaurantId: req.staff!.restaurantId,
          actorType: 'STAFF',
          actorId: user.id,
          action: 'STAFF_INITIAL_PASSWORD_SET',
          resourceType: 'USER',
          resourceId: user.id,
          ipAddress: getClientIp(req),
        });

        return {
          ...user,
          token_version: nextTokenVersion,
          must_change_password: 0,
        };
      }).immediate();

      getHub()?.disconnectStaffUser(updatedUser.id);
      const session = issueSessionTokens(updatedUser, {
        restaurantId: req.staff!.restaurantId,
        role: req.staff!.role,
      });

      res.status(200).json(session);
    })
  );

  router.post(
    '/change-password',
    requireStaffAuth,
    asyncHandler((req, res) => {
      const parsed = changePasswordSchema.parse(req.body);
      const nowIso = new Date().toISOString();

      const updatedUser = db.transaction(() => {
        const user = db
          .prepare(
            `SELECT id, restaurant_id, email, name, role, password_hash, is_active, token_version, totp_enabled
             FROM users WHERE id = ?`
          )
          .get(req.staff!.userId) as
          | {
              id: string;
              restaurant_id: string | null;
              email: string;
              name: string;
              role: StaffRole;
              password_hash: string;
              is_active: number;
              token_version: number;
              totp_enabled: number;
            }
          | undefined;

        if (!user || user.is_active !== 1) {
          throw new AppError(401, 'ACCOUNT_DISABLED', 'This account is disabled');
        }

        if (!verifyPassword(parsed.currentPassword, user.password_hash)) {
          throw new AppError(401, 'INVALID_CREDENTIALS', 'Current password is incorrect');
        }

        const nextTokenVersion = user.token_version + 1;
        db.prepare(
          `UPDATE users SET password_hash = ?, must_change_password = 0, token_version = ? WHERE id = ?`
        ).run(hashPassword(parsed.newPassword), nextTokenVersion, user.id);

        db.prepare(
          `UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, ?) WHERE user_id = ?`
        ).run(nowIso, user.id);

        writeAuditLog(db, {
          restaurantId: req.staff!.restaurantId,
          actorType: 'STAFF',
          actorId: user.id,
          action: 'STAFF_PASSWORD_CHANGED',
          resourceType: 'USER',
          resourceId: user.id,
          ipAddress: getClientIp(req),
        });

        return {
          ...user,
          token_version: nextTokenVersion,
          must_change_password: 0,
        };
      }).immediate();

      const session = issueSessionTokens(updatedUser, {
        restaurantId: req.staff!.restaurantId,
        role: req.staff!.role,
      });

      res.status(200).json(session);
    })
  );

  router.get(
    '/cafes',
    requireStaffAuth,
    requirePasswordChanged,
    asyncHandler((req, res) => {
      const dbUser = db
        .prepare(`SELECT id, role, restaurant_id FROM users WHERE id = ?`)
        .get(req.staff!.userId) as
        | { id: string; role: StaffRole; restaurant_id: string | null }
        | undefined;
      if (!dbUser) {
        throw new AppError(401, 'UNAUTHORIZED', 'User not found');
      }
      res.status(200).json({
        cafes: listAccessibleCafesForUser(db, dbUser),
      });
    })
  );

  router.post(
    '/switch-cafe',
    requireStaffAuth,
    requirePasswordChanged,
    asyncHandler((req, res) => {
      const parsed = switchCafeSchema.parse(req.body);
      const dbUser = db
        .prepare(
          `SELECT id, restaurant_id, email, name, role, is_active, token_version, totp_enabled, must_change_password
           FROM users WHERE id = ?`
        )
        .get(req.staff!.userId) as
        | {
            id: string;
            restaurant_id: string | null;
            email: string;
            name: string;
            role: StaffRole;
            is_active: number;
            token_version: number;
            totp_enabled: number;
            must_change_password: number;
          }
        | undefined;

      if (!dbUser || dbUser.is_active !== 1) {
        throw new AppError(401, 'ACCOUNT_DISABLED', 'Account is disabled');
      }

      const access = resolveUserRestaurantAccess(db, dbUser, parsed.restaurantId);
      if (!access.allowed || !access.restaurantId) {
        throw new AppError(403, 'FORBIDDEN', 'You do not have access to this café');
      }

      const session = issueSessionTokens(dbUser, {
        restaurantId: access.restaurantId,
        role: access.role,
      });

      writeAuditLog(db, {
        restaurantId: access.restaurantId,
        actorType: 'STAFF',
        actorId: dbUser.id,
        action: 'STAFF_TENANT_SWITCHED',
        resourceType: 'RESTAURANT',
        resourceId: access.restaurantId,
        ipAddress: getClientIp(req),
        metadata: { fromRestaurantId: req.staff!.restaurantId, toRestaurantId: access.restaurantId },
      });

      res.status(200).json(session);
    })
  );

  router.get(
    '/me',
    requireStaffAuth,
    asyncHandler((req, res) => {
      const dbUser = db
        .prepare(`SELECT id, role, restaurant_id, totp_enabled FROM users WHERE id = ?`)
        .get(req.staff!.userId) as
        | { id: string; role: StaffRole; restaurant_id: string | null; totp_enabled: number }
        | undefined;

      const restaurant = req.staff!.restaurantId
        ? (db
            .prepare(
              `SELECT r.id, r.name, r.slug, r.currency, COALESCE(rs.currency_decimals, 3) AS currency_decimals
               FROM restaurants r
               LEFT JOIN restaurant_settings rs ON rs.restaurant_id = r.id
               WHERE r.id = ?`
            )
            .get(req.staff!.restaurantId) as
            | {
                id: string;
                name: string;
                slug: string;
                currency: string;
                currency_decimals: number;
              }
            | undefined)
        : undefined;

      res.status(200).json({
        user: {
          ...req.staff,
          id: req.staff!.userId,
          restaurantName: restaurant?.name ?? null,
          currency: restaurant?.currency ?? 'TND',
          currencyDecimals: (restaurant?.currency_decimals === 2 ? 2 : 3) as 2 | 3,
          totpEnabled: dbUser?.totp_enabled === 1,
          mustChangePassword: req.staff!.mustChangePassword,
        },
        accessibleCafes: dbUser ? listAccessibleCafesForUser(db, dbUser) : [],
      });
    })
  );

  return router;
}
