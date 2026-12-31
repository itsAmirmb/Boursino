import crypto from 'node:crypto';
import type {
  BacktestEquityPoint,
  BacktestPositionResult,
  BacktestRunResult,
  BacktestStrategyConfig,
  DailyBar,
  DataMode,
  EconomicObservation,
  EconomicSeriesMeta,
  Instrument,
  Snapshot,
} from '../shared/types.ts';
import { adjustBars } from './adjust.ts';
import { evaluateAlternativeBenchmarks, generateComparisonInsightsFa } from './alternativeBenchmarks.ts';
import { computeCleanDailyReturns, sampleStdDev } from './analytics.ts';
import { getConfigHash, SCORING_CONFIG } from './config.ts';
import { buildBalancedPortfolio, PORTFOLIO_RULES } from './portfolio.ts';
import { scoreUniverse } from './scoring.ts';

export const DEFAULT_BACKTEST_CONFIG: Required<BacktestStrategyConfig> = {
  buy_fee_rate_pct: Number((PORTFOLIO_RULES.buyFeeRate * 100).toFixed(4)),
  sell_fee_rate_pct: 0.88, // Standard estimated TSE equity sell fee (includes 0.5% tax)
  max_sector_weight_pct: PORTFOLIO_RULES.maxSectorWeightPct,
  max_stock_weight_pct: PORTFOLIO_RULES.maxStockWeightPct,
  min_order_toman: PORTFOLIO_RULES.minOrderToman,
};

/**
 * 1. HistoricalDataProvider — read-only adapter over market bars & instruments.
 */
export interface HistoricalDataProvider {
  getInstruments(): Instrument[];
  getBars(insCode: string): DailyBar[];
  getMarketDates(): string[];
  getDataMode(): DataMode;
  getObservations?(): EconomicObservation[];
  getSeriesMeta?(): EconomicSeriesMeta[];
}

/**
 * 2. PointInTimeDataFilter — strictly eliminates look-ahead bias.
 * Only exposes bars with date <= asOfDate, and intentionally strips
 * current P/E and EPS (since historical fundamental publication timestamps
 * are not available in price-bar history).
 */
export class PointInTimeDataFilter {
  constructor(private provider: HistoricalDataProvider) {}

  resolveTradingDateOnOrBefore(requestedDate: string): string | null {
    const dates = this.provider.getMarketDates();
    let resolved: string | null = null;
    for (const d of dates) {
      if (d <= requestedDate) resolved = d;
      else break;
    }
    return resolved;
  }

  buildSnapshotAt(asOfDate: string): {
    marketDates: string[];
    instruments: Instrument[];
    barsByIns: Map<string, DailyBar[]>;
    snapshotsByIns: Map<string, Snapshot>;
    advancers: number;
    decliners: number;
  } {
    const marketDates = this.provider.getMarketDates().filter((d) => d <= asOfDate);
    const barsByIns = new Map<string, DailyBar[]>();
    const snapshotsByIns = new Map<string, Snapshot>();
    const instruments: Instrument[] = [];
    let advancers = 0;
    let decliners = 0;

    for (const ins of this.provider.getInstruments()) {
      const histBars = this.provider.getBars(ins.ins_code).filter((b) => b.date <= asOfDate);
      if (histBars.length === 0) continue; // Did not exist yet at asOfDate

      instruments.push(ins);
      barsByIns.set(ins.ins_code, histBars);

      const latest = histBars[histBars.length - 1];
      const prev = histBars.length >= 2 ? histBars[histBars.length - 2] : latest;

      // Reconstruct snapshot strictly from historical OHLCV — NEVER copy today's P/E, EPS, or flows!
      const snap: Snapshot = {
        ins_code: ins.ins_code,
        session_date: latest.date,
        last: latest.last,
        close: latest.close,
        yesterday: prev.close,
        open: latest.open,
        high: latest.high,
        low: latest.low,
        volume: latest.volume,
        value: latest.value,
        trades: latest.trades,
        pe: null, // Excluded to prevent look-ahead leakage (no historical P/E timestamps)
        eps: null,
        market_cap: 0,
        probable_buy_queue: prev.close > 0 && latest.close >= prev.close * 1.048,
        probable_sell_queue: prev.close > 0 && latest.close <= prev.close * 0.952,
        high_limit: Math.round(prev.close * 1.05),
        low_limit: Math.round(prev.close * 0.95),
        is_halted: latest.trades === 0 || latest.date !== asOfDate,
        fetched_at: `${asOfDate}T13:00:00+03:30`,
      };
      snapshotsByIns.set(ins.ins_code, snap);

      if (!ins.is_reference && !snap.is_halted && prev.close > 0) {
        if (latest.close > prev.close) advancers++;
        else if (latest.close < prev.close) decliners++;
      }
    }

    return { marketDates, instruments, barsByIns, snapshotsByIns, advancers, decliners };
  }
}

