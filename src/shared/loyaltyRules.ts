export interface LoyaltyIdentifier {
  kind: 'phone' | 'email';
  normalized: string;
  display: string;
}

export interface LoyaltyAccountDto {
  id: string;
  restaurantId: string;
  identifierDisplay: string;
  customerName: string;
  pointsBalance: number;
  lifetimePointsEarned: number;
  lifetimePointsRedeemed: number;
  visitsCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface LoyaltyTransactionDto {
  id: string;
  loyaltyAccountId: string;
  orderId: string | null;
  type: 'EARN' | 'REDEEM' | 'ADJUST';
  pointsDelta: number;
  balanceAfter: number;
  description: string;
  createdAt: string;
}

export function normalizeLoyaltyIdentifier(raw: string): LoyaltyIdentifier | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.includes('@')) {
    const email = trimmed.toLowerCase();
    if (email.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return null;
    }
    return {
      kind: 'email',
      normalized: `email:${email}`,
      display: email,
    };
  }

  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 6 || digits.length > 15) {
    return null;
  }
  const normalizedPhone = hasPlus ? `+${digits}` : digits;
  return {
    kind: 'phone',
    normalized: `phone:${digits}`,
    display: normalizedPhone,
  };
}

/**
 * Computes loyalty points earned for paid minor units.
 * Rate: 10 points per 1.000 DT (1 point per 100 millimes) for TND,
 * or 10 points per 1.00 major unit (1 point per 10 cents) for 2-decimal currencies.
 */
export function computeEarnedLoyaltyPoints(paidTotalCents: number, currency = 'TND'): number {
  if (!Number.isFinite(paidTotalCents) || paidTotalCents <= 0) {
    return 0;
  }
  const step = currency.toUpperCase() === 'TND' ? 100 : 10;
  return Math.max(0, Math.floor(paidTotalCents / step));
}

export function getLoyaltyEarnRateLabel(currency = 'TND'): string {
  return currency.toUpperCase() === 'TND'
    ? '10 pts per 1.000 DT spent'
    : `10 pts per 1.00 ${currency.toUpperCase()} spent`;
}

export function validateRewardRedemptionRequest(params: {
  pointsBalance: number;
  items: ReadonlyArray<{
    productName: string;
    quantity: number;
    isAvailable: boolean;
    rewardPointsCost: number | null;
    isReward: boolean;
  }>;
}):
  | { ok: true; totalPointsToRedeem: number }
  | { ok: false; code: 'ITEM_UNAVAILABLE' | 'ITEM_NOT_REDEEMABLE' | 'INSUFFICIENT_LOYALTY_POINTS'; message: string } {
  let totalPointsToRedeem = 0;

  for (const item of params.items) {
    if (!item.isAvailable) {
      return {
        ok: false,
        code: 'ITEM_UNAVAILABLE',
        message: `"${item.productName}" is currently unavailable`,
      };
    }
    if (!item.isReward) continue;

    if (item.rewardPointsCost === null || item.rewardPointsCost <= 0) {
      return {
        ok: false,
        code: 'ITEM_NOT_REDEEMABLE',
        message: `"${item.productName}" cannot be redeemed with loyalty points`,
      };
    }
    totalPointsToRedeem += item.rewardPointsCost * item.quantity;
  }

  if (totalPointsToRedeem > params.pointsBalance) {
    return {
      ok: false,
      code: 'INSUFFICIENT_LOYALTY_POINTS',
      message: `Insufficient loyalty points (${params.pointsBalance} pts available, ${totalPointsToRedeem} pts required)`,
    };
  }

  return { ok: true, totalPointsToRedeem };
}
