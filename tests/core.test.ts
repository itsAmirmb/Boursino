import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePersianText } from '../shared/normalize.ts';
import { adjustBars } from '../server/adjust.ts';
import {
  computeCleanDailyReturns,
  computeFxGap,
  computeRealReturn,
  computeUsdReturn,
  getLatestPublishedAsOf,
  parseEconomicCsv,
  spearmanCorrelation,
} from '../server/analytics.ts';
import { filterAndQuarantineBars } from '../server/quality.ts';
import { combineFactorScore, computePercentiles, scoreUniverse } from '../server/scoring.ts';
import { buildFixtureDataset } from '../server/fixtures.ts';
import type { DailyBar, EconomicObservation } from '../shared/types.ts';

test('Spec section 7: score test vector (80,60,50,40,70) equals 63.00 and reconciles', () => {
  const res = combineFactorScore({
    trend: 80,
    momentum: 60,
    industry: 50,
    money: 40,
    valuation: 70,
  });
  assert.equal(res.score, 63);
  assert.equal(res.availableWeight, 100);
  assert.equal(res.contributions.trend, 7.5);
  assert.equal(res.contributions.momentum, 3);
  assert.equal(res.contributions.industry, 0);
  assert.equal(res.contributions.money, -1.5);
  assert.equal(res.contributions.valuation, 4);

  const sumContrib = Object.values(res.contributions).reduce<number>((a, b) => a + (b ?? 0), 0);
  assert.ok(Math.abs(sumContrib - (res.score! - 50)) < 1e-9);
});

test('Spec section 7: score test vector with valuation missing equals 61.25', () => {
  const res = combineFactorScore({
    trend: 80,
    momentum: 60,
    industry: 50,
    money: 40,
    valuation: null,
  });
  assert.equal(res.score, 61.25);
  assert.equal(res.availableWeight, 80);
  assert.equal(res.contributions.valuation, null);

  const sumContrib = Object.values(res.contributions).reduce<number>((a, b) => a + (b ?? 0), 0);
  assert.ok(Math.abs(sumContrib - (res.score! - 50)) < 1e-9);
});

test('Spec section 7: returns null score when available weight < 70', () => {
  const res = combineFactorScore({
    trend: 80,
    momentum: 60,
    industry: null,
    money: null,
    valuation: null,
  });
  assert.equal(res.score, null);
  assert.equal(res.availableWeight, 55);
});

test('Percentile normalization averages ties correctly', () => {
  const pcts = computePercentiles([10, 20, 20, 30], true);
  // Sorted ranks: 1, 2.5, 2.5, 4 -> (rank-1)/3 * 100 = 0, 50, 50, 100
  assert.deepEqual(pcts, [0, 50, 50, 100]);

  const inv = computePercentiles([10, 20, 20, 30], false);
  assert.deepEqual(inv, [100, 50, 50, 0]);
});

test('Spec ECO-FR-03: real return and USD return test vectors', () => {
  const real = computeRealReturn(0.5, 0.4);
  assert.ok(Math.abs(real * 100 - 7.142857) < 0.01);

  const usd = computeUsdReturn(0.5, 0.2);
  assert.ok(Math.abs(usd * 100 - 25.0) < 1e-9);

  const gap = computeFxGap(2_999_000, 2_076_584);
  assert.ok(gap !== null && Math.abs(gap * 100 - 44.42) < 0.1);
});

test('Spec ECO-FR-06: excludes returns spanning > 10 calendar days', () => {
  const pts = [
    { date: '2026-02-25', value: 100 },
    { date: '2026-02-26', value: 102 },
    { date: '2026-05-19', value: 130 }, // 82 calendar day closure gap!
    { date: '2026-05-20', value: 132.6 },
  ];
  const clean = computeCleanDailyReturns(pts, 10);
  assert.equal(clean.length, 2);
  assert.deepEqual(
    clean.map((c) => c.date),
    ['2026-02-26', '2026-05-20'],
  );
});

test('Spec ECO-FR-08: Spearman correlation requires at least 40 paired sessions', () => {
  const shortRes = spearmanCorrelation([1, 2, 3], [1, 2, 3], 40);
  assert.equal(shortRes.status, 'insufficient_data');
  assert.equal(shortRes.value, null);

  const xs = Array.from({ length: 45 }, (_, i) => i + 1);
  const ys = Array.from({ length: 45 }, (_, i) => (i + 1) * 2);
  const fullRes = spearmanCorrelation(xs, ys, 40);
  assert.equal(fullRes.status, 'ok');
  assert.ok(fullRes.value !== null && Math.abs(fullRes.value - 1) < 1e-9);
});

