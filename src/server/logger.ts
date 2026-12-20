const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'token',
  'accesstoken',
  'refreshtoken',
  'authorization',
  'cookie',
  'jwt',
  'qrtoken',
  'qrtokenhash',
  'resettoken',
  'backupcode',
  'totpsecret',
  'secret',
  'jti',
]);

function isJwtLike(value: string): boolean {
  return /^eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\./.test(value);
}

export function redactValue(input: unknown, depth = 0): unknown {
  if (depth > 5) return '[MAX_DEPTH]';
  if (input === null || input === undefined) return input;
  if (typeof input === 'string') {
    if (isJwtLike(input)) return '[REDACTED_JWT]';
    if (input.toLowerCase().startsWith('bearer ')) return 'Bearer [REDACTED]';
    return input;
  }
  if (typeof input !== 'object') return input;
  if (Array.isArray(input)) {
    return input.map((item) => redactValue(item, depth + 1));
  }

  const output: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) {
      output[key] = '[REDACTED]';
    } else {
      output[key] = redactValue(val, depth + 1);
    }
  }
  return output;
}

export function logInfo(event: string, meta?: Record<string, unknown>): void {
  if (process.env.NODE_ENV === 'test') return;
  const entry = {
    level: 'info',
    ts: new Date().toISOString(),
    event,
    ...(meta ? (redactValue(meta) as Record<string, unknown>) : {}),
  };
  console.log(JSON.stringify(entry));
}

export function logWarn(event: string, meta?: Record<string, unknown>): void {
  if (process.env.NODE_ENV === 'test') return;
  const entry = {
    level: 'warn',
    ts: new Date().toISOString(),
    event,
    ...(meta ? (redactValue(meta) as Record<string, unknown>) : {}),
  };
  console.warn(JSON.stringify(entry));
}

export function logError(event: string, meta?: Record<string, unknown>): void {
  const entry = {
    level: 'error',
    ts: new Date().toISOString(),
    event,
    ...(meta ? (redactValue(meta) as Record<string, unknown>) : {}),
  };
  console.error(JSON.stringify(entry));
}
