import { useEffect, useState } from 'react';
import { api } from '../api/client.ts';
import type { FactorKey, ScoreResult } from '../../shared/types.ts';
import {
  formatBillionToman,
  formatIntegerFa,
  formatPriceRial,
  formatScoreFa,
  toPersianDigits,
} from '../lib/format.ts';
import { ChangeDisplay, ConfidenceText, ErrorState, LoadingSkeleton, RiskText } from '../components/States.tsx';
import { X } from 'lucide-react';

interface ComparePageProps {
  compareCodes: string[];
  onToggleCompare: (code: string) => void;
  onNavigate: (path: string) => void;
}

const FACTOR_ORDER: { key: FactorKey; label: string }[] = [
  { key: 'trend', label: 'روند (وزن ۲۵٪)' },
  { key: 'momentum', label: 'مومنتوم (وزن ۳۰٪)' },
  { key: 'industry', label: 'قدرت صنعت (وزن ۱۰٪)' },
  { key: 'money', label: 'جهت جریان پول (وزن ۱۵٪)' },
  { key: 'valuation', label: 'ارزش‌گذاری P/E (وزن ۲۰٪)' },
];

export function ComparePage({ compareCodes, onToggleCompare, onNavigate }: ComparePageProps) {
  const [items, setItems] = useState<ScoreResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const effectiveCodes =
    compareCodes.length > 0
      ? compareCodes
      : (new URLSearchParams(window.location.search).get('symbols') || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);

  useEffect(() => {
    if (effectiveCodes.length === 0) {
      setItems([]);
      return;
    }
    setLoading(true);
    setError(null);
    api
      .compare(effectiveCodes)
      .then((res) => setItems(res.data.items))
      .catch((e) => setError(e instanceof Error ? e.message : 'خطا در مقایسه نمادها'))
      .finally(() => setLoading(false));
  }, [effectiveCodes.join(',')]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[var(--border-hairline)] pb-5">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-primary)] tracking-tight">مقایسه کنار هم (۲ تا ۴ سهم)</h1>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            تمام اعداد دقیقاً مطابق صفحه تحلیل هر سهم هستند.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('/stocks')}
          className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
        >
          انتخاب نماد از جدول رتبه‌بندی
        </button>
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : error ? (
        <ErrorState message={error} />
      ) : items.length === 0 ? (
        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-10 text-center space-y-3">
          <p className="text-base font-semibold text-[var(--text-primary)]">هنوز نمادی برای مقایسه انتخاب نشده است.</p>
          <p className="text-xs text-[var(--text-secondary)]">
            از صفحه «سهم‌ها» حداکثر ۴ نماد را تیک بزنید تا فاکتورهای آن‌ها در کنار هم نمایش داده شود.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/stocks')}
            className="inline-flex items-center rounded-md bg-[var(--accent)] px-4 py-2 text-xs font-medium text-white hover:opacity-95 cursor-pointer"
          >
            رفتن به فهرست سهم‌ها
          </button>
        </div>
      ) : (
        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]">
                <th className="py-3 px-4 text-right text-xs font-medium text-[var(--text-secondary)] w-48">شاخص</th>
                {items.map((item) => (
                  <th key={item.ins_code} className="py-3 px-4 text-right min-w-[180px]">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/stocks/${item.ins_code}`)}
                        className="text-right hover:text-[var(--accent)] cursor-pointer"
                      >
                        <div className="font-bold text-[var(--text-primary)]">{item.symbol}</div>
                        <div className="text-xs font-normal text-[var(--text-muted)]">{item.industry}</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleCompare(item.ins_code)}
                        aria-label={`حذف ${item.symbol}`}
                        className="p-1 text-[var(--text-muted)] hover:text-[var(--loss)] cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              <tr>
                <td className="py-3 px-4 text-xs text-[var(--text-secondary)]">امتیاز و رتبه</td>
                {items.map((it) => (
                  <td key={it.ins_code} className="py-3 px-4 num-fa">
                    {it.score !== null ? (
                      <>
                        <span className="text-lg font-bold text-[var(--accent)]">{formatScoreFa(it.score, 2)}</span>
                        <span className="ms-2 text-xs text-[var(--text-muted)]">
                          (رتبه {formatIntegerFa(it.rank)} از {formatIntegerFa(it.total_scored)})
                        </span>
                      </>
                    ) : (
                      <span className="text-xs text-[#9a6700] dark:text-[#f3c864]">امتیازدهی نشده</span>
                    )}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-3 px-4 text-xs text-[var(--text-secondary)]">ریسک (مجزا)</td>
                {items.map((it) => (
                  <td key={it.ins_code} className="py-3 px-4">
                    <RiskText level={it.risk_level} score={it.risk_score} />
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-3 px-4 text-xs text-[var(--text-secondary)]">اطمینان داده (مجزا)</td>
                {items.map((it) => (
                  <td key={it.ins_code} className="py-3 px-4">
                    <ConfidenceText level={it.confidence_level} score={it.confidence_score} />
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-3 px-4 text-xs text-[var(--text-secondary)]">قیمت پایانی و تغییر</td>
                {items.map((it) => (
                  <td key={it.ins_code} className="py-3 px-4">
                    <div className="num-fa font-medium">{formatPriceRial(it.close)}</div>
                    <div className="text-xs mt-0.5"><ChangeDisplay value={it.change_pct} /></div>
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-3 px-4 text-xs text-[var(--text-secondary)]">میانه ارزش ۲۰ روزه</td>
                {items.map((it) => (
                  <td key={it.ins_code} className="py-3 px-4 text-xs num-fa">
                    {formatBillionToman(it.median_value_20)}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-3 px-4 text-xs text-[var(--text-secondary)]">نسبت P/E و EPS</td>
                {items.map((it) => (
                  <td key={it.ins_code} className="py-3 px-4 text-xs num-fa">
                    P/E: {it.pe !== null ? toPersianDigits(it.pe.toFixed(1)) : '—'} · EPS:{' '}
                    {it.eps !== null ? `${formatIntegerFa(it.eps)} ریال` : '—'}
                  </td>
                ))}
              </tr>
              {FACTOR_ORDER.map((fo) => (
                <tr key={fo.key}>
                  <td className="py-3 px-4 text-xs text-[var(--text-secondary)]">{fo.label}</td>
                  {items.map((it) => {
                    const f = it.factors.find((x) => x.key === fo.key);
                    return (
                      <td key={it.ins_code} className="py-3 px-4 text-xs">
                        {f && f.available ? (
                          <div className="space-y-0.5">
                            <div className="num-fa text-[var(--text-primary)] font-medium">
                              صدک {toPersianDigits((f.percentile ?? 0).toFixed(0))} · اثر{' '}
                              <span
                                className={
                                  (f.contribution ?? 0) > 0
                                    ? 'text-[var(--gain)]'
                                    : (f.contribution ?? 0) < 0
                                      ? 'text-[var(--loss)]'
                                      : ''
                                }
                              >
                                {f.contribution !== null
                                  ? `${f.contribution > 0 ? '+' : ''}${toPersianDigits(f.contribution.toFixed(2))}`
                                  : '—'}
                              </span>
                            </div>
                            <div className="text-[var(--text-muted)]">{f.raw_display_fa}</div>
                          </div>
                        ) : (
                          <span className="text-[var(--text-muted)]">ناموجود</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
