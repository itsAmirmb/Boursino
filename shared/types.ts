export type DataMode = 'real' | 'test';
export type Freshness = 'intraday' | 'end_of_day' | 'stale' | 'unavailable';
export type MarketCode = 'bourse' | 'fara';
export type RiskLevel = 'low' | 'medium' | 'high';
export type ConfidenceLevel = 'high' | 'medium' | 'low';
export type ReturnBasis = 'nominal' | 'real' | 'usd';

export interface ResponseMeta {
  source: string;
  session_date: string | null;
  fetched_at: string;
  freshness: Freshness;
  data_mode: DataMode;
  partial_data?: boolean;
}

export interface ApiEnvelope<T> {
  data: T;
  meta: ResponseMeta;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message_fa: string;
    details?: string[];
  };
}

export interface Instrument {
  ins_code: string; // Always string: TSETMC ins_code exceeds JS MAX_SAFE_INTEGER
  symbol: string;
  symbol_norm: string;
  name: string;
  name_norm: string;
  industry: string;
  market: MarketCode;
  is_reference?: boolean; // Gold funds / coin certificates — excluded from rankings
  updated_at: string;
}

export interface DailyBar {
  ins_code: string;
  date: string; // ISO YYYY-MM-DD
  jdate: string;
  open: number;
  high: number;
  low: number;
  close: number;
  last: number;
  volume: number;
  value: number; // integer rial
  trades: number;
  change_pct: number;
  fetched_at?: string;
}

export interface AdjustedBar extends DailyBar {
  adj_factor: number;
  adj_open: number;
  adj_high: number;
  adj_low: number;
  adj_close: number;
  adj_last: number;
  sma20: number | null;
  sma50: number | null;
  rsi14: number | null;
  has_gap_event: boolean;
  basis_close?: number | null;
  basis_return_pct?: number | null;
  basis_note_fa?: string | null;
}

export interface Snapshot {
  ins_code: string;
  session_date: string;
  last: number;
  close: number;
  yesterday: number;
  open: number;
  high: number;
  low: number;
  volume: number;
  value: number;
  trades: number;
  pe: number | null;
  eps: number | null;
  market_cap: number; // rial
  real_buy_value?: number; // rial (estimated intraday/eod)
  real_sell_value?: number; // rial
  legal_buy_value?: number;
  legal_sell_value?: number;
  probable_buy_queue: boolean;
  probable_sell_queue: boolean;
  high_limit: number;
  low_limit: number;
  is_halted: boolean;
  fetched_at: string;
}

export interface MarketOverviewRecord {
  market: MarketCode;
  session_date: string;
  index: number;
  index_change_pct: number;
  equal_weight_index: number;
  equal_weight_change_pct: number;
  value: number; // rial
  volume: number;
  trades: number;
  market_state: string;
  fetched_at: string;
}

export type FactorKey = 'trend' | 'momentum' | 'industry' | 'money' | 'valuation';

export interface FactorResult {
  key: FactorKey;
  label_fa: string;
  weight: number;
  raw_value: number | null;
  raw_display_fa: string;
  percentile: number | null;
  contribution: number | null; // w * (p - 50) / sumW
  available: boolean;
  explanation_fa: string;
}

export interface AnalysisFlag {
  code: string;
  severity: 'info' | 'warning' | 'danger';
  label_fa: string;
  detail_fa: string;
}

export interface ScoreResult {
  ins_code: string;
  symbol: string;
  name: string;
  industry: string;
  market: MarketCode;
  session_date: string;
  score: number | null;
  rank: number | null;
  total_scored: number;
  eligible: boolean;
  not_scored_reason: string | null;
  available_weight: number;
  total_weight: number;
  factors: FactorResult[];
  pros: FactorResult[];
  cons: FactorResult[];
  risk_score: number | null;
  risk_level: RiskLevel | null;
  risk_components: {
    volatility_60_pct: number | null;
    max_drawdown_120_pct: number | null;
    illiquidity_pct: number | null;
  };
  confidence_score: number | null;
  confidence_level: ConfidenceLevel | null;
  confidence_components: {
    history_ratio: number;
    traded_60_ratio: number;
    weight_ratio: number;
  };
  flags: AnalysisFlag[];
  median_value_20: number;
  traded_sessions: number;
  traded_last_60: number;
  closure_affected: boolean;
  has_adjustment_in_window: boolean;
  method_version: string;
  config_hash: string;
  close: number;
  change_pct: number;
  value: number;
  volume: number;
  pe: number | null;
  eps: number | null;
}

