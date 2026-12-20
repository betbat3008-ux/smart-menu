import React, { useMemo, useState } from 'react';
import { Award, Plus, Search } from 'lucide-react';
import type { AdminLoyaltyResponseDto } from '../lib/types';

interface AdminLoyaltyPanelProps {
  data: AdminLoyaltyResponseDto | null;
  loading: boolean;
  onAdjustPoints: (accountId: string, pointsDelta: number, reason: string) => Promise<void>;
}

export const AdminLoyaltyPanel: React.FC<AdminLoyaltyPanelProps> = ({
  data,
  loading,
  onAdjustPoints,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [deltaInput, setDeltaInput] = useState('50');
  const [reasonInput, setReasonInput] = useState('Barista bonus reward');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const members = data?.members ?? [];
  const transactions = data?.transactions ?? [];
  const summary = data?.summary ?? {
    totalMembers: 0,
    totalPointsOutstanding: 0,
    totalPointsEarned: 0,
    totalPointsRedeemed: 0,
    redeemableItemsCount: 0,
  };

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return members;
    return members.filter(
      (m) =>
        m.customerName.toLowerCase().includes(q) ||
        m.identifierDisplay.toLowerCase().includes(q)
    );
  }, [members, searchQuery]);

  const handleQuickBonus = async (accountId: string) => {
    setFormError(null);
    setSavingId(accountId);
    try {
      await onAdjustPoints(accountId, 50, 'Manager regular guest bonus');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to add bonus points.');
    } finally {
      setSavingId(null);
    }
  };

  const handleCustomAdjust = async (e: React.FormEvent, accountId: string) => {
    e.preventDefault();
    const parsedDelta = Math.trunc(Number(deltaInput));
    const trimmedReason = reasonInput.trim();
    if (!Number.isFinite(parsedDelta) || parsedDelta === 0 || Math.abs(parsedDelta) > 10000) {
      setFormError('Points adjustment must be a non-zero integer between -10,000 and 10,000.');
      return;
    }
    if (trimmedReason.length < 2) {
      setFormError('Enter a short reason (at least 2 characters) for the points ledger.');
      return;
    }
    setFormError(null);
    setSavingId(accountId);
    try {
      await onAdjustPoints(accountId, parsedDelta, trimmedReason);
      setSelectedAccountId(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to adjust loyalty points.');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <section
      data-testid="admin-loyalty-panel"
      aria-label="Customer Loyalty Management"
      className="mt-6 space-y-6"
    >
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-5">
          <p className="text-xs font-medium text-[#57534E]">Enrolled Regulars</p>
          <p className="mt-2 font-mono text-2xl font-bold text-[#18181B] tabular-nums">
            {summary.totalMembers}
          </p>
        </div>
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-5">
          <p className="text-xs font-medium text-[#57534E]">Active Points Balance</p>
          <p className="mt-2 font-mono text-2xl font-bold text-[#14532D] tabular-nums">
            {summary.totalPointsOutstanding} pts
          </p>
        </div>
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-5">
          <p className="text-xs font-medium text-[#57534E]">Points Redeemed</p>
          <p className="mt-2 font-mono text-2xl font-bold text-[#B45309] tabular-nums">
            {summary.totalPointsRedeemed} pts
          </p>
        </div>
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-5">
          <p className="text-xs font-medium text-[#57534E]">Reward-Eligible Items</p>
          <p className="mt-2 font-mono text-2xl font-bold text-[#18181B] tabular-nums">
            {summary.redeemableItemsCount}
          </p>
        </div>
      </div>

      {formError && (
        <div
          role="alert"
          className="rounded-lg border border-[#DC2626]/25 bg-[#DC2626]/5 px-4 py-3 text-sm text-[#B91C1C]"
        >
          {formError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-[#E6E3DC] bg-white p-5 lg:col-span-7">
          <div className="flex flex-col justify-between gap-3 border-b border-[#E6E3DC] pb-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2">
              <Award className="h-4 w-4 text-[#14532D]" />
              <h2 className="text-sm font-bold text-[#18181B]">
                Coffee Shop Loyalty Members ({filteredMembers.length})
              </h2>
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#78716C]" />
              <input
                type="search"
                aria-label="Search loyalty members"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, phone, or email..."
                className="w-full rounded-lg border border-[#D6D3CB] bg-[#F8F7F4] py-1.5 pl-8 pr-3 text-xs text-[#18181B] focus:border-[#14532D] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {loading && !data ? (
            <div className="mt-4 space-y-3">
              <div className="h-12 animate-pulse rounded-lg bg-[#F8F7F4]" />
              <div className="h-12 animate-pulse rounded-lg bg-[#F8F7F4]" />
            </div>
          ) : filteredMembers.length === 0 ? (
            <p className="py-10 text-center text-sm text-[#57534E]">
              No matching loyalty members found.
            </p>
          ) : (
            <div className="mt-2 divide-y divide-[#F0EDE6]">
              {filteredMembers.map((member) => {
                const isEditing = selectedAccountId === member.id;
                const isBusy = savingId === member.id;
                return (
                  <div
                    key={member.id}
                    data-testid={`loyalty-member-row-${member.id}`}
                    className="py-3.5"
                  >
                    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-[#18181B]">
                            {member.customerName}
                          </span>
                          <span className="font-mono text-xs text-[#57534E]">
                            {member.identifierDisplay}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-[#57534E]">
                          {member.visitsCount} {member.visitsCount === 1 ? 'visit' : 'visits'} ·{' '}
                          {member.lifetimePointsEarned} earned · {member.lifetimePointsRedeemed}{' '}
                          redeemed
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-lg border border-[#E6E3DC] bg-[#F8F7F4] px-3 py-1.5 font-mono text-xs font-bold text-[#14532D] tabular-nums">
                          {member.pointsBalance} pts
                        </span>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleQuickBonus(member.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#14532D]/30 bg-[#14532D]/5 px-2.5 py-1.5 text-xs font-semibold text-[#14532D] hover:bg-[#14532D]/10 disabled:opacity-50"
                        >
                          <Plus className="h-3 w-3" />
                          50 Bonus
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            setSelectedAccountId(isEditing ? null : member.id)
                          }
                          className="rounded-md border border-[#D6D3CB] px-2.5 py-1.5 text-xs font-semibold text-[#18181B] hover:bg-[#EFECE6]"
                        >
                          {isEditing ? 'Close' : 'Adjust'}
                        </button>
                      </div>
                    </div>

                    {isEditing && (
                      <form
                        onSubmit={(e) => handleCustomAdjust(e, member.id)}
                        className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-[#E6E3DC] bg-[#F8F7F4] p-3"
                      >
                        <label htmlFor={`adj-delta-${member.id}`} className="sr-only">
                          Points delta
                        </label>
                        <input
                          id={`adj-delta-${member.id}`}
                          type="number"
                          step="1"
                          required
                          value={deltaInput}
                          onChange={(e) => setDeltaInput(e.target.value)}
                          placeholder="+/- pts"
                          className="w-24 rounded-md border border-[#D6D3CB] bg-white px-2.5 py-1.5 font-mono text-xs"
                        />
                        <label htmlFor={`adj-reason-${member.id}`} className="sr-only">
                          Adjustment reason
                        </label>
                        <input
                          id={`adj-reason-${member.id}`}
                          type="text"
                          required
                          value={reasonInput}
                          onChange={(e) => setReasonInput(e.target.value)}
                          placeholder="Reason for points adjustment"
                          className="min-w-[180px] flex-1 rounded-md border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs"
                        />
                        <button
                          type="submit"
                          disabled={isBusy}
                          className="rounded-md bg-[#14532D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0F3F22] disabled:opacity-50"
                        >
                          {isBusy ? 'Saving...' : 'Apply'}
                        </button>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-[#E6E3DC] bg-white p-5 lg:col-span-5">
          <h2 className="border-b border-[#E6E3DC] pb-3 text-sm font-bold text-[#18181B]">
            Recent Points Ledger
          </h2>
          {transactions.length === 0 ? (
            <p className="py-10 text-center text-sm text-[#57534E]">
              No loyalty points activity recorded yet.
            </p>
          ) : (
            <div className="mt-3 divide-y divide-[#F0EDE6]">
              {transactions.slice(0, 12).map((tx) => (
                <div key={tx.id} className="flex items-start justify-between gap-3 py-2.5 text-xs">
                  <div>
                    <p className="font-semibold text-[#18181B]">{tx.customerName}</p>
                    <p className="mt-0.5 text-[#57534E]">{tx.description}</p>
                    <p className="mt-0.5 font-mono text-[11px] text-[#78716C]">
                      {new Date(tx.createdAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p
                      className={`font-mono font-bold tabular-nums ${
                        tx.pointsDelta >= 0 ? 'text-[#14532D]' : 'text-[#B45309]'
                      }`}
                    >
                      {tx.pointsDelta >= 0 ? `+${tx.pointsDelta}` : tx.pointsDelta} pts
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-[#57534E] tabular-nums">
                      Bal: {tx.balanceAfter}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </section>
  );
};
