import type { OrderStatus } from './orderRules';

export interface MetricsOrderInput {
  id: string;
  orderNumber: number;
  tableLabel: string;
  status: OrderStatus | string;
  totalCents: number;
  createdAt: string;
  updatedAt: string;
  readyAt?: string | null;
}

export interface HourlyMetricBucket {
  hour: number;
  label: string;
  revenueCents: number;
  cumulativeRevenueCents: number;
  orderCount: number;
  avgPrepMinutes: number | null;
}

export interface PipelineStageMetric {
  status: OrderStatus;
  label: string;
  count: number;
  revenueCents: number;
  isActive: boolean;
}

export interface PrepTimeSample {
  orderId: string;
  orderNumber: number;
  tableLabel: string;
  status: OrderStatus;
  minutes: number;
  isCompleted: boolean;
  createdAt: string;
}

export type DateRangePreset = 'today' | 'yesterday' | 'last7' | 'last30' | 'custom';

export interface DateRangeSelection {
  preset: DateRangePreset;
  startDate: string; // YYYY-MM-DD local calendar
  endDate: string; // YYYY-MM-DD local calendar (inclusive)
  dayStartIso: string;
  dayEndIso: string; // exclusive
  tzOffsetMinutes: number;
  label: string;
}

export interface DailyMetricsDto {
  dayStartIso: string;
  dayEndIso: string;
  rangeLabel: string;
  bucketGranularity: 'hour' | 'day';
  generatedAt: string;
  activeOrders: number;
  pendingOrders: number;
  confirmedOrders: number;
  preparingOrders: number;
  readyOrders: number;
  servedTodayOrders: number;
  cancelledTodayOrders: number;
  ordersTodayCount: number;
  revenueTodayCents: number;
  avgTicketTodayCents: number;
  avgPrepMinutes: number | null;
  prepSampleCount: number;
  activeQueueAvgWaitMinutes: number | null;
  hourlySeries: HourlyMetricBucket[];
  pipelineBreakdown: PipelineStageMetric[];
  prepTimeSamples: PrepTimeSample[];
}

const ACTIVE_STATUS_SET = new Set<string>(['PENDING', 'CONFIRMED', 'PREPARING', 'READY']);
const PREP_COMPLETED_STATUS_SET = new Set<string>(['READY', 'SERVED']);
const IN_FLIGHT_KITCHEN_STATUS_SET = new Set<string>(['PENDING', 'CONFIRMED', 'PREPARING']);
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

const STAGE_SPECS: ReadonlyArray<{ status: OrderStatus; label: string; isActive: boolean }> = [
  { status: 'PENDING', label: 'Incoming', isActive: true },
  { status: 'CONFIRMED', label: 'Confirmed', isActive: true },
  { status: 'PREPARING', label: 'Preparing', isActive: true },
  { status: 'READY', label: 'Ready', isActive: true },
  { status: 'SERVED', label: 'Served', isActive: false },
];

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

function parseTimestampMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function formatHourLabel(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`;
}

function formatDateKeyFromParts(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function formatShortDate(date: Date): string {
  return `${MONTH_SHORT[date.getMonth()]} ${date.getDate()}`;
}

export function formatLocalDateInputValue(date: Date): string {
  return formatDateKeyFromParts(date.getFullYear(), date.getMonth(), date.getDate());
}

export function parseLocalDateInputValue(dateStr: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const day = Number(match[3]);
  const parsed = new Date(year, monthIndex, day, 0, 0, 0, 0);
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== monthIndex ||
    parsed.getDate() !== day
  ) {
    return null;
  }
  return parsed;
}

function formatCustomRangeLabel(start: Date, end: Date): string {
  const sameDay =
    start.getFullYear() === end.getFullYear() &&
    start.getMonth() === end.getMonth() &&
    start.getDate() === end.getDate();
  if (sameDay) {
    return `${formatShortDate(start)}, ${start.getFullYear()}`;
  }
  if (start.getFullYear() === end.getFullYear()) {
    return `${formatShortDate(start)} – ${formatShortDate(end)}, ${end.getFullYear()}`;
  }
  return `${formatShortDate(start)}, ${start.getFullYear()} – ${formatShortDate(end)}, ${end.getFullYear()}`;
}

export function resolveDateRangeSelection(
  preset: DateRangePreset,
  custom?: { startDate: string; endDate: string },
  now: Date = new Date()
): DateRangeSelection {
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);

  let start = todayStart;
  let endInclusive = todayStart;
  let label = 'Today';

  if (preset === 'yesterday') {
    start = new Date(todayStart.getFullYear(), todayStart.getMonth(), todayStart.getDate() - 1, 0, 0, 0, 0);
    endInclusive = start;
    label = 'Yesterday';
  } else if (preset === 'last7') {
    start = new Date(todayStart.getFullYear(), todayStart.getMonth(), todayStart.getDate() - 6, 0, 0, 0, 0);
    endInclusive = todayStart;
    label = 'Last 7 Days';
  } else if (preset === 'last30') {
    start = new Date(todayStart.getFullYear(), todayStart.getMonth(), todayStart.getDate() - 29, 0, 0, 0, 0);
    endInclusive = todayStart;
    label = 'Last 30 Days';
  } else if (preset === 'custom' && custom) {
    const parsedStart = parseLocalDateInputValue(custom.startDate);
    const parsedEnd = parseLocalDateInputValue(custom.endDate);
    if (parsedStart && parsedEnd) {
      if (parsedEnd.getTime() < parsedStart.getTime()) {
        start = parsedEnd;
        endInclusive = parsedStart;
      } else {
        start = parsedStart;
        endInclusive = parsedEnd;
      }
      // Cap custom window at 90 inclusive days to match backend guardrails
      const maxDaysMs = 89 * 24 * 60 * 60 * 1000;
      if (endInclusive.getTime() - start.getTime() > maxDaysMs) {
        start = new Date(
          endInclusive.getFullYear(),
          endInclusive.getMonth(),
          endInclusive.getDate() - 89,
          0,
          0,
          0,
          0
        );
      }
      label = formatCustomRangeLabel(start, endInclusive);
    }
  }

  const endExclusive = new Date(
    endInclusive.getFullYear(),
    endInclusive.getMonth(),
    endInclusive.getDate() + 1,
    0,
    0,
    0,
    0
  );

  return {
    preset,
    startDate: formatLocalDateInputValue(start),
    endDate: formatLocalDateInputValue(endInclusive),
    dayStartIso: start.toISOString(),
    dayEndIso: endExclusive.toISOString(),
    tzOffsetMinutes: start.getTimezoneOffset(),
    label,
  };
}

export function getLocalDayBounds(now: Date = new Date()): {
  dayStartIso: string;
  dayEndIso: string;
  tzOffsetMinutes: number;
} {
  const today = resolveDateRangeSelection('today', undefined, now);
  return {
    dayStartIso: today.dayStartIso,
    dayEndIso: today.dayEndIso,
    tzOffsetMinutes: today.tzOffsetMinutes,
  };
}

export function computeDailyDashboardMetrics(
  orders: readonly MetricsOrderInput[],
  options: {
    dayStartMs: number;
    dayEndMs: number;
    nowMs?: number;
    tzOffsetMinutes?: number;
    rangeLabel?: string;
  }
): DailyMetricsDto {
  const nowMs = options.nowMs ?? Date.now();
  const tzOffsetMinutes = options.tzOffsetMinutes ?? 0;
  const dayStartMs = options.dayStartMs;
  const dayEndMs = Math.max(dayStartMs + 60_000, options.dayEndMs);
  const spanMs = dayEndMs - dayStartMs;
  const isMultiDay = spanMs > 36 * 60 * 60 * 1000;
  const bucketGranularity: 'hour' | 'day' = isMultiDay ? 'day' : 'hour';
  const rangeIncludesNow = dayStartMs <= nowMs && nowMs < dayEndMs;

  let activeOrders = 0;
  let pendingOrders = 0;
  let confirmedOrders = 0;
  let preparingOrders = 0;
  let readyOrders = 0;

  let servedTodayOrders = 0;
  let cancelledTodayOrders = 0;
  let ordersTodayCount = 0;
  let revenueTodayCents = 0;

  const prepDurations: number[] = [];
  const activeWaitDurations: number[] = [];
  const prepTimeSamples: PrepTimeSample[] = [];

  const stageCounts = new Map<OrderStatus, { count: number; revenueCents: number }>();
  for (const spec of STAGE_SPECS) {
    stageCounts.set(spec.status, { count: 0, revenueCents: 0 });
  }

  // Hourly map (0..23) used for single-day windows
  const hourMap = new Map<
    number,
    { revenueCents: number; orderCount: number; prepSum: number; prepCount: number }
  >();
  if (!isMultiDay) {
    for (let h = 0; h < 24; h += 1) {
      hourMap.set(h, { revenueCents: 0, orderCount: 0, prepSum: 0, prepCount: 0 });
    }
  }

  // Daily map (keyed by local YYYY-MM-DD) used for multi-day windows
  const dayBuckets: Array<{
    key: string;
    label: string;
    revenueCents: number;
    orderCount: number;
    prepSum: number;
    prepCount: number;
  }> = [];
  const dayBucketByKey = new Map<string, (typeof dayBuckets)[number]>();

  if (isMultiDay) {
    const totalDays = Math.max(2, Math.min(95, Math.round(spanMs / 86_400_000)));
    const startShifted = new Date(dayStartMs - tzOffsetMinutes * 60_000);
    const startY = startShifted.getUTCFullYear();
    const startM = startShifted.getUTCMonth();
    const startD = startShifted.getUTCDate();

    for (let d = 0; d < totalDays; d += 1) {
      const dt = new Date(Date.UTC(startY, startM, startD + d));
      const key = formatDateKeyFromParts(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate());
      const label = `${MONTH_SHORT[dt.getUTCMonth()]} ${dt.getUTCDate()}`;
      const entry = { key, label, revenueCents: 0, orderCount: 0, prepSum: 0, prepCount: 0 };
      dayBuckets.push(entry);
      dayBucketByKey.set(key, entry);
    }
  }

  for (const order of orders) {
    const status = order.status as OrderStatus;

    // Live kitchen active queue is always counted regardless of selected date window
    if (ACTIVE_STATUS_SET.has(status)) {
      activeOrders += 1;
      if (status === 'PENDING') pendingOrders += 1;
      else if (status === 'CONFIRMED') confirmedOrders += 1;
      else if (status === 'PREPARING') preparingOrders += 1;
      else if (status === 'READY') readyOrders += 1;
    }

    const createdMs = parseTimestampMs(order.createdAt);
    const updatedMs = parseTimestampMs(order.updatedAt) ?? createdMs;
    const readyMs = parseTimestampMs(order.readyAt) ?? updatedMs;

    const isInWindow = createdMs !== null && createdMs >= dayStartMs && createdMs < dayEndMs;

    // Pipeline stages: if range includes today, show live active tickets + served tickets in range;
    // for strictly historical ranges (e.g., Yesterday), show only orders created in that window.
    if (ACTIVE_STATUS_SET.has(status) && (rangeIncludesNow || isInWindow)) {
      const stage = stageCounts.get(status);
      if (stage) {
        stage.count += 1;
        stage.revenueCents += order.totalCents;
      }
    } else if (status === 'SERVED' && isInWindow) {
      const stage = stageCounts.get('SERVED');
      if (stage) {
        stage.count += 1;
        stage.revenueCents += order.totalCents;
      }
    }

    if (IN_FLIGHT_KITCHEN_STATUS_SET.has(status) && createdMs !== null) {
      const elapsedMinutes = roundOneDecimal(Math.max(0, nowMs - createdMs) / 60_000);
      activeWaitDurations.push(elapsedMinutes);
      if (rangeIncludesNow || isInWindow) {
        prepTimeSamples.push({
          orderId: order.id,
          orderNumber: order.orderNumber,
          tableLabel: order.tableLabel,
          status,
          minutes: elapsedMinutes,
          isCompleted: false,
          createdAt: order.createdAt,
        });
      }
    }

    if (!isInWindow || createdMs === null) {
      continue;
    }

    if (status === 'CANCELLED') {
      cancelledTodayOrders += 1;
      continue;
    }

    ordersTodayCount += 1;
    revenueTodayCents += order.totalCents;
    if (status === 'SERVED') {
      servedTodayOrders += 1;
    }

    let targetBucket: {
      revenueCents: number;
      orderCount: number;
      prepSum: number;
      prepCount: number;
    };

    if (isMultiDay) {
      const shifted = new Date(createdMs - tzOffsetMinutes * 60_000);
      const key = formatDateKeyFromParts(
        shifted.getUTCFullYear(),
        shifted.getUTCMonth(),
        shifted.getUTCDate()
      );
      const found =
        dayBucketByKey.get(key) ??
        dayBuckets[
          Math.max(0, Math.min(dayBuckets.length - 1, Math.floor((createdMs - dayStartMs) / 86_400_000)))
        ];
      targetBucket = found;
    } else {
      const hoursSinceStart = Math.floor((createdMs - dayStartMs) / 3_600_000);
      const localHour = Math.max(0, Math.min(23, hoursSinceStart));
      targetBucket = hourMap.get(localHour)!;
    }

    targetBucket.orderCount += 1;
    targetBucket.revenueCents += order.totalCents;

    if (PREP_COMPLETED_STATUS_SET.has(status) && readyMs !== null) {
      const prepMinutes = roundOneDecimal(Math.max(0, readyMs - createdMs) / 60_000);
      prepDurations.push(prepMinutes);
      targetBucket.prepSum += prepMinutes;
      targetBucket.prepCount += 1;
      prepTimeSamples.push({
        orderId: order.id,
        orderNumber: order.orderNumber,
        tableLabel: order.tableLabel,
        status,
        minutes: prepMinutes,
        isCompleted: true,
        createdAt: order.createdAt,
      });
    }
  }

  const avgPrepMinutes =
    prepDurations.length > 0
      ? roundOneDecimal(prepDurations.reduce((acc, v) => acc + v, 0) / prepDurations.length)
      : null;

  const activeQueueAvgWaitMinutes =
    activeWaitDurations.length > 0
      ? roundOneDecimal(
          activeWaitDurations.reduce((acc, v) => acc + v, 0) / activeWaitDurations.length
        )
      : null;

  const avgTicketTodayCents =
    ordersTodayCount > 0 ? Math.round(revenueTodayCents / ordersTodayCount) : 0;

  const hourlySeries: HourlyMetricBucket[] = [];

  if (isMultiDay) {
    let runningRevenueCents = 0;
    dayBuckets.forEach((b, idx) => {
      runningRevenueCents += b.revenueCents;
      hourlySeries.push({
        hour: idx,
        label: b.label,
        revenueCents: b.revenueCents,
        cumulativeRevenueCents: runningRevenueCents,
        orderCount: b.orderCount,
        avgPrepMinutes: b.prepCount > 0 ? roundOneDecimal(b.prepSum / b.prepCount) : null,
      });
    });
  } else {
    const currentLocalDate = new Date(nowMs - tzOffsetMinutes * 60_000);
    const currentHour = Math.max(0, Math.min(23, currentLocalDate.getUTCHours()));

    let minOrderHour: number | null = null;
    let maxOrderHour: number | null = null;
    for (let h = 0; h < 24; h += 1) {
      if (hourMap.get(h)!.orderCount > 0) {
        if (minOrderHour === null) minOrderHour = h;
        maxOrderHour = h;
      }
    }

    const fallbackAnchor = rangeIncludesNow ? currentHour : 14;
    const anchorMin =
      minOrderHour !== null
        ? rangeIncludesNow
          ? Math.min(minOrderHour, currentHour)
          : minOrderHour
        : fallbackAnchor;
    const anchorMax =
      maxOrderHour !== null
        ? rangeIncludesNow
          ? Math.max(maxOrderHour, currentHour)
          : maxOrderHour
        : fallbackAnchor;

    let windowStart = Math.max(0, anchorMin - 2);
    let windowEnd = Math.min(23, Math.max(anchorMax + 1, windowStart + 9));
    if (windowEnd - windowStart < 9) {
      windowStart = Math.max(0, windowEnd - 9);
    }

    let runningRevenueCents = 0;
    for (let h = 0; h < windowStart; h += 1) {
      runningRevenueCents += hourMap.get(h)!.revenueCents;
    }

    for (let h = windowStart; h <= windowEnd; h += 1) {
      const b = hourMap.get(h)!;
      runningRevenueCents += b.revenueCents;
      hourlySeries.push({
        hour: h,
        label: formatHourLabel(h),
        revenueCents: b.revenueCents,
        cumulativeRevenueCents: runningRevenueCents,
        orderCount: b.orderCount,
        avgPrepMinutes: b.prepCount > 0 ? roundOneDecimal(b.prepSum / b.prepCount) : null,
      });
    }
  }

  const pipelineBreakdown: PipelineStageMetric[] = STAGE_SPECS.map((spec) => {
    const entry = stageCounts.get(spec.status)!;
    return {
      status: spec.status,
      label: spec.label,
      count: entry.count,
      revenueCents: entry.revenueCents,
      isActive: spec.isActive,
    };
  });

  // Sort prepTimeSamples chronologically ascending (up to most recent 12 tickets)
  const sortedSamples = [...prepTimeSamples]
    .sort((a, b) => a.orderNumber - b.orderNumber)
    .slice(-12);

  const defaultRangeLabel = isMultiDay ? `Last ${dayBuckets.length} Days` : 'Today';

  return {
    dayStartIso: new Date(dayStartMs).toISOString(),
    dayEndIso: new Date(dayEndMs).toISOString(),
    rangeLabel: options.rangeLabel || defaultRangeLabel,
    bucketGranularity,
    generatedAt: new Date(nowMs).toISOString(),
    activeOrders,
    pendingOrders,
    confirmedOrders,
    preparingOrders,
    readyOrders,
    servedTodayOrders,
    cancelledTodayOrders,
    ordersTodayCount,
    revenueTodayCents,
    avgTicketTodayCents,
    avgPrepMinutes,
    prepSampleCount: prepDurations.length,
    activeQueueAvgWaitMinutes,
    hourlySeries,
    pipelineBreakdown,
    prepTimeSamples: sortedSamples,
  };
}

export interface ProductCircleInput {
  productId: string;
  name: string;
  unitsSold: number;
  revenueCents: number;
  imageUrl?: string | null;
}

export interface ProductCircleSlice {
  productId: string;
  name: string;
  unitsSold: number;
  revenueCents: number;
  value: number;
  sharePercent: number;
  color: string;
  imageUrl?: string | null;
}

const CIRCLE_PALETTE = [
  '#14532D',
  '#B45309',
  '#0369A1',
  '#7C2D12',
  '#4D7C0F',
  '#6D28D9',
  '#57534E',
] as const;

export function buildTopProductSlices(
  items: readonly ProductCircleInput[],
  metric: 'units' | 'revenue',
  maxSlices = 6
): { totalValue: number; slices: ProductCircleSlice[] } {
  const valid = items
    .map((item) => ({
      ...item,
      value: metric === 'units' ? Math.max(0, item.unitsSold) : Math.max(0, item.revenueCents),
    }))
    .filter((item) => item.value > 0)
    .sort((a, b) => b.value - a.value || b.unitsSold - a.unitsSold);

  if (valid.length === 0) {
    return { totalValue: 0, slices: [] };
  }

  const totalValue = valid.reduce((sum, item) => sum + item.value, 0);
  const cappedLimit = Math.max(2, maxSlices);

  const grouped =
    valid.length > cappedLimit
      ? [
          ...valid.slice(0, cappedLimit - 1),
          valid.slice(cappedLimit - 1).reduce(
            (acc, cur) => ({
              productId: 'other_items',
              name: 'Other items',
              unitsSold: acc.unitsSold + cur.unitsSold,
              revenueCents: acc.revenueCents + cur.revenueCents,
              value: acc.value + cur.value,
              imageUrl: null,
            }),
            {
              productId: 'other_items',
              name: 'Other items',
              unitsSold: 0,
              revenueCents: 0,
              value: 0,
              imageUrl: null as string | null,
            }
          ),
        ]
      : valid;

  const slices: ProductCircleSlice[] = grouped.map((item, index) => ({
    productId: item.productId,
    name: item.name,
    unitsSold: item.unitsSold,
    revenueCents: item.revenueCents,
    value: item.value,
    sharePercent: totalValue > 0 ? Math.round((item.value / totalValue) * 1000) / 10 : 0,
    color: CIRCLE_PALETTE[index % CIRCLE_PALETTE.length],
    imageUrl: item.imageUrl ?? null,
  }));

  return { totalValue, slices };
}