export interface ScoreRunSummary {
  id: string;
  session_date: string;
  created_at: string;
  config_version: string;
  config_hash: string;
  universe_size: number;
  scored_count: number;
}

export interface StockScoreHistoryPoint {
  session_date: string;
  score: number;
  rank: number;
  risk_score: number;
  confidence_score: number;
}

export interface QuarantineRecord {
  id: string;
  run_id: string;
  ins_code: string;
  date: string;
  reason: string;
  raw_json: string;
}

export interface EconomicSeriesMeta {
  id: string;
  title_fa: string;
  group: 'currency' | 'inflation' | 'gold' | 'market';
  unit: string;
  frequency: 'daily' | 'monthly';
  source: string;
  source_url?: string;
  description_fa: string;
  latest_observed_date: string | null;
  latest_published_at: string | null;
  latest_value: number | null;
  freshness: Freshness;
  revision_count: number;
}

export interface EconomicObservation {
  series_id: string;
  observed_date: string; // YYYY-MM-DD (for monthly CPI, first or last day of month)
  published_at: string; // YYYY-MM-DD when the value became publicly known
  fetched_at: string;
  value: number;
  source: string;
  revision_note?: string;
}

export interface MarketEvent {
  id: string;
  date: string; // YYYY-MM-DD
  type: 'closure' | 'policy' | 'geopolitics' | 'energy' | 'hours' | 'limits';
  affected_industries: string[]; // empty means market-wide
  summary_fa: string;
  source_url: string;
  entered_by: string;
  created_at: string;
}

export interface MarketContextPayload {
  usd_open: {
    value: number;
    observed_date: string;
    published_at: string;
    source: string;
    change_20_pct: number | null;
    change_60_pct: number | null;
    volatility_20_pct: number | null;
    volatility_60_pct: number | null;
    freshness: Freshness;
  } | null;
  usd_official: {
    value: number;
    observed_date: string;
    published_at: string;
    source: string;
    change_20_pct: number | null;
    change_60_pct: number | null;
    freshness: Freshness;
  } | null;
  fx_gap_pct: number | null;
  fx_source_warning: string | null;
  cpi_yoy_pct: {
    value: number;
    observed_date: string;
    published_at: string;
    source: string;
    freshness: Freshness;
  } | null;
  breadth: {
    advancers: number;
    decliners: number;
    unchanged: number;
    halted: number;
    total_traded_value: number;
    equal_vs_total_diff_pct: number | null;
    top10_value_share_pct: number;
    estimated_retail_net_flow: number; // rial, labelled as estimated
  };
  cross_market: {
    window: '20' | '60' | '250';
    equities_nominal_pct: number | null;
    equities_real_pct: number | null;
    equities_usd_pct: number | null;
    gold_nominal_pct: number | null;
    usd_open_pct: number | null;
    cpi_end_date: string | null;
    note_fa: string;
  }[];
  industry_strength: {
    industry: string;
    stock_count: number;
    eligible_count: number;
    median_return_60_pct: number | null;
    median_pe: number | null;
    total_value: number;
    corr_usd_60: { n: number; value: number | null; status: string };
    corr_gold_60: { n: number; value: number | null; status: string };
  }[];
  active_disruptions: {
    closure_label_fa: string;
    closure_start: string;
    closure_end: string;
    calendar_days: number;
    hours_note_fa: string;
    hours_verified: boolean;
  };
  recent_events: MarketEvent[];
}

export interface MoverRow {
  ins_code: string;
  symbol: string;
  name: string;
  industry: string;
  close: number;
  change_pct: number;
  value: number;
  volume: number;
  score: number | null;
  risk_level: RiskLevel | null;
  confidence_level: ConfidenceLevel | null;
}

export interface MarketOverviewPayload {
  session_date: string;
  markets: MarketOverviewRecord[];
  breadth: {
    advancers: number;
    decliners: number;
    unchanged: number;
    halted: number;
    total_value: number;
    total_volume: number;
    total_trades: number;
    universe_count: number;
    scored_count: number;
  };
  top_gainers: MoverRow[];
  top_losers: MoverRow[];
  most_traded: MoverRow[];
  top_scored: ScoreResult[];
  last_sync_at: string | null;
  sync_status: 'idle' | 'running' | 'completed' | 'failed';
  sync_error_fa: string | null;
  quarantine_count: number;
}

