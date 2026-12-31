import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api/client.ts';
import type { BacktestRunResult, BacktestSummaryRecord } from '../../shared/types.ts';
import { normalizeDigitsToLatin } from '../../shared/normalize.ts';
import {
  formatIntegerFa,
  formatJalaliShort,
  formatPctFa,
  formatScoreFa,
  toPersianDigits,
} from '../lib/format.ts';
import { DrawdownChart, EquityCurveChart } from '../components/BacktestCharts.tsx';
import { AlternativeComparisonSection } from '../components/AlternativeComparisonSection.tsx';
import { ChangeDisplay, ErrorState, LoadingSkeleton } from '../components/States.tsx';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  History,
  Play,
  ShieldCheck,
  Trash2,
} from 'lucide-react';

interface BacktestPageProps {
  isDark: boolean;
  onNavigate: (path: string) => void;
}

const PRESET_CAPITALS = [10_000_000, 50_000_000, 100_000_000, 500_000_000];

export function BacktestPage({ isDark, onNavigate }: BacktestPageProps) {
  const [capitalInput, setCapitalInput] = useState('100000000');
  const [constructionDate, setConstructionDate] = useState('');
  const [evaluationDate, setEvaluationDate] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [buyFeePct, setBuyFeePct] = useState('0.3712');
  const [sellFeePct, setSellFeePct] = useState('0.88');
  const [maxSectorPct, setMaxSectorPct] = useState('35');
  const [maxStockPct, setMaxStockPct] = useState('25');
  const [minOrderToman, setMinOrderToman] = useState('500000');

  const [bounds, setBounds] = useState<{
    min_date: string | null;
    recommended_min_construction_date: string | null;
    max_date: string | null;
    total_sessions: number;
  } | null>(null);
  const [savedRuns, setSavedRuns] = useState<BacktestSummaryRecord[]>([]);
  const [result, setResult] = useState<BacktestRunResult | null>(null);
  const [loadingInit, setLoadingInit] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshList = async () => {
    const res = await api.listBacktests();
    setSavedRuns(res.data.runs);
    setBounds(res.data.available_date_bounds);
    return res.data;
  };

  useEffect(() => {
    let active = true;
    setLoadingInit(true);
    api
      .listBacktests()
      .then((res) => {
        if (!active) return;
        const d = res.data;
        setSavedRuns(d.runs);
        setBounds(d.available_date_bounds);
        setConstructionDate(d.available_date_bounds.recommended_min_construction_date || '');
        setEvaluationDate(d.available_date_bounds.max_date || '');
        setBuyFeePct(String(d.defaults.buy_fee_rate_pct));
        setSellFeePct(String(d.defaults.sell_fee_rate_pct));
        setMaxSectorPct(String(d.defaults.max_sector_weight_pct));
        setMaxStockPct(String(d.defaults.max_stock_weight_pct));
        setMinOrderToman(String(d.defaults.min_order_toman));
        if (d.runs.length > 0) {
          api
            .getBacktest(d.runs[0].id)
            .then((r) => {
              if (active) setResult(r.data);
            })
            .catch(() => {});
        }
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : 'خطا در بارگذاری اطلاعات بک‌تست');
      })
      .finally(() => {
        if (active) setLoadingInit(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const parseNum = (raw: string) => Number(normalizeDigitsToLatin(raw).replace(/[,\s٬،]/g, ''));

  const handleRun = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const cap = parseNum(capitalInput);
    if (!Number.isFinite(cap) || cap < 500_000) {
      setError('لطفاً سرمایه اولیه معتبر وارد کنید (حداقل ۵۰۰,۰۰۰ تومان).');
      return;
    }
    if (!constructionDate || !evaluationDate) {
      setError('لطفاً تاریخ ساخت و تاریخ ارزیابی را مشخص کنید.');
      return;
    }

    setRunning(true);
    try {
      const strategy = showAdvanced
        ? {
            buy_fee_rate_pct: parseNum(buyFeePct),
            sell_fee_rate_pct: parseNum(sellFeePct),
            max_sector_weight_pct: parseNum(maxSectorPct),
            max_stock_weight_pct: parseNum(maxStockPct),
            min_order_toman: parseNum(minOrderToman),
          }
        : undefined;

      const res = await api.runBacktest({
        initial_capital_toman: cap,
        construction_date: constructionDate,
        evaluation_date: evaluationDate,
        strategy,
      });
      setResult(res.data);
      await refreshList();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'اجرای بک‌تست ناموفق بود.');
    } finally {
      setRunning(false);
    }
  };

  const handleOpenSaved = async (id: string) => {
    setError(null);
    try {
      const res = await api.getBacktest(id);
      setResult(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در بازیابی گزارش بک‌تست');
    }
  };

  const handleDeleteSaved = async (id: string) => {
    try {
      await api.deleteBacktest(id);
      if (result?.id === id) setResult(null);
      await refreshList();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در حذف گزارش بک‌تست');
    }
  };

  if (loadingInit) return <LoadingSkeleton rows={6} />;

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-[var(--text-primary)]">
              بک‌تست و شبیه‌سازی تاریخی سبدساز
            </h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              ارزیابی عملکرد سبد ساخته‌شده در یک تاریخ گذشته، صرفاً با استفاده از اطلاعات موجود تا همان روز (بدون سوگیری آینده‌نگری).
            </p>
          </div>
          <div className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] shrink-0">
            <ShieldCheck className="h-4 w-4 text-[var(--gain)]" aria-hidden="true" />
            ایزوله‌سازی نقطه‌به‌نقطه (Point-in-Time)
          </div>
        </div>
      </section>

      {/* Form */}
      <form
        onSubmit={handleRun}
        className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-4"
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[var(--text-primary)] mb-1.5">
              سرمایه اولیه (تومان)
            </label>
            <input
              type="text"
              inputMode="numeric"
              value={capitalInput}
              onChange={(e) => setCapitalInput(e.target.value)}
              className="w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] num-cell focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
              placeholder="100000000"
            />
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {PRESET_CAPITALS.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setCapitalInput(String(amt))}
                  className="text-[11px] text-[var(--text-secondary)] hover:text-[var(--accent)] bg-[var(--bg-subtle)] px-2 py-0.5 rounded cursor-pointer"
                >
                  {formatIntegerFa(amt / 1_000_000)} میلیون
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--text-primary)] mb-1.5">
              تاریخ ساخت سبد (میلادی)
            </label>
            <input
              type="date"
              dir="ltr"
              value={constructionDate}
              min={bounds?.min_date || undefined}
              max={bounds?.max_date || undefined}
              onChange={(e) => setConstructionDate(e.target.value)}
              className="w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] num-cell focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
            />
            {bounds?.recommended_min_construction_date && (
              <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                پیشنهاد شروع برای امتیازدهی کامل: {bounds.recommended_min_construction_date}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--text-primary)] mb-1.5">
              تاریخ ارزیابی (میلادی)
            </label>
            <input
              type="date"
              dir="ltr"
              value={evaluationDate}
              min={constructionDate || bounds?.min_date || undefined}
              max={bounds?.max_date || undefined}
              onChange={(e) => setEvaluationDate(e.target.value)}
              className="w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] num-cell focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
            />
            {bounds?.max_date && (
              <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                آخرین نشست موجود: {bounds.max_date} ({formatIntegerFa(bounds.total_sessions)} روز)
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-hairline)]">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            {showAdvanced ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            تنظیمات اختیاری استراتژی و کارمزدها
          </button>

          <button
            type="submit"
            disabled={running}
            className="inline-flex items-center gap-2 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] px-5 py-2 text-sm font-medium text-white transition-colors disabled:opacity-60 cursor-pointer"
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            {running ? 'در حال شبیه‌سازی...' : 'اجرای بک‌تست تاریخی'}
          </button>
        </div>

        {showAdvanced && (
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 pt-2">
            <div>
              <label className="block text-[11px] text-[var(--text-muted)] mb-1">کارمزد خرید (٪)</label>
              <input
                type="text"
                dir="ltr"
                value={buyFeePct}
                onChange={(e) => setBuyFeePct(e.target.value)}
                className="w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs num-cell"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-muted)] mb-1">کارمزد فروش برآوردی (٪)</label>
              <input
                type="text"
                dir="ltr"
                value={sellFeePct}
                onChange={(e) => setSellFeePct(e.target.value)}
                className="w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs num-cell"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-muted)] mb-1">سقف وزن صنعت (٪)</label>
              <input
                type="text"
                dir="ltr"
                value={maxSectorPct}
                onChange={(e) => setMaxSectorPct(e.target.value)}
                className="w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs num-cell"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-muted)] mb-1">سقف وزن سهم (٪)</label>
              <input
                type="text"
                dir="ltr"
                value={maxStockPct}
                onChange={(e) => setMaxStockPct(e.target.value)}
                className="w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs num-cell"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-muted)] mb-1">حداقل سفارش (تومان)</label>
              <input
                type="text"
                dir="ltr"
                value={minOrderToman}
                onChange={(e) => setMinOrderToman(e.target.value)}
                className="w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs num-cell"
              />
            </div>
          </div>
        )}
      </form>

      {error && <ErrorState message={error} />}

      {/* Results Dashboard */}
      {result && (
        <div className="space-y-6">
          {/* Period header strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)] px-1">
            <span>
              دوره شبیه‌سازی: از {formatJalaliShort(result.actual_construction_date)} ({result.actual_construction_date}) تا{' '}
              {formatJalaliShort(result.actual_evaluation_date)} ({result.actual_evaluation_date}) ·{' '}
              {formatIntegerFa(result.trading_days_simulated)} نشست معاملاتی
            </span>
            <span>
              نسخه الگوریتم: <span className="num-cell">{result.method_version}</span> · حالت داده:{' '}
              {result.data_mode === 'test' ? 'داده آزمایشی' : 'داده زنده'}
            </span>
          </div>

          {/* 1. Performance Summary KPIs */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
              <div className="text-xs text-[var(--text-muted)]">ارزش نهایی سبد (ناخالص)</div>
              <div className="mt-1 text-lg font-bold text-[var(--text-primary)] num-fa">
                {formatIntegerFa(result.final_portfolio_value_toman)} تومان
              </div>
              <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                خالص پس از کارمزد فروش برآوردی: {formatIntegerFa(result.final_net_liquidation_toman)} تومان
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
              <div className="text-xs text-[var(--text-muted)]">بازده کل سبد</div>
              <div className="mt-1 text-lg font-bold num-fa">
                <ChangeDisplay value={result.total_return_pct} />
              </div>
              <div className="mt-1 text-[11px] text-[var(--text-muted)] num-fa">
                سود/زیان: {result.total_pnl_toman >= 0 ? '+' : ''}
                {formatIntegerFa(result.total_pnl_toman)} تومان
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
              <div className="text-xs text-[var(--text-muted)]">بازده مازاد نسبت به بازار (تقریب)</div>
              <div className="mt-1 text-lg font-bold num-fa">
                <ChangeDisplay value={result.excess_return_vs_market_pct} />
              </div>
              <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                بازار: {formatPctFa(result.market_benchmark_return_pct)} · هم‌وزن: {formatPctFa(result.equal_weight_return_pct)}
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
              <div className="text-xs text-[var(--text-muted)]">حداکثر افت از قله (Max DD)</div>
              <div className="mt-1 text-lg font-bold text-[var(--loss)] num-fa">
                {formatPctFa(result.max_drawdown_pct, 2, false)}
              </div>
              <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                نسبت شارپ: {result.sharpe_ratio !== null ? toPersianDigits(result.sharpe_ratio.toFixed(2)) : '—'}
              </div>
            </div>
          </section>

          {/* 2. Equity Curve & Drawdown Charts */}
          <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-5">
            <div>
              <h2 className="text-base font-bold text-[var(--text-primary)] mb-3">
                منحنی ارزش و مقایسه با معیارها (Benchmarks)
              </h2>
              <EquityCurveChart curve={result.equity_curve} isDark={isDark} />
            </div>
            <div className="pt-4 border-t border-[var(--border-hairline)]">
              <DrawdownChart curve={result.equity_curve} isDark={isDark} />
            </div>
          </section>

          {/* 2b. Alternative Investment Comparison (USD, Gold instruments, Bitcoin) */}
          <AlternativeComparisonSection
            result={result}
            isDark={isDark}
            onNavigate={onNavigate}
            onAssetsRefreshed={() => {
              void api
                .runBacktest({
                  initial_capital_toman: result.initial_capital_toman,
                  construction_date: result.actual_construction_date,
                  evaluation_date: result.actual_evaluation_date,
                  strategy: result.config,
                })
                .then((r) => {
                  setResult(r.data);
                  return refreshList();
                })
                .catch(() => {});
            }}
          />

          {/* 3. Risk Metrics & Sector Allocation */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-3">
              <h2 className="text-base font-bold text-[var(--text-primary)]">معیارهای ریسک و هزینه‌ها</h2>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
                <div>
                  <dt className="text-[var(--text-muted)]">نوسان سالانه (بدون گپ تعطیلی)</dt>
                  <dd className="font-semibold text-[var(--text-primary)] num-fa mt-0.5">
                    {result.volatility_annualized_pct !== null
                      ? formatPctFa(result.volatility_annualized_pct, 2, false)
                      : 'داده کافی نیست'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-muted)]">نسبت شارپ</dt>
                  <dd className="font-semibold text-[var(--text-primary)] num-fa mt-0.5">
                    {result.sharpe_ratio !== null ? toPersianDigits(result.sharpe_ratio.toFixed(2)) : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-muted)]">بهترین سهم سبد</dt>
                  <dd className="font-semibold text-[var(--gain)] mt-0.5">
                    {result.best_stock
                      ? `${result.best_stock.symbol} (${formatPctFa(result.best_stock.return_pct)})`
                      : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-muted)]">ضعیف‌ترین سهم سبد</dt>
                  <dd className="font-semibold text-[var(--loss)] mt-0.5">
                    {result.worst_stock
                      ? `${result.worst_stock.symbol} (${formatPctFa(result.worst_stock.return_pct)})`
                      : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-muted)]">کارمزد خرید (برآوردی)</dt>
                  <dd className="font-semibold text-[var(--text-primary)] num-fa mt-0.5">
                    {formatIntegerFa(result.total_buy_fees_toman)} تومان
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-muted)]">کارمزد فروش (برآوردی)</dt>
                  <dd className="font-semibold text-[var(--text-primary)] num-fa mt-0.5">
                    {formatIntegerFa(result.estimated_sell_fees_toman)} تومان
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-muted)]">وجه نقد نگهداری‌شده</dt>
                  <dd className="font-semibold text-[var(--text-primary)] num-fa mt-0.5">
                    {formatIntegerFa(result.remaining_cash_toman)} تومان
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-muted)]">بازده معیار نقد</dt>
                  <dd className="font-semibold text-[var(--text-primary)] num-fa mt-0.5">۰٪</dd>
                </div>
              </dl>
              <p className="text-[11px] text-[var(--text-muted)] pt-2 border-t border-[var(--border-hairline)]">
                {result.sharpe_note_fa}
              </p>
            </section>

            <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-3">
              <h2 className="text-base font-bold text-[var(--text-primary)]">
                تخصیص صنایع در تاریخ ساخت سبد
              </h2>
              <div className="space-y-2.5">
                {result.portfolio_snapshot.sectors.map((sec) => (
                  <div key={sec.industry} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[var(--text-primary)]">{sec.industry}</span>
                      <span className="text-[var(--text-secondary)] num-fa">
                        {formatPctFa(sec.weight_pct, 1, false)} · {formatIntegerFa(sec.stock_count)} سهم
                      </span>
                    </div>
                    <div className="h-2 w-full rounded bg-[var(--bg-subtle)] overflow-hidden">
                      <div
                        className="h-full bg-[var(--accent)] rounded"
                        style={{ width: `${Math.min(100, sec.weight_pct)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* 4. Individual Stock Performance Table */}
          <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
            <h2 className="text-base font-bold text-[var(--text-primary)] mb-3">
              عملکرد تک‌تک سهم‌های سبد تاریخی ({formatIntegerFa(result.positions.length)} نماد)
            </h2>
            <div className="overflow-x-auto border border-[var(--border-hairline)] rounded-md">
              <table className="w-full text-xs text-right">
                <thead className="bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)] text-[var(--text-secondary)]">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold">نماد</th>
                    <th className="py-2.5 px-3 font-semibold">صنعت</th>
                    <th className="py-2.5 px-3 font-semibold">امتیاز تاریخی</th>
                    <th className="py-2.5 px-3 font-semibold">تعداد</th>
                    <th className="py-2.5 px-3 font-semibold">قیمت خرید (ریال)</th>
                    <th className="py-2.5 px-3 font-semibold">ارزش اولیه (تومان)</th>
                    <th className="py-2.5 px-3 font-semibold">ارزش فعلی (تومان)</th>
                    <th className="py-2.5 px-3 font-semibold">سود/زیان (تومان)</th>
                    <th className="py-2.5 px-3 font-semibold">بازده</th>
                    <th className="py-2.5 px-3 font-semibold">اقدام شرکتی</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {result.positions.map((pos) => (
                    <tr key={pos.ins_code} className="hover:bg-[var(--bg-subtle)]/50">
                      <td className="py-2 px-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onNavigate(`/stocks/${encodeURIComponent(pos.ins_code)}/history`)}
                          className="font-bold text-[var(--accent)] hover:underline cursor-pointer"
                        >
                          {pos.symbol}
                        </button>
                      </td>
                      <td className="py-2 px-3 text-[var(--text-secondary)] whitespace-nowrap">{pos.industry}</td>
                      <td className="py-2 px-3 num-fa">{formatScoreFa(pos.historical_score)}</td>
                      <td className="py-2 px-3 num-fa">{formatIntegerFa(pos.purchase_quantity)}</td>
                      <td className="py-2 px-3 num-fa">{formatIntegerFa(pos.purchase_price_rial)}</td>
                      <td className="py-2 px-3 num-fa">{formatIntegerFa(pos.initial_allocation_toman)}</td>
                      <td className="py-2 px-3 font-semibold num-fa">{formatIntegerFa(pos.current_value_toman)}</td>
                      <td
                        className={`py-2 px-3 num-fa whitespace-nowrap ${
                          pos.pnl_toman > 0
                            ? 'text-[var(--gain)]'
                            : pos.pnl_toman < 0
                              ? 'text-[var(--loss)]'
                              : ''
                        }`}
                      >
                        {pos.pnl_toman > 0 ? '+' : ''}
                        {formatIntegerFa(pos.pnl_toman)}
                      </td>
                      <td className="py-2 px-3 num-fa whitespace-nowrap">
                        <ChangeDisplay value={pos.return_pct} />
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap text-[var(--text-muted)]">
                        {pos.has_corporate_action
                          ? `تعدیل‌شده (${formatIntegerFa(pos.corporate_action_count)})`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 5. Limitations & Missing Datasets Disclosure */}
          <section className="rounded-lg border border-[var(--warn-border)] bg-[var(--warn-bg)] p-5 space-y-3 text-xs text-[var(--warn-text)]">
            <div className="flex items-center gap-2 font-bold text-sm">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              محدودیت‌ها و داده‌های تاریخی مفقود
            </div>
            <ul className="list-disc pr-5 space-y-1">
              {result.limitations_fa.map((lim, i) => (
                <li key={i}>{lim}</li>
              ))}
            </ul>
            <div className="pt-2 border-t border-[var(--warn-border)]/60">
              <strong className="font-semibold">مجموعه‌داده‌های موردنیاز برای دقت صددرصدی که فعلاً در پایگاه داده موجود نیستند:</strong>
              <ul className="list-disc pr-5 mt-1 space-y-1">
                {result.missing_datasets_fa.map((ds, i) => (
                  <li key={i}>{ds}</li>
                ))}
              </ul>
            </div>
          </section>
        </div>
      )}

      {/* Saved Runs History */}
      {savedRuns.length > 0 && (
        <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center gap-2 mb-3">
            <History className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
            <h2 className="text-base font-bold text-[var(--text-primary)]">تاریخچه اجراهای ذخیره‌شده</h2>
          </div>
          <div className="overflow-x-auto border border-[var(--border-hairline)] rounded-md">
            <table className="w-full text-xs text-right">
              <thead className="bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)] text-[var(--text-secondary)]">
                <tr>
                  <th className="py-2 px-3 font-semibold">تاریخ ساخت</th>
                  <th className="py-2 px-3 font-semibold">تاریخ ارزیابی</th>
                  <th className="py-2 px-3 font-semibold">سرمایه اولیه</th>
                  <th className="py-2 px-3 font-semibold">تعداد نماد</th>
                  <th className="py-2 px-3 font-semibold">بازده کل</th>
                  <th className="py-2 px-3 font-semibold">اختلاف با بازار</th>
                  <th className="py-2 px-3 font-semibold">حداکثر افت</th>
                  <th className="py-2 px-3 font-semibold">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {savedRuns.map((run) => (
                  <tr
                    key={run.id}
                    className={result?.id === run.id ? 'bg-[var(--accent)]/5' : 'hover:bg-[var(--bg-subtle)]/50'}
                  >
                    <td className="py-2 px-3 num-cell whitespace-nowrap">{run.construction_date}</td>
                    <td className="py-2 px-3 num-cell whitespace-nowrap">{run.evaluation_date}</td>
                    <td className="py-2 px-3 num-fa whitespace-nowrap">
                      {formatIntegerFa(run.initial_capital_toman)} تومان
                    </td>
                    <td className="py-2 px-3 num-fa">{formatIntegerFa(run.position_count)}</td>
                    <td className="py-2 px-3 num-fa">
                      <ChangeDisplay value={run.total_return_pct} />
                    </td>
                    <td className="py-2 px-3 num-fa">
                      <ChangeDisplay value={run.excess_return_vs_market_pct} />
                    </td>
                    <td className="py-2 px-3 num-fa text-[var(--loss)]">
                      {formatPctFa(run.max_drawdown_pct, 2, false)}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleOpenSaved(run.id)}
                          className="text-[var(--accent)] hover:underline font-medium cursor-pointer"
                        >
                          مشاهده
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteSaved(run.id)}
                          aria-label="حذف گزارش"
                          className="text-[var(--text-muted)] hover:text-[var(--loss)] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
