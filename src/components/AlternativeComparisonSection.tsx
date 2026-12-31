import { useEffect, useRef, useState } from 'react';
import { ColorType, createChart, LineSeries, type Time } from 'lightweight-charts';
import type { AlternativeAssetBenchmark, BacktestRunResult } from '../../shared/types.ts';
import {
  formatIntegerFa,
  formatJalaliShort,
  formatPctFa,
  toPersianDigits,
} from '../lib/format.ts';
import { ChangeDisplay } from './States.tsx';
import { api } from '../api/client.ts';
import { AlertTriangle, ChevronDown, ChevronUp, Info, Lightbulb, RefreshCw } from 'lucide-react';

interface AlternativeComparisonSectionProps {
  result: BacktestRunResult;
  isDark: boolean;
  onNavigate: (path: string) => void;
  onAssetsRefreshed?: () => void;
}

const ASSET_COLORS: Record<string, { light: string; dark: string }> = {
  portfolio: { light: '#0f4c81', dark: '#4c9be8' },
  usd_open: { light: '#15803d', dark: '#3fb950' },
  gold_ayar: { light: '#b45309', dark: '#f59e0b' },
  gold_18k_gram: { light: '#a16207', dark: '#eab308' },
  gold_coin_emami: { light: '#c2410c', dark: '#fb923c' },
  btc_toman: { light: '#6d28d9', dark: '#a78bfa' },
};

function GrowthComparisonTomanChart({
  result,
  available,
  isDark,
}: {
  result: BacktestRunResult;
  available: AlternativeAssetBenchmark[];
  isDark: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || result.equity_curve.length === 0) return;

    const bg = isDark ? '#111822' : '#ffffff';
    const textColor = isDark ? '#94a3b8' : '#4b5563';
    const gridColor = isDark ? '#1e293b' : '#eef1f5';
    const borderColor = isDark ? '#233041' : '#dfe3ea';

    const chart = createChart(el, {
      width: el.clientWidth,
      height: 320,
      layout: {
        background: { type: ColorType.Solid, color: bg },
        textColor,
        fontFamily: 'IBM Plex Mono, Vazirmatn, monospace',
        fontSize: 11,
        attributionLogo: true,
      },
      grid: {
        vertLines: { color: gridColor },
        horzLines: { color: gridColor },
      },
      rightPriceScale: { borderColor },
      timeScale: { borderColor, timeVisible: false },
      crosshair: {
        vertLine: { color: isDark ? '#475569' : '#94a3b8', width: 1, style: 2 },
        horzLine: { color: isDark ? '#475569' : '#94a3b8', width: 1, style: 2 },
      },
    });

    const formatTomanAxis = {
      type: 'custom' as const,
      formatter: (price: number) => {
        if (Math.abs(price) >= 1_000_000_000) return `${(price / 1_000_000_000).toFixed(2)}B`;
        if (Math.abs(price) >= 1_000_000) return `${(price / 1_000_000).toFixed(1)}M`;
        return Math.round(price).toLocaleString('en-US');
      },
    };

    const pColor = ASSET_COLORS.portfolio[isDark ? 'dark' : 'light'];
    const portfolioSeries = chart.addSeries(LineSeries, {
      color: pColor,
      lineWidth: 2,
      title: 'سبد بورسینو',
      priceFormat: formatTomanAxis,
    });
    portfolioSeries.setData(
      result.equity_curve.map((pt) => ({
        time: pt.date as Time,
        value: pt.portfolio_value_toman,
      })),
    );

    for (const alt of available) {
      if (alt.curve.length === 0) continue;
      const col = (ASSET_COLORS[alt.key] || ASSET_COLORS.usd_open)[isDark ? 'dark' : 'light'];
      const s = chart.addSeries(LineSeries, {
        color: col,
        lineWidth: 2,
        title: alt.title_fa,
        priceFormat: formatTomanAxis,
      });
      s.setData(alt.curve.map((pt) => ({ time: pt.date as Time, value: pt.value_toman })));
    }

    // Starting capital reference line
    const baseLine = chart.addSeries(LineSeries, {
      color: isDark ? '#475569' : '#cbd5e1',
      lineWidth: 1,
      lineStyle: 3,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    if (result.equity_curve.length >= 2) {
      baseLine.setData([
        { time: result.equity_curve[0].date as Time, value: result.initial_capital_toman },
        {
          time: result.equity_curve[result.equity_curve.length - 1].date as Time,
          value: result.initial_capital_toman,
        },
      ]);
    }

    chart.timeScale().fitContent();

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          chart.applyOptions({ width: entry.contentRect.width });
        }
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.remove();
    };
  }, [result, available, isDark]);

  return (
    <div className="w-full">
      <div ref={containerRef} dir="ltr" className="w-full h-[320px]" />
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-2 w-2 rounded-full"
              style={{ backgroundColor: ASSET_COLORS.portfolio[isDark ? 'dark' : 'light'] }}
            />
            سبد پیشنهادی بورسینو
          </span>
          {available.map((alt) => (
            <span key={alt.key} className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{
                  backgroundColor: (ASSET_COLORS[alt.key] || ASSET_COLORS.usd_open)[
                    isDark ? 'dark' : 'light'
                  ],
                }}
              />
              {alt.title_fa}
            </span>
          ))}
        </div>
        <span>ارزش سرمایه‌گذاری (تومان) از سرمایه اولیه یکسان</span>
      </div>
    </div>
  );
}

