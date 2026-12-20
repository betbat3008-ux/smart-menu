import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type { StaffRole } from '../shared/orderRules.ts';
import { hashPassword } from './auth.ts';
import { writeAuditLog } from './db.ts';
import { AppError } from './errors.ts';

export type AssignableStaffRole = 'ADMIN' | 'KITCHEN' | 'WAITER';

export interface StaffMemberDto {
  id: string;
  restaurantId: string | null;
  restaurantName: string | null;
  email: string;
  name: string;
  role: StaffRole;
  isActive: boolean;
  totpEnabled: boolean;
  mustChangePassword: boolean;
  createdAt: string;
}

interface StaffUserRow {
  id: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  email: string;
  name: string;
  role: StaffRole;
  is_active: number;
  totp_enabled: number;
  must_change_password: number;
  created_at: string;
}

function mapStaffRow(row: StaffUserRow): StaffMemberDto {
  return {
    id: row.id,
    restaurantId: row.restaurant_id,
    restaurantName: row.restaurant_name,
    email: row.email,
    name: row.name,
    role: row.role,
    isActive: row.is_active === 1,
    totpEnabled: row.totp_enabled === 1,
    mustChangePassword: row.must_change_password === 1,
    createdAt: row.created_at,
  };
}

export function listStaffUsers(
  db: Database.Database,
  actor: { role: StaffRole; restaurantId: string | null },
  filterRestaurantId?: string | null
): StaffMemberDto[] {
  const isSuperAdmin = actor.role === 'SUPER_ADMIN';
  let sql = `
    SELECT u.id, u.restaurant_id, r.name AS restaurant_name, u.email, u.name, u.role,
           u.is_active, u.totp_enabled, u.must_change_password, u.created_at
    FROM users u
    LEFT JOIN restaurants r ON r.id = u.restaurant_id
    WHERE 1 = 1
  `;
  const args: unknown[] = [];

  if (isSuperAdmin) {
    if (filterRestaurantId && filterRestaurantId !== 'all') {
      sql += ` AND (u.restaurant_id = ? OR u.role = 'SUPER_ADMIN')`;
      args.push(filterRestaurantId);
    }
  } else {
    if (!actor.restaurantId) {
      throw new AppError(403, 'TENANT_SCOPE_REQUIRED', 'A café workspace is required');
    }
    if (filterRestaurantId && filterRestaurantId !== 'all' && filterRestaurantId !== actor.restaurantId) {
      throw new AppError(403, 'FORBIDDEN', 'Cannot view staff accounts for another café');
    }
    sql += ` AND u.restaurant_id = ? AND u.role != 'SUPER_ADMIN'`;
    args.push(actor.restaurantId);
  }

  sql += `
    ORDER BY
      u.is_active DESC,
      CASE u.role
        WHEN 'SUPER_ADMIN' THEN 0
        WHEN 'ADMIN' THEN 1
        WHEN 'MANAGER' THEN 2
        WHEN 'KITCHEN' THEN 3
        ELSE 4
      END,
      LOWER(u.name) ASC
  `;

  const rows = db.prepare(sql).all(...args) as StaffUserRow[];
  return rows.map(mapStaffRow);
}

