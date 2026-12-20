import type {
  BusinessDayScheduleDto,
  RestaurantHolidayDto,
  RestaurantStatus,
} from './restaurantSettings.ts';

export type AvailabilityEvaluationReason =
  | 'OPEN'
  | 'INACTIVE'
  | 'TEMPORARILY_CLOSED'
  | 'HOLIDAY_CLOSED'
  | 'OUTSIDE_HOURS'
  | 'BREAK';

export interface BusinessAvailabilityStatus {
  isOpen: boolean;
  reason: AvailabilityEvaluationReason;
  message: string;
  todayHoursLabel: string;
  localDateIso: string;
  localTimeHhMm: string;
}

const WEEKDAY_TO_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function parseHhMmToMinutes(hhmm: string | null | undefined): number | null {
  if (!hhmm) return null;
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

const DATE_FORMATTER_CACHE = new Map<string, Intl.DateTimeFormat>();

function getTimezoneFormatter(timezone: string): Intl.DateTimeFormat {
  const key = timezone || 'Africa/Tunis';
  const cached = DATE_FORMATTER_CACHE.get(key);
  if (cached) return cached;

  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: key,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    const utcCached = DATE_FORMATTER_CACHE.get('UTC');
    if (utcCached) return utcCached;
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    DATE_FORMATTER_CACHE.set('UTC', formatter);
    return formatter;
  }

  DATE_FORMATTER_CACHE.set(key, formatter);
  return formatter;
}

function resolveLocalClock(
  timezone: string,
  nowMs: number
): {
  localDateIso: string;
  prevDateIso: string;
  dayOfWeek: number;
  prevDayOfWeek: number;
  minutesSinceMidnight: number;
  localTimeHhMm: string;
} {
  const formatter = getTimezoneFormatter(timezone);

  const readParts = (ms: number) => {
    const parts = formatter.formatToParts(new Date(ms));
    const map: Record<string, string> = {};
    for (const p of parts) {
      map[p.type] = p.value;
    }
    const hourNum = Number(map.hour === '24' ? '0' : map.hour);
    const minNum = Number(map.minute);
    const dateIso = `${map.year}-${map.month}-${map.day}`;
    const weekday = WEEKDAY_TO_INDEX[map.weekday] ?? 0;
    const hh = String(hourNum).padStart(2, '0');
    const mm = String(minNum).padStart(2, '0');
    return {
      dateIso,
      weekday,
      minutes: hourNum * 60 + minNum,
      hhmm: `${hh}:${mm}`,
    };
  };

  const today = readParts(nowMs);
  const yesterday = readParts(nowMs - 24 * 60 * 60 * 1000);

  return {
    localDateIso: today.dateIso,
    prevDateIso: yesterday.dateIso,
    dayOfWeek: today.weekday,
    prevDayOfWeek: yesterday.weekday,
    minutesSinceMidnight: today.minutes,
    localTimeHhMm: today.hhmm,
  };
}

function findMatchingHoliday(
  holidays: readonly RestaurantHolidayDto[],
  dateIso: string
): RestaurantHolidayDto | undefined {
  return holidays.find((h) => {
    const end = h.endDateIso || h.dateIso;
    return dateIso >= h.dateIso && dateIso <= end;
  });
}

function isWithinBreak(
  minutes: number,
  breakStart: string | null,
  breakEnd: string | null
): boolean {
  const bStart = parseHhMmToMinutes(breakStart);
  const bEnd = parseHhMmToMinutes(breakEnd);
  if (bStart === null || bEnd === null || bStart === bEnd) return false;
  if (bEnd > bStart) {
    return minutes >= bStart && minutes < bEnd;
  }
  return minutes >= bStart || minutes < bEnd;
}