/**
 * 3. HistoricalPortfolioBuilder — constructs an immutable historical portfolio
 * using the exact existing Boursino scoring engine & Portfolio Builder.
 */
export function buildHistoricalPortfolioAt(
  filter: PointInTimeDataFilter,
  budgetToman: number,
  constructionDate: string,
  config: Required<BacktestStrategyConfig>,
) {
  const pit = filter.buildSnapshotAt(constructionDate);

  // Run existing scoring engine purely on point-in-time historical bars (P/E=null -> rescaled over remaining 80 weight!)
  const historicalScores = scoreUniverse(
    pit.instruments,
    pit.barsByIns,
    pit.snapshotsByIns,
    constructionDate,
    pit.marketDates,
    SCORING_CONFIG,
  );

  // Reuse existing hierarchical portfolio builder
  const snapshot = buildBalancedPortfolio({
    budgetToman,
    instruments: pit.instruments,
    barsByIns: pit.barsByIns,
    snapshotsByIns: pit.snapshotsByIns,
    latestScores: historicalScores,
    sessionDate: constructionDate,
    fetchedAt: `${constructionDate}T13:00:00+03:30`,
    advancers: pit.advancers,
    decliners: pit.decliners,
    overrides: {
      buyFeeRate: config.buy_fee_rate_pct / 100,
      minOrderToman: config.min_order_toman,
      maxSectorWeightPct: config.max_sector_weight_pct,
      maxStockWeightPct: config.max_stock_weight_pct,
    },
  });

  return { snapshot, pit };
}

/**
 * 4. BenchmarkCalculator + 5. PortfolioSimulator + 6. PerformanceMetrics
 */
