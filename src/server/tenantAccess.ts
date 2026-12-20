import type Database from 'better-sqlite3';
import type { StaffRole } from '../shared/orderRules.ts';

export interface AccessibleCafeDto {
  id: string;
  slug: string;
  name: string;
  currency: string;
  currencyDecimals: 2 | 3;
  isActive: boolean;
  role: StaffRole;
}

export interface AccessCheckUser {
  id: string;
  role: StaffRole;
  restaurant_id: string | null;
}

export function listAccessibleCafesForUser(
  db: Database.Database,
  user: AccessCheckUser
): AccessibleCafeDto[] {
  if (user.role === 'SUPER_ADMIN') {
    const rows = db
      .prepare(
        `SELECT r.id, r.slug, r.name, r.currency, r.is_active,
                COALESCE(rs.currency_decimals, 3) AS currency_decimals
         FROM restaurants r
         LEFT JOIN restaurant_settings rs ON rs.restaurant_id = r.id
         ORDER BY
           CASE WHEN r.id = 'rest_lumiere' THEN 0 WHEN r.id = 'rest_kawa' THEN 1 ELSE 2 END,
           r.created_at ASC,
           r.name ASC`
      )
      .all() as Array<{
      id: string;
      slug: string;
      name: string;
      currency: string;
      is_active: number;
      currency_decimals: number;
    }>;

    return rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      name: r.name,
      currency: r.currency,
      currencyDecimals: r.currency_decimals === 2 ? 2 : 3,
      isActive: r.is_active === 1,
      role: 'SUPER_ADMIN',
    }));
  }

  const rows = db
    .prepare(
      `SELECT r.id, r.slug, r.name, r.currency, r.is_active,
              COALESCE(rs.currency_decimals, 3) AS currency_decimals,
              COALESCE(ura.role, ?) AS effective_role
       FROM restaurants r
       LEFT JOIN restaurant_settings rs ON rs.restaurant_id = r.id
       LEFT JOIN user_restaurant_access ura
         ON ura.restaurant_id = r.id AND ura.user_id = ?
       WHERE r.id = ? OR ura.user_id IS NOT NULL
       ORDER BY
         CASE WHEN r.id = ? THEN 0 ELSE 1 END,
         r.created_at ASC,
         r.name ASC`
    )
    .all(user.role, user.id, user.restaurant_id ?? '__none__', user.restaurant_id ?? '__none__') as Array<{
    id: string;
    slug: string;
    name: string;
    currency: string;
    is_active: number;
    currency_decimals: number;
    effective_role: StaffRole;
  }>;

  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    currency: r.currency,
    currencyDecimals: r.currency_decimals === 2 ? 2 : 3,
    isActive: r.is_active === 1,
    role: r.effective_role,
  }));
}

export function resolveUserRestaurantAccess(
  db: Database.Database,
  user: AccessCheckUser,
  requestedRestaurantId: string | null
): { allowed: true; role: StaffRole; restaurantId: string | null } | { allowed: false } {
  if (user.role === 'SUPER_ADMIN') {
    if (requestedRestaurantId === null) {
      return { allowed: true, role: 'SUPER_ADMIN', restaurantId: null };
    }
    const exists = db
      .prepare(`SELECT id FROM restaurants WHERE id = ?`)
      .get(requestedRestaurantId) as { id: string } | undefined;
    if (!exists) {
      return { allowed: false };
    }
    return { allowed: true, role: 'SUPER_ADMIN', restaurantId: exists.id };
  }

  if (!requestedRestaurantId) {
    if (user.restaurant_id === null) {
      return { allowed: true, role: user.role, restaurantId: null };
    }
    return { allowed: false };
  }

  if (user.restaurant_id === requestedRestaurantId) {
    return { allowed: true, role: user.role, restaurantId: requestedRestaurantId };
  }

  const grant = db
    .prepare(
      `SELECT role FROM user_restaurant_access WHERE user_id = ? AND restaurant_id = ?`
    )
    .get(user.id, requestedRestaurantId) as { role: StaffRole } | undefined;

  if (!grant) {
    return { allowed: false };
  }
  return { allowed: true, role: grant.role, restaurantId: requestedRestaurantId };
}

export function getDefaultRestaurantIdForUser(
  db: Database.Database,
  user: AccessCheckUser
): string | null {
  if (user.restaurant_id) {
    return user.restaurant_id;
  }
  if (user.role === 'SUPER_ADMIN') {
    const first = db
      .prepare(
        `SELECT id FROM restaurants
         ORDER BY
           is_active DESC,
           CASE WHEN id = 'rest_lumiere' THEN 0 WHEN id = 'rest_kawa' THEN 1 ELSE 2 END,
           created_at ASC
         LIMIT 1`
      )
      .get() as { id: string } | undefined;
    return first?.id ?? null;
  }
  const grant = db
    .prepare(`SELECT restaurant_id FROM user_restaurant_access WHERE user_id = ? ORDER BY created_at ASC LIMIT 1`)
    .get(user.id) as { restaurant_id: string } | undefined;
  return grant?.restaurant_id ?? null;
}
