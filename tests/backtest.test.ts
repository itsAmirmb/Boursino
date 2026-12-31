import test from 'node:test';
import assert from 'node:assert/strict';
import type { DailyBar, DataMode, Instrument } from '../shared/types.ts';
import {
  buildHistoricalPortfolioAt,
  DEFAULT_BACKTEST_CONFIG,
  PointInTimeDataFilter,
  runBacktest,
  type HistoricalDataProvider,
} from '../server/backtest.ts';
import { buildFixtureDataset } from '../server/fixtures.ts';

function makeProvider(
  instruments: Instrument[],
  barsByIns: Map<string, DailyBar[]>,
  marketDates: string[],
  dataMode: DataMode = 'test',
): HistoricalDataProvider {
  return {
    getInstruments: () => instruments,
    getBars: (insCode: string) => barsByIns.get(insCode) || [],
    getMarketDates: () => marketDates,
    getDataMode: () => dataMode,
  };
}

function makeFixtureProvider(): { provider: HistoricalDataProvider; constructionDate: string; evaluationDate: string } {
  const ds = buildFixtureDataset();
  const constructionDate = ds.marketDates[150];
  const evaluationDate = ds.marketDates[ds.marketDates.length - 1];
  return {
    provider: makeProvider(ds.instruments, ds.barsByIns, ds.marketDates, 'test'),
    constructionDate,
    evaluationDate,
  };
}

test('1. Historical data isolation: snapshot strictly excludes bars after asOfDate', () => {
  const { provider, constructionDate } = makeFixtureProvider();
  const filter = new PointInTimeDataFilter(provider);
  const snap = filter.buildSnapshotAt(constructionDate);

  assert.ok(snap.marketDates.length > 0);
  assert.ok(snap.marketDates.every((d) => d <= constructionDate));
  for (const bars of snap.barsByIns.values()) {
    assert.ok(bars.every((b) => b.date <= constructionDate));
  }
});

test('2. Look-ahead bias prevention: mutating future bars never changes construction snapshot & P/E is null', () => {
  const ds1 = buildFixtureDataset();
  const ds2 = buildFixtureDataset();
  const constructionDate = ds1.marketDates[160];

  // Heavily corrupt future prices after constructionDate in ds2
  for (const bars of ds2.barsByIns.values()) {
    for (const b of bars) {
      if (b.date > constructionDate) {
        b.close = b.close * 10;
        b.last = b.last * 10;
        b.high = b.high * 10;
        b.low = b.low * 10;
        b.open = b.open * 10;
      }
    }
  }

  const p1 = makeProvider(ds1.instruments, ds1.barsByIns, ds1.marketDates);
  const p2 = makeProvider(ds2.instruments, ds2.barsByIns, ds2.marketDates);

  const f1 = new PointInTimeDataFilter(p1);
  const f2 = new PointInTimeDataFilter(p2);

  // Confirm P/E and EPS are stripped in point-in-time snapshots
  const pit1 = f1.buildSnapshotAt(constructionDate);
  for (const s of pit1.snapshotsByIns.values()) {
    assert.equal(s.pe, null);
    assert.equal(s.eps, null);
  }

  const b1 = buildHistoricalPortfolioAt(f1, 100_000_000, constructionDate, DEFAULT_BACKTEST_CONFIG).snapshot;
  const b2 = buildHistoricalPortfolioAt(f2, 100_000_000, constructionDate, DEFAULT_BACKTEST_CONFIG).snapshot;

  assert.deepEqual(
    b1.positions.map((p) => ({ s: p.symbol, q: p.share_quantity, c: p.estimated_cost_toman, sc: p.score })),
    b2.positions.map((p) => ({ s: p.symbol, q: p.share_quantity, c: p.estimated_cost_toman, sc: p.score })),
  );
  assert.equal(b1.remaining_cash_toman, b2.remaining_cash_toman);
});

