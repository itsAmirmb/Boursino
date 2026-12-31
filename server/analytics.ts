import type { EconomicObservation } from '../shared/types.ts';
import { SCORING_CONFIG } from './config.ts';

/**
 * Computes exact real return: (1 + r) / (1 + inflation) - 1
 * Spec vector: r = 0.50, pi = 0.40 => 0.07142857... (7.14%)
 */
export function computeRealReturn(nominalReturn: number, inflationRate: number): number {
  return (1 + nominalReturn) / (1 + inflationRate) - 1;
}

/**
 * Computes exact dollar-basis return: (1 + r) / (1 + fxChange) - 1
 * Spec vector: r = 0.50, fx = 0.20 => 0.25 (25.00%)
 */
export function computeUsdReturn(nominalReturn: number, fxChangeRate: number): number {
  return (1 + nominalReturn) / (1 + fxChangeRate) - 1;
}

/**
 * Computes FX gap: open / official - 1
 */
export function computeFxGap(openRate: number, officialRate: number): number | null {
  if (!officialRate || officialRate <= 0) return null;
  return openRate / officialRate - 1;
}

export function calendarDaysBetween(isoA: string, isoB: string): number {
  const msA = Date.parse(isoA + 'T00:00:00Z');
  const msB = Date.parse(isoB + 'T00:00:00Z');
  return Math.abs(Math.round((msB - msA) / 86_400_000));
}

/**
 * Returns daily percentage returns excluding any step spanning more than maxGapDays calendar days (ECO-FR-06).
 */
export function computeCleanDailyReturns(
  points: { date: string; value: number }[],
  maxGapDays: number = SCORING_CONFIG.closure_gap_calendar_days,
): { date: string; ret: number }[] {
  const out: { date: string; ret: number }[] = [];
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    if (prev.value <= 0 || curr.value <= 0) continue;
    if (calendarDaysBetween(prev.date, curr.date) > maxGapDays) continue;
    out.push({ date: curr.date, ret: curr.value / prev.value - 1 });
  }
  return out;
}

export function sampleStdDev(values: number[]): number | null {
  if (values.length < 2) return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

/**
 * Assigns average ranks (1-indexed) with ties averaged.
 */
export function averageRanks(values: number[]): number[] {
  const indexed = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const ranks = new Array<number>(values.length);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && indexed[j + 1].v === indexed[i].v) {
      j++;
    }
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) {
      ranks[indexed[k].i] = avgRank;
    }
    i = j + 1;
  }
  return ranks;
}

/**
 * Spearman rank correlation between paired series (ECO-FR-08).
 * Requires at least minPairedSessions (default 40), otherwise returns insufficient data.
 */
export function spearmanCorrelation(
  xs: number[],
  ys: number[],
  minPaired: number = SCORING_CONFIG.correlation.min_paired_sessions,
): { n: number; value: number | null; status: 'ok' | 'insufficient_data' } {
  const n = Math.min(xs.length, ys.length);
  if (n < minPaired) {
    return { n, value: null, status: 'insufficient_data' };
  }
  const rx = averageRanks(xs.slice(0, n));
  const ry = averageRanks(ys.slice(0, n));
  const meanX = rx.reduce((a, b) => a + b, 0) / n;
  const meanY = ry.reduce((a, b) => a + b, 0) / n;

  let cov = 0;
  let varX = 0;
  let varY = 0;
  for (let i = 0; i < n; i++) {
    const dx = rx[i] - meanX;
    const dy = ry[i] - meanY;
    cov += dx * dy;
    varX += dx * dx;
    varY += dy * dy;
  }
  if (varX === 0 || varY === 0) {
    return { n, value: null, status: 'insufficient_data' };
  }
  return { n, value: cov / Math.sqrt(varX * varY), status: 'ok' };
}

/**
 * Point-in-time series selector (ECO-NF-02):
 * Returns the latest observation for a given date whose `published_at <= asOfDate`,
 * ensuring a later revision or publication never alters historical results.
 */
export function getLatestPublishedAsOf(
  observations: EconomicObservation[],
  seriesId: string,
  asOfDate: string,
): EconomicObservation | null {
  const eligible = observations
    .filter((o) => o.series_id === seriesId && o.published_at <= asOfDate && o.observed_date <= asOfDate)
    .sort((a, b) => {
      if (a.observed_date !== b.observed_date) return b.observed_date.localeCompare(a.observed_date);
      return b.published_at.localeCompare(a.published_at);
    });
  return eligible[0] ?? null;
}

