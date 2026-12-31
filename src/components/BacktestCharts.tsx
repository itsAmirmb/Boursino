import { useEffect, useRef } from 'react';
import {
  AreaSeries,
  ColorType,
  createChart,
  LineSeries,
  type Time,
} from 'lightweight-charts';
import type { BacktestEquityPoint } from '../../shared/types.ts';

interface ChartProps {
  curve: BacktestEquityPoint[];
  isDark: boolean;
}

export function EquityCurveChart({ curve, isDark }: ChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || curve.length === 0) return;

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

    const formatPct = {
      type: 'custom' as const,
      formatter: (price: number) => `${price > 0 ? '+' : ''}${price.toFixed(1)}%`,
    };

    const portfolioSeries = chart.addSeries(LineSeries, {
      color: isDark ? '#4c9be8' : '#0f4c81',
      lineWidth: 2,
      title: 'سبد هوشمند',
      priceFormat: formatPct,
    });
    portfolioSeries.setData(
      curve.map((p) => ({ time: p.date as Time, value: p.portfolio_return_pct })),
    );

    const eqSeries = chart.addSeries(LineSeries, {
      color: isDark ? '#3fb950' : '#15803d',
      lineWidth: 1,
      lineStyle: 2,
      title: 'هم‌وزن منتخب',
      priceFormat: formatPct,
    });
    eqSeries.setData(
      curve.map((p) => ({ time: p.date as Time, value: p.equal_weight_return_pct })),
    );

    const marketSeries = chart.addSeries(LineSeries, {
      color: isDark ? '#f59e0b' : '#b45309',
      lineWidth: 1,
      title: 'شاخص بازار (تقریب)',
      priceFormat: formatPct,
    });
    marketSeries.setData(
      curve.map((p) => ({ time: p.date as Time, value: p.market_index_return_pct })),
    );

    const zeroSeries = chart.addSeries(LineSeries, {
      color: isDark ? '#475569' : '#cbd5e1',
      lineWidth: 1,
      lineStyle: 3,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    if (curve.length >= 2) {
      zeroSeries.setData([
        { time: curve[0].date as Time, value: 0 },
        { time: curve[curve.length - 1].date as Time, value: 0 },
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
  }, [curve, isDark]);

  return (
    <div className="w-full">
      <div ref={containerRef} dir="ltr" className="w-full h-[320px]" />
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-3.5 bg-[#0f4c81] dark:bg-[#4c9be8]" />
            سبد پیشنهادی بورسینو
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-3.5 border-t border-dashed border-[#15803d] dark:border-[#3fb950]" />
            هم‌وزن سهم‌های منتخب
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-3.5 bg-[#b45309] dark:bg-[#f59e0b]" />
            شاخص هم‌وزن بازار (تقریب)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-3.5 border-t border-dotted border-slate-400" />
            نقد (۰٪)
          </span>
        </div>
        <span>منحنی بازده تجمعی (٪)</span>
      </div>
    </div>
  );
}

export function DrawdownChart({ curve, isDark }: ChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || curve.length === 0) return;

    const bg = isDark ? '#111822' : '#ffffff';
    const textColor = isDark ? '#94a3b8' : '#4b5563';
    const gridColor = isDark ? '#1e293b' : '#eef1f5';
    const borderColor = isDark ? '#233041' : '#dfe3ea';

    const chart = createChart(el, {
      width: el.clientWidth,
      height: 180,
      layout: {
        background: { type: ColorType.Solid, color: bg },
        textColor,
        fontFamily: 'IBM Plex Mono, Vazirmatn, monospace',
        fontSize: 11,
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: gridColor },
        horzLines: { color: gridColor },
      },
      rightPriceScale: { borderColor },
      timeScale: { borderColor, timeVisible: false },
    });

    const ddSeries = chart.addSeries(AreaSeries, {
      lineColor: isDark ? '#f85149' : '#b91c1c',
      topColor: isDark ? 'rgba(248, 81, 73, 0.05)' : 'rgba(185, 28, 28, 0.04)',
      bottomColor: isDark ? 'rgba(248, 81, 73, 0.35)' : 'rgba(185, 28, 28, 0.25)',
      lineWidth: 2,
      priceFormat: {
        type: 'custom',
        formatter: (price: number) => `${price.toFixed(1)}%`,
      },
    });
    ddSeries.setData(
      curve.map((p) => ({ time: p.date as Time, value: p.drawdown_pct })),
    );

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
  }, [curve, isDark]);

  return (
    <div className="w-full">
      <div ref={containerRef} dir="ltr" className="w-full h-[180px]" />
      <div className="mt-1.5 text-xs text-[var(--text-muted)]">
        افت از قله (Drawdown ٪) — نشان‌دهنده حداکثر کاهش ارزش از بالاترین سطح تاریخی سبد در طول شبیه‌سازی
      </div>
    </div>
  );
}
