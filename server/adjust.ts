import type { AdjustedBar, DailyBar } from '../shared/types.ts';
import { SCORING_CONFIG } from './config.ts';

/**
 * Adjusts historical prices backwards from reference-price gaps.
 * Formula from spec section 5:
 *   yesterday = close / (1 + change_pct / 100)
 *   If |yesterday / prev_close - 1| > 0.001, multiply all earlier prices by ratio.
 * Volumes remain raw.
 */
export function adjustBars(
  rawBars: DailyBar[],
  gapThreshold: number = SCORING_CONFIG.adjustment_gap_threshold,
): AdjustedBar[] {
  if (rawBars.length === 0) return [];

  const sorted = [...rawBars].sort((a, b) => a.date.localeCompare(b.date));
  const n = sorted.length;
  const factors = new Array<number>(n).fill(1);
  const gapEvents = new Array<boolean>(n).fill(false);

  let cumulativeFactor = 1;
  for (let i = n - 1; i >= 1; i--) {
    const curr = sorted[i];
    const prev = sorted[i - 1];
    if (curr.trades > 0 && prev.close > 0 && curr.close > 0) {
      const denom = 1 + curr.change_pct / 100;
      if (denom > 0.05) {
        const impliedYesterday = curr.close / denom;
        const ratio = impliedYesterday / prev.close;
        if (Math.abs(ratio - 1) > gapThreshold && ratio > 0.05 && ratio < 20) {
          cumulativeFactor *= ratio;
          gapEvents[i] = true;
        }
      }
    }
    factors[i - 1] = cumulativeFactor;
  }

  const adjusted: AdjustedBar[] = sorted.map((bar, i) => {
    const f = factors[i];
    return {
      ...bar,
      adj_factor: f,
      adj_open: Math.round(bar.open * f),
      adj_high: Math.round(bar.high * f),
      adj_low: Math.round(bar.low * f),
      adj_close: Math.round(bar.close * f),
      adj_last: Math.round(bar.last * f),
      sma20: null,
      sma50: null,
      rsi14: null,
      has_gap_event: gapEvents[i],
    };
  });

  // Compute SMA20, SMA50, and RSI14 on traded bars only (trades > 0)
  const tradedCloses: number[] = [];
  let avgGain = 0;
  let avgLoss = 0;
  let rsiInitialized = false;

  for (let i = 0; i < adjusted.length; i++) {
    const bar = adjusted[i];
    if (bar.trades > 0) {
      const c = bar.adj_close;
      tradedCloses.push(c);
      const len = tradedCloses.length;

      if (len >= 20) {
        let sum20 = 0;
        for (let k = len - 20; k < len; k++) sum20 += tradedCloses[k];
        bar.sma20 = sum20 / 20;
      }
      if (len >= 50) {
        let sum50 = 0;
        for (let k = len - 50; k < len; k++) sum50 += tradedCloses[k];
        bar.sma50 = sum50 / 50;
      }

      if (len >= 2) {
        const diff = c - tradedCloses[len - 2];
        const gain = diff > 0 ? diff : 0;
        const loss = diff < 0 ? -diff : 0;

        if (len <= 15) {
          avgGain += gain;
          avgLoss += loss;
          if (len === 15) {
            avgGain /= 14;
            avgLoss /= 14;
            rsiInitialized = true;
            const rs = avgLoss === 0 ? Infinity : avgGain / avgLoss;
            bar.rsi14 = avgLoss === 0 ? 100 : 100 - 100 / (1 + rs);
          }
        } else if (rsiInitialized) {
          avgGain = (avgGain * 13 + gain) / 14;
          avgLoss = (avgLoss * 13 + loss) / 14;
          const rs = avgLoss === 0 ? Infinity : avgGain / avgLoss;
          bar.rsi14 = avgLoss === 0 ? 100 : 100 - 100 / (1 + rs);
        }
      }
    } else if (i > 0) {
      bar.sma20 = adjusted[i - 1].sma20;
      bar.sma50 = adjusted[i - 1].sma50;
      bar.rsi14 = adjusted[i - 1].rsi14;
    }
  }

  return adjusted;
}
