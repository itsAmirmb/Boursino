import { useEffect, useMemo, useState } from 'react';
import { api, type HistoryPayload, type HistoryRange } from '../api/client.ts';
import type { AdjustedBar, Instrument, ResponseMeta, Snapshot } from '../../shared/types.ts';
import {
  formatBillionToman,
  formatIntegerFa,
  formatJalaliDate,
  formatJalaliShort,
  formatPctFa,
  formatPriceRial,
  freshnessLabelFa,
  marketLabelFa,
  toPersianDigits,
} from '../lib/format.ts';
import { PriceChart } from '../components/PriceChart.tsx';
import { ChangeDisplay, ErrorState, LoadingSkeleton } from '../components/States.tsx';
import { AlertTriangle, ArrowDownUp, ArrowRight, Search } from 'lucide-react';

interface HistoricalPerformancePageProps {
  insCode: string;
  isDark: boolean;
  onNavigate: (path: string) => void;
}

const RANGE_OPTIONS: { value: HistoryRange; label: string }[] = [
  { value: '1m', label: '۱ ماه' },
  { value: '3m', label: '۳ ماه' },
  { value: '6m', label: '۶ ماه' },
  { value: '1y', label: '۱ سال' },
  { value: '5y', label: '۵ سال' },
  { value: 'all', label: 'کل سابقه' },
];

