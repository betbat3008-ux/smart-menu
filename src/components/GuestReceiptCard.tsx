import React from 'react';
import { CreditCard, Receipt, Printer } from 'lucide-react';
import type { OrderDto, ProductDto, RestaurantDto } from '../lib/types';
import {
  GUEST_I18N,
  resolveLocalizedProductName,
  type LangCode,
} from '../shared/i18n';
import {
  PAYMENT_METHOD_DETAILS,
  type PaymentMethod,
} from '../shared/modifiers';
import { formatCents, calculateReceiptBreakdown, formatTableLabel } from '../shared/orderRules';

interface GuestReceiptCardProps {
  order: OrderDto;
  restaurant: RestaurantDto;
  productsById: Map<string, ProductDto>;
  lang: LangCode;
  onClose?: () => void;
}

export const GuestReceiptCard: React.FC<GuestReceiptCardProps> = ({
  order,
  restaurant,
  productsById,
  lang,
  onClose,
}) => {
  const t = GUEST_I18N[lang] ?? GUEST_I18N.en;
  const paymentMethodKey: PaymentMethod = (order.paymentMethod as PaymentMethod) || 'CASH_ON_DELIVERY';
  const paymentDetails = PAYMENT_METHOD_DETAILS[paymentMethodKey] ?? PAYMENT_METHOD_DETAILS.CASH_ON_DELIVERY;

  // Use restaurant tax settings or order snapshot
  const restaurantTax = {
    vatRatePercent: restaurant.tax?.vatRatePercent ?? 19,
    serviceFeeRatePercent: restaurant.tax?.serviceFeeRatePercent ?? 0,
  };

  const breakdown = calculateReceiptBreakdown(
    order,
    restaurantTax,
    productsById as Map<string, { priceCents: number }>
  );

  const orderDate = new Date(order.createdAt);
  const yyyy = orderDate.getFullYear();
  const mm = String(orderDate.getMonth() + 1).padStart(2, '0');
  const dd = String(orderDate.getDate()).padStart(2, '0');
  const hh = String(orderDate.getHours()).padStart(2, '0');
  const min = String(orderDate.getMinutes()).padStart(2, '0');
  const formattedDateTime = `${yyyy}-${mm}-${dd} ${hh}:${min}`;

  const cafePhone = restaurant.tax?.phone || restaurant.phone;
  const taxNumber = restaurant.tax?.taxNumber || restaurant.taxNumber;
  const currencyStr = order.currencySnapshot || restaurant.currency || 'TND';
  const currencyDecimals = restaurant.currencyDecimals || 3;
  const normalizedTable = formatTableLabel(order.tableLabel);
  const modeLabel =
    order.orderingMode === 'TAKEAWAY'
      ? t.modeTakeaway
      : order.orderingMode === 'PICKUP'
        ? t.modePickup
        : t.modeDineIn;

  const handlePrint = () => {
    window.print();
  };

  return (
    <div
      data-testid={`guest-receipt-${order.orderNumber}`}
      className="receipt-print-container overflow-hidden rounded-2xl border-2 border-dashed border-[var(--guest-border)] bg-[var(--guest-surface)] p-5 shadow-sm transition-all"
    >
      {/* Receipt Top Header */}
      <div className="flex flex-col items-center border-b border-dashed border-[var(--guest-border)] pb-4 text-center">
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--guest-primary)]/10 text-[var(--guest-primary)]">
          <Receipt className="h-5 w-5" />
        </div>
        <h3 className="mt-2 text-base font-bold text-[var(--guest-text)] [font-family:var(--guest-heading-font)]">
          {restaurant.name}
        </h3>
        {restaurant.address && (
          <p className="mt-0.5 text-[11px] text-[var(--guest-text-muted)]">{restaurant.address}</p>
        )}
        {cafePhone && (
          <p className="text-[11px] text-[var(--guest-text-muted)]">{t.phoneLabel}: {cafePhone}</p>
        )}
        {taxNumber && (
          <p className="font-mono text-[11px] text-[var(--guest-text-muted)]">{t.matriculeFiscal}: {taxNumber}</p>
        )}
        <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-[var(--guest-surface-muted)] px-3 py-1 text-xs font-mono font-bold text-[var(--guest-primary-text)]">
          <span>{t.receiptOrderNumber(order.orderNumber)}</span>
          <span>·</span>
          <span>{normalizedTable}</span>
        </div>
      </div>

      {/* Meta details with YYYY-MM-DD HH:mm date format and space before table parenthesis */}
      <div className="grid grid-cols-2 gap-2 border-b border-dashed border-[var(--guest-border)] py-3 text-xs text-[var(--guest-text-muted)]">
        <div>
          <span className="block text-[10px] uppercase font-bold tracking-wider">{t.receiptDateLabel}</span>
          <span className="font-mono text-[11px] text-[var(--guest-text)]">{formattedDateTime}</span>
        </div>
        <div>
          <span className="block text-[10px] uppercase font-bold tracking-wider">{t.receiptTableLabel}</span>
          <span className="font-semibold text-[var(--guest-text)]">{normalizedTable} ({modeLabel})</span>
        </div>
        {order.customerName && (
          <div className="col-span-2">
            <span className="block text-[10px] uppercase font-bold tracking-wider">{t.customerName}</span>
            <span className="text-[var(--guest-text)]">{order.customerName} {order.customerPhone ? `(${order.customerPhone})` : ''}</span>
          </div>
        )}
      </div>

      {/* Items Table */}
      <div className="border-b border-dashed border-[var(--guest-border)] py-3 space-y-2.5">
        {order.items.map((item) => {
          const locName = resolveLocalizedProductName(
            item.productId,
            item.productName,
            lang,
            productsById
          );

          return (
            <div key={item.id} className="flex items-start justify-between gap-3 text-xs">
              <div className="flex-1">
                <div className="font-semibold text-[var(--guest-text)]">
                  <span className="font-mono tabular-nums">{item.quantity}×</span> {locName}
                  {item.isLoyaltyReward && (
                    <span className="ms-1.5 rounded bg-[var(--guest-primary)]/15 px-1.5 py-0.2 text-[9px] font-bold text-[var(--guest-primary)]">
                      {t.freeTag}
                    </span>
                  )}
                </div>
                {item.modifiers && item.modifiers.length > 0 && (
                  <p className="mt-0.5 text-[11px] text-[var(--guest-text-muted)]">
                    {item.modifiers.map((m) => m.name).join(' · ')}
                  </p>
                )}
                {item.notes && !item.modifiers?.length && (
                  <p className="mt-0.5 text-[11px] text-[var(--guest-text-muted)]">
                    {item.notes}
                  </p>
                )}
              </div>
              <span dir="ltr" className="font-mono font-medium text-[var(--guest-text)] tabular-nums">
                {formatCents(
                  item.lineTotalCents,
                  currencyStr,
                  currencyDecimals
                )}
              </span>
            </div>
          );
        })}
      </div>

      {/* Pricing Maths Breakdown */}
      <div className="border-b border-dashed border-[var(--guest-border)] py-3 space-y-1.5 text-xs">
        <div className="flex items-center justify-between text-[var(--guest-text-muted)]">
          <span>{t.subtotalLabel}</span>
          <span dir="ltr" className="font-mono tabular-nums">
            {breakdown.subtotalDT.toFixed(currencyDecimals)} DT
          </span>
        </div>

        {breakdown.modifiersDT > 0 && (
          <div className="flex items-center justify-between text-[var(--guest-text-muted)]">
            <span>{t.modifiersAmountLabel}</span>
            <span dir="ltr" className="font-mono tabular-nums">
              +{breakdown.modifiersDT.toFixed(currencyDecimals)} DT
            </span>
          </div>
        )}

        <div className="flex items-center justify-between font-medium text-[var(--guest-text)] pt-1">
          <span>{t.preTaxAmount}</span>
          <span dir="ltr" className="font-mono tabular-nums">
            {breakdown.preTaxDT.toFixed(currencyDecimals)} DT
          </span>
        </div>

        {/* VAT Line */}
        <div className="flex items-center justify-between text-[var(--guest-text-muted)]">
          <span>{t.vatRateLabel(breakdown.vatRate)}</span>
          <span dir="ltr" className="font-mono tabular-nums">
            +{breakdown.vatAmountDT.toFixed(currencyDecimals)} DT
          </span>
        </div>

        {/* Service Fee Line — Hide entirely when rate is 0% */}
        {breakdown.serviceFeeRate > 0 && (
          <div className="flex items-center justify-between text-[var(--guest-text-muted)]">
            <span>{t.serviceFeeRateLabel(breakdown.serviceFeeRate)}</span>
            <span dir="ltr" className="font-mono tabular-nums">
              +{breakdown.serviceFeeAmountDT.toFixed(currencyDecimals)} DT
            </span>
          </div>
        )}

        <div className="flex items-center justify-between pt-1.5 text-sm font-bold text-[var(--guest-text)] border-t border-[var(--guest-border)]/60">
          <span>{t.finalTotalLabel}</span>
          <span dir="ltr" className="font-mono tabular-nums text-base text-[var(--guest-primary)]">
            {formatCents(
              order.totalCents,
              currencyStr,
              currencyDecimals
            )}
          </span>
        </div>
      </div>

      {/* Payment Method & Status Badge */}
      <div className="py-3 text-xs space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold uppercase tracking-wider text-[10px] text-[var(--guest-text-muted)]">
            {t.receiptPaymentLabel}
          </span>
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            <div className="flex items-center gap-1.5 rounded-lg bg-[var(--guest-surface-muted)] px-2.5 py-1 font-semibold text-[var(--guest-text)]">
              <CreditCard className="h-3.5 w-3.5 text-[var(--guest-primary)]" />
              <span>{paymentDetails.name[lang] || paymentDetails.name.en}</span>
            </div>
            {order.paymentStatus && (
              <span
                className={`rounded-md px-2 py-1 text-[10px] font-bold ${
                  order.paymentStatus === 'PAID'
                    ? 'bg-[#15803D]/15 text-[#15803D]'
                    : order.paymentStatus === 'FAILED'
                      ? 'bg-[#DC2626]/15 text-[#DC2626]'
                      : order.paymentStatus === 'PENDING'
                        ? 'bg-[#B45309]/15 text-[#B45309]'
                        : 'bg-[var(--guest-surface-muted)] text-[var(--guest-text-muted)]'
                }`}
              >
                {order.paymentStatus === 'PAID'
                  ? t.paymentStatusPaid
                  : order.paymentStatus === 'FAILED'
                    ? t.paymentStatusFailed
                    : order.paymentStatus === 'PENDING'
                      ? t.paymentStatusPending
                      : t.paymentStatusUnpaid}
              </span>
            )}
          </div>
        </div>
        {paymentMethodKey === 'DEMO_CARD' && (
          <p className="text-end text-[10px] font-semibold text-[var(--guest-accent)]">
            {t.payDemoCardDesc}
          </p>
        )}
        {(order.paymentGateway || order.paymentReference) && (
          <p dir="ltr" className="text-end font-mono text-[10px] text-[var(--guest-text-muted)]">
            {order.paymentGateway ? `${order.paymentGateway} · ` : ''}
            {order.paymentReference ? `${t.gatewayRefLabel}: ${order.paymentReference}` : ''}
          </p>
        )}
      </div>

      {/* Action Buttons: Print / Download and Close */}
      <div className="mt-3 flex items-center justify-between gap-2 pt-3 border-t border-dashed border-[var(--guest-border)]">
        <button
          type="button"
          onClick={handlePrint}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--guest-border)] bg-[var(--guest-surface-muted)] px-3 py-1.5 text-xs font-semibold text-[var(--guest-text)] hover:bg-[var(--guest-border)]/40"
        >
          <Printer className="h-3.5 w-3.5 text-[var(--guest-primary)]" />
          <span>{t.printReceipt}</span>
        </button>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-[var(--guest-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
          >
            {t.receiptClose}
          </button>
        )}
      </div>

      {/* Footer thank you */}
      <div className="mt-3 text-center text-xs font-medium text-[var(--guest-text-muted)]">
        <p>{t.receiptThankYou}</p>
      </div>
    </div>
  );
};