export function AlternativeComparisonSection({
  result,
  isDark,
  onNavigate,
  onAssetsRefreshed,
}: AlternativeComparisonSectionProps) {
  const [showProvenance, setShowProvenance] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);

  const handleSyncAndRefresh = async () => {
    setSyncing(true);
    setSyncMsg(null);
    try {
      const res = await api.syncEconomyAssets();
      setSyncMsg(res.data.message_fa);
      onAssetsRefreshed?.();
    } catch (e) {
      setSyncMsg(e instanceof Error ? e.message : 'خطا در به‌روزرسانی زنده دارایی‌ها');
    } finally {
      setSyncing(false);
    }
  };

  const alternatives = result.alternative_benchmarks ?? [];
  const available = alternatives.filter((a) => a.status === 'available');
  const unavailable = alternatives.filter((a) => a.status === 'unavailable');
  const insights = result.comparison_insights_fa ?? [];

  if (alternatives.length === 0) return null;

  const comparableRows = [
    {
      key: 'portfolio',
      title: 'سبد پیشنهادی بورسینو',
      categoryLabel: 'سبد سهام',
      initial: result.initial_capital_toman,
      finalVal: result.final_portfolio_value_toman,
      netVal: result.final_net_liquidation_toman,
      pnl: result.total_pnl_toman,
      retPct: result.total_return_pct,
      ddPct: result.max_drawdown_pct,
      color: ASSET_COLORS.portfolio[isDark ? 'dark' : 'light'],
    },
    ...available.map((a) => ({
      key: a.key,
      title: a.title_fa,
      categoryLabel: a.category === 'currency' ? 'ارز' : a.category === 'gold' ? 'طلا' : 'رمزارز',
      initial: a.initial_capital_toman,
      finalVal: a.final_value_toman ?? 0,
      netVal: a.final_net_value_toman ?? 0,
      pnl: a.pnl_toman ?? 0,
      retPct: a.return_pct ?? 0,
      ddPct: a.max_drawdown_pct ?? 0,
      color: (ASSET_COLORS[a.key] || ASSET_COLORS.usd_open)[isDark ? 'dark' : 'light'],
    })),
  ];

  const maxAbsRet = Math.max(1, ...comparableRows.map((r) => Math.abs(r.retPct)));
  const maxFinalVal = Math.max(1, ...comparableRows.map((r) => r.finalVal));

  return (
    <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-6">
      {/* Section Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-[var(--text-primary)]">
            مقایسه سرمایه‌گذاری‌های جایگزین (Alternative Investment Comparison)
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            اگر همان مبلغ {formatIntegerFa(result.initial_capital_toman)} تومان در تاریخ{' '}
            {formatJalaliShort(result.actual_construction_date)} به جای سبد سهام در دلار، طلا یا بیت‌کوین سرمایه‌گذاری می‌شد، ارزش آن در{' '}
            {formatJalaliShort(result.actual_evaluation_date)} چقدر بود؟
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={syncing}
            onClick={handleSyncAndRefresh}
            className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
            {syncing ? 'در حال دریافت...' : 'به‌روزرسانی زنده دلار، طلا و BTC'}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/economy')}
            className="text-xs text-[var(--accent)] hover:underline whitespace-nowrap cursor-pointer"
          >
            نمودار کامل دلار، طلا و بیت‌کوین
          </button>
        </div>
      </div>

      {syncMsg && (
        <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]">
          {syncMsg}
        </div>
      )}

      {/* Comparison Table */}
      <div className="overflow-x-auto border border-[var(--border-hairline)] rounded-md">
        <table className="w-full text-xs text-right">
          <thead className="bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)] text-[var(--text-secondary)]">
            <tr>
              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">دارایی / سناریو</th>
              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">سرمایه اولیه (تومان)</th>
              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">ارزش نهایی ناخالص (تومان)</th>
              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">سود / زیان (تومان)</th>
              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">بازده</th>
              <th className="py-2.5 px-3 font-semibold whitespace-nowrap">حداکثر افت</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-hairline)]">
            {comparableRows.map((row) => (
              <tr
                key={row.key}
                className={row.key === 'portfolio' ? 'bg-[var(--accent)]/5' : 'hover:bg-[var(--bg-subtle)]/50'}
              >
                <td className="py-2.5 px-3 whitespace-nowrap">
                  <div className="flex items-center gap-2">
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: row.color }}
                    />
                    <span className="font-semibold text-[var(--text-primary)]">{row.title}</span>
                  </div>
                </td>
                <td className="py-2.5 px-3 num-fa whitespace-nowrap">
                  {formatIntegerFa(row.initial)}
                </td>
                <td className="py-2.5 px-3 font-bold num-fa whitespace-nowrap text-[var(--text-primary)]">
                  {formatIntegerFa(row.finalVal)}
                </td>
                <td
                  className={`py-2.5 px-3 num-fa whitespace-nowrap ${
                    row.pnl > 0
                      ? 'text-[var(--gain)]'
                      : row.pnl < 0
                        ? 'text-[var(--loss)]'
                        : 'text-[var(--text-muted)]'
                  }`}
                >
                  {row.pnl > 0 ? '+' : ''}
                  {formatIntegerFa(row.pnl)}
                </td>
                <td className="py-2.5 px-3 num-fa whitespace-nowrap">
                  <ChangeDisplay value={row.retPct} />
                </td>
                <td className="py-2.5 px-3 num-fa whitespace-nowrap text-[var(--loss)]">
                  {formatPctFa(row.ddPct, 2, false)}
                </td>
              </tr>
            ))}

            {unavailable.map((u) => (
              <tr key={u.key} className="bg-[var(--bg-subtle)]/30 text-[var(--text-muted)]">
                <td className="py-2.5 px-3 whitespace-nowrap font-medium">{u.title_fa}</td>
                <td className="py-2.5 px-3 num-fa whitespace-nowrap">
                  {formatIntegerFa(u.initial_capital_toman)}
                </td>
                <td colSpan={4} className="py-2.5 px-3 text-[11px]">
                  <span className="inline-flex items-center gap-1.5 text-[var(--warn-text)]">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    داده تاریخی ناموجود — {u.unavailable_reason_fa}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 1. Investment Growth Comparison Chart (Toman) */}
      <div>
        <h3 className="text-sm font-bold text-[var(--text-primary)] mb-2.5">
          نمودار رشد سرمایه‌گذاری (به تومان)
        </h3>
        <GrowthComparisonTomanChart result={result} available={available} isDark={isDark} />
      </div>

      {/* 2 & 3. Return Comparison Chart & Final Value Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-[var(--border-hairline)]">
        <div className="space-y-3">
          <h3 className="text-sm font-bold text-[var(--text-primary)]">مقایسه بازده درصدی (٪)</h3>
          <div className="space-y-2.5">
            {[...comparableRows]
              .sort((a, b) => b.retPct - a.retPct)
              .map((row) => (
                <div key={row.key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[var(--text-primary)]">{row.title}</span>
                    <span
                      className={`font-semibold num-fa ${
                        row.retPct > 0
                          ? 'text-[var(--gain)]'
                          : row.retPct < 0
                            ? 'text-[var(--loss)]'
                            : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {formatPctFa(row.retPct)}
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded bg-[var(--bg-subtle)] overflow-hidden">
                    <div
                      className="h-full rounded transition-all"
                      style={{
                        width: `${Math.max(2, (Math.abs(row.retPct) / maxAbsRet) * 100)}%`,
                        backgroundColor: row.color,
                      }}
                    />
                  </div>
                </div>
              ))}
          </div>
        </div>

        <div className="space-y-3">
          <h3 className="text-sm font-bold text-[var(--text-primary)]">
            مقایسه ارزش نهایی سرمایه (تومان)
          </h3>
          <div className="space-y-2.5">
            {[...comparableRows]
              .sort((a, b) => b.finalVal - a.finalVal)
              .map((row) => (
                <div key={row.key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[var(--text-primary)]">{row.title}</span>
                    <span className="font-semibold num-fa text-[var(--text-primary)]">
                      {formatIntegerFa(row.finalVal)} تومان
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded bg-[var(--bg-subtle)] overflow-hidden">
                    <div
                      className="h-full rounded transition-all"
                      style={{
                        width: `${Math.max(4, (row.finalVal / maxFinalVal) * 100)}%`,
                        backgroundColor: row.color,
                      }}
                    />
                  </div>
                </div>
              ))}
          </div>
        </div>
      </div>

      {/* Data-Driven Insights */}
      {insights.length > 0 && (
        <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60 p-4 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
            <Lightbulb className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
            برداشت‌های مبتنی بر داده (بدون پیش‌بینی آینده)
          </div>
          <ul className="list-disc pr-5 space-y-1 text-xs text-[var(--text-secondary)]">
            {insights.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Expandable Provenance, Quantities & Fees */}
      <div className="pt-2 border-t border-[var(--border-hairline)]">
        <button
          type="button"
          onClick={() => setShowProvenance((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <Info className="h-3.5 w-3.5" aria-hidden="true" />
          جزئیات قیمت ورود/خروج، حجم دارایی خریداری‌شده، کارمزدها و منبع داده
          {showProvenance ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>

        {showProvenance && (
          <div className="mt-3 overflow-x-auto border border-[var(--border-hairline)] rounded-md">
            <table className="w-full text-[11px] text-right">
              <thead className="bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)] text-[var(--text-secondary)]">
                <tr>
                  <th className="py-2 px-2.5 font-semibold">دارایی</th>
                  <th className="py-2 px-2.5 font-semibold">قیمت ورود (تومان)</th>
                  <th className="py-2 px-2.5 font-semibold">قیمت خروج (تومان)</th>
                  <th className="py-2 px-2.5 font-semibold">مقدار</th>
                  <th className="py-2 px-2.5 font-semibold">کارمزد خرید/فروش</th>
                  <th className="py-2 px-2.5 font-semibold">مسیر قیمت‌گذاری و منبع</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {available.map((a) => (
                  <tr key={a.key}>
                    <td className="py-2 px-2.5 font-semibold whitespace-nowrap">{a.title_fa}</td>
                    <td className="py-2 px-2.5 num-fa whitespace-nowrap">
                      {formatIntegerFa(a.entry_price_toman)}
                      <span className="block text-[10px] text-[var(--text-muted)] num-cell">{a.entry_date}</span>
                    </td>
                    <td className="py-2 px-2.5 num-fa whitespace-nowrap">
                      {formatIntegerFa(a.exit_price_toman)}
                      <span className="block text-[10px] text-[var(--text-muted)] num-cell">{a.exit_date}</span>
                    </td>
                    <td className="py-2 px-2.5 num-fa whitespace-nowrap">
                      {a.initial_quantity !== null ? toPersianDigits(a.initial_quantity.toLocaleString('en-US')) : '—'}{' '}
                      {a.unit_label_fa}
                    </td>
                    <td className="py-2 px-2.5 num-fa whitespace-nowrap">
                      {toPersianDigits(String(a.buy_fee_rate_pct))}٪ / {toPersianDigits(String(a.sell_fee_rate_pct))}٪
                      <span className="block text-[10px] text-[var(--text-muted)]">
                        خالص پس از فروش: {formatIntegerFa(a.final_net_value_toman)}
                      </span>
                    </td>
                    <td className="py-2 px-2.5 text-[var(--text-secondary)] max-w-xs">
                      <div>{a.pricing_route_fa}</div>
                      <div className="text-[10px] text-[var(--text-muted)] mt-0.5">
                        منبع: {a.source || '—'} · آخرین تاریخ: {a.latest_available_date || '—'}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
