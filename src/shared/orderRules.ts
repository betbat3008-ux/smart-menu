import crypto from 'node:crypto';

export type OrderStatus =
  | 'PENDING'
  | 'CONFIRMED'
  | 'PREPARING'
  | 'READY'
  | 'SERVED'
  | 'CANCELLED';

export type StaffRole =
  | 'SUPER_ADMIN'
  | 'ADMIN'
  | 'MANAGER'
  | 'KITCHEN'
  | 'WAITER';

export interface OrderItemInput {
  productId: string;
  quantity: number;
  notes?: string;
  isReward?: boolean;
  modifiers?: Record<string, unknown>;
}

export interface OrderTransitionRule {
  from: OrderStatus;
  to: OrderStatus;
  allowedRoles: readonly StaffRole[];
}

export const ORDER_TRANSITION_RULES: readonly OrderTransitionRule[] = [
  { from: 'PENDING', to: 'CONFIRMED', allowedRoles: ['ADMIN', 'MANAGER', 'KITCHEN', 'SUPER_ADMIN'] },
  { from: 'PENDING', to: 'CANCELLED', allowedRoles: ['ADMIN', 'MANAGER', 'WAITER', 'SUPER_ADMIN'] },
  { from: 'CONFIRMED', to: 'PREPARING', allowedRoles: ['ADMIN', 'MANAGER', 'KITCHEN', 'SUPER_ADMIN'] },
  { from: 'CONFIRMED', to: 'CANCELLED', allowedRoles: ['ADMIN', 'MANAGER', 'SUPER_ADMIN'] },
  { from: 'PREPARING', to: 'READY', allowedRoles: ['ADMIN', 'MANAGER', 'KITCHEN', 'SUPER_ADMIN'] },
  { from: 'READY', to: 'SERVED', allowedRoles: ['ADMIN', 'MANAGER', 'WAITER', 'SUPER_ADMIN'] },
];

export const TERMINAL_ORDER_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'SERVED',
  'CANCELLED',
]);

export function validateTransition(
  currentStatus: OrderStatus,
  nextStatus: OrderStatus,
  role: StaffRole
): { ok: true } | { ok: false; reason: 'TERMINAL' | 'INVALID_TRANSITION' | 'FORBIDDEN_ROLE' } {
  if (TERMINAL_ORDER_STATUSES.has(currentStatus)) {
    return { ok: false, reason: 'TERMINAL' };
  }
  const matchingRule = ORDER_TRANSITION_RULES.find(
    (rule) => rule.from === currentStatus && rule.to === nextStatus
  );
  if (!matchingRule) {
    return { ok: false, reason: 'INVALID_TRANSITION' };
  }
  if (!matchingRule.allowedRoles.includes(role)) {
    return { ok: false, reason: 'FORBIDDEN_ROLE' };
  }
  return { ok: true };
}

export function computeLineTotalCents(unitPriceCents: number, quantity: number): number {
  if (!Number.isInteger(unitPriceCents) || unitPriceCents < 0) {
    throw new Error('unitPriceCents must be a non-negative integer');
  }
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new Error('quantity must be a positive integer');
  }
  return unitPriceCents * quantity;
}

export function computeOrderTotalCents(lineTotals: readonly number[]): number {
  let sum = 0;
  for (const line of lineTotals) {
    if (!Number.isInteger(line) || line < 0) {
      throw new Error('lineTotal must be a non-negative integer');
    }
    sum += line;
  }
  return sum;
}

export function getCurrencyDivisor(currency = 'TND'): number {
  return currency.toUpperCase() === 'TND' ? 1000 : 100;
}

export function getCurrencyDecimals(currency = 'TND'): number {
  return currency.toUpperCase() === 'TND' ? 3 : 2;
}

export function formatCents(
  minorUnits: number,
  currency = 'TND',
  decimalsOverride?: 2 | 3 | number
): string {
  const safeMinor = Number.isFinite(minorUnits) ? minorUnits : 0;
  const upper = currency.toUpperCase();
  const divisor = getCurrencyDivisor(upper);
  const defaultDecimals = getCurrencyDecimals(upper);
  const decimals =
    decimalsOverride === 2 || decimalsOverride === 3 ? decimalsOverride : defaultDecimals;

  if (upper === 'TND') {
    return `${(safeMinor / divisor).toFixed(decimals)} DT`;
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: upper,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safeMinor / divisor);
}

export function formatTableLabel(label: string | undefined | null): string {
  if (!label) return '';
  return label.replace(/^table\s+/i, 'Table ');
}

export interface ReceiptBreakdown {
  subtotalDT: number;
  modifiersDT: number;
  preTaxDT: number;
  vatRate: number;
  vatAmountDT: number;
  serviceFeeRate: number;
  serviceFeeAmountDT: number;
  deliveryFeeDT: number;
  totalDT: number;
}

