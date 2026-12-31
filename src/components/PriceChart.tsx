import { useEffect, useRef } from 'react';
import {
  CandlestickSeries,
  ColorType,
  createChart,
  HistogramSeries,
  LineSeries,
  type Time,
} from 'lightweight-charts';
import type { AdjustedBar, ReturnBasis } from '../../shared/types.ts';

interface PriceChartProps {
  bars: AdjustedBar[];
  adjusted: boolean;
  basis: ReturnBasis;
  isDark: boolean;
  showSma?: boolean;
}

export function PriceChart({ bars, adjusted, basis, isDark, showSma = true }: PriceChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || bars.length === 0) return;

    const bg = isDark ? '#111822' : '#ffffff';
    const textColor = isDark ? '#94a3b8' : '#4b5563';
    const gridColor = isDark ? '#1e293b' : '#eef1f5';
    const borderColor = isDark ? '#233041' : '#dfe3ea';
    const gainColor = isDark ? '#3fb950' : '#15803d';
    const lossColor = isDark ? '#f85149' : '#b91c1c';
    const accentColor = isDark ? '#4c9be8' : '#0f4c81';

    const chart = createChart(el, {
      width: el.clientWidth,
      height: 360,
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
      rightPriceScale: {
        borderColor,
      },
      timeScale: {
        borderColor,
        timeVisible: false,
      },
      crosshair: {
        vertLine: { color: isDark ? '#475569' : '#94a3b8', width: 1, style: 2 },
        horzLine: { color: isDark ? '#475569' : '#94a3b8', width: 1, style: 2 },
      },
    });

    if (basis === 'nominal') {
      const candleSeries = chart.addSeries(CandlestickSeries, {
        upColor: gainColor,
        downColor: lossColor,
        borderVisible: false,
        wickUpColor: gainColor,
        wickDownColor: lossColor,
      });

      const candleData = bars.map((b) => ({
        time: b.date as Time,
        open: adjusted ? b.adj_open : b.open,
        high: adjusted ? b.adj_high : b.high,
        low: adjusted ? b.adj_low : b.low,
        close: adjusted ? b.adj_close : b.close,
      }));
      candleSeries.setData(candleData);

      const volumeSeries = chart.addSeries(HistogramSeries, {
        priceFormat: { type: 'volume' },
        priceScaleId: '',
      });
      volumeSeries.priceScale().applyOptions({
        scaleMargins: { top: 0.78, bottom: 0 },
      });
      volumeSeries.setData(
        bars.map((b) => ({
          time: b.date as Time,
          value: b.volume,
          color:
            (adjusted ? b.adj_close >= b.adj_open : b.close >= b.open)
              ? isDark
                ? 'rgba(63, 185, 80, 0.28)'
                : 'rgba(21, 128, 61, 0.22)'
              : isDark
                ? 'rgba(248, 81, 73, 0.28)'
                : 'rgba(185, 28, 28, 0.22)',
        })),
      );

      if (showSma) {
        const sma20Series = chart.addSeries(LineSeries, {
          color: accentColor,
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        const sma20Points = bars
          .filter((b) => b.sma20 !== null)
          .map((b) => ({
            time: b.date as Time,
            value: adjusted ? b.sma20! : b.sma20! / b.adj_factor,
          }));
        sma20Series.setData(sma20Points);

        const sma50Series = chart.addSeries(LineSeries, {
          color: isDark ? '#f59e0b' : '#b45309',
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        const sma50Points = bars
          .filter((b) => b.sma50 !== null)
          .map((b) => ({
            time: b.date as Time,
            value: adjusted ? b.sma50! : b.sma50! / b.adj_factor,
          }));
        sma50Series.setData(sma50Points);
      }
    } else {
      // Real or USD indexed basis (base 100 at start of visible range; strict CPI cutoff for real)
      const lineSeries = chart.addSeries(LineSeries, {
        color: basis === 'real' ? (isDark ? '#f59e0b' : '#b45309') : accentColor,
        lineWidth: 2,
        priceFormat: { type: 'price', precision: 1, minMove: 0.1 },
      });
      const points = bars
        .filter((b) => b.basis_close !== null && b.basis_close !== undefined)
        .map((b) => ({
          time: b.date as Time,
          value: b.basis_close!,
        }));
      lineSeries.setData(points);

      const baseLine = chart.addSeries(LineSeries, {
        color: isDark ? '#475569' : '#cbd5e1',
        lineWidth: 1,
        lineStyle: 2,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      if (points.length >= 2) {
        baseLine.setData([
          { time: points[0].time, value: 100 },
          { time: points[points.length - 1].time, value: 100 },
        ]);
      }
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
  }, [bars, adjusted, basis, isDark, showSma]);

  return (
    <div className="w-full">
      <div ref={containerRef} dir="ltr" className="w-full h-[360px]" />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
        <div className="flex flex-wrap items-center gap-3">
          {basis === 'nominal' ? (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-0.5 w-3 bg-[var(--accent)]" />
                میانگین ۲۰ روزه
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-0.5 w-3 bg-[#b45309] dark:bg-[#f59e0b]" />
                میانگین ۵۰ روزه
              </span>
              <span>حجم خام (سهم)</span>
            </>
          ) : (
            <span>
              شاخص پایه ۱۰۰ ({basis === 'real' ? 'تعدیل‌شده با تورم CPI منتشرشده' : 'بر مبنای دلار بازار آزاد'})
            </span>
          )}
        </div>
        <span>نمودار: TradingView Lightweight Charts (Apache 2.0)</span>
      </div>
    </div>
  );
}
