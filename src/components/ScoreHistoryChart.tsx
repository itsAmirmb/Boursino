import { useEffect, useRef } from 'react';
import { ColorType, createChart, LineSeries, type Time } from 'lightweight-charts';
import type { StockScoreHistoryPoint } from '../../shared/types.ts';

interface ScoreHistoryChartProps {
  points: StockScoreHistoryPoint[];
  isDark: boolean;
}

export function ScoreHistoryChart({ points, isDark }: ScoreHistoryChartProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || points.length === 0) return;

    const chart = createChart(el, {
      width: el.clientWidth,
      height: 190,
      layout: {
        background: { type: ColorType.Solid, color: isDark ? '#111822' : '#ffffff' },
        textColor: isDark ? '#94a3b8' : '#4b5563',
        fontFamily: 'IBM Plex Mono, Vazirmatn, monospace',
        fontSize: 11,
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: isDark ? '#1e293b' : '#eef1f5' },
        horzLines: { color: isDark ? '#1e293b' : '#eef1f5' },
      },
      rightPriceScale: {
        borderColor: isDark ? '#233041' : '#dfe3ea',
      },
      timeScale: {
        borderColor: isDark ? '#233041' : '#dfe3ea',
      },
    });

    const series = chart.addSeries(LineSeries, {
      color: isDark ? '#4c9be8' : '#0f4c81',
      lineWidth: 2,
    });
    series.setData(points.map((p) => ({ time: p.session_date as Time, value: p.score })));

    const ref50 = chart.addSeries(LineSeries, {
      color: isDark ? '#475569' : '#cbd5e1',
      lineWidth: 1,
      lineStyle: 2,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    if (points.length >= 2) {
      ref50.setData([
        { time: points[0].session_date as Time, value: 50 },
        { time: points[points.length - 1].session_date as Time, value: 50 },
      ]);
    }

    chart.timeScale().fitContent();
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) chart.applyOptions({ width: entry.contentRect.width });
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.remove();
    };
  }, [points, isDark]);

  return <div ref={ref} dir="ltr" className="w-full h-[190px]" />;
}