export function runBacktest(
  provider: HistoricalDataProvider,
  params: {
    initialCapitalToman: number;
    constructionDate: string;
    evaluationDate: string;
    strategy?: BacktestStrategyConfig;
  },
): BacktestRunResult {
  const initialCapitalToman = Math.floor(params.initialCapitalToman);
  if (!Number.isFinite(initialCapitalToman) || initialCapitalToman <= 0) {
    throw new Error('سرمایه اولیه باید عددی مثبت باشد.');
  }

  const config: Required<BacktestStrategyConfig> = {
    buy_fee_rate_pct: params.strategy?.buy_fee_rate_pct ?? DEFAULT_BACKTEST_CONFIG.buy_fee_rate_pct,
    sell_fee_rate_pct: params.strategy?.sell_fee_rate_pct ?? DEFAULT_BACKTEST_CONFIG.sell_fee_rate_pct,
    max_sector_weight_pct: params.strategy?.max_sector_weight_pct ?? DEFAULT_BACKTEST_CONFIG.max_sector_weight_pct,
    max_stock_weight_pct: params.strategy?.max_stock_weight_pct ?? DEFAULT_BACKTEST_CONFIG.max_stock_weight_pct,
    min_order_toman: params.strategy?.min_order_toman ?? DEFAULT_BACKTEST_CONFIG.min_order_toman,
  };

  const sellFeeRate = config.sell_fee_rate_pct / 100;
  const buyFeeRate = config.buy_fee_rate_pct / 100;

  const filter = new PointInTimeDataFilter(provider);
  const actualConstructionDate = filter.resolveTradingDateOnOrBefore(params.constructionDate);
  const actualEvaluationDate = filter.resolveTradingDateOnOrBefore(params.evaluationDate);

  if (!actualConstructionDate) {
    throw new Error('داده تاریخی برای تاریخ ساخت سبد در دسترس نیست. لطفاً تاریخ جدیدتری انتخاب کنید.');
  }
  if (!actualEvaluationDate || actualEvaluationDate <= actualConstructionDate) {
    throw new Error('تاریخ ارزیابی باید حداقل یک نشست معاملاتی پس از تاریخ ساخت سبد باشد.');
  }

  const { snapshot } = buildHistoricalPortfolioAt(
    filter,
    initialCapitalToman,
    actualConstructionDate,
    config,
  );

  // Simulation window dates strictly in [actualConstructionDate, actualEvaluationDate]
  const simDates = provider
    .getMarketDates()
    .filter((d) => d >= actualConstructionDate && d <= actualEvaluationDate);

  // Pre-adjust each selected stock up to actualEvaluationDate ONLY for split-safe ratio tracking
  // (No double counting: raw purchase principal * (adj_close[t] / adj_close[entry]))
  const adjByIns = new Map<string, ReturnType<typeof adjustBars>>();
  const entryAdjByIns = new Map<string, number>();

  for (const pos of snapshot.positions) {
    const rawUpToEval = provider
      .getBars(pos.ins_code)
      .filter((b) => b.date <= actualEvaluationDate);
    const adj = adjustBars(rawUpToEval, SCORING_CONFIG.adjustment_gap_threshold);
    adjByIns.set(pos.ins_code, adj);

    const entryBar = [...adj].reverse().find((b) => b.date <= actualConstructionDate);
    entryAdjByIns.set(pos.ins_code, entryBar?.adj_close ?? pos.current_price_rial);
  }

  // Market proxy benchmark: median normalized return across ALL ordinary instruments with bars on construction date
  // (Honesty: official TSETMC index_history series is not stored in the fixture/bar DB yet!)
  const ordinaryNonRef = provider.getInstruments().filter((i) => !i.is_reference);
  const marketAdjByIns = new Map<string, Map<string, number>>();
  const marketEntryByIns = new Map<string, number>();

  for (const ins of ordinaryNonRef) {
    const rawUpToEval = provider.getBars(ins.ins_code).filter((b) => b.date <= actualEvaluationDate);
    if (rawUpToEval.length === 0) continue;
    const adj = adjustBars(rawUpToEval, SCORING_CONFIG.adjustment_gap_threshold);
    const entry = [...adj].reverse().find((b) => b.date <= actualConstructionDate);
    if (!entry || entry.adj_close <= 0) continue;
    marketEntryByIns.set(ins.ins_code, entry.adj_close);
    const m = new Map<string, number>();
    for (const b of adj) {
      if (b.date >= actualConstructionDate) m.set(b.date, b.adj_close);
    }
    marketAdjByIns.set(ins.ins_code, m);
  }

  // Equal-weight selected stocks benchmark (same initial capital, same buy fee rate)
  const ewCount = snapshot.positions.length;
  const ewPerStockPrincipalToman =
    ewCount > 0 ? (initialCapitalToman / ewCount) / (1 + buyFeeRate) : 0;

  const lastKnownAdj = new Map<string, number>();
  const lastKnownMarketAdj = new Map<string, number>();
  let peakEquity = initialCapitalToman;
  let maxDrawdownPct = 0;

  const equityCurve: BacktestEquityPoint[] = [];

  for (const date of simDates) {
    let holdingsValToman = 0;
    let ewHoldingsValToman = 0;

    for (const pos of snapshot.positions) {
      const adjList = adjByIns.get(pos.ins_code) || [];
      const bar = adjList.find((b) => b.date === date);
      const entryAdj = entryAdjByIns.get(pos.ins_code) || 1;
      if (bar && bar.adj_close > 0) {
        lastKnownAdj.set(pos.ins_code, bar.adj_close);
      }
      const currAdj = lastKnownAdj.get(pos.ins_code) ?? entryAdj;
      const ratio = entryAdj > 0 ? currAdj / entryAdj : 1;

      holdingsValToman += pos.principal_cost_toman * ratio;
      ewHoldingsValToman += ewPerStockPrincipalToman * ratio;
    }

    const totalPortfolioVal = holdingsValToman + snapshot.remaining_cash_toman;
    const eqWeightVal = ewCount > 0 ? ewHoldingsValToman : initialCapitalToman;

    // Market proxy index on date (average return ratio across existing ordinary universe)
    let mSum = 0;
    let mCnt = 0;
    for (const [insCode, map] of marketAdjByIns.entries()) {
      const entryVal = marketEntryByIns.get(insCode)!;
      const dVal = map.get(date);
      if (dVal && dVal > 0) lastKnownMarketAdj.set(insCode, dVal);
      const curr = lastKnownMarketAdj.get(insCode) ?? entryVal;
      mSum += curr / entryVal;
      mCnt++;
    }
    const marketRatio = mCnt > 0 ? mSum / mCnt : 1;
    const marketVal = initialCapitalToman * marketRatio;

    if (totalPortfolioVal > peakEquity) peakEquity = totalPortfolioVal;
    const ddPct = peakEquity > 0 ? ((totalPortfolioVal - peakEquity) / peakEquity) * 100 : 0;
    if (ddPct < maxDrawdownPct) maxDrawdownPct = ddPct;

    equityCurve.push({
      date,
      portfolio_value_toman: Math.round(totalPortfolioVal),
      portfolio_return_pct: Number((((totalPortfolioVal - initialCapitalToman) / initialCapitalToman) * 100).toFixed(2)),
      equal_weight_value_toman: Math.round(eqWeightVal),
      equal_weight_return_pct: Number((((eqWeightVal - initialCapitalToman) / initialCapitalToman) * 100).toFixed(2)),
      market_index_value_toman: Math.round(marketVal),
      market_index_return_pct: Number(((marketRatio - 1) * 100).toFixed(2)),
      cash_value_toman: initialCapitalToman,
      drawdown_pct: Number(ddPct.toFixed(2)),
    });
  }

  // Final per-position breakdown
  const positions: BacktestPositionResult[] = snapshot.positions.map((pos) => {
    const adjList = adjByIns.get(pos.ins_code) || [];
    const evalBar = adjList[adjList.length - 1];
    const entryAdj = entryAdjByIns.get(pos.ins_code) || 1;
    const currAdj = evalBar?.adj_close ?? entryAdj;
    const ratio = entryAdj > 0 ? currAdj / entryAdj : 1;

    const currentValueToman = Math.round(pos.principal_cost_toman * ratio);
    const estSellFeeToman = Math.round(currentValueToman * sellFeeRate);
    const netAfterSellToman = currentValueToman - estSellFeeToman;
    const pnlToman = currentValueToman - pos.estimated_cost_toman;
    const returnPct = pos.estimated_cost_toman > 0 ? (pnlToman / pos.estimated_cost_toman) * 100 : 0;

    const corpActionCount = adjList.filter(
      (b) => b.date > actualConstructionDate && b.date <= actualEvaluationDate && b.has_gap_event,
    ).length;

    return {
      ins_code: pos.ins_code,
      symbol: pos.symbol,
      name: pos.name,
      industry: pos.industry,
      purchase_date: actualConstructionDate,
      purchase_price_rial: pos.current_price_rial,
      purchase_quantity: pos.share_quantity,
      initial_allocation_toman: pos.estimated_cost_toman,
      principal_toman: pos.principal_cost_toman,
      buy_fee_toman: pos.estimated_fee_toman,
      evaluation_date: evalBar?.date ?? actualEvaluationDate,
      latest_price_rial: evalBar?.close ?? pos.current_price_rial,
      current_value_toman: currentValueToman,
      estimated_sell_fee_toman: estSellFeeToman,
      net_value_after_sell_fee_toman: netAfterSellToman,
      pnl_toman: pnlToman,
      return_pct: Number(returnPct.toFixed(2)),
      has_corporate_action: corpActionCount > 0,
      corporate_action_count: corpActionCount,
      historical_score: pos.score,
      sector_rank: pos.sector_rank,
    };
  });

  const lastPt = equityCurve[equityCurve.length - 1];
  const finalPortfolioValToman = lastPt?.portfolio_value_toman ?? initialCapitalToman;
  const totalSellFeesToman = positions.reduce((a, p) => a + p.estimated_sell_fee_toman, 0);
  const finalNetLiquidationToman = finalPortfolioValToman - totalSellFeesToman;
  const totalPnlToman = finalPortfolioValToman - initialCapitalToman;
  const totalReturnPct = ((finalPortfolioValToman - initialCapitalToman) / initialCapitalToman) * 100;

  const marketBenchReturn = lastPt?.market_index_return_pct ?? 0;
  const ewBenchReturn = lastPt?.equal_weight_return_pct ?? 0;

  // Risk metrics excluding >10 calendar-day closure gaps (ECO-FR-06)
  const cleanRets = computeCleanDailyReturns(
    equityCurve.map((p) => ({ date: p.date, value: p.portfolio_value_toman })),
    SCORING_CONFIG.closure_gap_calendar_days,
  ).map((r) => r.ret);

  let volatilityAnnualizedPct: number | null = null;
  let sharpeRatio: number | null = null;
  let sharpeNoteFa = 'داده کافی برای محاسبه نسبت شارپ وجود ندارد (حداقل ۲۰ نشست تمیز لازم است).';

  if (cleanRets.length >= 20) {
    const dailySd = sampleStdDev(cleanRets);
    const meanDaily = cleanRets.reduce((a, b) => a + b, 0) / cleanRets.length;
    if (dailySd !== null && dailySd > 0) {
      // TSE has ~240 trading days/year
      const annFactor = Math.sqrt(240);
      volatilityAnnualizedPct = Number((dailySd * annFactor * 100).toFixed(2));
      // Sharpe with risk-free = 0% (nominal excess return vs cash benchmark; documented clearly!)
      sharpeRatio = Number(((meanDaily / dailySd) * annFactor).toFixed(2));
      sharpeNoteFa = 'نسبت شارپ اسمی سالانه (مبنای نرخ بدون ریسک صفر؛ بدون احتساب نرخ اوراق خزانه).';
    }
  }

  const sortedByRet = [...positions].sort((a, b) => b.return_pct - a.return_pct);
  const bestStock = sortedByRet[0]
    ? { symbol: sortedByRet[0].symbol, name: sortedByRet[0].name, return_pct: sortedByRet[0].return_pct }
    : null;
  const worstStock = sortedByRet[sortedByRet.length - 1]
    ? {
        symbol: sortedByRet[sortedByRet.length - 1].symbol,
        name: sortedByRet[sortedByRet.length - 1].name,
        return_pct: sortedByRet[sortedByRet.length - 1].return_pct,
      }
    : null;

  const limitationsFa = [
    ...snapshot.limitations_fa,
    'برای جلوگیری از سوگیری آینده‌نگری (Look-ahead Bias)، نسبت P/E و سود هر سهم (EPS) در ساخت سبد تاریخی حذف شده و امتیازدهی روی ۸۰٪ وزن فاکتورهای قیمتی بازمقیاس شده است.',
    'عملکرد شاخص بازار از میانگین هم‌وزن نمادهای موجود در تاریخ ساخت محاسبه شده است (سری رسمی index_history شاخص کل هنوز متصل نیست).',
  ];

  const missingDatasetsFa = [
    'تاریخچه رسمی روزانه شاخص کل بورس تهران (index_history)',
    'تاریخچه نقطه‌به‌نقطه P/E و EPS با برچسب زمان انتشار صورت‌های مالی (کدال)',
    'فهرست نمادهای حذف‌شده از تابلو در گذشته (جهت رفع کامل سوگیری بقا / Survivorship Bias)',
  ];

  if (actualConstructionDate !== params.constructionDate) {
    limitationsFa.unshift(
      `تاریخ ساخت انتخاب‌شده (${params.constructionDate}) روز معاملاتی نبود؛ آخرین نشست معاملاتی قبل از آن (${actualConstructionDate}) مبنا قرار گرفت.`,
    );
  }

  const altObservations = provider.getObservations ? provider.getObservations() : [];
  const altMeta = provider.getSeriesMeta ? provider.getSeriesMeta() : [];
  const alternativeBenchmarks = evaluateAlternativeBenchmarks({
    observations: altObservations,
    seriesMeta: altMeta,
    simDates,
    initialCapitalToman,
    constructionDate: actualConstructionDate,
    evaluationDate: actualEvaluationDate,
    dataMode: provider.getDataMode(),
  });
  const comparisonInsightsFa = generateComparisonInsightsFa({
    portfolioReturnPct: Number(totalReturnPct.toFixed(2)),
    portfolioMaxDdPct: Number(maxDrawdownPct.toFixed(2)),
    alternatives: alternativeBenchmarks,
  });

  return {
    id: `bt-${crypto.randomUUID().slice(0, 8)}`,
    created_at: new Date().toISOString(),
    initial_capital_toman: initialCapitalToman,
    construction_date: params.constructionDate,
    actual_construction_date: actualConstructionDate,
    evaluation_date: params.evaluationDate,
    actual_evaluation_date: actualEvaluationDate,
    trading_days_simulated: simDates.length,
    config,
    method_version: SCORING_CONFIG.version,
    config_hash: getConfigHash(SCORING_CONFIG),
    data_mode: provider.getDataMode(),

    final_portfolio_value_toman: finalPortfolioValToman,
    final_net_liquidation_toman: finalNetLiquidationToman,
    total_pnl_toman: totalPnlToman,
    total_return_pct: Number(totalReturnPct.toFixed(2)),
    total_buy_fees_toman: snapshot.total_estimated_fee_toman,
    estimated_sell_fees_toman: totalSellFeesToman,
    remaining_cash_toman: snapshot.remaining_cash_toman,

    market_benchmark_return_pct: marketBenchReturn,
    market_benchmark_label_fa: 'شاخص هم‌وزن بازار (تقریب از داده‌های موجود)',
    equal_weight_return_pct: ewBenchReturn,
    cash_return_pct: 0,
    excess_return_vs_market_pct: Number((totalReturnPct - marketBenchReturn).toFixed(2)),
    excess_return_vs_equal_pct: Number((totalReturnPct - ewBenchReturn).toFixed(2)),

    max_drawdown_pct: Number(maxDrawdownPct.toFixed(2)),
    volatility_annualized_pct: volatilityAnnualizedPct,
    sharpe_ratio: sharpeRatio,
    sharpe_note_fa: sharpeNoteFa,
    best_stock: bestStock,
    worst_stock: worstStock,

    point_in_time_pe_excluded: true,
    limitations_fa: limitationsFa,
    missing_datasets_fa: missingDatasetsFa,

    portfolio_snapshot: snapshot,
    positions,
    equity_curve: equityCurve,

    alternative_benchmarks: alternativeBenchmarks,
    comparison_insights_fa: comparisonInsightsFa,
  };
}
