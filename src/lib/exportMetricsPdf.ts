import { jsPDF } from 'jspdf';
import type { StatsDto } from './types';
import type { DailyMetricsDto } from '../shared/dashboardMetrics';
import { formatCents } from '../shared/orderRules';

export interface MetricsPdfInput {
  restaurantName: string;
  exportedBy: string;
  currency?: string;
  stats: StatsDto;
  metrics: DailyMetricsDto;
}

export function buildDashboardMetricsPdfFilename(restaurantName: string, now = new Date()): string {
  const slug =
    restaurantName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'coffee-shop';
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `smart-menu-${slug}-metrics-${yyyy}-${mm}-${dd}.pdf`;
}

export function buildDashboardMetricsPdfDocument(input: MetricsPdfInput): jsPDF {
  const { restaurantName, exportedBy, stats, metrics } = input;
  const currency = input.currency || stats.currency || 'TND';
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 16;
  const contentWidth = pageWidth - marginX * 2;
  let y = 18;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > 280) {
      doc.addPage();
      y = 18;
    }
  };

  const rangeLabel = metrics.rangeLabel || 'Today';

  // Title banner
  doc.setFillColor(20, 83, 45);
  doc.rect(marginX, y - 6, contentWidth, 22, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(`${restaurantName} — Coffee Shop Report (${rangeLabel})`, marginX + 5, y + 3);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const exportedAt = new Date(metrics.generatedAt);
  const exportedLabel = Number.isNaN(exportedAt.getTime())
    ? metrics.generatedAt
    : exportedAt.toLocaleString();
  doc.text(`Generated ${exportedLabel}  |  Prepared by ${exportedBy}`, marginX + 5, y + 10);
  y += 24;

  // Section 1: Real-Time KPI Snapshot
  doc.setTextColor(24, 24, 27);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(`Coffee Bar Operations · ${rangeLabel}`, marginX, y);
  y += 5;

  const kpiCards = [
    {
      label: 'Active Orders (Live)',
      value: String(metrics.activeOrders),
      sub: `${metrics.pendingOrders} incoming / ${metrics.confirmedOrders + metrics.preparingOrders} brewing / ${metrics.readyOrders} ready`,
    },
    {
      label: 'Average Bar Prep Time',
      value: metrics.avgPrepMinutes !== null ? `${metrics.avgPrepMinutes.toFixed(1)} min` : 'N/A',
      sub:
        metrics.prepSampleCount > 0
          ? `${metrics.prepSampleCount} completed (${rangeLabel})`
          : metrics.activeQueueAvgWaitMinutes !== null
            ? `In-flight avg ${metrics.activeQueueAvgWaitMinutes.toFixed(1)} min`
            : 'No tickets yet',
    },
    {
      label: `Revenue (${rangeLabel})`,
      value: formatCents(metrics.revenueTodayCents, currency),
      sub: `${metrics.ordersTodayCount} orders / avg ${formatCents(metrics.avgTicketTodayCents, currency)}`,
    },
  ];

  const cardWidth = (contentWidth - 8) / 3;
  kpiCards.forEach((card, idx) => {
    const x = marginX + idx * (cardWidth + 4);
    doc.setDrawColor(230, 227, 220);
    doc.setFillColor(248, 247, 244);
    doc.roundedRect(x, y, cardWidth, 24, 2, 2, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(87, 83, 78);
    doc.text(card.label, x + 3.5, y + 6);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(24, 24, 27);
    doc.text(card.value, x + 3.5, y + 13.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(87, 83, 78);
    doc.text(card.sub, x + 3.5, y + 19.5, { maxWidth: cardWidth - 7 });
  });
  y += 30;

  // Window Summary Strip
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(87, 83, 78);
  doc.text(
    `Window Summary (${rangeLabel}): ${stats.totalOrders} orders  |  ${formatCents(stats.revenueCents, currency)} gross revenue  |  ${stats.servedOrders} served  |  ${metrics.cancelledTodayOrders} cancelled`,
    marginX,
    y
  );
  y += 8;

  const drawTable = (
    title: string,
    headers: Array<{ label: string; x: number; align?: 'left' | 'right' }>,
    rows: string[][]
  ) => {
    ensureSpace(22 + rows.length * 6);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(24, 24, 27);
    doc.text(title, marginX, y);
    y += 4;

    doc.setFillColor(239, 236, 230);
    doc.rect(marginX, y, contentWidth, 6.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(87, 83, 78);
    for (const h of headers) {
      doc.text(h.label, h.x, y + 4.4, { align: h.align ?? 'left' });
    }
    y += 6.5;

    if (rows.length === 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(120, 113, 108);
      doc.text('No records available for this window.', marginX + 2, y + 5);
      y += 10;
      return;
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    rows.forEach((row, rIdx) => {
      ensureSpace(7);
      if (rIdx % 2 === 1) {
        doc.setFillColor(250, 249, 246);
        doc.rect(marginX, y, contentWidth, 6, 'F');
      }
      doc.setTextColor(24, 24, 27);
      row.forEach((cell, cIdx) => {
        const col = headers[cIdx];
        doc.text(cell, col.x, y + 4.2, { align: col.align ?? 'left' });
      });
      doc.setDrawColor(240, 237, 230);
      doc.line(marginX, y + 6, marginX + contentWidth, y + 6);
      y += 6;
    });
    y += 7;
  };

  // Section 2: Most Sold Products Breakdown
  const totalSoldUnits = stats.topDishes.reduce((sum, item) => sum + item.unitsSold, 0);
  drawTable(
    `Most Sold Products (${rangeLabel})`,
    [
      { label: 'Product', x: marginX + 3 },
      { label: 'Units Sold', x: marginX + 108, align: 'right' },
      { label: 'Share', x: marginX + 134, align: 'right' },
      { label: 'Revenue', x: marginX + contentWidth - 3, align: 'right' },
    ],
    stats.topDishes.map((item) => {
      const share = totalSoldUnits > 0 ? `${Math.round((item.unitsSold / totalSoldUnits) * 100)}%` : '0%';
      return [
        item.name,
        String(item.unitsSold),
        share,
        formatCents(item.revenueCents, currency),
      ];
    })
  );

  // Section 3: Order Stage Summary
  drawTable(
    `Order Status Summary (${rangeLabel})`,
    [
      { label: 'Stage', x: marginX + 3 },
      { label: 'Tickets', x: marginX + 115, align: 'right' },
      { label: 'Order Value', x: marginX + contentWidth - 3, align: 'right' },
    ],
    metrics.pipelineBreakdown.map((stage) => [
      stage.label,
      String(stage.count),
      formatCents(stage.revenueCents, currency),
    ])
  );

  return doc;
}

export function downloadDashboardMetricsPdf(input: MetricsPdfInput): string {
  const doc = buildDashboardMetricsPdfDocument(input);
  const filename = buildDashboardMetricsPdfFilename(input.restaurantName);
  doc.save(filename);
  return filename;
}
