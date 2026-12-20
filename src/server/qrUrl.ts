import type { Request } from 'express';

function isValidHttpOrigin(candidate: string | undefined): string | null {
  if (!candidate) return null;
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.startsWith('MY_')) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

function isLoopbackHost(host: string): boolean {
  const lower = host.toLowerCase();
  return (
    lower.startsWith('localhost') ||
    lower.startsWith('127.0.0.1') ||
    lower.startsWith('[::1]')
  );
}

/**
 * Resolves the external public origin for scannable table QR URLs.
 * Priority:
 *  1. Non-loopback X-Forwarded-Host + X-Forwarded-Proto (reverse proxy / Cloud Run)
 *  2. Request Origin header (if valid http/https and non-loopback, or when no APP_URL is set)
 *  3. Configured APP_URL environment variable (e.g. https://ais-dev-...run.app)
 *  4. Request protocol + Host header fallback (local tests / direct hits)
 */
export function resolvePublicBaseUrl(
  input: {
    originHeader?: string;
    forwardedProto?: string;
    forwardedHost?: string;
    protocol: string;
    hostHeader?: string;
  },
  configuredAppUrl = process.env.APP_URL || process.env.RENDER_EXTERNAL_URL
): string {
  const fwdHost = input.forwardedHost?.split(',')[0]?.trim();
  const fwdProto = input.forwardedProto?.split(',')[0]?.trim() || input.protocol || 'https';
  if (fwdHost && !isLoopbackHost(fwdHost)) {
    const candidate = isValidHttpOrigin(`${fwdProto}://${fwdHost}`);
    if (candidate) return candidate;
  }

  const originCandidate = isValidHttpOrigin(input.originHeader);
  if (originCandidate) {
    const hostFromOrigin = new URL(originCandidate).host;
    if (!isLoopbackHost(hostFromOrigin)) {
      return originCandidate;
    }
  }

  const appUrlCandidate = isValidHttpOrigin(configuredAppUrl);
  if (appUrlCandidate) {
    // If request came explicitly from a local test server (127.0.0.1:<ephemeralPort>), prefer hostHeader when no Origin header
    if (input.hostHeader && !input.originHeader && /^127\.0\.0\.1:\d+$/.test(input.hostHeader)) {
      return `${input.protocol}://${input.hostHeader}`;
    }
    return appUrlCandidate;
  }

  if (originCandidate) {
    return originCandidate;
  }

  const fallbackHost = input.hostHeader?.trim() || 'localhost:3000';
  const proto = input.protocol || 'http';
  return `${proto}://${fallbackHost}`;
}

export function resolveRequestPublicBaseUrl(req: Request): string {
  const originHeader = req.get('origin');
  const forwardedProto = req.get('x-forwarded-proto');
  const forwardedHost = req.get('x-forwarded-host');
  const hostHeader = req.get('host');
  return resolvePublicBaseUrl({
    originHeader,
    forwardedProto,
    forwardedHost,
    protocol: req.protocol,
    hostHeader,
  });
}

export function buildTableQrUrl(baseUrl: string, rawQrToken: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  return `${cleanBase}/client?qr=${encodeURIComponent(rawQrToken)}`;
}