export function evaluateBusinessAvailability(params: {
  timezone: string;
  restaurantStatus: RestaurantStatus;
  schedule: readonly BusinessDayScheduleDto[];
  holidays: readonly RestaurantHolidayDto[];
  nowMs?: number;
}): BusinessAvailabilityStatus {
  const nowMs = params.nowMs ?? Date.now();
  const clock = resolveLocalClock(params.timezone, nowMs);

  const todayRow = params.schedule.find((d) => d.dayOfWeek === clock.dayOfWeek);
  const prevRow = params.schedule.find((d) => d.dayOfWeek === clock.prevDayOfWeek);
  const defaultHoursLabel = todayRow?.isOpen
    ? `${todayRow.openTime} – ${todayRow.closeTime}`
    : 'Closed today';

  if (params.restaurantStatus === 'INACTIVE') {
    return {
      isOpen: false,
      reason: 'INACTIVE',
      message: 'This venue is currently inactive and not accepting orders.',
      todayHoursLabel: 'Inactive',
      localDateIso: clock.localDateIso,
      localTimeHhMm: clock.localTimeHhMm,
    };
  }

  if (params.restaurantStatus === 'TEMPORARILY_CLOSED') {
    return {
      isOpen: false,
      reason: 'TEMPORARILY_CLOSED',
      message: 'Temporarily closed right now. Please check back soon.',
      todayHoursLabel: 'Temporarily closed',
      localDateIso: clock.localDateIso,
      localTimeHhMm: clock.localTimeHhMm,
    };
  }

  // Check if yesterday's overnight shift carries into today (prior to prevRow.closeTime)
  const prevHoliday = findMatchingHoliday(params.holidays, clock.prevDateIso);
  if (!prevHoliday && prevRow && prevRow.isOpen && prevRow.isOvernight) {
    const prevOpen = parseHhMmToMinutes(prevRow.openTime);
    const prevClose = parseHhMmToMinutes(prevRow.closeTime);
    if (prevOpen !== null && prevClose !== null && prevClose <= prevOpen) {
      if (clock.minutesSinceMidnight < prevClose) {
        if (isWithinBreak(clock.minutesSinceMidnight, prevRow.breakStart, prevRow.breakEnd)) {
          return {
            isOpen: false,
            reason: 'BREAK',
            message: `On break (${prevRow.breakStart} – ${prevRow.breakEnd}).`,
            todayHoursLabel: defaultHoursLabel,
            localDateIso: clock.localDateIso,
            localTimeHhMm: clock.localTimeHhMm,
          };
        }
        return {
          isOpen: true,
          reason: 'OPEN',
          message: `Open now (overnight until ${prevRow.closeTime})`,
          todayHoursLabel: defaultHoursLabel,
          localDateIso: clock.localDateIso,
          localTimeHhMm: clock.localTimeHhMm,
        };
      }
    }
  }

  // Holiday check for today
  const todayHoliday = findMatchingHoliday(params.holidays, clock.localDateIso);
  if (todayHoliday) {
    if (todayHoliday.isClosed) {
      return {
        isOpen: false,
        reason: 'HOLIDAY_CLOSED',
        message: `Closed today for ${todayHoliday.label}.`,
        todayHoursLabel: `Closed (${todayHoliday.label})`,
        localDateIso: clock.localDateIso,
        localTimeHhMm: clock.localTimeHhMm,
      };
    }
    const hOpen = parseHhMmToMinutes(todayHoliday.openTime);
    const hClose = parseHhMmToMinutes(todayHoliday.closeTime);
    if (hOpen !== null && hClose !== null) {
      const holidayLabel = `${todayHoliday.openTime} – ${todayHoliday.closeTime} (${todayHoliday.label})`;
      const inHolidayWindow =
        hClose > hOpen
          ? clock.minutesSinceMidnight >= hOpen && clock.minutesSinceMidnight < hClose
          : clock.minutesSinceMidnight >= hOpen || clock.minutesSinceMidnight < hClose;

      return inHolidayWindow
        ? {
            isOpen: true,
            reason: 'OPEN',
            message: `Open today (${holidayLabel})`,
            todayHoursLabel: holidayLabel,
            localDateIso: clock.localDateIso,
            localTimeHhMm: clock.localTimeHhMm,
          }
        : {
            isOpen: false,
            reason: 'OUTSIDE_HOURS',
            message: `Closed now. Today's holiday hours: ${todayHoliday.openTime} – ${todayHoliday.closeTime}.`,
            todayHoursLabel: holidayLabel,
            localDateIso: clock.localDateIso,
            localTimeHhMm: clock.localTimeHhMm,
          };
    }
  }

  if (!todayRow || !todayRow.isOpen) {
    return {
      isOpen: false,
      reason: 'OUTSIDE_HOURS',
      message: 'Closed today according to regular business hours.',
      todayHoursLabel: 'Closed today',
      localDateIso: clock.localDateIso,
      localTimeHhMm: clock.localTimeHhMm,
    };
  }

  const openMin = parseHhMmToMinutes(todayRow.openTime);
  const closeMin = parseHhMmToMinutes(todayRow.closeTime);
  if (openMin === null || closeMin === null) {
    return {
      isOpen: true,
      reason: 'OPEN',
      message: 'Open now',
      todayHoursLabel: defaultHoursLabel,
      localDateIso: clock.localDateIso,
      localTimeHhMm: clock.localTimeHhMm,
    };
  }

  if (isWithinBreak(clock.minutesSinceMidnight, todayRow.breakStart, todayRow.breakEnd)) {
    return {
      isOpen: false,
      reason: 'BREAK',
      message: `On scheduled break (${todayRow.breakStart} – ${todayRow.breakEnd}).`,
      todayHoursLabel: `${todayRow.openTime} – ${todayRow.closeTime} (Break ${todayRow.breakStart}–${todayRow.breakEnd})`,
      localDateIso: clock.localDateIso,
      localTimeHhMm: clock.localTimeHhMm,
    };
  }

  const isFullDay = todayRow.openTime === '00:00' && todayRow.closeTime === '23:59';
  const isInShift = isFullDay
    ? true
    : todayRow.isOvernight && closeMin <= openMin
      ? clock.minutesSinceMidnight >= openMin
      : clock.minutesSinceMidnight >= openMin && clock.minutesSinceMidnight < closeMin;

  if (!isInShift) {
    return {
      isOpen: false,
      reason: 'OUTSIDE_HOURS',
      message: `Currently outside business hours (${todayRow.openTime} – ${todayRow.closeTime}).`,
      todayHoursLabel: defaultHoursLabel,
      localDateIso: clock.localDateIso,
      localTimeHhMm: clock.localTimeHhMm,
    };
  }

  return {
    isOpen: true,
    reason: 'OPEN',
    message: `Open until ${todayRow.closeTime}`,
    todayHoursLabel: defaultHoursLabel,
    localDateIso: clock.localDateIso,
    localTimeHhMm: clock.localTimeHhMm,
  };
}
