import { formatPrepStatusLabel, type LangCode } from './i18n.ts';

export type PrepUrgency = 'ready' | 'on_track' | 'due_soon' | 'overdue';

export interface OrderPrepItemInput {
  prepMinutes?: number | null;
  quantity: number;
}

export interface OrderPrepProgress {
  estimatedPrepMinutes: number;
  elapsedMinutes: number;
  remainingMinutes: number;
  overdueMinutes: number;
  percent: number;
  estimatedReadyAtIso: string;
  urgency: PrepUrgency;
  statusLabel: string;
}

/**
 * Calculates realistic coffee-bar prep time for an order:
 * base equals the longest single item prep time plus minor batching time for extra cups/pastries.
 */
export function computeEstimatedOrderPrepMinutes(items: readonly OrderPrepItemInput[]): number {
  if (!items || items.length === 0) return 4;
  let maxPrep = 0;
  let totalUnits = 0;
  for (const item of items) {
    const qty = Number.isFinite(item.quantity) && item.quantity > 0 ? Math.floor(item.quantity) : 1;
    const prep =
      typeof item.prepMinutes === 'number' && Number.isFinite(item.prepMinutes) && item.prepMinutes > 0
        ? item.prepMinutes
        : 4;
    if (prep > maxPrep) maxPrep = prep;
    totalUnits += qty;
  }
  if (maxPrep <= 0) maxPrep = 4;
  const batchOverhead = Math.min(6, Math.floor(Math.max(0, totalUnits - 1) * 0.5));
  return Math.max(1, maxPrep + batchOverhead);
}

export function computeOrderPrepProgress(
  order: {
    status: string;
    createdAt: string;
    readyAt?: string | null;
    estimatedPrepMinutes?: number | null;
    items?: readonly OrderPrepItemInput[];
  },
  nowMs: number = Date.now(),
  lang: LangCode = 'en'
): OrderPrepProgress {
  const estimatedPrepMinutes =
    typeof order.estimatedPrepMinutes === 'number' &&
    Number.isFinite(order.estimatedPrepMinutes) &&
    order.estimatedPrepMinutes > 0
      ? Math.round(order.estimatedPrepMinutes)
      : computeEstimatedOrderPrepMinutes(order.items ?? []);

  const parsedCreated = Date.parse(order.createdAt);
  const createdMs = Number.isFinite(parsedCreated) ? parsedCreated : nowMs;
  const totalMs = estimatedPrepMinutes * 60_000;
  const estimatedReadyAtIso = new Date(createdMs + totalMs).toISOString();

  if (order.status === 'READY' || order.status === 'SERVED') {
    const readyMs = order.readyAt ? Date.parse(order.readyAt) : nowMs;
    const elapsedMs = Math.max(0, (Number.isFinite(readyMs) ? readyMs : nowMs) - createdMs);
    return {
      estimatedPrepMinutes,
      elapsedMinutes: Math.max(1, Math.round(elapsedMs / 60_000)),
      remainingMinutes: 0,
      overdueMinutes: 0,
      percent: 100,
      estimatedReadyAtIso,
      urgency: 'ready',
      statusLabel: formatPrepStatusLabel(order.status, 'ready', 0, 0, lang),
    };
  }

  const elapsedMs = Math.max(0, nowMs - createdMs);
  const elapsedMinutes = Math.floor(elapsedMs / 60_000);
  const percent = Math.min(100, Math.max(0, Math.round((elapsedMs / totalMs) * 100)));

  if (elapsedMs >= totalMs) {
    const overdueMinutes = Math.floor((elapsedMs - totalMs) / 60_000);
    return {
      estimatedPrepMinutes,
      elapsedMinutes,
      remainingMinutes: 0,
      overdueMinutes,
      percent: 100,
      estimatedReadyAtIso,
      urgency: 'overdue',
      statusLabel: formatPrepStatusLabel(order.status, 'overdue', 0, overdueMinutes, lang),
    };
  }

  const remainingMinutes = Math.max(1, Math.ceil((totalMs - elapsedMs) / 60_000));
  const urgency: PrepUrgency = percent >= 75 ? 'due_soon' : 'on_track';

  return {
    estimatedPrepMinutes,
    elapsedMinutes,
    remainingMinutes,
    overdueMinutes: 0,
    percent,
    estimatedReadyAtIso,
    urgency,
    statusLabel: formatPrepStatusLabel(order.status, urgency, remainingMinutes, 0, lang),
  };
}
