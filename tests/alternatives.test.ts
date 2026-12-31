import test from 'node:test';
import assert from 'node:assert/strict';
import type { EconomicObservation, EconomicSeriesMeta } from '../shared/types.ts';
import {
  evaluateAlternativeBenchmarks,
  generateComparisonInsightsFa,
} from '../server/alternativeBenchmarks.ts';
import { buildFixtureDataset } from '../server/fixtures.ts';
import { runBacktest } from '../server/backtest.ts';

test('Alternative benchmarks: fixture dataset calculates USD & Ayar Gold ETF and honestly marks missing assets unavailable', () => {
  const ds = buildFixtureDataset();
  const constructionDate = ds.marketDates[150];
  const evaluationDate = ds.marketDates[ds.marketDates.length - 1];
  const simDates = ds.marketDates.slice(150);

  const results = evaluateAlternativeBenchmarks({
    observations: ds.observations,
    seriesMeta: ds.seriesMeta,
    simDates,
    initialCapitalToman: 100_000_000,
    constructionDate,
    evaluationDate,
    dataMode: 'test',
  });

  const usd = results.find((r) => r.key === 'usd_open')!;
  const ayar = results.find((r) => r.key === 'gold_ayar')!;
  const g18 = results.find((r) => r.key === 'gold_18k_gram')!;
  const coin = results.find((r) => r.key === 'gold_coin_emami')!;
  const btc = results.find((r) => r.key === 'btc_toman')!;

  assert.equal(usd.status, 'available');
  assert.equal(ayar.status, 'available');
  assert.ok(usd.final_value_toman! > 0);
  assert.ok(ayar.final_value_toman! > 0);
  assert.equal(usd.curve.length, simDates.length);
  assert.equal(ayar.curve.length, simDates.length);

  // Verify no fabricated values for missing series
  assert.equal(g18.status, 'unavailable');
  assert.equal(g18.final_value_toman, null);
  assert.ok(g18.unavailable_reason_fa && g18.unavailable_reason_fa.length > 10);

  assert.equal(coin.status, 'unavailable');
  assert.equal(coin.final_value_toman, null);

  assert.equal(btc.status, 'unavailable');
  assert.equal(btc.final_value_toman, null);
});

