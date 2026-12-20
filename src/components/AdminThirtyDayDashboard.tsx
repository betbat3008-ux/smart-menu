import React, { useMemo } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { TrendingDown, TrendingUp } from 'lucide-react';
import type { DailyMetricsDto } from '../shared/dashboardMetrics';
import { formatCents } from '../shared/orderRules';
import {
  buildThirtyDayDashboardModel,
  type ThirtyDayChartPoint,
} from '../shared/thirtyDayDashboard';

interface AdminThirtyDayDashboardProps {
  metrics: DailyMetricsDto | null;
  currency?: string;
  currencyDecimals?: 2 | 3;
  loading?: boolean;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

interface CustomTooltipPayloadItem {
  payload?: ThirtyDayChartPoint;
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
  currency: string;
  currencyDecimals?: 2 | 3;
  mode: 'revenue' | 'orders';
}

const ThirtyDayChartTooltip: React.FC<ChartTooltipProps> = ({
  active,
  payload,
  currency,
  currencyDecimals,
  mode,
}) => {
  if (!active || !payload || payload.length === 0 || !payload[0]?.payload) {
    return null;
  }
  const point = payload[0].payload;

  return (
    <div className="rounded-lg border border-[#E6E3DC] bg-white px-3 py-2.5 text-xs shadow-sm">
      <p className="font-semibold text-[#18181B]">{point.dateLabel}</p>
      {mode === 'revenue' ? (
        <div className="mt-1 space-y-0.5 font-mono tabular-nums">
          <p className="font-bold text-[#14532D]">
            {formatCents(point.revenueCents, currency, currencyDecimals)}
          </p>
          <p className="text-[11px] text-[#57534E]">
            {point.orderCount} {point.orderCount === 1 ? 'order' : 'orders'} · Cumul.{' '}
            {formatCents(point.cumulativeRevenueCents, currency, currencyDecimals)}
          </p>
        </div>
      ) : (
        <div className="mt-1 space-y-0.5 font-mono tabular-nums">
          <p className="font-bold text-[#B45309]">
            {point.orderCount} {point.orderCount === 1 ? 'order' : 'orders'}
          </p>
          <p className="text-[11px] text-[#57534E]">
            {formatCents(point.revenueCents, currency, currencyDecimals)}
            {point.orderCount > 0
              ? ` · Avg ${formatCents(point.avgTicketCents, currency, currencyDecimals)}`
              : ''}
          </p>
        </div>
      )}
    </div>
  );
};

function renderTrendDelta(delta: number | null) {
  if (delta === null) {
    return <span className="text-[11px] text-[#78716C]">Baseline building</span>;
  }
  const isPositive = delta >= 0;
  const Icon = isPositive ? TrendingUp : TrendingDown;
  return (
    <span
      className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold tabular-nums ${
        isPositive ? 'text-[#15803D]' : 'text-[#B91C1C]'
      }`}
    >
      <Icon className="h-3 w-3" />
      {isPositive ? '+' : ''}
      {delta.toFixed(1)}% vs prior 15d
    </span>
  );
}

export const AdminThirtyDayDashboard: React.FC<AdminThirtyDayDashboardProps> = ({
  metrics,
  currency = 'TND',
  currencyDecimals,
  loading = false,
}) => {
  const model = useMemo(
    () => buildThirtyDayDashboardModel(metrics, currency, currencyDecimals),
    [metrics, currency, currencyDecimals]
  );

  const animateCharts = !prefersReducedMotion();

  if (loading && !metrics) {
    return (
      <section
        data-testid="admin-30day-dashboard"
        className="overflow-hidden rounded-xl border border-[#E6E3DC] bg-white p-6"
      >
        <div className="h-5 w-56 animate-pulse rounded bg-[#EFECE6]" />
        <div className="mt-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="h-16 animate-pulse rounded-lg bg-[#F8F7F4]" />
          <div className="h-16 animate-pulse rounded-lg bg-[#F8F7F4]" />
          <div className="h-16 animate-pulse rounded-lg bg-[#F8F7F4]" />
          <div className="h-16 animate-pulse rounded-lg bg-[#F8F7F4]" />
        </div>
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="h-60 animate-pulse rounded-lg bg-[#F8F7F4]" />
          <div className="h-60 animate-pulse rounded-lg bg-[#F8F7F4]" />
        </div>
      </section>
    );
  }

  const formatAxisCurrency = (value: number) => {
    if (value === 0) return '0';
    if (value >= 1000) return `${(value / 1000).toFixed(1)}k`;
    return model.decimals === 3 && value < 10 ? value.toFixed(1) : String(Math.round(value));
  };

  const windowStartLabel = model.points[0]?.dateLabel ?? '';
  const windowEndLabel = model.points[model.points.length - 1]?.dateLabel ?? '';

  return (
    <section
      data-testid="admin-30day-dashboard"
      className="overflow-hidden rounded-xl border border-[#E6E3DC] bg-white"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E6E3DC] px-6 py-4">
        <div>
          <h2 className="text-base font-bold text-[#18181B]">
            30-Day Revenue &amp; Order Volume
          </h2>
          <p className="mt-0.5 text-xs text-[#57534E]">
            Rolling 30-day performance
            {windowStartLabel && windowEndLabel ? ` · ${windowStartLabel} – ${windowEndLabel}` : ''}
            {` · ${model.summary.activeDaysCount}/30 active days`}
          </p>
        </div>
        <span className="font-mono text-xs text-[#57534E] tabular-nums">
          Currency: {currency}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-px border-b border-[#E6E3DC] bg-[#E6E3DC] sm:grid-cols-4">
        <div className="bg-white px-4 py-4 sm:px-6">
          <p className="text-xs font-medium text-[#57534E]">30-Day Revenue</p>
          <p
            data-testid="thirty-day-total-revenue"
            className="mt-1 font-mono text-lg font-bold text-[#18181B] tabular-nums sm:text-xl"
          >
            {formatCents(model.summary.totalRevenueCents, currency, model.decimals)}
          </p>
          <div className="mt-1">{renderTrendDelta(model.summary.revenueDeltaPercent)}</div>
        </div>

        <div className="bg-white px-4 py-4 sm:px-6">
          <p className="text-xs font-medium text-[#57534E]">30-Day Orders</p>
          <p
            data-testid="thirty-day-total-orders"
            className="mt-1 font-mono text-lg font-bold text-[#18181B] tabular-nums sm:text-xl"
          >
            {model.summary.totalOrders}
          </p>
          <div className="mt-1">{renderTrendDelta(model.summary.orderDeltaPercent)}</div>
        </div>

        <div className="bg-white px-4 py-4 sm:px-6">
          <p className="text-xs font-medium text-[#57534E]">Daily Avg Revenue</p>
          <p className="mt-1 font-mono text-lg font-bold text-[#14532D] tabular-nums sm:text-xl">
            {formatCents(model.summary.avgDailyRevenueCents, currency, model.decimals)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-[#57534E] tabular-nums">
            Avg ticket {formatCents(model.summary.avgTicketCents, currency, model.decimals)}
          </p>
        </div>

        <div className="bg-white px-4 py-4 sm:px-6">
          <p className="text-xs font-medium text-[#57534E]">Peak Revenue Day</p>
          <p className="mt-1 font-mono text-lg font-bold text-[#B45309] tabular-nums sm:text-xl">
            {model.summary.peakRevenueDay
              ? formatCents(model.summary.peakRevenueDay.revenueCents, currency, model.decimals)
              : '—'}
          </p>
          <p className="mt-1 font-mono text-[11px] text-[#57534E] tabular-nums">
            {model.summary.peakRevenueDay
              ? `${model.summary.peakRevenueDay.label} · ${model.summary.peakRevenueDay.orderCount} orders`
              : 'No orders in window'}
          </p>
        </div>
      </div>

      {!model.summary.hasData ? (
        <div className="px-6 py-12 text-center">
          <p className="text-sm font-medium text-[#57534E]">
            No non-cancelled orders recorded in the last 30 days.
          </p>
          <p className="mt-1 text-xs text-[#78716C]">
            Daily revenue trends and order volume bars will populate automatically as orders arrive.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 divide-y divide-[#E6E3DC] lg:grid-cols-2 lg:divide-x lg:divide-y-0">
          <div className="min-w-0 px-4 py-5 sm:px-6" data-testid="recharts-revenue-chart">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <div>
                <h3 className="text-sm font-bold text-[#18181B]">Daily Revenue Trend</h3>
                <p className="text-xs text-[#57534E]">
                  Gross sales per day ({currency}) over last 30 days
                </p>
              </div>
              <span className="shrink-0 whitespace-nowrap font-mono text-xs font-semibold text-[#14532D] tabular-nums">
                {formatCents(model.summary.totalRevenueCents, currency, model.decimals)}
              </span>
            </div>

            <div className="h-[240px] w-full min-w-0">
              <ResponsiveContainer width="100%" height={240} minWidth={0}>
                <AreaChart
                  data={model.points}
                  margin={{ top: 8, right: 8, left: -12, bottom: 4 }}
                >
                  <defs>
                    <linearGradient id="thirtyDayRevenueFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#14532D" stopOpacity={0.2} />
                      <stop offset="95%" stopColor="#14532D" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#EFECE6" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="dateLabel"
                    interval={5}
                    tick={{ fontSize: 11, fill: '#78716C' }}
                    tickLine={false}
                    axisLine={{ stroke: '#E6E3DC' }}
                  />
                  <YAxis
                    tickFormatter={formatAxisCurrency}
                    tick={{ fontSize: 11, fill: '#78716C' }}
                    tickLine={false}
                    axisLine={false}
                    width={52}
                  />
                  <Tooltip
                    content={
                      <ThirtyDayChartTooltip
                        currency={currency}
                        currencyDecimals={model.decimals}
                        mode="revenue"
                      />
                    }
                  />
                  <Area
                    type="monotone"
                    dataKey="revenueMajor"
                    name="Daily Revenue"
                    baseValue={0}
                    stroke="#14532D"
                    strokeWidth={2}
                    fill="url(#thirtyDayRevenueFill)"
                    activeDot={{ r: 4, fill: '#14532D', stroke: '#FFFFFF', strokeWidth: 2 }}
                    isAnimationActive={animateCharts}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="min-w-0 px-4 py-5 sm:px-6" data-testid="recharts-volume-chart">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <div>
                <h3 className="text-sm font-bold text-[#18181B]">Daily Order Volume</h3>
                <p className="text-xs text-[#57534E]">Completed &amp; active orders per day</p>
              </div>
              <span className="shrink-0 whitespace-nowrap font-mono text-xs font-semibold text-[#B45309] tabular-nums">
                {model.summary.peakOrdersDay
                  ? `Peak: ${model.summary.peakOrdersDay.orderCount} on ${model.summary.peakOrdersDay.label}`
                  : `${model.summary.totalOrders} orders`}
              </span>
            </div>

            <div className="h-[240px] w-full min-w-0">
              <ResponsiveContainer width="100%" height={240} minWidth={0}>
                <BarChart
                  data={model.points}
                  margin={{ top: 8, right: 8, left: -16, bottom: 4 }}
                >
                  <CartesianGrid stroke="#EFECE6" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="dateLabel"
                    interval={5}
                    tick={{ fontSize: 11, fill: '#78716C' }}
                    tickLine={false}
                    axisLine={{ stroke: '#E6E3DC' }}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: '#78716C' }}
                    tickLine={false}
                    axisLine={false}
                    width={40}
                  />
                  <Tooltip
                    cursor={{ fill: '#F8F7F4' }}
                    content={
                      <ThirtyDayChartTooltip
                        currency={currency}
                        currencyDecimals={model.decimals}
                        mode="orders"
                      />
                    }
                  />
                  <Bar
                    dataKey="orderCount"
                    name="Orders"
                    fill="#B45309"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={18}
                    isAnimationActive={animateCharts}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