export function calculateReceiptBreakdown(
  order: {
    totalCents: number;
    currencySnapshot?: string;
    vatRatePercent?: number;
    serviceFeeRatePercent?: number;
    orderingMode?: string;
    deliveryFeeCents?: number;
    items: Array<{
      productId: string;
      unitPriceCents: number;
      quantity: number;
      lineTotalCents: number;
      isLoyaltyReward?: boolean;
      modifiers?: Array<{ priceCents: number }>;
    }>;
  },
  restaurantTax?: {
    vatRatePercent?: number;
    serviceFeeRatePercent?: number;
  },
  productsById?: Map<string, { priceCents: number }>
): ReceiptBreakdown {
  const divisor = getCurrencyDivisor(order.currencySnapshot || 'TND');

  let baseSubtotalCents = 0;
  let modifierExtrasCents = 0;

  for (const item of order.items) {
    if (item.isLoyaltyReward) continue;
    let itemExtraUnit = 0;
    if (item.modifiers && item.modifiers.length > 0) {
      itemExtraUnit = item.modifiers.reduce((sum, m) => sum + (m.priceCents || 0), 0);
    }
    const prod = productsById?.get(item.productId);
    const baseUnit = prod ? prod.priceCents : Math.max(0, item.unitPriceCents - itemExtraUnit);
    if (!itemExtraUnit && item.unitPriceCents > baseUnit) {
      itemExtraUnit = item.unitPriceCents - baseUnit;
    }

    baseSubtotalCents += baseUnit * item.quantity;
    modifierExtrasCents += itemExtraUnit * item.quantity;
  }

  // If order total exceeds base + modifiers or products weren't mapped
  if (baseSubtotalCents === 0 && order.totalCents > 0) {
    baseSubtotalCents = order.totalCents;
  }

  const subtotalDT = baseSubtotalCents / divisor;
  const modifiersDT = modifierExtrasCents / divisor;
  const preTaxCents = baseSubtotalCents + modifierExtrasCents;
  const preTaxDT = preTaxCents / divisor;

  const vatRate =
    order.vatRatePercent !== undefined
      ? order.vatRatePercent
      : (restaurantTax?.vatRatePercent ?? 19);

  const serviceFeeRate =
    order.serviceFeeRatePercent !== undefined
      ? order.serviceFeeRatePercent
      : (restaurantTax?.serviceFeeRatePercent ?? 0);

  const isTnd = (order.currencySnapshot || 'TND').toUpperCase() === 'TND';
  const vatCents = isTnd
    ? Math.round((preTaxCents * (vatRate / 100)) / 10) * 10
    : Math.round(preTaxCents * (vatRate / 100));
  const serviceFeeCents = isTnd
    ? Math.round((preTaxCents * (serviceFeeRate / 100)) / 10) * 10
    : Math.round(preTaxCents * (serviceFeeRate / 100));

  const deliveryCents = order.orderingMode === 'DELIVERY' ? (order.deliveryFeeCents ?? 0) : 0;
  const deliveryFeeDT = deliveryCents / divisor;

  const vatAmountDT = vatCents / divisor;
  const serviceFeeAmountDT = serviceFeeCents / divisor;
  const totalDT = (preTaxCents + vatCents + serviceFeeCents + deliveryCents) / divisor;

  return {
    subtotalDT,
    modifiersDT,
    preTaxDT,
    vatRate,
    vatAmountDT,
    serviceFeeRate,
    serviceFeeAmountDT,
    deliveryFeeDT,
    totalDT,
  };
}

export function canonicalizeOrderPayload(
  items: readonly OrderItemInput[],
  customerNotes: string,
  loyaltyAccountId?: string | null,
  extra?: {
    orderingMode?: string;
    customerName?: string;
    customerPhone?: string;
    pickupInfo?: string;
    paymentMethod?: string;
  }
): string {
  const normalizedItems = [...items]
    .map((item) => ({
      productId: item.productId,
      quantity: item.quantity,
      notes: (item.notes ?? '').trim(),
      isReward: Boolean(item.isReward),
      modifiers: item.modifiers ? JSON.stringify(item.modifiers) : '',
    }))
    .sort((a, b) => {
      if (a.productId !== b.productId) return a.productId.localeCompare(b.productId);
      if (a.isReward !== b.isReward) return a.isReward ? 1 : -1;
      if (a.notes !== b.notes) return a.notes.localeCompare(b.notes);
      if (a.modifiers !== b.modifiers) return a.modifiers.localeCompare(b.modifiers);
      return a.quantity - b.quantity;
    });

  const payload: Record<string, unknown> = {
    customerNotes: customerNotes.trim(),
    items: normalizedItems,
  };
  if (loyaltyAccountId) {
    payload.loyaltyAccountId = loyaltyAccountId;
  }
  if (extra?.orderingMode && extra.orderingMode !== 'DINE_IN') {
    payload.orderingMode = extra.orderingMode;
  }
  if (extra?.customerName?.trim()) {
    payload.customerName = extra.customerName.trim();
  }
  if (extra?.customerPhone?.trim()) {
    payload.customerPhone = extra.customerPhone.trim();
  }
  if (extra?.pickupInfo?.trim()) {
    payload.pickupInfo = extra.pickupInfo.trim();
  }
  if (extra?.paymentMethod?.trim()) {
    payload.paymentMethod = extra.paymentMethod.trim();
  }
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}