export function createStaffUser(
  db: Database.Database,
  actor: { userId: string; role: StaffRole; restaurantId: string | null },
  input: {
    name: string;
    email: string;
    password: string;
    role: AssignableStaffRole;
    restaurantId?: string;
    ipAddress?: string | null;
  }
): StaffMemberDto {
  const isSuperAdmin = actor.role === 'SUPER_ADMIN';
  const targetRestaurantId = input.restaurantId?.trim() || actor.restaurantId;

  if (!targetRestaurantId) {
    throw new AppError(400, 'CAFE_REQUIRED', 'Select a café for the new staff user');
  }
  if (!isSuperAdmin && targetRestaurantId !== actor.restaurantId) {
    throw new AppError(403, 'FORBIDDEN', 'Cannot create staff accounts for another café');
  }

  const normalizedEmail = input.email.trim().toLowerCase();
  const trimmedName = input.name.trim();
  const id = `usr_${crypto.randomUUID()}`;
  const nowIso = new Date().toISOString();

  return db.transaction(() => {
    const cafe = db
      .prepare(`SELECT id, name FROM restaurants WHERE id = ?`)
      .get(targetRestaurantId) as { id: string; name: string } | undefined;
    if (!cafe) {
      throw new AppError(404, 'CAFE_NOT_FOUND', 'Target café was not found');
    }

    const existingEmail = db
      .prepare(`SELECT id FROM users WHERE LOWER(email) = ?`)
      .get(normalizedEmail) as { id: string } | undefined;
    if (existingEmail) {
      throw new AppError(409, 'EMAIL_IN_USE', 'A staff account with this email already exists');
    }

    db.prepare(
      `INSERT INTO users (
        id, restaurant_id, email, name, role, password_hash, is_active, token_version, totp_enabled, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 1, 1, 0, ?)`
    ).run(
      id,
      targetRestaurantId,
      normalizedEmail,
      trimmedName,
      input.role,
      hashPassword(input.password),
      nowIso
    );

    writeAuditLog(db, {
      restaurantId: targetRestaurantId,
      actorType: 'STAFF',
      actorId: actor.userId,
      action: 'STAFF_USER_CREATED',
      resourceType: 'USER',
      resourceId: id,
      ipAddress: input.ipAddress ?? null,
      metadata: { email: normalizedEmail, role: input.role, restaurantId: targetRestaurantId },
    });

    const created = db
      .prepare(
        `SELECT u.id, u.restaurant_id, r.name AS restaurant_name, u.email, u.name, u.role,
                u.is_active, u.totp_enabled, u.must_change_password, u.created_at
         FROM users u
         LEFT JOIN restaurants r ON r.id = u.restaurant_id
         WHERE u.id = ?`
      )
      .get(id) as StaffUserRow;
    return mapStaffRow(created);
  }).immediate();
}

