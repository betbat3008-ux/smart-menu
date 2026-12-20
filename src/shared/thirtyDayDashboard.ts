import type { DailyMetricsDto } from './dashboardMetrics';
import { getCurrencyDecimals } from './orderRules';

export interface ThirtyDayChartPoint {
  dayIndex: number;
  dateLabel: string;
  revenueCents: number;
  revenueMajor: number;
  cumulativeRevenueCents: number;
  cumulativeRevenueMajor: number;
  orderCount: number;
  avgTicketCents: number;
  avgPrepMinutes: number | null;
}

export interface ThirtyDayPeakDay {
  label: string;
  revenueCents: number;
  orderCount: number;
}

export interface ThirtyDayDashboardSummary {
  totalRevenueCents: number;
  totalOrders: number;
  avgDailyRevenueCents: number;
  avgTicketCents: number;
  activeDaysCount: number;
  peakRevenueDay: ThirtyDayPeakDay | null;
  peakOrdersDay: ThirtyDayPeakDay | null;
  revenueDeltaPercent: number | null;
  orderDeltaPercent: number | null;
  hasData: boolean;
}

export interface ThirtyDayDashboardModel {
  points: ThirtyDayChartPoint[];
  summary: ThirtyDayDashboardSummary;
  decimals: 2 | 3;
  divisor: 100 | 1000;
}

function roundToDecimals(value: number, decimals: 2 | 3): number {
  const factor = decimals === 3 ? 1000 : 100;
  return Math.round(value * factor) / factor;
}

function computeHalfPeriodDeltaPercent(firstHalf: number, secondHalf: number): number | null {
  if (firstHalf <= 0) return null;
  return Math.round(((secondHalf - firstHalf) / firstHalf) * 1000) / 10;
}

export function buildThirtyDayDashboardModel(
  metrics: DailyMetricsDto | null | undefined,
  currency = 'TND',
  currencyDecimals?: 2 | 3
): ThirtyDayDashboardModel {
  const decimals: 2 | 3 =
    currencyDecimals === 2 || currencyDecimals === 3
      ? currencyDecimals
      : getCurrencyDecimals(currency) === 3
        ? 3
        : 2;
  const divisor: 100 | 1000 = decimals === 3 ? 1000 : 100;

  const series = metrics?.hourlySeries ?? [];
  if (series.length === 0) {
    return {
      points: [],
      summary: {
        totalRevenueCents: 0,
        totalOrders: 0,
        avgDailyRevenueCents: 0,
        avgTicketCents: 0,
        activeDaysCount: 0,
        peakRevenueDay: null,
        peakOrdersDay: null,
        revenueDeltaPercent: null,
        orderDeltaPercent: null,
        hasData: false,
      },
      decimals,
      divisor,
    };
  }

  let totalRevenueCents = 0;
  let totalOrders = 0;
  let activeDaysCount = 0;
  let peakRevenueDay: ThirtyDayPeakDay | null = null;
  let peakOrdersDay: ThirtyDayPeakDay | null = null;

  const points: ThirtyDayChartPoint[] = series.map((bucket, idx) => {
    const rev = Math.max(0, bucket.revenueCents);
    const orders = Math.max(0, bucket.orderCount);
    const cumRev = Math.max(0, bucket.cumulativeRevenueCents);
    const avgTicket = orders > 0 ? Math.round(rev / orders) : 0;

    totalRevenueCents += rev;
    totalOrders += orders;
    if (orders > 0 || rev > 0) {
      activeDaysCount += 1;
    }

    if (
      rev > 0 &&
      (!peakRevenueDay ||
        rev > peakRevenueDay.revenueCents ||
        (rev === peakRevenueDay.revenueCents && orders >= peakRevenueDay.orderCount))
    ) {
      peakRevenueDay = {
        label: bucket.label,
        revenueCents: rev,
        orderCount: orders,
      };
    }

    if (
      orders > 0 &&
      (!peakOrdersDay ||
        orders > peakOrdersDay.orderCount ||
        (orders === peakOrdersDay.orderCount && rev >= peakOrdersDay.revenueCents))
    ) {
      peakOrdersDay = {
        label: bucket.label,
        revenueCents: rev,
        orderCount: orders,
      };
    }

    return {
      dayIndex: idx,
      dateLabel: bucket.label,
      revenueCents: rev,
      revenueMajor: roundToDecimals(rev / divisor, decimals),
      cumulativeRevenueCents: cumRev,
      cumulativeRevenueMajor: roundToDecimals(cumRev / divisor, decimals),
      orderCount: orders,
      avgTicketCents: avgTicket,
      avgPrepMinutes: bucket.avgPrepMinutes,
    };
  });

  const midpoint = Math.floor(points.length / 2);
  const firstHalfPoints = points.slice(0, midpoint);
  const secondHalfPoints = points.slice(midpoint);

  const firstHalfRev = firstHalfPoints.reduce((s, p) => s + p.revenueCents, 0);
  const secondHalfRev = secondHalfPoints.reduce((s, p) => s + p.revenueCents, 0);
  const firstHalfOrders = firstHalfPoints.reduce((s, p) => s + p.orderCount, 0);
  const secondHalfOrders = secondHalfPoints.reduce((s, p) => s + p.orderCount, 0);

  return {
    points,
    summary: {
      totalRevenueCents,
      totalOrders,
      avgDailyRevenueCents: points.length > 0 ? Math.round(totalRevenueCents / points.length) : 0,
      avgTicketCents: totalOrders > 0 ? Math.round(totalRevenueCents / totalOrders) : 0,
      activeDaysCount,
      peakRevenueDay,
      peakOrdersDay,
      revenueDeltaPercent: computeHalfPeriodDeltaPercent(firstHalfRev, secondHalfRev),
      orderDeltaPercent: computeHalfPeriodDeltaPercent(firstHalfOrders, secondHalfOrders),
      hasData: totalOrders > 0 || totalRevenueCents > 0,
    },
    decimals,
    divisor,
  };
}
