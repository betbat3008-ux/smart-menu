import React, { useEffect, useRef, useState } from 'react';
import { Calendar, ChevronDown } from 'lucide-react';
import {
  formatLocalDateInputValue,
  parseLocalDateInputValue,
  resolveDateRangeSelection,
  type DateRangePreset,
  type DateRangeSelection,
} from '../shared/dashboardMetrics';

interface AdminDateRangePickerProps {
  value: DateRangeSelection;
  onChange: (next: DateRangeSelection) => void;
  disabled?: boolean;
}

const QUICK_PRESETS: ReadonlyArray<{ preset: DateRangePreset; label: string }> = [
  { preset: 'today', label: 'Today' },
  { preset: 'yesterday', label: 'Yesterday' },
  { preset: 'last7', label: 'Last 7 Days' },
];

export const AdminDateRangePicker: React.FC<AdminDateRangePickerProps> = ({
  value,
  onChange,
  disabled = false,
}) => {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [draftStart, setDraftStart] = useState(value.startDate);
  const [draftEnd, setDraftEnd] = useState(value.endDate);
  const [validationError, setValidationError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setDraftStart(value.startDate);
    setDraftEnd(value.endDate);
  }, [value.startDate, value.endDate]);

  useEffect(() => {
    if (!popoverOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setPopoverOpen(false);
        setValidationError(null);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPopoverOpen(false);
        setValidationError(null);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [popoverOpen]);

  const handlePresetClick = (preset: DateRangePreset) => {
    setPopoverOpen(false);
    setValidationError(null);
    onChange(resolveDateRangeSelection(preset));
  };

  const handleApplyCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const startDt = parseLocalDateInputValue(draftStart);
    const endDt = parseLocalDateInputValue(draftEnd);

    if (!startDt || !endDt) {
      setValidationError('Select both a valid start and end date.');
      return;
    }
    if (endDt.getTime() < startDt.getTime()) {
      setValidationError('End date must be on or after the start date.');
      return;
    }
    const daySpan = Math.round((endDt.getTime() - startDt.getTime()) / 86_400_000) + 1;
    if (daySpan > 90) {
      setValidationError('Custom range is limited to 90 days maximum.');
      return;
    }

    setValidationError(null);
    setPopoverOpen(false);
    onChange(
      resolveDateRangeSelection('custom', {
        startDate: draftStart,
        endDate: draftEnd,
      })
    );
  };

  const isCustomOrExtended = value.preset === 'custom' || value.preset === 'last30';
  const todayMaxInput = formatLocalDateInputValue(new Date());

  return (
    <div
      ref={containerRef}
      data-testid="admin-date-range-picker"
      className="relative inline-flex max-w-full flex-wrap items-center gap-1 rounded-lg border border-[#E6E3DC] bg-[#EFECE6] p-1"
    >
      <div role="group" aria-label="Time window filter" className="flex flex-wrap items-center gap-1">
        {QUICK_PRESETS.map(({ preset, label }) => {
          const active = value.preset === preset;
          return (
            <button
              key={preset}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              data-testid={`date-preset-${preset}`}
              onClick={() => handlePresetClick(preset)}
              className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                active
                  ? 'bg-white text-[#18181B] shadow-sm'
                  : 'text-[#57534E] hover:text-[#18181B]'
              }`}
            >
              {label}
            </button>
          );
        })}

        <button
          type="button"
          disabled={disabled}
          aria-expanded={popoverOpen}
          aria-haspopup="dialog"
          data-testid="date-preset-custom"
          onClick={() => {
            setValidationError(null);
            setPopoverOpen((prev) => !prev);
          }}
          className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
            isCustomOrExtended
              ? 'bg-white text-[#14532D] shadow-sm'
              : 'text-[#57534E] hover:text-[#18181B]'
          }`}
        >
          <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isCustomOrExtended ? value.label : 'Custom'}</span>
          <ChevronDown
            className={`h-3 w-3 transition-transform ${popoverOpen ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>
      </div>

      {popoverOpen && (
        <div
          role="dialog"
          aria-label="Select custom date range"
          data-testid="date-range-popover"
          className="absolute left-0 top-full z-30 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-[#E6E3DC] bg-white p-4 shadow-lg sm:left-auto sm:right-0"
        >
          <div className="mb-3 flex items-center justify-between border-b border-[#EFECE6] pb-2">
            <span className="text-xs font-bold text-[#18181B]">Select Time Window</span>
            <button
              type="button"
              data-testid="date-preset-last30"
              onClick={() => handlePresetClick('last30')}
              className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                value.preset === 'last30'
                  ? 'bg-[#14532D] text-white'
                  : 'bg-[#F8F7F4] text-[#14532D] hover:bg-[#EFECE6]'
              }`}
            >
              Last 30 Days
            </button>
          </div>

          <form onSubmit={handleApplyCustom} className="space-y-3">
            <div>
              <label
                htmlFor="admin-range-start"
                className="block text-[11px] font-semibold text-[#57534E]"
              >
                From Date
              </label>
              <input
                id="admin-range-start"
                data-testid="date-input-start"
                type="date"
                required
                max={todayMaxInput}
                value={draftStart}
                onChange={(e) => {
                  setDraftStart(e.target.value);
                  setValidationError(null);
                }}
                className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-2.5 py-1.5 font-mono text-xs text-[#18181B] focus:border-[#14532D] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="admin-range-end"
                className="block text-[11px] font-semibold text-[#57534E]"
              >
                To Date
              </label>
              <input
                id="admin-range-end"
                data-testid="date-input-end"
                type="date"
                required
                max={todayMaxInput}
                value={draftEnd}
                onChange={(e) => {
                  setDraftEnd(e.target.value);
                  setValidationError(null);
                }}
                className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-2.5 py-1.5 font-mono text-xs text-[#18181B] focus:border-[#14532D] focus:outline-none"
              />
            </div>

            {validationError && (
              <p role="alert" className="text-[11px] font-medium text-[#B91C1C]">
                {validationError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setPopoverOpen(false);
                  setValidationError(null);
                }}
                className="rounded-lg border border-[#D6D3CB] px-3 py-1.5 text-xs font-semibold text-[#57534E] hover:bg-[#F8F7F4]"
              >
                Cancel
              </button>
              <button
                type="submit"
                data-testid="date-apply-custom"
                className="rounded-lg bg-[#14532D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0F3F22]"
              >
                Apply
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
