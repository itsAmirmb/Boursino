import { useEffect, useRef, useState } from 'react';
import { AreaSeries, ColorType, createChart, type Time } from 'lightweight-charts';
import { api, type AssetChartItem, type AssetChartsPayload } from '../api/client.ts';
import { formatIntegerFa, formatJalaliShort, formatPctFa, toPersianDigits } from '../lib/format.ts';
import { ChangeDisplay } from './States.tsx';
import { RefreshCw } from 'lucide-react';

interface AssetPriceChartsSectionProps {
  isDark: boolean;
  onSynced?: () => void;
}

const CHART_RANGES: { value: AssetChartsPayload['range']; label: string }[] = [
  { value: '1w', label: '۱ هفته' },
  { value: '1m', label: '۱ ماه' },
  { value: '3m', label: '۳ ماه' },
  { value: '6m', label: '۶ ماه' },
  { value: '1y', label: '۱ سال' },
  { value: 'all', label: 'ALL' },
];

const SERIES_ACCENTS: Record<string, { light: string; dark: string; bgLight: string; bgDark: string }> = {
  usd_open: { light: '#15803d', dark: '#3fb950', bgLight: 'rgba(21,128,61,0.16)', bgDark: 'rgba(63,185,80,0.18)' },
  gold_18k_gram: { light: '#b45309', dark: '#f59e0b', bgLight: 'rgba(180,83,9,0.16)', bgDark: 'rgba(245,158,11,0.18)' },
  gold_coin_emami: { light: '#c2410c', dark: '#fb923c', bgLight: 'rgba(194,65,12,0.14)', bgDark: 'rgba(251,146,60,0.16)' },
  gold_ayar: { light: '#0f4c81', dark: '#4c9be8', bgLight: 'rgba(15,76,129,0.14)', bgDark: 'rgba(76,155,232,0.18)' },
  btc_toman: { light: '#6d28d9', dark: '#a78bfa', bgLight: 'rgba(109,40,217,0.14)', bgDark: 'rgba(167,139,250,0.18)' },
};