test('3. Historical stock scoring: produces valid scores solely from historical bars', () => {
  const { provider, constructionDate, evaluationDate } = makeFixtureProvider();
  const result = runBacktest(provider, {
    initialCapitalToman: 100_000_000,
    constructionDate,
    evaluationDate,
  });

  assert.equal(result.point_in_time_pe_excluded, true);
  assert.ok(result.positions.length >= 3);
  for (const pos of result.positions) {
    assert.ok(Number.isFinite(pos.historical_score));
    assert.ok(pos.historical_score >= 0 && pos.historical_score <= 100);
  }
});

test('4. Budget allocation: capital + cash invariants hold exactly', () => {
  const { provider, constructionDate, evaluationDate } = makeFixtureProvider();
  const initialCapital = 120_000_000;
  const result = runBacktest(provider, {
    initialCapitalToman: initialCapital,
    constructionDate,
    evaluationDate,
  });

  const sumAlloc = result.positions.reduce((a, p) => a + p.initial_allocation_toman, 0);
  assert.equal(sumAlloc + result.remaining_cash_toman, initialCapital);
  assert.ok(result.remaining_cash_toman >= 0);
});

test('5. Transaction fees: buy and estimated sell fees are deducted consistently', () => {
  const { provider, constructionDate, evaluationDate } = makeFixtureProvider();
  const result = runBacktest(provider, {
    initialCapitalToman: 100_000_000,
    constructionDate,
    evaluationDate,
    strategy: {
      buy_fee_rate_pct: 0.5,
      sell_fee_rate_pct: 1.0,
    },
  });

  assert.ok(result.total_buy_fees_toman > 0);
  assert.ok(result.estimated_sell_fees_toman > 0);
  assert.equal(
    result.final_net_liquidation_toman,
    result.final_portfolio_value_toman - result.estimated_sell_fees_toman,
  );
  // Check individual stock buy fee approximately 0.5% of principal
  for (const p of result.positions) {
    const expectedFee = Math.round(p.principal_toman * 0.005);
    assert.ok(Math.abs(p.buy_fee_toman - expectedFee) <= 1);
  }
});

test('6. Portfolio valuation: equity curve starts near initial capital minus buy fees and ends at final value', () => {
  const { provider, constructionDate, evaluationDate } = makeFixtureProvider();
  const result = runBacktest(provider, {
    initialCapitalToman: 80_000_000,
    constructionDate,
    evaluationDate,
  });

  assert.ok(result.equity_curve.length >= 2);
  const first = result.equity_curve[0];
  const last = result.equity_curve[result.equity_curve.length - 1];

  // On day 0, value = initialCapital - buy fees
  assert.ok(
    Math.abs(first.portfolio_value_toman - (80_000_000 - result.total_buy_fees_toman)) <= result.positions.length,
  );
  assert.equal(last.portfolio_value_toman, result.final_portfolio_value_toman);
  assert.ok(result.max_drawdown_pct <= 0);
});

