import type {
  AdjustedBar,
  ApiEnvelope,
  BacktestRunResult,
  BacktestStrategyConfig,
  BacktestSummaryRecord,
  EconomicObservation,
  EconomicSeriesMeta,
  HistoryRange,
  HistoryRangeAvailability,
  Instrument,
  MarketContextPayload,
  MarketEvent,
  MarketOverviewPayload,
  MethodPayload,
  PortfolioBuildResult,
  QuarantineRecord,
  ReturnBasis,
  ScoreResult,
  Snapshot,
  StockScoreHistoryPoint,
  SyncRunState,
} from '../../shared/types.ts';

async function requestJson<T>(url: string, init?: RequestInit): Promise<ApiEnvelope<T>> {
  const res = await fetch(url, init);
  const body = await res.json();
  if (!res.ok) {
    const msg = body?.error?.message_fa || 'خطا در ارتباط با سرور';
    const err = new Error(msg) as Error & { code?: string; status?: number };
    err.code = body?.error?.code || 'API_ERROR';
    err.status = res.status;
    throw err;
  }
  return body as ApiEnvelope<T>;
}

const MUTATION_HEADERS = {
  'Content-Type': 'application/json',
  'X-Boursino': '1',
};

export interface InstrumentSearchHit {
  ins_code: string;
  symbol: string;
  name: string;
  industry: string;
  market: 'bourse' | 'fara';
  is_reference: boolean;
  close: number | null;
  change_pct: number;
  score: number | null;
  rank: number | null;
}

export type { HistoryRange };

export interface HistoryPayload {
  ins_code: string;
  symbol: string;
  range: HistoryRange;
  adjusted: boolean;
  basis: ReturnBasis;
  basis_note_fa: string | null;
  cpi_cutoff_date: string | null;
  truncated_for_cpi: boolean;
  has_adjustment_event: boolean;
  available_sessions?: number;
  earliest_date?: string | null;
  latest_date?: string | null;
  period_return_pct?: number | null;
  max_price?: number | null;
  min_price?: number | null;
  avg_volume?: number | null;
  total_volume?: number;
  missing_history_note_fa?: string | null;
  available_ranges?: HistoryRangeAvailability[];
  aggregated?: boolean;
  aggregation_interval?: 'daily' | 'weekly';
  raw_bar_count?: number;
  displayed_bar_count?: number;
  bars: AdjustedBar[];
}

export interface BacktestListPayload {
  runs: BacktestSummaryRecord[];
  available_date_bounds: {
    min_date: string | null;
    recommended_min_construction_date: string | null;
    max_date: string | null;
    total_sessions: number;
  };
  defaults: Required<BacktestStrategyConfig>;
}

export interface AssetChartItem {
  id: string;
  title_fa: string;
  unit_fa: string;
  source: string;
  is_live: boolean;
  latest_date: string | null;
  latest_value: number | null;
  latest_usd_value?: number | null;
  change_pct: number | null;
  points: { date: string; value: number }[];
  usd_points?: { date: string; value: number }[];
}

export interface AssetChartsPayload {
  range: '1w' | '1m' | '3m' | '6m' | '1y' | 'all';
  assets: AssetChartItem[];
}

export interface RankingsPayload {
  total: number;
  page: number;
  size: number;
  industries: string[];
  scored_count: number;
  unscored_count: number;
  items: ScoreResult[];
}