test('Alternative benchmarks: Rial->Toman conversion, buy/sell fees, and BTC/USD * usd_open route are exact', () => {
  const simDates = ['2026-10-01', '2026-10-02', '2026-10-05'];
  const observations: EconomicObservation[] = [
    // USD/IRR rises from 1,000,000 Rial (100k Toman) to 1,200,000 Rial (120k Toman) -> +20%
    { series_id: 'usd_open', observed_date: '2026-10-01', published_at: '2026-10-01', fetched_at: '2026-10-05', value: 1_000_000, source: 'test' },
    { series_id: 'usd_open', observed_date: '2026-10-05', published_at: '2026-10-05', fetched_at: '2026-10-05', value: 1_200_000, source: 'test' },
    // BTC/USD flat at $50,000 -> Toman price rises purely with USD (+20% before fees!)
    { series_id: 'btc_usd', observed_date: '2026-10-01', published_at: '2026-10-01', fetched_at: '2026-10-05', value: 50_000, source: 'test' },
    { series_id: 'btc_usd', observed_date: '2026-10-05', published_at: '2026-10-05', fetched_at: '2026-10-05', value: 50_000, source: 'test' },
    // Gold 18K gram in Rial: 50,000,000 Rial (5M Toman) -> 55,000,000 Rial (5.5M Toman) -> +10%
    { series_id: 'gold_18k_gram', observed_date: '2026-10-01', published_at: '2026-10-01', fetched_at: '2026-10-05', value: 50_000_000, source: 'test' },
    { series_id: 'gold_18k_gram', observed_date: '2026-10-05', published_at: '2026-10-05', fetched_at: '2026-10-05', value: 55_000_000, source: 'test' },
  ];

  const meta: EconomicSeriesMeta[] = [
    { id: 'usd_open', title_fa: 'USD', group: 'currency', unit: 'ریال', frequency: 'daily', source: 'test', description_fa: '', latest_observed_date: '2026-10-05', latest_published_at: '2026-10-05', latest_value: 1_200_000, freshness: 'end_of_day', revision_count: 0 },
    { id: 'btc_usd', title_fa: 'BTC', group: 'market', unit: 'USD', frequency: 'daily', source: 'test', description_fa: '', latest_observed_date: '2026-10-05', latest_published_at: '2026-10-05', latest_value: 50_000, freshness: 'end_of_day', revision_count: 0 },
    { id: 'gold_18k_gram', title_fa: 'Gold 18k', group: 'gold', unit: 'ریال', frequency: 'daily', source: 'test', description_fa: '', latest_observed_date: '2026-10-05', latest_published_at: '2026-10-05', latest_value: 55_000_000, freshness: 'end_of_day', revision_count: 0 },
  ];

  const capital = 100_000_000;
  const res = evaluateAlternativeBenchmarks({
    observations,
    seriesMeta: meta,
    simDates,
    initialCapitalToman: capital,
    constructionDate: '2026-10-01',
    evaluationDate: '2026-10-05',
    dataMode: 'real',
  });

  const usd = res.find((r) => r.key === 'usd_open')!;
  const btc = res.find((r) => r.key === 'btc_toman')!;
  const g18 = res.find((r) => r.key === 'gold_18k_gram')!;

  assert.equal(usd.entry_price_toman, 100_000);
  assert.equal(usd.exit_price_toman, 120_000);
  // Gross final = (100M / 1.005) * 1.2 = 119,402,985
  assert.equal(usd.final_value_toman, Math.round((capital / 1.005) * 1.2));
  assert.ok(usd.final_net_value_toman! < usd.final_value_toman!);

  assert.equal(btc.status, 'available');
  assert.equal(btc.entry_price_toman, 5_000_000_000); // 50,000 * 1,000,000 / 10
  assert.equal(btc.exit_price_toman, 6_000_000_000);
  // Gross final = (100M / 1.0085) * 1.2 = 118,988,597
  assert.equal(btc.final_value_toman, Math.round((capital / 1.0085) * 1.2));

  assert.equal(g18.status, 'available');
  assert.equal(g18.entry_price_toman, 5_000_000);
  assert.equal(g18.exit_price_toman, 5_500_000);
  // Non-trading day 2026-10-02 carries forward 2026-10-01 price cleanly
  assert.equal(g18.curve[1].value_toman, g18.curve[0].value_toman);

  // Insights generated strictly from actual values
  const insights = generateComparisonInsightsFa({
    portfolioReturnPct: 15,
    portfolioMaxDdPct: -4,
    alternatives: res,
  });
  assert.ok(insights.length >= 3);
  assert.ok(insights[0].includes('دلار آزاد آمریکا'));
});

test('Alternative benchmarks: point-in-time prevents future-published revisions from leaking', () => {
  const obs: EconomicObservation[] = [
    { series_id: 'usd_open', observed_date: '2026-10-01', published_at: '2026-10-01', fetched_at: '2026-10-01', value: 1_000_000, source: 'test' },
    { series_id: 'usd_open', observed_date: '2026-10-05', published_at: '2026-10-05', fetched_at: '2026-10-05', value: 1_100_000, source: 'test' },
    // Published AFTER evaluationDate — MUST be ignored!
    { series_id: 'usd_open', observed_date: '2026-10-05', published_at: '2026-10-20', fetched_at: '2026-10-20', value: 9_999_999, source: 'test' },
  ];

  const res = evaluateAlternativeBenchmarks({
    observations: obs,
    seriesMeta: [],
    simDates: ['2026-10-01', '2026-10-05'],
    initialCapitalToman: 50_000_000,
    constructionDate: '2026-10-01',
    evaluationDate: '2026-10-05',
    dataMode: 'test',
  });

  const usd = res.find((r) => r.key === 'usd_open')!;
  assert.equal(usd.exit_price_toman, 110_000);
});

test('Backtest run integrates alternative_benchmarks and comparison_insights_fa end-to-end', () => {
  const ds = buildFixtureDataset();
  const res = runBacktest(
    {
      getInstruments: () => ds.instruments,
      getBars: (c) => ds.barsByIns.get(c) || [],
      getMarketDates: () => ds.marketDates,
      getDataMode: () => 'test',
      getObservations: () => ds.observations,
      getSeriesMeta: () => ds.seriesMeta,
    },
    {
      initialCapitalToman: 100_000_000,
      constructionDate: ds.marketDates[150],
      evaluationDate: ds.marketDates[ds.marketDates.length - 1],
    },
  );

  assert.ok(Array.isArray(res.alternative_benchmarks));
  assert.equal(res.alternative_benchmarks!.length, 5);
  assert.ok(Array.isArray(res.comparison_insights_fa) && res.comparison_insights_fa!.length >= 2);
});
