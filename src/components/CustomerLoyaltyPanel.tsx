import React, { useState } from 'react';
import { Award, ChevronDown, ChevronUp, Gift, LogOut } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { LoyaltyAccountDto, LoyaltyTransactionDto } from '../lib/types';
import { GUEST_I18N, type LangCode } from '../shared/i18n';
import { getLoyaltyEarnRateLabel } from '../shared/loyaltyRules';

interface CustomerLoyaltyPanelProps {
  tableToken: string;
  currency: string;
  lang?: LangCode;
  account: LoyaltyAccountDto | null;
  transactions: LoyaltyTransactionDto[];
  reservedRewardPoints: number;
  onAccountLoaded: (account: LoyaltyAccountDto, transactions: LoyaltyTransactionDto[]) => void;
  onSignOutMember: () => void;
}

export const CustomerLoyaltyPanel: React.FC<CustomerLoyaltyPanelProps> = ({
  tableToken,
  currency,
  lang = 'en',
  account,
  transactions,
  reservedRewardPoints,
  onAccountLoaded,
  onSignOutMember,
}) => {
  const [identifier, setIdentifier] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [needsRegistration, setNeedsRegistration] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const t = GUEST_I18N[lang] ?? GUEST_I18N.en;
  const earnRateLabel = getLoyaltyEarnRateLabel(currency);
  const subtitleText =
    currency.toUpperCase() === 'TND'
      ? t.loyaltyPerksSubtitle
      : t.loyaltyPerksGenericRate(earnRateLabel);

  const handleCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedId = identifier.trim();
    if (!trimmedId) return;

    setError(null);
    setSubmitting(true);
    try {
      const res = await api.checkInLoyalty(tableToken, {
        identifier: trimmedId,
        customerName: needsRegistration ? customerName.trim() : undefined,
      });

      if (res.account) {
        onAccountLoaded(res.account, res.transactions);
        setIdentifier('');
        setCustomerName('');
        setNeedsRegistration(false);
      } else {
        setNeedsRegistration(true);
      }
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Unable to look up loyalty account right now.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (!account) {
    return (
      <section
        data-testid="customer-loyalty-panel"
        aria-label={t.loyaltyPerksTitle}
        className="mt-6 rounded-xl border border-[#E6E3DC] bg-white p-4 sm:p-5"
      >
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#14532D]/10 text-[#14532D]">
              <Award className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#18181B]">{t.loyaltyPerksTitle}</h2>
              <p className="text-xs text-[#57534E]">{subtitleText}</p>
            </div>
          </div>
          <span className="font-mono text-[11px] font-medium text-[#57534E] sm:text-end">
            {t.demoRegularLabel}{' '}
            <span dir="ltr" className="inline-block">
              +21620111222
            </span>
          </span>
        </div>

        <form onSubmit={handleCheckIn} className="mt-3.5 flex flex-col gap-2.5 sm:flex-row">
          <div className="flex-1">
            <label htmlFor="loyalty-identifier-input" className="sr-only">
              {t.enterPhonePlaceholder}
            </label>
            <input
              id="loyalty-identifier-input"
              data-testid="loyalty-identifier-input"
              type="text"
              value={identifier}
              onChange={(e) => {
                setIdentifier(e.target.value);
                if (needsRegistration) setNeedsRegistration(false);
              }}
              placeholder={t.enterPhonePlaceholder}
              required
              className="w-full rounded-lg border border-[#D6D3CB] bg-[#F8F7F4] px-3 py-2 text-xs text-[#18181B] focus:border-[#14532D] focus:bg-white focus:outline-none"
            />
          </div>

          {needsRegistration && (
            <div className="sm:w-52">
              <label htmlFor="loyalty-name-input" className="sr-only">
                {t.customerName}
              </label>
              <input
                id="loyalty-name-input"
                data-testid="loyalty-name-input"
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder={t.yourFullNamePlaceholder}
                required
                className="w-full rounded-lg border border-[#14532D] bg-white px-3 py-2 text-xs text-[#18181B] focus:outline-none"
              />
            </div>
          )}

          <button
            type="submit"
            data-testid="loyalty-checkin-submit"
            disabled={submitting || !identifier.trim() || (needsRegistration && !customerName.trim())}
            className="rounded-lg bg-[#14532D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F3F22] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {submitting
              ? t.checkingPoints
              : needsRegistration
                ? t.joinLoyaltyProgram
                : t.checkYourPoints}
          </button>
        </form>

        {needsRegistration && !error && (
          <p className="mt-2 text-xs font-medium text-[#14532D]">{t.noAccountFound}</p>
        )}

        {error && (
          <p role="alert" className="mt-2 text-xs font-medium text-[#B91C1C]">
            {error}
          </p>
        )}
      </section>
    );
  }

  const remainingPoints = Math.max(0, account.pointsBalance - reservedRewardPoints);

  return (
    <section
      data-testid="customer-loyalty-panel"
      aria-label={t.loyaltyPerksTitle}
      className="mt-6 rounded-xl border border-[#14532D]/25 bg-white p-4 sm:p-5"
    >
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#14532D] text-white">
            <Gift className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold text-[#18181B]">{account.customerName}</h2>
              <span dir="ltr" className="font-mono text-xs text-[#57534E]">
                {account.identifierDisplay}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[#57534E]">
              {t.visitLabel(account.visitsCount)} ·{' '}
              {t.earnedPtsSummary(account.lifetimePointsEarned, account.lifetimePointsRedeemed)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="rounded-lg border border-[#E6E3DC] bg-[#F8F7F4] px-3.5 py-2 text-end">
            <p className="text-[11px] font-medium text-[#57534E]">{t.availableBalance}</p>
            <p
              data-testid="loyalty-points-balance"
              className="font-mono text-lg font-bold text-[#14532D] tabular-nums"
            >
              {account.pointsBalance} {t.ptsUnit}
            </p>
            {reservedRewardPoints > 0 && (
              <p className="font-mono text-[11px] font-medium text-[#B45309] tabular-nums">
                {t.inTrayLeft(reservedRewardPoints, remainingPoints)}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowHistory((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-lg border border-[#D6D3CB] bg-white px-3 py-2 text-xs font-semibold text-[#18181B] hover:bg-[#EFECE6]"
          >
            {t.activity(transactions.length)}
            {showHistory ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={onSignOutMember}
            className="inline-flex items-center gap-1 rounded-lg border border-[#E6E3DC] px-3 py-2 text-xs font-medium text-[#57534E] hover:bg-[#F3F1EC] hover:text-[#18181B]"
          >
            <LogOut className="h-3.5 w-3.5" />
            {t.switchMember}
          </button>
        </div>
      </div>

      {showHistory && (
        <div className="mt-4 border-t border-[#F0EDE6] pt-3">
          {transactions.length === 0 ? (
            <p className="text-xs text-[#57534E]">{t.noLoyaltyTransactions}</p>
          ) : (
            <ul className="divide-y divide-[#F0EDE6] text-xs">
              {transactions.slice(0, 6).map((tx) => (
                <li key={tx.id} className="flex items-center justify-between gap-2 py-2">
                  <div>
                    <span className="font-semibold text-[#18181B]">{tx.description}</span>
                    <span className="ms-2 text-[#78716C]">
                      {new Date(tx.createdAt).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <span
                    dir="ltr"
                    className={`font-mono font-semibold tabular-nums ${
                      tx.pointsDelta >= 0 ? 'text-[#14532D]' : 'text-[#B45309]'
                    }`}
                  >
                    {tx.pointsDelta >= 0 ? `+${tx.pointsDelta}` : tx.pointsDelta} {t.ptsUnit}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
};