export const api = {
  getHealth: () =>
    requestJson<{ status: string; database: string; mcp_status: string; source_status: string }>('/api/health'),
  getOverview: () => requestJson<MarketOverviewPayload>('/api/market/overview'),
  getContext: () => requestJson<MarketContextPayload>('/api/market/context'),
  searchInstruments: (q: string, limit = 15) =>
    requestJson<InstrumentSearchHit[]>(`/api/instruments?q=${encodeURIComponent(q)}&limit=${limit}`),
  getInstrument: (ins: string) =>
    requestJson<{ instrument: Instrument; snapshot: Snapshot | null; events: MarketEvent[] }>(
      `/api/instruments/${encodeURIComponent(ins)}`,
    ),
  getHistory: (ins: string, range: HistoryRange, adjusted: boolean, basis: ReturnBasis) =>
    requestJson<HistoryPayload>(
      `/api/instruments/${encodeURIComponent(ins)}/history?range=${range}&adjusted=${adjusted}&basis=${basis}`,
    ),
  getAnalysis: (ins: string) =>
    requestJson<{
      is_reference: boolean;
      message_fa?: string;
      analysis: ScoreResult | null;
      score_history: StockScoreHistoryPoint[];
    }>(`/api/instruments/${encodeURIComponent(ins)}/analysis`),
  refreshInstrument: (ins: string) =>
    requestJson<{
      refreshed: boolean;
      warning_fa?: string;
      analysis: ScoreResult | null;
      score_history: StockScoreHistoryPoint[];
    }>(`/api/instruments/${encodeURIComponent(ins)}/refresh`, {
      method: 'POST',
      headers: MUTATION_HEADERS,
    }),
  getRankings: (params: URLSearchParams) => requestJson<RankingsPayload>(`/api/rankings?${params.toString()}`),
  compare: (codes: string[]) =>
    requestJson<{ items: ScoreResult[] }>(`/api/compare?symbols=${encodeURIComponent(codes.join(','))}`),
  getEconomySeries: () => requestJson<EconomicSeriesMeta[]>('/api/economy/series'),
  getEconomySeriesDetail: (id: string) =>
    requestJson<{ meta: EconomicSeriesMeta; observations: EconomicObservation[] }>(
      `/api/economy/series/${encodeURIComponent(id)}`,
    ),
  importEconomyCsv: (series_id: string, csv: string) =>
    requestJson<{ series_id: string; parsed_rows: number; added: number; skipped_duplicates: number; message_fa: string }>(
      '/api/economy/import',
      {
        method: 'POST',
        headers: MUTATION_HEADERS,
        body: JSON.stringify({ series_id, csv }),
      },
    ),
  getEvents: () => requestJson<MarketEvent[]>('/api/events'),
  createEvent: (payload: {
    date: string;
    type: MarketEvent['type'];
    affected_industries: string[];
    summary_fa: string;
    source_url: string;
    entered_by: string;
  }) =>
    requestJson<MarketEvent>('/api/events', {
      method: 'POST',
      headers: MUTATION_HEADERS,
      body: JSON.stringify(payload),
    }),
  triggerSync: () =>
    requestJson<SyncRunState>('/api/sync', {
      method: 'POST',
      headers: MUTATION_HEADERS,
    }),
  getMethod: () => requestJson<MethodPayload>('/api/method'),
  getQuarantine: () => requestJson<QuarantineRecord[]>('/api/quality/quarantine'),
  buildPortfolio: (budget_toman: number) =>
    requestJson<PortfolioBuildResult>('/api/portfolio/build', {
      method: 'POST',
      headers: MUTATION_HEADERS,
      body: JSON.stringify({ budget_toman }),
    }),
  listBacktests: () => requestJson<BacktestListPayload>('/api/backtests'),
  getBacktest: (id: string) => requestJson<BacktestRunResult>(`/api/backtests/${encodeURIComponent(id)}`),
  runBacktest: (payload: {
    initial_capital_toman: number;
    construction_date: string;
    evaluation_date: string;
    strategy?: BacktestStrategyConfig;
  }) =>
    requestJson<BacktestRunResult>('/api/backtests/run', {
      method: 'POST',
      headers: MUTATION_HEADERS,
      body: JSON.stringify(payload),
    }),
  deleteBacktest: (id: string) =>
    requestJson<{ deleted: boolean; id: string }>(`/api/backtests/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: MUTATION_HEADERS,
    }),
  getAssetCharts: (range: '1w' | '1m' | '3m' | '6m' | '1y' | 'all' = '6m') =>
    requestJson<AssetChartsPayload>(`/api/economy/asset-charts?range=${range}`),
  syncEconomyAssets: () =>
    requestJson<{
      synced_at: string;
      ok_count: number;
      failed_count: number;
      message_fa: string;
    }>('/api/economy/sync', {
      method: 'POST',
      headers: MUTATION_HEADERS,
    }),
};