/**
 * Returns deduplicated latest revision per observed_date as of a cutoff date.
 */
export function buildAsOfSeries(
  observations: EconomicObservation[],
  seriesId: string,
  asOfDate: string,
): { date: string; value: number; published_at: string; source: string }[] {
  const byDate = new Map<string, EconomicObservation>();
  for (const obs of observations) {
    if (obs.series_id !== seriesId) continue;
    if (obs.published_at > asOfDate) continue;
    const existing = byDate.get(obs.observed_date);
    if (!existing || obs.published_at >= existing.published_at) {
      byDate.set(obs.observed_date, obs);
    }
  }
  return [...byDate.values()]
    .sort((a, b) => a.observed_date.localeCompare(b.observed_date))
    .map((o) => ({
      date: o.observed_date,
      value: o.value,
      published_at: o.published_at,
      source: o.source,
    }));
}

/**
 * Validates and parses a CSV import of economic observations (ECO-FR-11).
 * Expected header: observed_date,published_at,value,source[,revision_note]
 * Rejects the entire file with the 1-indexed line number on any invalid row.
 */
export function parseEconomicCsv(
  seriesId: string,
  csvText: string,
  fetchedAt: string,
): { ok: true; observations: EconomicObservation[] } | { ok: false; line: number; message_fa: string } {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim());

  const nonEmpty = lines
    .map((text, idx) => ({ text, lineNo: idx + 1 }))
    .filter((entry) => entry.text.length > 0);

  if (nonEmpty.length < 2) {
    return {
      ok: false,
      line: 1,
      message_fa: 'فایل CSV باید شامل سطر سرستون و حداقل یک سطر داده باشد.',
    };
  }

  const headerCols = nonEmpty[0].text.split(',').map((c) => c.trim().toLowerCase());
  const required = ['observed_date', 'published_at', 'value', 'source'];
  for (const col of required) {
    if (!headerCols.includes(col)) {
      return {
        ok: false,
        line: nonEmpty[0].lineNo,
        message_fa: `ستون الزامی «${col}» در سرستون یافت نشد.`,
      };
    }
  }

  const idxDate = headerCols.indexOf('observed_date');
  const idxPub = headerCols.indexOf('published_at');
  const idxVal = headerCols.indexOf('value');
  const idxSrc = headerCols.indexOf('source');
  const idxNote = headerCols.indexOf('revision_note');

  const observations: EconomicObservation[] = [];
  const isoRe = /^\d{4}-\d{2}-\d{2}$/;

  for (let i = 1; i < nonEmpty.length; i++) {
    const { text, lineNo } = nonEmpty[i];
    const cols = text.split(',').map((c) => c.trim());
    const observed_date = cols[idxDate] || '';
    const published_at = cols[idxPub] || '';
    const rawVal = cols[idxVal] || '';
    const source = cols[idxSrc] || '';
    const revision_note = idxNote >= 0 ? cols[idxNote] || undefined : undefined;

    if (!isoRe.test(observed_date)) {
      return { ok: false, line: lineNo, message_fa: `خط ${lineNo}: فرمت observed_date نامعتبر است (YYYY-MM-DD لازم است).` };
    }
    if (!isoRe.test(published_at)) {
      return { ok: false, line: lineNo, message_fa: `خط ${lineNo}: فرمت published_at نامعتبر است (YYYY-MM-DD لازم است).` };
    }
    if (published_at < observed_date) {
      return { ok: false, line: lineNo, message_fa: `خط ${lineNo}: تاریخ انتشار نمی‌تواند قبل از تاریخ مشاهده باشد.` };
    }
    const numVal = Number(rawVal);
    if (!rawVal || !Number.isFinite(numVal) || numVal <= 0) {
      return { ok: false, line: lineNo, message_fa: `خط ${lineNo}: مقدار عددی «${rawVal}» نامعتبر است.` };
    }
    if (!source || source.length < 2) {
      return { ok: false, line: lineNo, message_fa: `خط ${lineNo}: نام منبع الزامی است.` };
    }

    observations.push({
      series_id: seriesId,
      observed_date,
      published_at,
      fetched_at: fetchedAt,
      value: numVal,
      source,
      revision_note,
    });
  }

  return { ok: true, observations };
}