export function HistoricalPerformancePage({
  insCode,
  isDark,
  onNavigate,
}: HistoricalPerformancePageProps) {
  const [instrument, setInstrument] = useState<Instrument | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [history, setHistory] = useState<HistoryPayload | null>(null);
  const [meta, setMeta] = useState<ResponseMeta | null>(null);
  const [range, setRange] = useState<HistoryRange>('all');
  const [adjusted, setAdjusted] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchDate, setSearchDate] = useState('');
  const [sortAsc, setSortAsc] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    Promise.all([
      api.getInstrument(insCode),
      api.getHistory(insCode, range, adjusted, 'nominal'),
    ])
      .then(([instRes, histRes]) => {
        if (!active) return;
        setInstrument(instRes.data.instrument);
        setSnapshot(instRes.data.snapshot);
        setHistory(histRes.data);
        setMeta(histRes.meta);
      })
      .catch((e) => {
        if (!active) return;
        setError(e instanceof Error ? e.message : 'خطا در دریافت سابقه قیمت نماد');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [insCode, range, adjusted]);

  const rowsWithReturn = useMemo(() => {
    const bars = history?.bars ?? [];
    const enriched: (AdjustedBar & { daily_ret_pct: number | null })[] = bars.map((bar, idx) => {
      if (idx === 0) return { ...bar, daily_ret_pct: null };
      const prev = bars[idx - 1];
      const prevP = adjusted ? prev.adj_close : prev.close;
      const currP = adjusted ? bar.adj_close : bar.close;
      const ret = prevP > 0 ? ((currP - prevP) / prevP) * 100 : null;
      return { ...bar, daily_ret_pct: ret !== null ? Number(ret.toFixed(2)) : null };
    });

    const q = searchDate.trim();
    const filtered = q
      ? enriched.filter(
          (r) =>
            r.date.includes(q) ||
            formatJalaliShort(r.date).includes(q) ||
            toPersianDigits(r.date).includes(q),
        )
      : enriched;

    return sortAsc ? filtered : [...filtered].reverse();
  }, [history?.bars, adjusted, searchDate, sortAsc]);

  if (loading && !instrument) return <LoadingSkeleton rows={6} />;
  if (error || !instrument) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => onNavigate(`/stocks/${encodeURIComponent(insCode)}`)}
          className="inline-flex items-center gap-1.5 text-sm text-[var(--text-secondary)] hover:text-[var(--accent)] cursor-pointer"
        >
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
          بازگشت به تحلیل نماد
        </button>
        <ErrorState message={error || 'نماد مورد نظر یافت نشد.'} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Navigation & Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onNavigate(`/stocks/${encodeURIComponent(insCode)}`)}
          className="inline-flex items-center gap-1.5 text-sm text-[var(--text-secondary)] hover:text-[var(--accent)] cursor-pointer"
        >
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
          بازگشت به جزئیات {instrument.symbol}
        </button>
        <button
          type="button"
          onClick={() => onNavigate('/backtest')}
          className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
        >
          شبیه‌سازی تاریخی سبد (بک‌تست)
        </button>
      </div>

      {/* Title Section */}
      <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-[var(--text-primary)]">
              عملکرد تاریخی نماد {instrument.symbol}
            </h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">{instrument.name}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-muted)]">
              <span>{instrument.industry}</span>
              <span aria-hidden="true">·</span>
              <span>{marketLabelFa(instrument.market)}</span>
              <span aria-hidden="true">·</span>
              <span>
                بازه موجود: {formatJalaliShort(history?.earliest_date)} تا {formatJalaliShort(history?.latest_date)}
              </span>
              <span aria-hidden="true">·</span>
              <span>{formatIntegerFa(history?.available_sessions ?? 0)} نشست معاملاتی</span>
            </div>
          </div>

          {snapshot && (
            <div className="flex flex-wrap items-baseline gap-6">
              <div>
                <div className="text-xs text-[var(--text-muted)]">آخرین قیمت پایانی</div>
                <div className="text-xl font-bold text-[var(--text-primary)] num-fa">
                  {formatPriceRial(snapshot.close)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--text-muted)]">بازده بازه انتخابی</div>
                <div className="text-lg mt-0.5">
                  <ChangeDisplay value={history?.period_return_pct ?? null} />
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Honest Missing / Short History Disclosure */}
      {history?.missing_history_note_fa && (
        <div className="rounded-lg border border-[var(--warn-border)] bg-[var(--warn-bg)] px-4 py-3 flex items-start gap-2.5 text-xs text-[var(--warn-text)]">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{history.missing_history_note_fa}</span>
        </div>
      )}

      {/* Period Summary KPIs */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="text-xs text-[var(--text-muted)]">بازده دوره ({adjusted ? 'تعدیل‌شده' : 'خام'})</div>
          <div className="mt-1 text-lg font-bold num-fa">
            <ChangeDisplay value={history?.period_return_pct ?? null} />
          </div>
        </div>
        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="text-xs text-[var(--text-muted)]">سقف قیمت دوره</div>
          <div className="mt-1 text-lg font-bold text-[var(--text-primary)] num-fa">
            {formatPriceRial(history?.max_price ?? null)}
          </div>
        </div>
        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="text-xs text-[var(--text-muted)]">کف قیمت دوره</div>
          <div className="mt-1 text-lg font-bold text-[var(--text-primary)] num-fa">
            {formatPriceRial(history?.min_price ?? null)}
          </div>
        </div>
        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="text-xs text-[var(--text-muted)]">میانگین حجم روزانه</div>
          <div className="mt-1 text-lg font-bold text-[var(--text-primary)] num-fa">
            {history?.avg_volume ? `${formatIntegerFa(history.avg_volume)} سهم` : '—'}
          </div>
        </div>
      </section>

      {/* Interactive Candlestick + Volume Chart */}
      <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="inline-flex flex-wrap rounded-md bg-[var(--bg-subtle)] p-0.5 gap-0.5">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setRange(opt.value)}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  range === opt.value
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="inline-flex rounded-md bg-[var(--bg-subtle)] p-0.5">
            <button
              type="button"
              onClick={() => setAdjusted(true)}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                adjusted
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              تعدیل‌شده
            </button>
            <button
              type="button"
              onClick={() => setAdjusted(false)}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                !adjusted
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              قیمت خام
            </button>
          </div>
        </div>

        {history && history.bars.length > 0 ? (
          <PriceChart
            bars={history.bars}
            adjusted={adjusted}
            basis="nominal"
            isDark={isDark}
            showSma={true}
          />
        ) : (
          <div className="py-16 text-center text-sm text-[var(--text-muted)]">
            داده‌ای برای رسم نمودار تاریخی موجود نیست.
          </div>
        )}

        <div className="mt-3 pt-3 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
          <span>منبع داده: {meta?.source || '—'}</span>
          <span>
            وضعیت تازه‌بودن: {meta ? freshnessLabelFa(meta.freshness) : '—'} · آخرین به‌روزرسانی:{' '}
            {formatJalaliDate(meta?.fetched_at)}
          </span>
        </div>
      </section>

      {/* Inspectable Historical Daily Table */}
      <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-base font-bold text-[var(--text-primary)]">جدول تاریخچه روزانه قیمت و حجم</h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              نمایش {formatIntegerFa(rowsWithReturn.length)} ردیف ({adjusted ? 'قیمت‌های تعدیل‌شده روبه‌عقب' : 'قیمت‌های خام معاملاتی'})
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchDate}
                onChange={(e) => setSearchDate(e.target.value)}
                placeholder="جستجوی تاریخ (مثلاً 2026-12)"
                className="w-52 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pr-8 pl-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
              />
            </div>
            <button
              type="button"
              onClick={() => setSortAsc((s) => !s)}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              <ArrowDownUp className="h-3.5 w-3.5" aria-hidden="true" />
              {sortAsc ? 'قدیمی‌ترین به جدیدترین' : 'جدیدترین به قدیمی‌ترین'}
            </button>
          </div>
        </div>

        <div className="overflow-x-auto max-h-[460px] overflow-y-auto border border-[var(--border-hairline)] rounded-md">
          <table className="w-full text-xs text-right">
            <thead className="sticky top-0 bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)] text-[var(--text-secondary)]">
              <tr>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">تاریخ</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">بازگشایی</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">بیشترین</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">کمترین</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">پایانی</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">بازده روزانه</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">حجم (سهم)</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">ارزش معاملات</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">وضعیت تعدیل</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {rowsWithReturn.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-[var(--text-muted)]">
                    رکوردی با فیلتر واردشده یافت نشد.
                  </td>
                </tr>
              ) : (
                rowsWithReturn.map((row) => (
                  <tr key={row.date} className="hover:bg-[var(--bg-subtle)]/50">
                    <td className="py-2 px-3 whitespace-nowrap">
                      <span className="font-medium text-[var(--text-primary)]">{formatJalaliShort(row.date)}</span>
                      <span className="mr-2 text-[11px] text-[var(--text-muted)] num-cell">{row.date}</span>
                    </td>
                    <td className="py-2 px-3 num-fa whitespace-nowrap">
                      {formatIntegerFa(adjusted ? row.adj_open : row.open)}
                    </td>
                    <td className="py-2 px-3 num-fa whitespace-nowrap">
                      {formatIntegerFa(adjusted ? row.adj_high : row.high)}
                    </td>
                    <td className="py-2 px-3 num-fa whitespace-nowrap">
                      {formatIntegerFa(adjusted ? row.adj_low : row.low)}
                    </td>
                    <td className="py-2 px-3 font-semibold num-fa whitespace-nowrap">
                      {formatIntegerFa(adjusted ? row.adj_close : row.close)}
                    </td>
                    <td className="py-2 px-3 num-fa whitespace-nowrap">
                      {row.daily_ret_pct === null ? (
                        <span className="text-[var(--text-muted)]">—</span>
                      ) : (
                        <span
                          className={
                            row.daily_ret_pct > 0
                              ? 'text-[var(--gain)]'
                              : row.daily_ret_pct < 0
                                ? 'text-[var(--loss)]'
                                : 'text-[var(--text-muted)]'
                          }
                        >
                          {formatPctFa(row.daily_ret_pct)}
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 num-fa whitespace-nowrap">{formatIntegerFa(row.volume)}</td>
                    <td className="py-2 px-3 num-fa whitespace-nowrap">{formatBillionToman(row.value)}</td>
                    <td className="py-2 px-3 whitespace-nowrap text-[var(--text-muted)]">
                      {row.has_gap_event ? (
                        <span className="text-[var(--warn-text)] font-medium">رویداد گپ / تعدیل</span>
                      ) : (
                        'عادی'
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