export interface ScoringConfig {
  version: string;
  weights: Record<FactorKey, number>;
  min_available_weight: number;
  min_traded_sessions: number;
  recent_trade_lookback: number;
  min_median_value_20: number; // rial
  min_industry_peers: number;
  adjustment_gap_threshold: number;
  closure_gap_calendar_days: number;
  rsi_overbought: number;
  rsi_oversold: number;
  thin_value_threshold: number; // rial
  session_hours: {
    start: string;
    end: string;
    days_fa: string;
    verified: boolean;
    verification_note_fa: string;
  };
  closures: {
    id: string;
    start: string;
    end: string;
    label_fa: string;
  }[];
  correlation: {
    rolling_window: number;
    min_paired_sessions: number;
  };
}

export interface SyncRunState {
  id: string;
  started_at: string;
  finished_at: string | null;
  status: 'running' | 'completed' | 'failed';
  ok_count: number;
  failed_count: number;
  quarantined_count: number;
  source_reachable: boolean;
  error_code: string | null;
  error_fa: string | null;
  note_fa: string;
}

export interface MethodPayload {
  config: ScoringConfig;
  config_hash: string;
  self_tests: {
    name: string;
    expected: string;
    actual: string;
    passed: boolean;
  }[];
  quarantine_count: number;
  latest_run: ScoreRunSummary | null;
}

export interface PortfolioStockItem {
  ins_code: string;
  symbol: string;
  name: string;
  industry: string;
  market: MarketCode;
  score: number;
  overall_rank: number | null;
  sector_rank: number;
  sector_eligible_count: number;
  risk_score: number;
  risk_level: RiskLevel;
  confidence_score: number;
  confidence_level: ConfidenceLevel;
  median_value_20_toman: number;
  current_price_rial: number;
  current_price_toman: number;
  share_quantity: number;
  principal_cost_toman: number;
  estimated_fee_toman: number;
  estimated_cost_toman: number;
  target_allocation_toman: number;
  portfolio_weight_pct: number;
  sector_weight_pct: number;
  flags: AnalysisFlag[];
  explanation: {
    why_selected_fa: string;
    sector_rank_fa: string;
    diversification_fa: string;
    main_risks_fa: string;
  };
}

export interface PortfolioSectorSummary {
  industry: string;
  allocated_toman: number;
  target_allocated_toman: number;
  weight_pct: number;
  stock_count: number;
  eligible_count: number;
  avg_score: number;
  avg_risk_score: number;
  avg_corr_to_others: number | null;
  corr_sample_n: number;
  capped: boolean;
  rationale_fa: string;
}

export interface PortfolioExcludedItem {
  name: string;
  symbol?: string;
  industry?: string;
  reason_fa: string;
}

export interface PortfolioBuildResult {
  budget_toman: number;
  budget_rial: number;
  total_allocated_toman: number;
  total_principal_toman: number;
  total_estimated_fee_toman: number;
  remaining_cash_toman: number;
  cash_weight_pct: number;
  allocated_weight_pct: number;
  buy_fee_rate_pct: number;
  min_order_toman: number;
  selected_stock_count: number;
  represented_sector_count: number;
  total_available_sector_count: number;
  weighted_avg_score: number | null;
  weighted_avg_risk: number | null;
  weighted_avg_confidence: number | null;
  sector_hhi: number;
  stock_hhi: number;
  effective_sectors: number;
  effective_stocks: number;
  diversification_rating_fa: string;
  market_regime_fa: string;
  sufficient_for_diversification: boolean;
  limitations_fa: string[];
  data_timestamp: string;
  session_date: string;
  method_version: string;
  config_hash: string;
  positions: PortfolioStockItem[];
  sectors: PortfolioSectorSummary[];
  excluded_sectors: PortfolioExcludedItem[];
  excluded_stocks: PortfolioExcludedItem[];
}

export interface BacktestStrategyConfig {
  buy_fee_rate_pct?: number; // default 0.3712
  sell_fee_rate_pct?: number; // default 0.88
  max_sector_weight_pct?: number; // default 35
  max_stock_weight_pct?: number; // default 25
  min_order_toman?: number; // default 500_000
}

export interface BacktestEquityPoint {
  date: string;
  portfolio_value_toman: number;
  portfolio_return_pct: number;
  equal_weight_value_toman: number;
  equal_weight_return_pct: number;
  market_index_value_toman: number;
  market_index_return_pct: number;
  cash_value_toman: number;
  drawdown_pct: number; // negative or 0
}

