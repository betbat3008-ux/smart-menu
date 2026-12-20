import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  APP_URL: z.string().optional(),
  RENDER_EXTERNAL_URL: z.string().optional(),
  ALLOWED_ORIGINS: z.string().optional(),
  SMARTMENU_DB_PATH: z.string().optional(),
  SMARTMENU_UPLOADS_DIR: z.string().optional(),
  JWT_SECRET: z.string().optional(),
});

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  allowedOrigins: string[];
  dbPath: string;
  uploadsDir: string;
  jwtSecret: string;
}

let cachedConfig: AppConfig | null = null;

function resolveJwtSecret(raw: string | undefined): string {
  const trimmed = raw?.trim();
  if (trimmed && trimmed.length >= 32 && !trimmed.startsWith('MY_')) {
    return trimmed;
  }
  return crypto.randomBytes(32).toString('hex');
}

export function loadConfig(overrides?: Record<string, string | undefined>): AppConfig {
  if (cachedConfig && !overrides) return cachedConfig;

  const parsed = envSchema.safeParse(overrides ?? process.env);
  if (!parsed.success) {
    throw new Error(`Invalid environment configuration: ${parsed.error.message}`);
  }

  const jwtSecret = resolveJwtSecret(parsed.data.JWT_SECRET);

  const origins = new Set<string>(['http://localhost:3000', 'http://127.0.0.1:3000']);
  for (const rawOrigin of [parsed.data.APP_URL, parsed.data.RENDER_EXTERNAL_URL]) {
    if (!rawOrigin) continue;
    try {
      const url = new URL(rawOrigin);
      origins.add(url.origin);
    } catch {
      // Ignore malformed placeholder like MY_APP_URL
    }
  }
  if (parsed.data.ALLOWED_ORIGINS) {
    for (const part of parsed.data.ALLOWED_ORIGINS.split(',')) {
      const trimmed = part.trim();
      if (trimmed && trimmed !== '*') {
        origins.add(trimmed);
      }
    }
  }

  const defaultDbPath =
    parsed.data.NODE_ENV === 'test' ? ':memory:' : 'data/smartmenu.db';
  const resolvedDbPath = parsed.data.SMARTMENU_DB_PATH?.trim() || defaultDbPath;
  const defaultUploadsDir =
    parsed.data.NODE_ENV === 'test' || resolvedDbPath === ':memory:'
      ? path.join(os.tmpdir(), 'smartmenu-test-uploads')
      : path.join(path.dirname(path.resolve(resolvedDbPath)), 'uploads');

  const config: AppConfig = {
    nodeEnv: parsed.data.NODE_ENV,
    port: parsed.data.PORT,
    allowedOrigins: Array.from(origins),
    dbPath: resolvedDbPath,
    uploadsDir: parsed.data.SMARTMENU_UPLOADS_DIR?.trim()
      ? path.resolve(parsed.data.SMARTMENU_UPLOADS_DIR.trim())
      : defaultUploadsDir,
    jwtSecret,
  };

  if (!overrides) cachedConfig = config;
  return config;
}
