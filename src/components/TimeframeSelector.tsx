import type { HistoryRange, HistoryRangeAvailability } from '../../shared/types.ts';
import { formatIntegerFa, formatJalaliShort } from '../lib/format.ts';

export const TIMEFRAME_OPTIONS: { value: HistoryRange; label: string; titleFa: string }[] = [
  { value: '1d', label: '۱ روز', titleFa: 'آخرین نشست معاملاتی (داده پایان روز)' },
  { value: '1w', label: '۱ هفته', titleFa: '۵ نشست معاملاتی اخیر' },
  { value: '1m', label: '۱ ماه', titleFa: '۲۲ نشست معاملاتی اخیر' },
  { value: '3m', label: '۳ ماه', titleFa: '۶۵ نشست معاملاتی اخیر' },
  { value: '6m', label: '۶ ماه', titleFa: '۱۳۰ نشست معاملاتی اخیر' },
  { value: '1y', label: '۱ سال', titleFa: '۲۶۰ نشست معاملاتی اخیر' },
  { value: '2y', label: '۲ سال', titleFa: '۵۲۰ نشست معاملاتی اخیر' },
  { value: '3y', label: '۳ سال', titleFa: '۷۸۰ نشست معاملاتی اخیر' },
  { value: '5y', label: '۵ سال', titleFa: '۱۲۵۰ نشست معاملاتی اخیر' },
  { value: '10y', label: '۱۰ سال', titleFa: '۲۵۰۰ نشست معاملاتی اخیر' },
  { value: 'all', label: 'ALL · کل سابقه', titleFa: 'نمایش تمام تاریخچه موجود' },
];

interface TimeframeSelectorProps {
  value: HistoryRange;
  onChange: (next: HistoryRange) => void;
  availableRanges?: HistoryRangeAvailability[];
  availableSessions?: number;
  earliestDate?: string | null;
  latestDate?: string | null;
}

export function TimeframeSelector({
  value,
  onChange,
  availableRanges,
  availableSessions,
  earliestDate,
  latestDate,
}: TimeframeSelectorProps) {
  const availMap = new Map(availableRanges?.map((r) => [r.range, r]));
  const unavailableLabels = availableRanges
    ? TIMEFRAME_OPTIONS.filter((opt) => availMap.get(opt.value)?.available === false).map((o) => o.label)
    : [];

  return (
    <div className="space-y-1.5">
      <div
        className="inline-flex flex-wrap items-center gap-0.5 rounded-md bg-[var(--bg-subtle)] p-0.5"
        role="group"
        aria-label="انتخاب بازه زمانی نمودار"
      >
        {TIMEFRAME_OPTIONS.map((opt) => {
          const info = availMap.get(opt.value);
          const isDisabled = info ? !info.available : false;
          const isActive = value === opt.value;
          const tip = isDisabled && info
            ? `سابقه کافی نیست (نیاز به ${formatIntegerFa(info.required_sessions)} نشست؛ موجود: ${formatIntegerFa(availableSessions ?? 0)} نشست)`
            : opt.titleFa;

          return (
            <button
              key={opt.value}
              type="button"
              disabled={isDisabled}
              aria-disabled={isDisabled}
              aria-pressed={isActive}
              title={tip}
              onClick={() => {
                if (!isDisabled) onChange(opt.value);
              }}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-[var(--bg-surface)] text-[var(--accent)] shadow-sm font-semibold'
                  : isDisabled
                    ? 'text-[var(--text-muted)]/45 cursor-not-allowed line-through decoration-[var(--text-muted)]/30'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {unavailableLabels.length > 0 && availableSessions !== undefined && earliestDate && latestDate && (
        <p className="text-[11px] text-[var(--text-muted)]">
          بازه موجود: {formatJalaliShort(earliestDate)} تا {formatJalaliShort(latestDate)} (
          {formatIntegerFa(availableSessions)} نشست) — بازه‌های غیرفعال ({unavailableLabels.join('، ')}) به دلیل کافی نبودن تاریخچه واقعی در پایگاه داده قابل انتخاب نیستند.
        </p>
      )}
    </div>
  );
}