test('Spec ECO-NF-02: later CPI revision never alters earlier point-in-time query', () => {
  const obs: EconomicObservation[] = [
    { series_id: 'cpi_index', observed_date: '2026-10-22', published_at: '2026-11-20', fetched_at: '', value: 344.8, source: 'sci' },
    { series_id: 'cpi_index', observed_date: '2026-10-22', published_at: '2026-12-05', fetched_at: '', value: 346.1, source: 'sci' },
  ];
  const earlier = getLatestPublishedAsOf(obs, 'cpi_index', '2026-11-25');
  assert.equal(earlier?.value, 344.8);
  const later = getLatestPublishedAsOf(obs, 'cpi_index', '2026-12-10');
  assert.equal(later?.value, 346.1);
});

test('Spec section 5: backwards price adjustment preserves raw volume', () => {
  const bars: DailyBar[] = [
    { ins_code: '1', date: '2026-10-01', jdate: '', open: 1000, high: 1010, low: 990, close: 1000, last: 1000, volume: 5000, value: 5_000_000, trades: 100, change_pct: 0 },
    // 2-for-1 split: raw close drops to 500, change_pct = 0% => ratio = 0.5
    { ins_code: '1', date: '2026-10-02', jdate: '', open: 500, high: 505, low: 495, close: 500, last: 500, volume: 8000, value: 4_000_000, trades: 120, change_pct: 0 },
  ];
  const adj = adjustBars(bars, 0.001);
  assert.equal(adj[0].adj_close, 500);
  assert.equal(adj[0].volume, 5000); // volume stays raw
  assert.equal(adj[1].adj_close, 500);
  assert.equal(adj[1].has_gap_event, true);
});

test('Spec section 5: OHLC validation quarantines invalid and duplicate bars', () => {
  const badBars: DailyBar[] = [
    { ins_code: '1', date: '2026-10-01', jdate: '', open: 100, high: 95, low: 90, close: 92, last: 92, volume: 100, value: 1000, trades: 5, change_pct: 0 },
    { ins_code: '1', date: '2026-10-02', jdate: '', open: 100, high: 110, low: 90, close: 105, last: 105, volume: 100, value: 1000, trades: 5, change_pct: 1 },
    { ins_code: '1', date: '2026-10-02', jdate: '', open: 100, high: 110, low: 90, close: 105, last: 105, volume: 100, value: 1000, trades: 5, change_pct: 1 },
  ];
  const { accepted, quarantined } = filterAndQuarantineBars(badBars, 'r1', '2026-12-31');
  assert.equal(accepted.length, 1);
  assert.equal(quarantined.length, 2);
});

test('Spec section 3: Persian/Arabic Yeh, Kaf, and digit normalization finds فولاد', () => {
  assert.equal(normalizePersianText('فولاد'), normalizePersianText('فولاد'));
  assert.equal(normalizePersianText('كيسه يار'), normalizePersianText('کیسه یار'));
  assert.equal(normalizePersianText('۱۲۳٤٥'), '12345');
});

test('Spec ECO-FR-11: CSV import rejects invalid row with exact line number', () => {
  const badCsv = [
    'observed_date,published_at,value,source',
    '2026-11-21,2026-12-20,361.3,SCI',
    '2026-12-21,2027-01-19,NOT_A_NUMBER,SCI',
  ].join('\n');
  const res = parseEconomicCsv('cpi_index', badCsv, '2026-12-30T00:00:00Z');
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.line, 3);
  }
});

test('Full universe scoring is deterministic and excludes gold reference instruments', () => {
  const ds = buildFixtureDataset();
  const runA = scoreUniverse(ds.instruments, ds.barsByIns, ds.snapshotsByIns, ds.sessionDate, ds.marketDates);
  const runB = scoreUniverse(ds.instruments, ds.barsByIns, ds.snapshotsByIns, ds.sessionDate, ds.marketDates);
  assert.deepEqual(runA, runB);
  assert.ok(!runA.some((r) => r.symbol === 'عیار' || r.symbol === 'کهربا'));
  const ineligible = runA.find((r) => r.symbol === 'آبادا');
  assert.equal(ineligible?.score, null);
  assert.ok(ineligible?.not_scored_reason?.includes('۱۲۰'));
});
