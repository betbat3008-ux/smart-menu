import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import type { StaffRole } from '../shared/orderRules.ts';

export const JWT_ISSUER = 'smartmenu-api';
export const AUDIENCE_STAFF = 'smartmenu-staff';
export const AUDIENCE_TABLE = 'smartmenu-table';
export const AUDIENCE_2FA = 'smartmenu-2fa';
export const ALLOWED_JWT_ALGS: jwt.Algorithm[] = ['HS256'];

export const staffPayloadSchema = z.object({
  sub: z.string().min(1),
  tokenType: z.literal('staff'),
  role: z.enum(['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'KITCHEN', 'WAITER']),
  restaurantId: z.string().min(1).nullable(),
  tokenVersion: z.number().int().min(1),
  jti: z.string().min(1),
});

export const tablePayloadSchema = z.object({
  sub: z.string().min(1),
  tokenType: z.literal('table'),
  restaurantId: z.string().min(1),
  tableId: z.string().min(1),
  jti: z.string().min(1),
});

export const twoFactorPayloadSchema = z.object({
  sub: z.string().min(1),
  tokenType: z.literal('2fa-pending'),
  jti: z.string().min(1),
});

export type StaffTokenPayload = z.infer<typeof staffPayloadSchema>;
export type TableTokenPayload = z.infer<typeof tablePayloadSchema>;
export type TwoFactorTokenPayload = z.infer<typeof twoFactorPayloadSchema>;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derived = crypto.scryptSync(password, salt, 64);
    if (keyBuf.length !== derived.length) return false;
    return crypto.timingSafeEqual(keyBuf, derived);
  } catch {
    return false;
  }
}

export function hashOpaqueToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateCryptographicToken(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString('base64url');
}

const TEMP_PW_UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const TEMP_PW_LOWER = 'abcdefghijkmnopqrstuvwxyz';
const TEMP_PW_DIGIT = '23456789';
const TEMP_PW_SYMBOL = '!@#$%&*-+?=';
const TEMP_PW_ALL = `${TEMP_PW_UPPER}${TEMP_PW_LOWER}${TEMP_PW_DIGIT}${TEMP_PW_SYMBOL}`;

export function generateTemporaryPassword(length = 16): string {
  const safeLength = Math.max(12, Math.floor(length));
  const chars: string[] = [
    TEMP_PW_UPPER[crypto.randomInt(TEMP_PW_UPPER.length)],
    TEMP_PW_LOWER[crypto.randomInt(TEMP_PW_LOWER.length)],
    TEMP_PW_DIGIT[crypto.randomInt(TEMP_PW_DIGIT.length)],
    TEMP_PW_SYMBOL[crypto.randomInt(TEMP_PW_SYMBOL.length)],
  ];
  for (let i = chars.length; i < safeLength; i++) {
    chars.push(TEMP_PW_ALL[crypto.randomInt(TEMP_PW_ALL.length)]);
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

export function signStaffToken(
  secret: string,
  claims: {
    userId: string;
    role: StaffRole;
    restaurantId: string | null;
    tokenVersion: number;
  },
  expiresInSeconds = 15 * 60
): string {
  const payload: StaffTokenPayload = {
    sub: claims.userId,
    tokenType: 'staff',
    role: claims.role,
    restaurantId: claims.restaurantId,
    tokenVersion: claims.tokenVersion,
    jti: crypto.randomUUID(),
  };
  return jwt.sign(payload, secret, {
    algorithm: 'HS256',
    issuer: JWT_ISSUER,
    audience: AUDIENCE_STAFF,
    expiresIn: expiresInSeconds,
  });
}

export function signTableToken(
  secret: string,
  claims: {
    sessionId: string;
    restaurantId: string;
    tableId: string;
  },
  expiresInSeconds = 2 * 60 * 60
): string {
  const payload: TableTokenPayload = {
    sub: claims.sessionId,
    tokenType: 'table',
    restaurantId: claims.restaurantId,
    tableId: claims.tableId,
    jti: crypto.randomUUID(),
  };
  return jwt.sign(payload, secret, {
    algorithm: 'HS256',
    issuer: JWT_ISSUER,
    audience: AUDIENCE_TABLE,
    expiresIn: expiresInSeconds,
  });
}

export function signTwoFactorPendingToken(
  secret: string,
  userId: string,
  expiresInSeconds = 5 * 60
): string {
  const payload: TwoFactorTokenPayload = {
    sub: userId,
    tokenType: '2fa-pending',
    jti: crypto.randomUUID(),
  };
  return jwt.sign(payload, secret, {
    algorithm: 'HS256',
    issuer: JWT_ISSUER,
    audience: AUDIENCE_2FA,
    expiresIn: expiresInSeconds,
  });
}

export function verifyStaffToken(secret: string, token: string): StaffTokenPayload | null {
  try {
    const decoded = jwt.verify(token, secret, {
      algorithms: ALLOWED_JWT_ALGS,
      issuer: JWT_ISSUER,
      audience: AUDIENCE_STAFF,
    });
    const parsed = staffPayloadSchema.safeParse(decoded);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function verifyTableToken(secret: string, token: string): TableTokenPayload | null {
  try {
    const decoded = jwt.verify(token, secret, {
      algorithms: ALLOWED_JWT_ALGS,
      issuer: JWT_ISSUER,
      audience: AUDIENCE_TABLE,
    });
    const parsed = tablePayloadSchema.safeParse(decoded);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function verifyTwoFactorPendingToken(
  secret: string,
  token: string
): TwoFactorTokenPayload | null {
  try {
    const decoded = jwt.verify(token, secret, {
      algorithms: ALLOWED_JWT_ALGS,
      issuer: JWT_ISSUER,
      audience: AUDIENCE_2FA,
    });
    const parsed = twoFactorPayloadSchema.safeParse(decoded);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
