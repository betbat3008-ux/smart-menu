import type { StaffRole } from './orderRules';

export type AppSpace = 'portal' | 'client' | 'staff' | 'split';
export type StaffSubView = 'kitchen' | 'floor' | 'admin';

export function canAccessStaffSubView(role: StaffRole, subView: StaffSubView): boolean {
  if (role === 'SUPER_ADMIN' || role === 'ADMIN' || role === 'MANAGER') {
    return true;
  }
  if (role === 'KITCHEN') {
    return subView === 'kitchen' || subView === 'floor';
  }
  if (role === 'WAITER') {
    return subView === 'floor';
  }
  return false;
}

export function getDefaultStaffSubView(role: StaffRole): StaffSubView {
  if (role === 'KITCHEN') return 'kitchen';
  if (role === 'WAITER') return 'floor';
  return 'admin';
}

export interface ResolvedLocation {
  space: AppSpace;
  staffView: StaffSubView;
  qrToken: string | null;
  autostart: boolean;
}

export function extractQrToken(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';

  // Try parsing full URL, relative path, or query string (?qr=...)
  if (trimmed.includes('qr=')) {
    const qIndex = trimmed.indexOf('?');
    const candidateQuery = qIndex >= 0 ? trimmed.slice(qIndex + 1) : trimmed;
    const params = new URLSearchParams(candidateQuery);
    const extracted = params.get('qr');
    if (extracted && extracted.trim()) {
      return extracted.trim();
    }
    try {
      const normalizedUrl = /^https?:\/\//i.test(trimmed)
        ? trimmed
        : trimmed.startsWith('/')
          ? `https://smartmenu.local${trimmed}`
          : `https://${trimmed}`;
      const parsed = new URL(normalizedUrl);
      const fromUrl = parsed.searchParams.get('qr');
      if (fromUrl && fromUrl.trim()) {
        return fromUrl.trim();
      }
    } catch {
      // Fall back to returning trimmed input below
    }
  }

  return trimmed;
}

export function resolveLocationState(pathname: string, search: string): ResolvedLocation {
  const params = new URLSearchParams(search);
  const rawQr = params.get('qr')?.trim() ?? '';
  const qrToken = rawQr.length > 0 ? rawQr : null;
  const autostart = params.get('autostart') === '1';
  const spaceParam = params.get('space')?.toLowerCase() ?? null;
  const cleanPath = pathname.replace(/\/+$/, '') || '/';

  if (cleanPath === '/split' || cleanPath.startsWith('/split/') || spaceParam === 'split') {
    const staffParam = params.get('staff')?.toLowerCase();
    let staffView: StaffSubView = 'kitchen';
    if (staffParam === 'floor' || cleanPath === '/split/floor') staffView = 'floor';
    else if (staffParam === 'admin' || cleanPath === '/split/admin') staffView = 'admin';
    return {
      space: 'split',
      staffView,
      qrToken,
      autostart: false,
    };
  }

  if (qrToken || autostart) {
    return {
      space: 'client',
      staffView: 'admin',
      qrToken,
      autostart,
    };
  }

  if (cleanPath === '/client' || cleanPath.startsWith('/client/') || spaceParam === 'client') {
    return {
      space: 'client',
      staffView: 'admin',
      qrToken: null,
      autostart: false,
    };
  }

  if (cleanPath === '/staff' || cleanPath.startsWith('/staff/') || spaceParam === 'staff') {
    let staffView: StaffSubView = 'admin';
    if (cleanPath === '/staff/kitchen' || cleanPath === '/staff/bar') staffView = 'kitchen';
    else if (cleanPath === '/staff/floor') staffView = 'floor';
    return {
      space: 'staff',
      staffView,
      qrToken: null,
      autostart: false,
    };
  }

  return {
    space: 'portal',
    staffView: 'admin',
    qrToken: null,
    autostart: false,
  };
}

export function buildPathForSpace(space: AppSpace, staffView: StaffSubView = 'admin'): string {
  if (space === 'client') return '/client';
  if (space === 'split') return '/split';
  if (space === 'staff') return `/staff/${staffView}`;
  return '/';
}
