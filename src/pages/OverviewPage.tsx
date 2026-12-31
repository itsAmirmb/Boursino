import { useEffect, useState } from 'react';
import { api } from '../api/client.ts';
import type { MarketContextPayload, MarketOverviewPayload, ResponseMeta } from '../../shared/types.ts';
import {
  formatBillionToman,
  formatIntegerFa,
  formatJalaliDate,
  formatPctFa,
  formatPriceRial,
  formatScoreFa,
  formatSignedBillionToman,
  freshnessLabelFa,
  marketLabelFa,
} from '../lib/format.ts';
import { ChangeDisplay, ConfidenceText, EmptyDataState, ErrorState, LoadingSkeleton, RiskText } from '../components/States.tsx';
import { ChevronLeft } from 'lucide-react';

interface OverviewPageProps {
  onNavigate: (path: string) => void;
  onSync: () => void;
  syncNotice: string | null;
}

export function OverviewPage({ onNavigate, onSync, syncNotice }: OverviewPageProps) {
  const [overview, setOverview] = useState<MarketOverviewPayload | null>(null);
  const [context, setContext] = useState<MarketContextPayload | null>(null);
  const [meta, setMeta] = useState<ResponseMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [ovRes, ctxRes] = await Promise.all([api.getOverview(), api.getContext()]);
      setOverview(ovRes.data);
      setContext(ctxRes.data);
      setMeta(ovRes.meta);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'خطا در دریافت اطلاعات بازار');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  if (loading) return <LoadingSkeleton rows={6} />;
  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!overview || overview.markets.length === 0) return <EmptyDataState onSync={onSync} />;

  const bourse = overview.markets.find((m) => m.market === 'bourse');
  const fara = overview.markets.find((m) => m.market === 'fara');

  return (
    <div className="space-y-8">
      {/* Section Header */}
      <section className="flex flex-col md:flex-row md:items-end md:justify-between gap-4 border-b border-[var(--border-hairline)] pb-5">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-primary)] tracking-tight">نمای بازار</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-muted)]">
            <span>تاریخ نشست: {formatJalaliDate(overview.session_date)}</span>
            <span aria-hidden="true">·</span>
            <span>وضعیت: {meta ? freshnessLabelFa(meta.freshness) : '—'}</span>
            <span aria-hidden="true">·</span>
            <span>منبع: {meta?.source}</span>
          </div>
        </div>
        <div className="flex items-center gap-4 text-xs text-[var(--text-secondary)]">
          <span>
            سهم‌های امتیازدهی‌شده:{' '}
            <strong className="font-semibold text-[var(--text-primary)] num-fa">
              {formatIntegerFa(overview.breadth.scored_count)} از {formatIntegerFa(overview.breadth.universe_count)}
            </strong>
          </span>
          {overview.quarantine_count > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onNavigate('/method')}
                className="underline decoration-[var(--border-hairline)] hover:text-[var(--accent)] cursor-pointer"
              >
                {formatIntegerFa(overview.quarantine_count)} ردیف قرنطینه‌شده
              </button>
            </>
          )}
        </div>
      </section>

      {syncNotice && (
        <div className="rounded-lg border border-[var(--warn-border)] bg-[var(--warn-bg)] px-4 py-3 text-sm text-[var(--warn-text)]">
          {syncNotice}
        </div>
      )}

      {/* Economic Context Strip (ECO-FR-02, 05, 06) */}
      {context && (
        <section aria-label="زمینه کلان اقتصادی">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-[var(--text-secondary)]">زمینهٔ اقتصادی (تاثیر بر امتیاز ندارد)</h2>
            <button
              type="button"
              onClick={() => onNavigate('/economy')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer"
            >
              جزئیات و واردکردن داده
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
              <div className="text-xs text-[var(--text-muted)]">دلار بازار آزاد</div>
              <div className="mt-1.5 text-lg font-bold text-[var(--text-primary)] num-fa">
                {context.usd_open ? formatPriceRial(context.usd_open.value) : 'ناموجود'}
              </div>
              <div className="mt-1 text-xs text-[var(--text-secondary)]">
                ۲۰ روزه: {context.usd_open ? <ChangeDisplay value={context.usd_open.change_20_pct} decimals={1} /> : '—'}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
              <div className="text-xs text-[var(--text-muted)]">دلار رسمی و شکاف دو‌نرخی</div>
              <div className="mt-1.5 text-lg font-bold text-[var(--text-primary)] num-fa">
                {context.fx_gap_pct !== null ? formatPctFa(context.fx_gap_pct, 1, false) : '—'}
              </div>
              <div className="mt-1 text-xs text-[var(--text-secondary)] num-fa">
                رسمی: {context.usd_official ? formatPriceRial(context.usd_official.value, false) : '—'} ریال
              </div>
            </div>
            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
              <div className="text-xs text-[var(--text-muted)]">تورم نقطه‌به‌نقطه (CPI)</div>
              <div className="mt-1.5 text-lg font-bold text-[var(--text-primary)] num-fa">
                {context.cpi_yoy_pct ? formatPctFa(context.cpi_yoy_pct.value, 1, false) : 'ناموجود'}
              </div>
              <div className="mt-1 text-xs text-[var(--text-secondary)]">
                آخرین ماه منتشرشده: {context.cpi_yoy_pct ? formatJalaliDate(context.cpi_yoy_pct.observed_date) : '—'}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
              <div className="text-xs text-[var(--text-muted)]">خالص جریان پول حقیقی (برآوردی)</div>
              <div
                className={`mt-1.5 text-lg font-bold num-fa ${
                  context.breadth.estimated_retail_net_flow >= 0 ? 'text-[var(--gain)]' : 'text-[var(--loss)]'
                }`}
              >
                {formatSignedBillionToman(context.breadth.estimated_retail_net_flow)}
              </div>
              <div className="mt-1 text-xs text-[var(--text-secondary)] num-fa">
                سهم ۱۰ نماد اول از ارزش: {formatPctFa(context.breadth.top10_value_share_pct, 1, false)}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Main Indices & Breadth */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-stretch">
        {bourse && (
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 flex flex-col justify-between">
            <div className="text-xs text-[var(--text-muted)]">شاخص کل {marketLabelFa('bourse')}</div>
            <div className="mt-2 text-2xl font-bold text-[var(--text-primary)] num-fa">
              {formatIntegerFa(bourse.index)}
            </div>
            <div className="mt-2 flex items-center justify-between text-xs">
              <ChangeDisplay value={bourse.index_change_pct} />
              <span className="text-[var(--text-muted)]">{bourse.market_state}</span>
            </div>
          </div>
        )}
        {bourse && (
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 flex flex-col justify-between">
            <div className="text-xs text-[var(--text-muted)]">شاخص هم‌وزن بورس</div>
            <div className="mt-2 text-2xl font-bold text-[var(--text-primary)] num-fa">
              {formatIntegerFa(bourse.equal_weight_index)}
            </div>
            <div className="mt-2 flex items-center justify-between text-xs">
              <ChangeDisplay value={bourse.equal_weight_change_pct} />
              {fara && <span className="text-[var(--text-muted)] num-fa">فرابورس: {formatPctFa(fara.index_change_pct)}</span>}
            </div>
          </div>
        )}
        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 flex flex-col justify-between">
          <div className="text-xs text-[var(--text-muted)]">ارزش معاملات نمونه</div>
          <div className="mt-2 text-2xl font-bold text-[var(--text-primary)] num-fa">
            {formatBillionToman(overview.breadth.total_value, false)}
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>میلیارد تومان</span>
            <span className="num-fa">{formatIntegerFa(overview.breadth.total_trades)} معامله</span>
          </div>
        </div>
        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 flex flex-col justify-between">
          <div className="text-xs text-[var(--text-muted)]">عرض بازار (نمادهای عادی)</div>
          <div className="mt-2 flex items-baseline gap-4 num-fa">
            <span className="text-lg font-bold text-[var(--gain)]">
              {formatIntegerFa(overview.breadth.advancers)} مثبت
            </span>
            <span className="text-lg font-bold text-[var(--loss)]">
              {formatIntegerFa(overview.breadth.decliners)} منفی
            </span>
          </div>
          <div className="mt-2 flex items-center gap-3 text-xs text-[var(--text-muted)] num-fa">
            <span>بدون تغییر: {formatIntegerFa(overview.breadth.unchanged)}</span>
            <span>متوقف: {formatIntegerFa(overview.breadth.halted)}</span>
          </div>
        </div>
      </section>

      {/* Top Scored Stocks (Risk & Confidence beside each — never score alone!) */}
      <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-[var(--border-hairline)]">
          <div>
            <h2 className="text-base font-bold text-[var(--text-primary)]">بالاترین امتیازهای قاعده‌محور</h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              امتیاز، ریسک و اطمینان داده سه شاخص مجزا هستند. این فهرست توصیه خرید یا فروش نیست.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/stocks')}
            className="text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer whitespace-nowrap"
          >
            مشاهده همه و فیلترها
          </button>
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-xs text-[var(--text-secondary)]">
                <th className="py-2.5 px-4 text-right font-medium">رتبه</th>
                <th className="py-2.5 px-4 text-right font-medium">نماد</th>
                <th className="py-2.5 px-4 text-right font-medium">صنعت</th>
                <th className="py-2.5 px-4 text-left font-medium">قیمت پایانی (ریال)</th>
                <th className="py-2.5 px-4 text-left font-medium">تغییر روزانه</th>
                <th className="py-2.5 px-4 text-left font-medium">امتیاز</th>
                <th className="py-2.5 px-4 text-right font-medium">ریسک</th>
                <th className="py-2.5 px-4 text-right font-medium">اطمینان داده</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {overview.top_scored.map((s) => (
                <tr
                  key={s.ins_code}
                  onClick={() => onNavigate(`/stocks/${s.ins_code}`)}
                  className="hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
                >
                  <td className="py-3 px-4 num-fa text-[var(--text-muted)]">
                    {formatIntegerFa(s.rank)} از {formatIntegerFa(s.total_scored)}
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-semibold text-[var(--text-primary)]">{s.symbol}</div>
                    <div className="text-xs text-[var(--text-muted)] truncate max-w-[180px]">{s.name}</div>
                  </td>
                  <td className="py-3 px-4 text-xs text-[var(--text-secondary)]">{s.industry}</td>
                  <td className="py-3 px-4 text-left num-cell">{formatIntegerFa(s.close)}</td>
                  <td className="py-3 px-4 text-left">
                    <ChangeDisplay value={s.change_pct} />
                  </td>
                  <td className="py-3 px-4 text-left font-bold text-[var(--accent)] num-cell">
                    {formatScoreFa(s.score, 1)}
                  </td>
                  <td className="py-3 px-4">
                    <RiskText level={s.risk_level} score={s.risk_score} />
                  </td>
                  <td className="py-3 px-4">
                    <ConfidenceText level={s.confidence_level} score={s.confidence_score} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Mobile Cards (390px) */}
        <div className="md:hidden divide-y divide-[var(--border-hairline)]">
          {overview.top_scored.map((s) => (
            <button
              key={s.ins_code}
              type="button"
              onClick={() => onNavigate(`/stocks/${s.ins_code}`)}
              className="w-full text-right p-4 hover:bg-[var(--bg-subtle)] transition-colors block cursor-pointer"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="font-bold text-[var(--text-primary)]">{s.symbol}</span>
                  <span className="ms-2 text-xs text-[var(--text-muted)]">{s.industry}</span>
                </div>
                <span className="font-bold text-[var(--accent)] num-fa">امتیاز {formatScoreFa(s.score, 1)}</span>
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="num-fa text-[var(--text-secondary)]">{formatPriceRial(s.close)}</span>
                <ChangeDisplay value={s.change_pct} />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-4 text-xs">
                <span className="text-[var(--text-muted)]">ریسک: <RiskText level={s.risk_level} /></span>
                <span className="text-[var(--text-muted)]">اطمینان: <ConfidenceText level={s.confidence_level} /></span>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Top Movers 3-column grid */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
        {[
          { title: 'بیشترین رشد روزانه', rows: overview.top_gainers, mode: 'pct' as const },
          { title: 'بیشترین افت روزانه', rows: overview.top_losers, mode: 'pct' as const },
          { title: 'پرمعامله‌ترین‌ها (ارزش)', rows: overview.most_traded, mode: 'val' as const },
        ].map((group) => (
          <div
            key={group.title}
            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-[var(--border-hairline)] text-sm font-semibold text-[var(--text-primary)]">
              {group.title}
            </div>
            <div className="divide-y divide-[var(--border-hairline)]">
              {group.rows.map((r) => (
                <button
                  key={r.ins_code}
                  type="button"
                  onClick={() => onNavigate(`/stocks/${r.ins_code}`)}
                  className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-sm hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
                >
                  <div className="text-right min-w-0">
                    <div className="font-semibold text-[var(--text-primary)]">{r.symbol}</div>
                    <div className="text-xs text-[var(--text-muted)] truncate">{r.industry}</div>
                  </div>
                  <div className="text-left shrink-0">
                    {group.mode === 'pct' ? (
                      <ChangeDisplay value={r.change_pct} />
                    ) : (
                      <span className="text-xs font-medium text-[var(--text-primary)] num-fa">
                        {formatBillionToman(r.value)}
                      </span>
                    )}
                    <div className="text-xs text-[var(--text-muted)] num-fa">
                      {formatIntegerFa(r.close)} ریال
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