test('7. Corporate actions (2-for-1 split) cause zero artificial 50% crash or double counting', () => {
  // Build deterministic synthetic universe with 160 trading days and a clean 2:1 split on day 140
  const dates: string[] = [];
  const start = new Date('2026-01-01T12:00:00Z');
  for (let i = 0; i < 160; i++) {
    const d = new Date(start.getTime() + i * 86_400_000);
    dates.push(d.toISOString().slice(0, 10));
  }

  const instruments: Instrument[] = [
    {
      ins_code: 'SPLIT1',
      symbol: 'تست۱',
      symbol_norm: 'تست1',
      name: 'شرکت آزمایشی تقسیم سهام',
      name_norm: 'شرکت آزمایشی تقسیم سهام',
      industry: 'فلزات اساسی',
      market: 'bourse',
      is_reference: false,
      updated_at: '2026-06-10T12:00:00Z',
    },
  ];

  const bars: DailyBar[] = dates.map((date, idx) => {
    // Constant economic value: price 10,000 before split, 5,000 after 2:1 split on day 140 (change_pct stays 0% relative to adjusted ref price)
    const rawPrice = idx < 140 ? 10_000 : 5_000;
    return {
      ins_code: 'SPLIT1',
      date,
      jdate: date,
      open: rawPrice,
      high: rawPrice,
      low: rawPrice,
      close: rawPrice,
      last: rawPrice,
      change_pct: 0,
      volume: 20_000_000,
      value: 20_000_000 * rawPrice,
      trades: 500,
    };
  });

  const barsByIns = new Map<string, DailyBar[]>([['SPLIT1', bars]]);
  const provider = makeProvider(instruments, barsByIns, dates, 'test');

  const res = runBacktest(provider, {
    initialCapitalToman: 50_000_000,
    constructionDate: dates[130],
    evaluationDate: dates[159],
    strategy: { buy_fee_rate_pct: 0, sell_fee_rate_pct: 0, max_sector_weight_pct: 100, max_stock_weight_pct: 100 },
  });

  assert.equal(res.positions.length, 1);
  assert.equal(res.positions[0].has_corporate_action, true);
  // Economic return across a 2:1 split with flat real price MUST be ~0%, NOT -50%!
  assert.ok(Math.abs(res.positions[0].return_pct) < 0.1, `Expected ~0% return, got ${res.positions[0].return_pct}%`);
  assert.ok(Math.abs(res.total_return_pct) < 0.1, `Expected ~0% total return, got ${res.total_return_pct}%`);
});

test('8. Benchmark calculations: market proxy, equal-weight, and cash benchmark are populated cleanly', () => {
  const { provider, constructionDate, evaluationDate } = makeFixtureProvider();
  const res = runBacktest(provider, {
    initialCapitalToman: 100_000_000,
    constructionDate,
    evaluationDate,
  });

  assert.equal(res.cash_return_pct, 0);
  assert.ok(Number.isFinite(res.market_benchmark_return_pct));
  assert.ok(Number.isFinite(res.equal_weight_return_pct));
  assert.ok(res.market_benchmark_label_fa.includes('تقریب'));
  assert.equal(
    res.excess_return_vs_market_pct,
    Number((res.total_return_pct - res.market_benchmark_return_pct).toFixed(2)),
  );
  assert.ok(res.missing_datasets_fa.length >= 2);
});

test('9. Missing historical data: throws clear Persian error for invalid/empty date range', () => {
  const { provider, constructionDate } = makeFixtureProvider();

  assert.throws(
    () =>
      runBacktest(provider, {
        initialCapitalToman: 50_000_000,
        constructionDate: '1999-01-01',
        evaluationDate: constructionDate,
      }),
    /داده تاریخی/,
  );

  assert.throws(
    () =>
      runBacktest(provider, {
        initialCapitalToman: 50_000_000,
        constructionDate,
        evaluationDate: constructionDate,
      }),
    /تاریخ ارزیابی/,
  );
});

test('10. Reproducibility: identical inputs produce identical portfolio allocations and returns', () => {
  const { provider, constructionDate, evaluationDate } = makeFixtureProvider();
  const params = {
    initialCapitalToman: 75_000_000,
    constructionDate,
    evaluationDate,
  };
  const r1 = runBacktest(provider, params);
  const r2 = runBacktest(provider, params);

  assert.equal(r1.total_return_pct, r2.total_return_pct);
  assert.equal(r1.final_portfolio_value_toman, r2.final_portfolio_value_toman);
  assert.equal(r1.max_drawdown_pct, r2.max_drawdown_pct);
  assert.deepEqual(
    r1.positions.map((p) => ({ s: p.symbol, q: p.purchase_quantity, r: p.return_pct })),
    r2.positions.map((p) => ({ s: p.symbol, q: p.purchase_quantity, r: p.return_pct })),
  );
});
