import { useState, type FormEvent } from 'react';
import { api } from '../api/client.ts';
import type { PortfolioBuildResult, ResponseMeta } from '../../shared/types.ts';
import { normalizeDigitsToLatin } from '../../shared/normalize.ts';
import {
  formatIntegerFa,
  formatJalaliDate,
  formatPctFa,
  formatPriceRial,
  formatScoreFa,
  freshnessLabelFa,
  toPersianDigits,
} from '../lib/format.ts';
import { ConfidenceText, ErrorState, RiskText } from '../components/States.tsx';
import { AlertTriangle, ChevronDown, ChevronUp, PieChart } from 'lucide-react';

interface PortfolioPageProps {
  onNavigate: (path: string) => void;
}

const SECTOR_COLORS = [
  '#0f4c81', // institutional sapphire
  '#1f7a8c', // teal
  '#2d6a4f', // forest
  '#b45309', // amber-ochre
  '#6d4c41', // warm umber
  '#475569', // slate
  '#7c3aed', // muted violet
  '#0d9488', // emerald-teal
];

function SectorDonutChart({
  sectors,
  cashWeightPct,
  hovered,
  onHover,
}: {
  sectors: PortfolioBuildResult['sectors'];
  cashWeightPct: number;
  hovered: string | null;
  onHover: (name: string | null) => void;
}) {
  const size = 210;
  const stroke = 28;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;

  const slices = [
    ...sectors.map((s, i) => ({
      name: s.industry,
      pct: s.weight_pct,
      color: SECTOR_COLORS[i % SECTOR_COLORS.length],
    })),
    ...(cashWeightPct > 0.05
      ? [{ name: 'نقد باقی‌مانده', pct: cashWeightPct, color: '#94a3b8' }]
      : []),
  ];

  let offset = 0;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg viewBox={`0 0 ${size} ${size}`} className="w-full h-full -rotate-90" role="img" aria-label="نمودار تخصیص صنایع">
          {slices.map((slice) => {
            const dash = (slice.pct / 100) * circumference;
            const currentOffset = offset;
            offset += dash;
            const isDim = hovered !== null && hovered !== slice.name;
            return (
              <circle
                key={slice.name}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={slice.color}
                strokeWidth={hovered === slice.name ? stroke + 4 : stroke}
                strokeDasharray={`${Math.max(0, dash - 1)} ${circumference}`}
                strokeDashoffset={-currentOffset}
                className="transition-all duration-150 cursor-pointer"
                style={{ opacity: isDim ? 0.35 : 1 }}
                onMouseEnter={() => onHover(slice.name)}
                onMouseLeave={() => onHover(null)}
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-6">
          {hovered ? (
            <>
              <span className="text-[11px] text-[var(--text-muted)] line-clamp-2 leading-tight">{hovered}</span>
              <span className="text-base font-bold text-[var(--text-primary)] num-fa mt-0.5">
                {formatPctFa(slices.find((s) => s.name === hovered)?.pct ?? 0, 1, false)}
              </span>
            </>
          ) : (
            <>
              <span className="text-[11px] text-[var(--text-muted)]">تعداد صنایع</span>
              <span className="text-xl font-bold text-[var(--text-primary)] num-fa">
                {formatIntegerFa(sectors.length)}
              </span>
            </>
          )}
        </div>
      </div>

      <div className="flex-1 w-full space-y-2 text-xs">
        {slices.map((slice) => (
          <div
            key={slice.name}
            onMouseEnter={() => onHover(slice.name)}
            onMouseLeave={() => onHover(null)}
            className={`flex items-center justify-between gap-3 py-1 px-2 rounded transition-colors cursor-default ${
              hovered === slice.name ? 'bg-[var(--bg-subtle)]' : ''
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-block h-2.5 w-2.5 rounded-sm shrink-0" style={{ backgroundColor: slice.color }} />
              <span className="text-[var(--text-primary)] truncate">{slice.name}</span>
            </div>
            <span className="font-semibold num-cell text-[var(--text-primary)] shrink-0">
              {formatPctFa(slice.pct, 1, false)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function parseBudgetInput(raw: string): number {
  const clean = normalizeDigitsToLatin(raw).replace(/[^0-9]/g, '');
  return clean ? Number(clean) : 0;
}

const PRESET_BUDGETS = [
  { label: '۱۰ میلیون', value: 10_000_000 },
  { label: '۵۰ میلیون', value: 50_000_000 },
  { label: '۱۰۰ میلیون', value: 100_000_000 },
  { label: '۵۰۰ میلیون', value: 500_000_000 },
];

export function PortfolioPage({ onNavigate }: PortfolioPageProps) {
  const [budgetRaw, setBudgetRaw] = useState('100,000,000');
  const [result, setResult] = useState<PortfolioBuildResult | null>(null);
  const [meta, setMeta] = useState<ResponseMeta | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hoveredSector, setHoveredSector] = useState<string | null>(null);
  const [expandedCode, setExpandedCode] = useState<string | null>(null);
  const [showExcluded, setShowExcluded] = useState(false);

  const runBuild = async (budgetToman: number) => {
    if (!budgetToman || budgetToman <= 0) {
      setError('لطفاً مبلغ سرمایه‌گذاری معتبر (بزرگ‌تر از صفر) به تومان وارد کنید.');
      return;
    }
    setLoading(true);
    setError(null);
    setExpandedCode(null);
    try {
      const res = await api.buildPortfolio(budgetToman);
      setResult(res.data);
      setMeta(res.meta);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'خطا در ساخت سبد سرمایه‌گذاری');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runBuild(parseBudgetInput(budgetRaw));
  };

  const handleBudgetChange = (val: string) => {
    const num = parseBudgetInput(val);
    setBudgetRaw(num > 0 ? num.toLocaleString('en-US') : '');
  };

  const numericBudget = parseBudgetInput(budgetRaw);

  return (
    <div className="space-y-8">
      {/* Header */}
      <section className="border-b border-[var(--border-hairline)] pb-5">
        <h1 className="text-2xl font-bold text-[var(--text-primary)] tracking-tight">سبدساز هوشمند متوازن</h1>
        <p className="mt-1.5 text-xs text-[var(--text-muted)] max-w-3xl leading-relaxed">
          با وارد کردن تنها مبلغ سرمایه‌گذاری (به تومان)، بورسینو با استفاده از امتیازدهی فعلی، نقدشوندگی، ریسک و همبستگی صنایع، یک سبد متنوع و قابل خرید با محاسبه تعداد دقیق سهم و کارمزد تخمینی خرید می‌سازد.
        </p>
      </section>

      {/* Minimal Input Form (Budget ONLY) */}
      <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
        <form onSubmit={handleSubmit} className="flex flex-col md:flex-row md:items-end gap-4">
          <div className="flex-1 max-w-md">
            <label htmlFor="budget-toman" className="block text-sm font-semibold text-[var(--text-primary)] mb-1.5">
              بودجه سرمایه‌گذاری (تومان)
            </label>
            <input
              id="budget-toman"
              type="text"
              inputMode="numeric"
              dir="ltr"
              value={budgetRaw}
              onChange={(e) => handleBudgetChange(e.target.value)}
              placeholder="100,000,000"
              className="w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-base font-semibold num-cell text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
            <div className="mt-1.5 text-xs text-[var(--text-muted)] num-fa">
              معادل: {numericBudget > 0 ? `${formatIntegerFa(numericBudget)} تومان` : '—'}
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] px-6 py-2.5 text-sm font-medium text-white transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <PieChart className="h-4 w-4" aria-hidden="true" />
            {loading ? 'در حال محاسبه سبد...' : 'ساخت سبد متوازن'}
          </button>
        </form>

        <div className="mt-3 pt-3 border-t border-[var(--border-hairline)] flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
          <span>مبالغ نمونه:</span>
          {PRESET_BUDGETS.map((p) => (
            <button
              key={p.value}
              type="button"
              onClick={() => {
                setBudgetRaw(p.value.toLocaleString('en-US'));
                void runBuild(p.value);
              }}
              className="rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent)] transition-colors cursor-pointer whitespace-nowrap"
            >
              {p.label} تومان
            </button>
          ))}
        </div>
      </section>

      {error && <ErrorState message={error} onRetry={() => runBuild(numericBudget)} />}

      {!result && !loading && !error && (
        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-10 text-center space-y-2">
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            مبلغ سرمایه‌گذاری را وارد کرده و دکمه «ساخت سبد متوازن» را بزنید.
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            تخصیص به صورت سلسله‌مراتبی انجام می‌شود: ابتدا بین صنایع متنوع، سپس انتخاب برترین سهم‌های واجد شرایط و کم‌همبسته در هر صنعت.
          </p>
        </div>
      )}

      {result && (
        <div className="space-y-8">
          {/* Timestamp & Estimated Fee Disclosure */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)] border-b border-[var(--border-hairline)] pb-3">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>تاریخ نشست داده: {formatJalaliDate(result.session_date)}</span>
              <span aria-hidden="true">·</span>
              <span>وضعیت: {meta ? freshnessLabelFa(meta.freshness) : '—'}</span>
              <span aria-hidden="true">·</span>
              <span>منبع: {meta?.source}</span>
              <span aria-hidden="true">·</span>
              <span>نسخه موتور: {result.method_version}</span>
            </div>
            <span>
              کارمزد خرید (برآوردی): {toPersianDigits(result.buy_fee_rate_pct.toFixed(4))}٪
            </span>
          </div>

          {/* Limitations / Warnings */}
          {result.limitations_fa.length > 0 && (
            <section className="rounded-lg border border-[var(--warn-border)] bg-[var(--warn-bg)] p-4 space-y-1.5 text-xs text-[var(--warn-text)]">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                محدودیت‌ها و یادداشت‌های تنوع‌بخشی
              </div>
              {result.limitations_fa.map((lim, i) => (
                <p key={i} className="leading-relaxed">• {lim}</p>
              ))}
            </section>
          )}

          {/* KPI Strip */}
          <section className="grid grid-cols-2 lg:grid-cols-5 gap-3 items-stretch">
            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
              <div className="text-xs text-[var(--text-muted)]">بودجه کل</div>
              <div className="mt-1.5 text-lg font-bold text-[var(--text-primary)] num-fa">
                {formatIntegerFa(result.budget_toman)}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">تومان</div>
            </div>

            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
              <div className="text-xs text-[var(--text-muted)]">سرمایه تخصیص‌یافته</div>
              <div className="mt-1.5 text-lg font-bold text-[var(--accent)] num-fa">
                {formatIntegerFa(result.total_allocated_toman)}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--text-secondary)] num-fa">
                {formatPctFa(result.allocated_weight_pct, 1, false)} (شامل کارمزد برآوردی {formatIntegerFa(result.total_estimated_fee_toman)})
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
              <div className="text-xs text-[var(--text-muted)]">نقد باقی‌مانده</div>
              <div className="mt-1.5 text-lg font-bold text-[var(--text-primary)] num-fa">
                {formatIntegerFa(result.remaining_cash_toman)}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--text-secondary)] num-fa">
                {formatPctFa(result.cash_weight_pct, 2, false)} از بودجه
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
              <div className="text-xs text-[var(--text-muted)]">پوشش سهام و صنایع</div>
              <div className="mt-1.5 text-lg font-bold text-[var(--text-primary)] num-fa">
                {formatIntegerFa(result.selected_stock_count)} سهم / {formatIntegerFa(result.represented_sector_count)} صنعت
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                از {formatIntegerFa(result.total_available_sector_count)} صنعت شناسایی‌شده
              </div>
            </div>

            <div className="col-span-2 lg:col-span-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
              <div className="text-xs text-[var(--text-muted)]">میانگین وزنی سبد</div>
              <div className="mt-1.5 text-sm font-bold text-[var(--text-primary)] num-fa">
                امتیاز: {result.weighted_avg_score !== null ? formatScoreFa(result.weighted_avg_score, 1) : '—'}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--text-secondary)] num-fa">
                ریسک: {result.weighted_avg_risk ?? '—'} · اطمینان: {result.weighted_avg_confidence ?? '—'}
              </div>
            </div>
          </section>

          {result.positions.length > 0 && (
            <>
              {/* Visualizations: Sector Donut & Stock Allocation Bars */}
              <section className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
                <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
                  <h2 className="text-base font-bold text-[var(--text-primary)] mb-1">تخصیص بین صنایع</h2>
                  <p className="text-xs text-[var(--text-muted)] mb-5">{result.market_regime_fa}</p>
                  <SectorDonutChart
                    sectors={result.sectors}
                    cashWeightPct={result.cash_weight_pct}
                    hovered={hoveredSector}
                    onHover={setHoveredSector}
                  />
                </div>

                <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 flex flex-col justify-between">
                  <div>
                    <h2 className="text-base font-bold text-[var(--text-primary)] mb-1">توزیع سرمایه در تک‌سهم‌ها</h2>
                    <p className="text-xs text-[var(--text-muted)] mb-4">
                      درصد وزن هر سهم از کل بودجه (شامل کارمزد تخمینی خرید)
                    </p>
                    <div className="space-y-2.5">
                      {result.positions.map((pos) => (
                        <div key={pos.ins_code} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <button
                              type="button"
                              onClick={() => onNavigate(`/stocks/${pos.ins_code}`)}
                              className="font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] cursor-pointer"
                            >
                              {pos.symbol}
                              <span className="ms-1.5 font-normal text-[var(--text-muted)]">{pos.industry}</span>
                            </button>
                            <span className="num-cell text-[var(--text-secondary)]">
                              {formatPctFa(pos.portfolio_weight_pct, 1, false)}
                            </span>
                          </div>
                          <div className="h-2 w-full rounded bg-[var(--bg-subtle)] overflow-hidden">
                            <div
                              className="h-full bg-[var(--accent)] transition-all duration-200"
                              style={{ width: `${Math.min(100, pos.portfolio_weight_pct * 3.2)}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Concentration & Diversification Indicators */}
                  <div className="mt-5 pt-4 border-t border-[var(--border-hairline)] grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div>
                      <div className="text-[var(--text-muted)]">سطح تنوع</div>
                      <div className="font-semibold text-[var(--text-primary)] mt-0.5">{result.diversification_rating_fa}</div>
                    </div>
                    <div>
                      <div className="text-[var(--text-muted)]">تمرکز صنعت (HHI)</div>
                      <div className="font-semibold num-cell mt-0.5">{toPersianDigits(result.sector_hhi.toFixed(3))}</div>
                    </div>
                    <div>
                      <div className="text-[var(--text-muted)]">تمرکز سهم (HHI)</div>
                      <div className="font-semibold num-cell mt-0.5">{toPersianDigits(result.stock_hhi.toFixed(3))}</div>
                    </div>
                    <div>
                      <div className="text-[var(--text-muted)]">تعداد مؤثر سهم</div>
                      <div className="font-semibold num-cell mt-0.5">{toPersianDigits(result.effective_stocks.toFixed(1))}</div>
                    </div>
                  </div>
                </div>
              </section>

              {/* Purchase-Ready Table */}
              <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
                <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-[var(--text-primary)]">سبد پیشنهادی آماده خرید</h2>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                      برای مشاهده دلیل انتخاب، رتبه در صنعت، نقش در تنوع‌بخشی و ریسک‌ها روی هر ردیف کلیک کنید.
                    </p>
                  </div>
                  <span className="text-xs text-[var(--text-muted)]">
                    قیمت‌ها: داده بازار (ریال) · هزینه و کارمزد: برآوردی (تومان)
                  </span>
                </div>

                {/* Desktop Table */}
                <div className="hidden lg:block overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-xs text-[var(--text-secondary)]">
                        <th className="py-2.5 px-4 text-right font-medium">نماد و شرکت</th>
                        <th className="py-2.5 px-4 text-right font-medium">صنعت</th>
                        <th className="py-2.5 px-4 text-left font-medium">امتیاز</th>
                        <th className="py-2.5 px-4 text-left font-medium">وزن سبد</th>
                        <th className="py-2.5 px-4 text-left font-medium">قیمت روز (ریال)</th>
                        <th className="py-2.5 px-4 text-left font-medium">تعداد سهم</th>
                        <th className="py-2.5 px-4 text-left font-medium">هزینه کل (تومان)</th>
                        <th className="py-2.5 px-3 text-center font-medium">دلیل</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-hairline)]">
                      {result.positions.map((pos) => {
                        const isOpen = expandedCode === pos.ins_code;
                        return (
                          <FragmentRow
                            key={pos.ins_code}
                            pos={pos}
                            isOpen={isOpen}
                            onToggle={() => setExpandedCode(isOpen ? null : pos.ins_code)}
                            onNavigate={onNavigate}
                          />
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards */}
                <div className="lg:hidden divide-y divide-[var(--border-hairline)]">
                  {result.positions.map((pos) => {
                    const isOpen = expandedCode === pos.ins_code;
                    return (
                      <div key={pos.ins_code} className="p-4 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <button
                              type="button"
                              onClick={() => onNavigate(`/stocks/${pos.ins_code}`)}
                              className="font-bold text-[var(--text-primary)] hover:text-[var(--accent)] cursor-pointer"
                            >
                              {pos.symbol}
                            </button>
                            <div className="text-xs text-[var(--text-muted)]">{pos.name} · {pos.industry}</div>
                          </div>
                          <div className="text-left">
                            <div className="font-bold text-[var(--accent)] num-fa">
                              {formatPctFa(pos.portfolio_weight_pct, 1, false)}
                            </div>
                            <div className="text-xs text-[var(--text-muted)] num-fa">
                              امتیاز {formatScoreFa(pos.score, 1)}
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-xs bg-[var(--bg-subtle)] rounded p-2.5">
                          <div>
                            <span className="text-[var(--text-muted)]">قیمت: </span>
                            <span className="num-fa font-medium">{formatPriceRial(pos.current_price_rial)}</span>
                          </div>
                          <div>
                            <span className="text-[var(--text-muted)]">تعداد: </span>
                            <span className="num-fa font-semibold">{formatIntegerFa(pos.share_quantity)} سهم</span>
                          </div>
                          <div>
                            <span className="text-[var(--text-muted)]">تخصیص: </span>
                            <span className="num-fa">{formatIntegerFa(pos.target_allocation_toman)} تومان</span>
                          </div>
                          <div>
                            <span className="text-[var(--text-muted)]">هزینه کل: </span>
                            <span className="num-fa font-semibold">{formatIntegerFa(pos.estimated_cost_toman)} تومان</span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => setExpandedCode(isOpen ? null : pos.ins_code)}
                          className="inline-flex items-center gap-1 text-xs text-[var(--accent)] cursor-pointer"
                        >
                          {isOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                          {isOpen ? 'بستن توضیحات' : 'چرا این سهم انتخاب شد؟'}
                        </button>

                        {isOpen && (
                          <div className="text-xs text-[var(--text-secondary)] space-y-1.5 pt-2 border-t border-[var(--border-hairline)] leading-relaxed">
                            <p><strong className="text-[var(--text-primary)]">دلیل انتخاب:</strong> {pos.explanation.why_selected_fa}</p>
                            <p><strong className="text-[var(--text-primary)]">رتبه در صنعت:</strong> {pos.explanation.sector_rank_fa}</p>
                            <p><strong className="text-[var(--text-primary)]">تنوع‌بخشی:</strong> {pos.explanation.diversification_fa}</p>
                            <p><strong className="text-[var(--text-primary)]">ریسک‌های اصلی:</strong> {pos.explanation.main_risks_fa}</p>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            </>
          )}

          {/* Sector Rationale Summary */}
          {result.sectors.length > 0 && (
            <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[var(--border-hairline)]">
                <h2 className="text-sm font-bold text-[var(--text-primary)]">منطق تخصیص در سطح صنایع</h2>
              </div>
              <div className="divide-y divide-[var(--border-hairline)] text-xs">
                {result.sectors.map((s) => (
                  <div key={s.industry} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <span className="font-semibold text-[var(--text-primary)]">{s.industry}</span>
                      <span className="ms-2 text-[var(--text-muted)]">({formatIntegerFa(s.stock_count)} سهم منتخب از {formatIntegerFa(s.eligible_count)} واجد شرایط)</span>
                      <div className="text-[var(--text-secondary)] mt-0.5">{s.rationale_fa}</div>
                    </div>
                    <div className="num-fa font-semibold text-[var(--text-primary)] shrink-0">
                      {formatIntegerFa(s.allocated_toman)} تومان ({formatPctFa(s.weight_pct, 1, false)})
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Excluded Sectors & Stocks (Transparency) */}
          {(result.excluded_sectors.length > 0 || result.excluded_stocks.length > 0) && (
            <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
              <button
                type="button"
                onClick={() => setShowExcluded((v) => !v)}
                className="w-full px-5 py-3.5 flex items-center justify-between text-right text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
              >
                <span>
                  دلایل حذف صنایع و سهم‌ها ({formatIntegerFa(result.excluded_sectors.length)} صنعت ·{' '}
                  {formatIntegerFa(result.excluded_stocks.length)} نماد)
                </span>
                {showExcluded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>

              {showExcluded && (
                <div className="border-t border-[var(--border-hairline)] p-5 space-y-5 text-xs">
                  {result.excluded_sectors.length > 0 && (
                    <div>
                      <h3 className="font-semibold text-[var(--text-secondary)] mb-2">صنایع خارج‌شده</h3>
                      <div className="space-y-1.5">
                        {result.excluded_sectors.map((es, i) => (
                          <div key={i} className="text-[var(--text-secondary)]">
                            <strong className="text-[var(--text-primary)]">{es.name}:</strong> {es.reason_fa}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {result.excluded_stocks.length > 0 && (
                    <div>
                      <h3 className="font-semibold text-[var(--text-secondary)] mb-2">نمادهای خارج‌شده</h3>
                      <div className="divide-y divide-[var(--border-hairline)]">
                        {result.excluded_stocks.map((ex, i) => (
                          <div key={i} className="py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                            <div>
                              <strong className="text-[var(--text-primary)]">{ex.symbol || ex.name}</strong>
                              {ex.industry && <span className="ms-1.5 text-[var(--text-muted)]">({ex.industry})</span>}
                            </div>
                            <span className="text-[var(--text-secondary)]">{ex.reason_fa}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}

function FragmentRow({
  pos,
  isOpen,
  onToggle,
  onNavigate,
}: {
  pos: PortfolioBuildResult['positions'][number];
  isOpen: boolean;
  onToggle: () => void;
  onNavigate: (p: string) => void;
}) {
  return (
    <>
      <tr className="hover:bg-[var(--bg-subtle)] transition-colors">
        <td className="py-3 px-4">
          <button
            type="button"
            onClick={() => onNavigate(`/stocks/${pos.ins_code}`)}
            className="text-right cursor-pointer"
          >
            <div className="font-bold text-[var(--text-primary)] hover:text-[var(--accent)]">{pos.symbol}</div>
            <div className="text-xs text-[var(--text-muted)] truncate max-w-[180px]">{pos.name}</div>
          </button>
        </td>
        <td className="py-3 px-4 text-xs text-[var(--text-secondary)] whitespace-nowrap">{pos.industry}</td>
        <td className="py-3 px-4 text-left">
          <div className="font-bold text-[var(--accent)] num-cell">{formatScoreFa(pos.score, 1)}</div>
          <div className="text-[11px] text-[var(--text-muted)] num-fa">
            <RiskText level={pos.risk_level} /> · <ConfidenceText level={pos.confidence_level} />
          </div>
        </td>
        <td className="py-3 px-4 text-left num-cell font-semibold whitespace-nowrap">
          {formatPctFa(pos.portfolio_weight_pct, 2, false)}
        </td>
        <td className="py-3 px-4 text-left num-cell whitespace-nowrap">{formatIntegerFa(pos.current_price_rial)}</td>
        <td className="py-3 px-4 text-left num-cell font-semibold whitespace-nowrap">
          {formatIntegerFa(pos.share_quantity)}
        </td>
        <td className="py-3 px-4 text-left whitespace-nowrap">
          <div className="num-cell font-semibold text-[var(--text-primary)]">
            {formatIntegerFa(pos.estimated_cost_toman)}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] num-fa">
            کارمزد: {formatIntegerFa(pos.estimated_fee_toman)}
          </div>
        </td>
        <td className="py-3 px-3 text-center">
          <button
            type="button"
            onClick={onToggle}
            aria-label={`نمایش توضیح انتخاب ${pos.symbol}`}
            className="inline-flex items-center justify-center rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-canvas)] hover:text-[var(--accent)] cursor-pointer"
          >
            {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
        </td>
      </tr>
      {isOpen && (
        <tr className="bg-[var(--bg-subtle)]/60">
          <td colSpan={8} className="px-5 py-4 text-xs text-[var(--text-secondary)]">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 leading-relaxed">
              <p><strong className="text-[var(--text-primary)]">دلیل انتخاب:</strong> {pos.explanation.why_selected_fa}</p>
              <p><strong className="text-[var(--text-primary)]">رتبه در صنعت:</strong> {pos.explanation.sector_rank_fa}</p>
              <p><strong className="text-[var(--text-primary)]">نقش در تنوع‌بخشی:</strong> {pos.explanation.diversification_fa}</p>
              <p><strong className="text-[var(--text-primary)]">ریسک‌های اصلی:</strong> {pos.explanation.main_risks_fa}</p>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
