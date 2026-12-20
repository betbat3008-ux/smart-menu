import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { Download, RefreshCw } from 'lucide-react';
import type { ProductDto, TopProductStatDto } from '../lib/types';
import {
  buildTopProductSlices,
  type DailyMetricsDto,
  type ProductCircleSlice,
} from '../shared/dashboardMetrics';
import { resolveLocalizedProductName, type LangCode } from '../shared/i18n';
import { formatCents } from '../shared/orderRules';

interface AdminRealtimeMetricsWidgetProps {
  metrics: DailyMetricsDto;
  topProducts: TopProductStatDto[];
  lang?: LangCode;
  productsById?: ReadonlyMap<string, ProductDto>;
  currency?: string;
  currencyDecimals?: 2 | 3;
  socketConnected: boolean;
  refreshing: boolean;
  exporting?: boolean;
  onRefresh: () => void;
  onExportPdf: () => void;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

interface ProductDonutChartProps {
  title: string;
  subtitle: string;
  testId: string;
  items: TopProductStatDto[];
  metric: 'units' | 'revenue';
  currency: string;
  currencyDecimals?: 2 | 3;
  rangeLabel: string;
}

const ProductDonutChart: React.FC<ProductDonutChartProps> = ({
  title,
  subtitle,
  testId,
  items,
  metric,
  currency,
  currencyDecimals,
  rangeLabel,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const { totalValue, slices } = useMemo(
    () => buildTopProductSlices(items, metric, 6),
    [items, metric]
  );

  const activeSlice = useMemo(
    () => slices.find((s) => s.productId === hoveredId) ?? null,
    [slices, hoveredId]
  );

  useEffect(() => {
    const svgNode = svgRef.current;
    if (!svgNode) return;

    const size = 196;
    const radius = size / 2;
    const innerR = 55;
    const outerR = 86;
    const duration = prefersReducedMotion() ? 0 : 200;

    const svg = d3
      .select(svgNode)
      .attr('viewBox', `0 0 ${size} ${size}`)
      .attr('width', size)
      .attr('height', size);

    svg.selectAll('*').remove();

    const g = svg.append('g').attr('transform', `translate(${radius},${radius})`);

    if (slices.length === 0) {
      g.append('circle')
        .attr('r', (innerR + outerR) / 2)
        .attr('fill', 'none')
        .attr('stroke', '#E6E3DC')
        .attr('stroke-width', outerR - innerR)
        .attr('stroke-dasharray', '6 4');
      return;
    }

    const pie = d3
      .pie<ProductCircleSlice>()
      .value((d) => d.value)
      .sort(null)
      .padAngle(0.025);

    const arc = d3
      .arc<d3.PieArcDatum<ProductCircleSlice>>()
      .innerRadius(innerR)
      .outerRadius(outerR)
      .cornerRadius(4);

    const arcHover = d3
      .arc<d3.PieArcDatum<ProductCircleSlice>>()
      .innerRadius(innerR)
      .outerRadius(outerR + 6)
      .cornerRadius(4);

    const pieData = pie(slices);

    const paths = g
      .selectAll<SVGPathElement, d3.PieArcDatum<ProductCircleSlice>>('path.donut-slice')
      .data(pieData, (d) => d.data.productId)
      .join('path')
      .attr('class', 'donut-slice')
      .attr('fill', (d) => d.data.color)
      .attr('stroke', '#FFFFFF')
      .attr('stroke-width', 1.5)
      .style('cursor', 'pointer')
      .attr('opacity', (d) =>
        hoveredId && hoveredId !== d.data.productId ? 0.45 : 1
      )
      .attr('d', (d) =>
        hoveredId === d.data.productId ? arcHover(d) || '' : arc(d) || ''
      );

    if (duration > 0) {
      paths
        .transition()
        .duration(duration)
        .attr('d', (d) =>
          hoveredId === d.data.productId ? arcHover(d) || '' : arc(d) || ''
        );
    }

    paths
      .on('mouseenter', (_event, d) => {
        setHoveredId(d.data.productId);
      })
      .on('mouseleave', () => {
        setHoveredId(null);
      });
  }, [slices, hoveredId]);

  const centerHeadline = activeSlice
    ? metric === 'units'
      ? `${activeSlice.unitsSold} sold`
      : formatCents(activeSlice.revenueCents, currency, currencyDecimals)
    : metric === 'units'
      ? String(totalValue)
      : formatCents(totalValue, currency, currencyDecimals);

  const centerSubline = activeSlice
    ? `${activeSlice.sharePercent.toFixed(0)}% · ${activeSlice.name}`
    : metric === 'units'
      ? 'Total items sold'
      : 'Total sales';

  return (
    <div className="px-6 py-5">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[#18181B]">{title}</h3>
          <p className="text-xs text-[#57534E]">{subtitle}</p>
        </div>
        <span className="font-mono text-xs text-[#57534E] tabular-nums">{rangeLabel}</span>
      </div>

      {slices.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-[#E6E3DC] bg-[#F8F7F4]/60 px-4 py-8 text-center">
          <svg
            ref={svgRef}
            data-testid={testId}
            role="img"
            aria-label={`Empty ${title} circle chart for ${rangeLabel}`}
            className="h-36 w-36 opacity-60"
          />
          <p className="text-xs text-[#57534E]">
            No product sales recorded for {rangeLabel}. Circle shares will appear as coffee bar
            orders come in.
          </p>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center">
          <div className="relative flex shrink-0 items-center justify-center">
            <svg
              ref={svgRef}
              data-testid={testId}
              role="img"
              aria-label={`D3 circle graph showing ${title} for ${rangeLabel}`}
              className="block overflow-visible"
            />
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-5 text-center">
              <span className="font-mono text-sm font-bold text-[#18181B] tabular-nums">
                {centerHeadline}
              </span>
              <span className="mt-0.5 max-w-[94px] truncate text-[11px] font-medium text-[#57534E]">
                {centerSubline}
              </span>
            </div>
          </div>

          <ul className="w-full min-w-0 flex-1 divide-y divide-[#F0EDE6]">
            {slices.map((slice, idx) => {
              const isHighlighted = hoveredId === slice.productId;
              return (
                <li
                  key={slice.productId}
                  onMouseEnter={() => setHoveredId(slice.productId)}
                  onMouseLeave={() => setHoveredId(null)}
                  className={`flex items-center justify-between gap-3 py-2 text-xs transition-colors ${
                    isHighlighted ? 'bg-[#F8F7F4] px-2 -mx-2 rounded-md' : ''
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: slice.color }}
                    />
                    <span className="font-mono text-[11px] text-[#78716C] tabular-nums">
                      0{idx + 1}
                    </span>
                    <span className="truncate font-semibold text-[#18181B]">{slice.name}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-3 font-mono tabular-nums">
                    <span className="text-[#18181B] font-semibold">
                      {metric === 'units'
                        ? `${slice.unitsSold}×`
                        : formatCents(slice.revenueCents, currency, currencyDecimals)}
                    </span>
                    <span className="w-10 text-right text-[#57534E]">
                      {slice.sharePercent.toFixed(0)}%
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
};

export const AdminRealtimeMetricsWidget: React.FC<AdminRealtimeMetricsWidgetProps> = ({
  metrics,
  topProducts,
  lang = 'en',
  productsById,
  currency = 'TND',
  currencyDecimals,
  socketConnected,
  refreshing,
  exporting = false,
  onRefresh,
  onExportPdf,
}) => {
  const localizedTopProducts = useMemo(
    () =>
      topProducts.map((item) => ({
        ...item,
        name: resolveLocalizedProductName(item.productId, item.name, lang, productsById),
      })),
    [topProducts, lang, productsById]
  );
  const lastUpdatedLabel = useMemo(() => {
    const dt = new Date(metrics.generatedAt);
    if (Number.isNaN(dt.getTime())) return 'Just now';
    return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }, [metrics.generatedAt]);

  return (
    <section
      data-testid="admin-realtime-widget"
      aria-label={`Coffee shop metrics for ${metrics.rangeLabel}`}
      className="rounded-xl border border-[#E6E3DC] bg-white"
    >
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 px-6 py-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold text-[#18181B]">
              Coffee Bar &amp; Most Sold Products
            </h2>
            <span
              data-testid="widget-range-label"
              className="rounded-md border border-[#E6E3DC] bg-[#F8F7F4] px-2 py-0.5 text-[11px] font-semibold text-[#14532D]"
            >
              {metrics.rangeLabel}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#57534E]">
            <span className="inline-flex items-center gap-1.5 font-medium text-[#18181B]">
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full ${
                  socketConnected ? 'bg-[#16A34A]' : 'bg-[#D97706]'
                }`}
              />
              {socketConnected ? 'Live stream connected' : 'Syncing feed'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">Updated {lastUpdatedLabel}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6D3CB] bg-white px-3 py-1.5 text-xs font-semibold text-[#18181B] hover:bg-[#EFECE6] disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          <button
            type="button"
            onClick={onExportPdf}
            disabled={exporting}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#14532D] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#0F3F22] disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            {exporting ? 'Exporting...' : 'Export Data'}
          </button>
        </div>
      </div>

      {/* Live 3-Metric Summary Strip */}
      <div className="grid grid-cols-1 divide-y divide-[#E6E3DC] border-t border-[#E6E3DC] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="px-6 py-4">
          <p className="text-xs font-medium text-[#57534E]">Active Orders</p>
          <p
            data-testid="metric-active-orders"
            className="mt-1.5 font-mono text-2xl font-bold text-[#B45309] tabular-nums"
          >
            {metrics.activeOrders}
          </p>
          <p className="mt-1 font-mono text-xs text-[#57534E] tabular-nums">
            {metrics.pendingOrders} incoming · {metrics.confirmedOrders + metrics.preparingOrders}{' '}
            brewing · {metrics.readyOrders} ready
          </p>
        </div>

        <div className="px-6 py-4">
          <p className="text-xs font-medium text-[#57534E]">Average Bar Prep Time</p>
          <p
            data-testid="metric-avg-prep-time"
            className="mt-1.5 font-mono text-2xl font-bold text-[#18181B] tabular-nums"
          >
            {metrics.avgPrepMinutes !== null ? `${metrics.avgPrepMinutes.toFixed(1)} min` : '—'}
          </p>
          <p className="mt-1 font-mono text-xs text-[#57534E] tabular-nums">
            {metrics.prepSampleCount > 0
              ? `${metrics.prepSampleCount} completed ticket${metrics.prepSampleCount === 1 ? '' : 's'} (${metrics.rangeLabel})`
              : metrics.activeQueueAvgWaitMinutes !== null
                ? `In-flight wait avg ${metrics.activeQueueAvgWaitMinutes.toFixed(1)} min`
                : `No completed tickets (${metrics.rangeLabel})`}
          </p>
        </div>

        <div className="px-6 py-4">
          <p className="text-xs font-medium text-[#57534E]">Revenue ({metrics.rangeLabel})</p>
          <p
            data-testid="metric-revenue-today"
            className="mt-1.5 font-mono text-2xl font-bold text-[#14532D] tabular-nums"
          >
            {formatCents(metrics.revenueTodayCents, currency, currencyDecimals)}
          </p>
          <p className="mt-1 font-mono text-xs text-[#57534E] tabular-nums">
            {metrics.ordersTodayCount} order{metrics.ordersTodayCount === 1 ? '' : 's'} · avg ticket{' '}
            {formatCents(metrics.avgTicketTodayCents, currency, currencyDecimals)}
          </p>
        </div>
      </div>

      {/* D3 Circle Graphs: Most Sold Products */}
      <div className="grid grid-cols-1 divide-y divide-[#E6E3DC] border-t border-[#E6E3DC] lg:grid-cols-2 lg:divide-x lg:divide-y-0">
        <ProductDonutChart
          title="Most Sold Products (Units)"
          subtitle="Share of items ordered in the selected window"
          testId="d3-top-products-units-chart"
          items={localizedTopProducts}
          metric="units"
          currency={currency}
          currencyDecimals={currencyDecimals}
          rangeLabel={metrics.rangeLabel}
        />

        <ProductDonutChart
          title="Most Sold Products (Revenue)"
          subtitle={`${currency.toUpperCase()} revenue share across top-selling menu items`}
          testId="d3-top-products-revenue-chart"
          items={localizedTopProducts}
          metric="revenue"
          currency={currency}
          currencyDecimals={currencyDecimals}
          rangeLabel={metrics.rangeLabel}
        />
      </div>
    </section>
  );
};