function MiniAreaChart({
  points,
  color,
  topColor,
  isDark,
  unit,
}: {
  points: { date: string; value: number }[];
  color: string;
  topColor: string;
  isDark: boolean;
  unit: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || points.length === 0) return;

    const bg = isDark ? '#111822' : '#ffffff';
    const textColor = isDark ? '#94a3b8' : '#4b5563';
    const gridColor = isDark ? '#1e293b' : '#eef1f5';
    const borderColor = isDark ? '#233041' : '#dfe3ea';

    const chart = createChart(el, {
      width: el.clientWidth,
      height: 220,
      layout: {
        background: { type: ColorType.Solid, color: bg },
        textColor,
        fontFamily: 'IBM Plex Mono, Vazirmatn, monospace',
        fontSize: 10,
        attributionLogo: false,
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

    const series = chart.addSeries(AreaSeries, {
      lineColor: color,
      topColor,
      bottomColor: 'rgba(0,0,0,0)',
      lineWidth: 2,
      priceFormat: {
        type: 'custom',
        formatter: (p: number) => {
          if (unit === 'USD') return `$${Math.round(p).toLocaleString('en-US')}`;
          if (Math.abs(p) >= 1_000_000_000) return `${(p / 1_000_000_000).toFixed(2)}B`;
          if (Math.abs(p) >= 1_000_000) return `${(p / 1_000_000).toFixed(1)}M`;
          return Math.round(p).toLocaleString('en-US');
        },
      },
    });
    series.setData(points.map((pt) => ({ time: pt.date as Time, value: pt.value })));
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
  }, [points, color, topColor, isDark, unit]);

  return <div ref={ref} dir="ltr" className="w-full h-[220px]" />;
}

export function AssetPriceChartsSection({ isDark, onSynced }: AssetPriceChartsSectionProps) {
  const [range, setRange] = useState<AssetChartsPayload['range']>('6m');
  const [assets, setAssets] = useState<AssetChartItem[]>([]);
  const [btcUnit, setBtcUnit] = useState<'toman' | 'usd'>('toman');
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);

  const loadCharts = async (r: AssetChartsPayload['range']) => {
    setLoading(true);
    try {
      const res = await api.getAssetCharts(r);
      setAssets(res.data.assets);
    } catch {
      // keep previous
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCharts(range);
  }, [range]);

  const handleSync = async () => {
    setSyncing(true);
    setSyncMsg(null);
    try {
      const res = await api.syncEconomyAssets();
      setSyncMsg(res.data.message_fa);
      await loadCharts(range);
      onSynced?.();
    } catch (e) {
      setSyncMsg(e instanceof Error ? e.message : 'خطا در به‌روزرسانی زنده دارایی‌ها');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            نمودار قیمت دلار، طلا، سکه و بیت‌کوین
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            دریافت زنده تاریخچه بازار ایران از TGJU (دلار آزاد، طلای ۱۸ عیار، سکه امامی) و بیت‌کوین از Coinbase/CoinGecko
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md bg-[var(--bg-subtle)] p-0.5 gap-0.5">
            {CHART_RANGES.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setRange(opt.value)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  range === opt.value
                    ? 'bg-[var(--bg-surface)] text-[var(--accent)] shadow-sm font-semibold'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={syncing}
            onClick={handleSync}
            className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
            {syncing ? 'در حال دریافت...' : 'به‌روزرسانی زنده'}
          </button>
        </div>
      </div>

      {syncMsg && (
        <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]">
          {syncMsg}
        </div>
      )}

      {loading && assets.length === 0 ? (
        <div className="py-10 text-center text-xs text-[var(--text-muted)]">در حال بارگذاری نمودارها...</div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {assets.map((asset) => {
            const palette = SERIES_ACCENTS[asset.id] || SERIES_ACCENTS.usd_open;
            const color = isDark ? palette.dark : palette.light;
            const topColor = isDark ? palette.bgDark : palette.bgLight;
            const isBtc = asset.id === 'btc_toman';
            const displayPts =
              isBtc && btcUnit === 'usd' && asset.usd_points ? asset.usd_points : asset.points;

            const btcUsdChangePct = (() => {
              if (!isBtc || btcUnit !== 'usd' || !asset.usd_points || asset.usd_points.length < 2) {
                return asset.change_pct;
              }
              const f = asset.usd_points[0].value;
              const l = asset.usd_points[asset.usd_points.length - 1].value;
              return f > 0 ? Number((((l - f) / f) * 100).toFixed(2)) : null;
            })();

            const headlineValue =
              isBtc && btcUnit === 'usd'
                ? asset.latest_usd_value !== null && asset.latest_usd_value !== undefined
                  ? `$${toPersianDigits(Math.round(asset.latest_usd_value).toLocaleString('en-US'))}`
                  : '—'
                : asset.latest_value !== null
                  ? `${formatIntegerFa(asset.latest_value)} ${asset.unit_fa}`
                  : 'ناموجود';

            return (
              <div
                key={asset.id}
                className={`rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/40 p-4 space-y-2.5 ${
                  isBtc ? 'lg:col-span-2' : ''
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: color }}
                      />
                      <h3 className="text-sm font-bold text-[var(--text-primary)]">{asset.title_fa}</h3>
                      {asset.is_live && (
                        <span className="text-[10px] font-semibold text-[var(--gain)] bg-[var(--gain)]/10 px-1.5 py-0.5 rounded">
                          زنده
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      منبع: {asset.source}
                      {asset.latest_date && (
                        <>
                          {' · '}
                          آخرین تاریخ: {formatJalaliShort(asset.latest_date)} ({asset.latest_date})
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    {isBtc && (
                      <div className="inline-flex rounded bg-[var(--bg-subtle)] p-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setBtcUnit('toman')}
                          className={`px-2 py-0.5 rounded cursor-pointer ${
                            btcUnit === 'toman'
                              ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-sm'
                              : 'text-[var(--text-muted)]'
                          }`}
                        >
                          تومان
                        </button>
                        <button
                          type="button"
                          onClick={() => setBtcUnit('usd')}
                          className={`px-2 py-0.5 rounded cursor-pointer ${
                            btcUnit === 'usd'
                              ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold shadow-sm'
                              : 'text-[var(--text-muted)]'
                          }`}
                        >
                          دلار
                        </button>
                      </div>
                    )}
                    <div className="text-left">
                      <div className="text-sm font-bold text-[var(--text-primary)] num-fa">
                        {headlineValue}
                      </div>
                      <div className="text-xs">
                        {btcUsdChangePct !== null ? (
                          <ChangeDisplay value={btcUsdChangePct} decimals={2} />
                        ) : (
                          <span className="text-[var(--text-muted)]">—</span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {displayPts.length >= 2 ? (
                  <MiniAreaChart
                    points={displayPts}
                    color={color}
                    topColor={topColor}
                    isDark={isDark}
                    unit={isBtc && btcUnit === 'usd' ? 'USD' : 'تومان'}
                  />
                ) : (
                  <div className="h-[140px] flex items-center justify-center text-xs text-[var(--text-muted)] border border-dashed border-[var(--border-hairline)] rounded">
                    داده تاریخی کافی در دسترس نیست — روی «به‌روزرسانی زنده» کلیک کنید.
                  </div>
                )}

                {isBtc && asset.latest_usd_value && asset.latest_value && (
                  <div className="text-[11px] text-[var(--text-muted)] flex flex-wrap justify-between gap-1">
                    <span>
                      مسیر محاسبه تومان: BTC/USD × دلار آزاد روز (TGJU) ÷ ۱۰
                    </span>
                    <span className="num-fa">
                      معادل دلاری: ${toPersianDigits(Math.round(asset.latest_usd_value).toLocaleString('en-US'))} ·{' '}
                      تغییر کل بازه: {btcUsdChangePct !== null ? formatPctFa(btcUsdChangePct) : '—'}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