export interface BacktestPositionResult {
  ins_code: string;
  symbol: string;
  name: string;
  industry: string;
  purchase_date: string;
  purchase_price_rial: number;
  purchase_quantity: number;
  initial_allocation_toman: number; // includes buy fee
  principal_toman: number;
  buy_fee_toman: number;
  evaluation_date: string;
  latest_price_rial: number;
  current_value_toman: number; // gross mark-to-market using split-adjusted ratio
  estimated_sell_fee_toman: number;
  net_value_after_sell_fee_toman: number;
  pnl_toman: number; // current_value - initial_allocation
  return_pct: number;
  has_corporate_action: boolean;
  corporate_action_count: number;
  historical_score: number;
  sector_rank: number;
}

export type HistoryRange =
  | '1d'
  | '1w'
  | '1m'
  | '3m'
  | '6m'
  | '1y'
  | '2y'
  | '3y'
  | '5y'
  | '10y'
  | 'all';

export interface HistoryRangeAvailability {
  range: HistoryRange;
  required_sessions: number;
  available: boolean;
}

export type AlternativeAssetKey =
  | 'usd_open'
  | 'gold_ayar'
  | 'gold_18k_gram'
  | 'gold_coin_emami'
  | 'btc_toman';

export interface AlternativeAssetPoint {
  date: string;
  value_toman: number;
  return_pct: number;
  drawdown_pct: number;
}

export interface AlternativeAssetBenchmark {
  key: AlternativeAssetKey;
  series_id: string;
  title_fa: string;
  category: 'currency' | 'gold' | 'crypto';
  status: 'available' | 'unavailable';
  unavailable_reason_fa: string | null;

  // Provenance & transparency
  source: string | null;
  data_mode: DataMode;
  pricing_route_fa: string;
  unit_label_fa: string;
  latest_available_date: string | null;

  // Fees & execution policy
  buy_fee_rate_pct: number;
  sell_fee_rate_pct: number;
  fee_note_fa: string;

  // Simulation numbers (null when unavailable)
  initial_capital_toman: number;
  entry_date: string | null;
  exit_date: string | null;
  entry_price_toman: number | null;
  exit_price_toman: number | null;
  initial_quantity: number | null;
  final_quantity: number | null;
  buy_fee_toman: number | null;
  estimated_sell_fee_toman: number | null;
  final_value_toman: number | null; // gross mark-to-market in Toman
  final_net_value_toman: number | null; // after estimated sell fee
  pnl_toman: number | null;
  return_pct: number | null;
  max_drawdown_pct: number | null;
  curve: AlternativeAssetPoint[];
}

export interface BacktestRunResult {
  id: string;
  created_at: string;
  initial_capital_toman: number;
  construction_date: string;
  actual_construction_date: string;
  evaluation_date: string;
  actual_evaluation_date: string;
  trading_days_simulated: number;
  config: Required<BacktestStrategyConfig>;
  method_version: string;
  config_hash: string;
  data_mode: DataMode;

  // Performance summary
  final_portfolio_value_toman: number;
  final_net_liquidation_toman: number;
  total_pnl_toman: number;
  total_return_pct: number;
  total_buy_fees_toman: number;
  estimated_sell_fees_toman: number;
  remaining_cash_toman: number;

  // Benchmark comparison
  market_benchmark_return_pct: number;
  market_benchmark_label_fa: string;
  equal_weight_return_pct: number;
  cash_return_pct: number;
  excess_return_vs_market_pct: number;
  excess_return_vs_equal_pct: number;

  // Risk metrics
  max_drawdown_pct: number;
  volatility_annualized_pct: number | null;
  sharpe_ratio: number | null;
  sharpe_note_fa: string;
  best_stock: { symbol: string; name: string; return_pct: number } | null;
  worst_stock: { symbol: string; name: string; return_pct: number } | null;

  // Integrity & transparency
  point_in_time_pe_excluded: boolean;
  limitations_fa: string[];
  missing_datasets_fa: string[];

  // Detailed records
  portfolio_snapshot: PortfolioBuildResult;
  positions: BacktestPositionResult[];
  equity_curve: BacktestEquityPoint[];

  // Alternative investment benchmarks (USD, Gold instruments, Bitcoin)
  alternative_benchmarks?: AlternativeAssetBenchmark[];
  comparison_insights_fa?: string[];
}

export interface BacktestSummaryRecord {
  id: string;
  created_at: string;
  initial_capital_toman: number;
  construction_date: string;
  evaluation_date: string;
  total_return_pct: number;
  market_benchmark_return_pct: number;
  excess_return_vs_market_pct: number;
  max_drawdown_pct: number;
  position_count: number;
  data_mode: DataMode;
}
