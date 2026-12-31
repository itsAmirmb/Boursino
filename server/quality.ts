import type { DailyBar, QuarantineRecord, Snapshot } from '../shared/types.ts';

export interface BarValidationResult {
  valid: boolean;
  reason?: string;
}

export function validateDailyBar(bar: DailyBar, todayIso: string): BarValidationResult {
  if (!bar.date || !/^\d{4}-\d{2}-\d{2}$/.test(bar.date)) {
    return { valid: false, reason: 'فرمت تاریخ نامعتبر است' };
  }
  if (bar.date > todayIso) {
    return { valid: false, reason: 'تاریخ در آینده است' };
  }
  if (bar.volume < 0 || bar.value < 0 || bar.trades < 0) {
    return { valid: false, reason: 'حجم، ارزش یا تعداد معاملات منفی است' };
  }
  if (bar.trades > 0) {
    if (bar.open <= 0 || bar.high <= 0 || bar.low <= 0 || bar.close <= 0 || bar.last <= 0) {
      return { valid: false, reason: 'قیمت صفر یا منفی در روز دارای معامله' };
    }
    const eps = 1e-6;
    if (
      bar.low - eps > bar.open ||
      bar.open - eps > bar.high ||
      bar.low - eps > bar.close ||
      bar.close - eps > bar.high ||
      bar.low - eps > bar.last ||
      bar.last - eps > bar.high
    ) {
      return {
        valid: false,
        reason: 'نقض شرط قیمتی: low <= open, close, last <= high',
      };
    }
  }
  return { valid: true };
}

export function filterAndQuarantineBars(
  bars: DailyBar[],
  runId: string,
  todayIso: string,
): { accepted: DailyBar[]; quarantined: QuarantineRecord[] } {
  const seenDates = new Set<string>();
  const accepted: DailyBar[] = [];
  const quarantined: QuarantineRecord[] = [];

  for (const bar of bars) {
    const key = `${bar.ins_code}:${bar.date}`;
    if (seenDates.has(key)) {
      quarantined.push({
        id: `q-${runId}-${bar.ins_code}-${bar.date}-dup`,
        run_id: runId,
        ins_code: bar.ins_code,
        date: bar.date,
        reason: 'رکورد تکراری برای یک نماد و تاریخ',
        raw_json: JSON.stringify(bar),
      });
      continue;
    }

    const check = validateDailyBar(bar, todayIso);
    if (!check.valid) {
      quarantined.push({
        id: `q-${runId}-${bar.ins_code}-${bar.date}-${quarantined.length}`,
        run_id: runId,
        ins_code: bar.ins_code,
        date: bar.date,
        reason: check.reason || 'خطای اعتبارسنجی نامشخص',
        raw_json: JSON.stringify(bar),
      });
      continue;
    }

    seenDates.add(key);
    accepted.push(bar);
  }

  return { accepted, quarantined };
}

export interface SnapshotQualityCheck {
  accepted: boolean;
  reason_fa?: string;
}

export function validateUniverseSnapshot(
  snapshots: Snapshot[],
  previousTradedCount: number,
  source: string,
  tehranHour: number,
  isTradingDay: boolean,
): { accepted: boolean; partialData: boolean; reason_fa?: string } {
  if (source === 'tse-gateway') {
    return {
      accepted: true,
      partialData: true,
      reason_fa: 'داده از درگاه جایگزین (tse-gateway) دریافت شده و ناقص است؛ رتبه‌بندی جدید ثبت نشد.',
    };
  }
  const tradedCount = snapshots.filter((s) => s.trades > 0).length;
  if (
    previousTradedCount > 0 &&
    isTradingDay &&
    tehranHour >= 10 &&
    tradedCount < previousTradedCount * 0.5
  ) {
    return {
      accepted: false,
      partialData: false,
      reason_fa: `تعداد نمادهای معامله‌شده (${tradedCount}) کمتر از ۵۰٪ نشست قبلی (${previousTradedCount}) است؛ تصویر قبلی حفظ شد.`,
    };
  }
  return { accepted: true, partialData: false };
}