export function updateStaffUser(
  db: Database.Database,
  actor: { userId: string; role: StaffRole; restaurantId: string | null },
  targetUserId: string,
  patch: {
    name?: string;
    email?: string;
    role?: AssignableStaffRole;
    restaurantId?: string;
    isActive?: boolean;
    newPassword?: string;
    ipAddress?: string | null;
  }
): { staff: StaffMemberDto; shouldDisconnectSession: boolean } {
  const isSuperAdmin = actor.role === 'SUPER_ADMIN';
  const nowIso = new Date().toISOString();

  return db.transaction(() => {
    const current = db
      .prepare(
        `SELECT id, restaurant_id, email, name, role, is_active, token_version, totp_enabled, created_at
         FROM users WHERE id = ?`
      )
      .get(targetUserId) as
      | {
          id: string;
          restaurant_id: string | null;
          email: string;
          name: string;
          role: StaffRole;
          is_active: number;
          token_version: number;
          totp_enabled: number;
          created_at: string;
        }
      | undefined;

    if (!current) {
      throw new AppError(404, 'USER_NOT_FOUND', 'Staff user was not found');
    }

    if (current.role === 'SUPER_ADMIN' && !isSuperAdmin) {
      throw new AppError(403, 'FORBIDDEN', 'Only Platform Owner may modify this account');
    }

    if (!isSuperAdmin && current.restaurant_id !== actor.restaurantId) {
      throw new AppError(403, 'FORBIDDEN', 'Cannot manage staff accounts outside your café');
    }

    if (
      !isSuperAdmin &&
      patch.restaurantId !== undefined &&
      patch.restaurantId !== current.restaurant_id
    ) {
      throw new AppError(403, 'FORBIDDEN', 'Cannot reassign staff to a different café');
    }

    if (targetUserId === actor.userId && patch.isActive === false) {
      throw new AppError(409, 'CANNOT_DISABLE_SELF', 'You cannot disable your own active account');
    }

    if (current.role === 'SUPER_ADMIN' && patch.role !== undefined) {
      throw new AppError(400, 'INVALID_ROLE_CHANGE', 'Cannot change Platform Owner role');
    }

    if (current.role === 'SUPER_ADMIN' && patch.restaurantId !== undefined) {
      throw new AppError(400, 'INVALID_CAFE_CHANGE', 'Platform Owner operates across all cafés');
    }

    const nextName = patch.name !== undefined ? patch.name.trim() : current.name;
    const nextEmail = patch.email !== undefined ? patch.email.trim().toLowerCase() : current.email;
    const nextRole: StaffRole = patch.role ?? current.role;
    const nextRestaurantId =
      patch.restaurantId !== undefined ? patch.restaurantId.trim() : current.restaurant_id;
    const nextIsActive =
      patch.isActive !== undefined ? (patch.isActive ? 1 : 0) : current.is_active;

    if (nextEmail !== current.email.toLowerCase()) {
      const collision = db
        .prepare(`SELECT id FROM users WHERE LOWER(email) = ? AND id != ?`)
        .get(nextEmail, targetUserId) as { id: string } | undefined;
      if (collision) {
        throw new AppError(409, 'EMAIL_IN_USE', 'Another staff account already uses that email');
      }
    }

    if (nextRestaurantId && nextRestaurantId !== current.restaurant_id) {
      const cafe = db
        .prepare(`SELECT id FROM restaurants WHERE id = ?`)
        .get(nextRestaurantId) as { id: string } | undefined;
      if (!cafe) {
        throw new AppError(404, 'CAFE_NOT_FOUND', 'Target café was not found');
      }
    }

    const disabledNow = current.is_active === 1 && nextIsActive === 0;
    const enabledNow = current.is_active === 0 && nextIsActive === 1;
    const roleChanged = nextRole !== current.role;
    const cafeChanged = nextRestaurantId !== current.restaurant_id;
    const passwordChanged = Boolean(patch.newPassword && patch.newPassword.length > 0);
    const shouldRevokeSession = disabledNow || roleChanged || cafeChanged || passwordChanged;

    if (passwordChanged && patch.newPassword) {
      db.prepare(
        `UPDATE users
         SET name = ?, email = ?, role = ?, restaurant_id = ?, is_active = ?, password_hash = ?,
             must_change_password = 0, token_version = token_version + ?
         WHERE id = ?`
      ).run(
        nextName,
        nextEmail,
        nextRole,
        nextRestaurantId,
        nextIsActive,
        hashPassword(patch.newPassword),
        shouldRevokeSession ? 1 : 0,
        targetUserId
      );
    } else {
      db.prepare(
        `UPDATE users
         SET name = ?, email = ?, role = ?, restaurant_id = ?, is_active = ?,
             token_version = token_version + ?
         WHERE id = ?`
      ).run(
        nextName,
        nextEmail,
        nextRole,
        nextRestaurantId,
        nextIsActive,
        shouldRevokeSession ? 1 : 0,
        targetUserId
      );
    }

    if (shouldRevokeSession) {
      db.prepare(
        `UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, ?) WHERE user_id = ?`
      ).run(nowIso, targetUserId);
    }

    const action = disabledNow
      ? 'STAFF_USER_DISABLED'
      : enabledNow
        ? 'STAFF_USER_ENABLED'
        : passwordChanged
          ? 'STAFF_PASSWORD_RESET'
          : 'STAFF_USER_UPDATED';

    writeAuditLog(db, {
      restaurantId: nextRestaurantId ?? actor.restaurantId,
      actorType: 'STAFF',
      actorId: actor.userId,
      action,
      resourceType: 'USER',
      resourceId: targetUserId,
      ipAddress: patch.ipAddress ?? null,
      metadata: {
        email: nextEmail,
        role: nextRole,
        restaurantId: nextRestaurantId,
        isActive: nextIsActive === 1,
        passwordReset: passwordChanged,
      },
    });

    const updated = db
      .prepare(
        `SELECT u.id, u.restaurant_id, r.name AS restaurant_name, u.email, u.name, u.role,
                u.is_active, u.totp_enabled, u.must_change_password, u.created_at
         FROM users u
         LEFT JOIN restaurants r ON r.id = u.restaurant_id
         WHERE u.id = ?`
      )
      .get(targetUserId) as StaffUserRow;

    return {
      staff: mapStaffRow(updated),
      shouldDisconnectSession: shouldRevokeSession,
    };
  }).immediate();
}
