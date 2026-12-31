import type {
  AdjustedBar,
  ApiEnvelope,
  EconomicObservation,
  EconomicSeriesMeta,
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

export interface HistoryPayload {
  ins_code: string;
  symbol: string;
  range: '3m' | '6m' | '1y';
  adjusted: boolean;
  basis: ReturnBasis;
  basis_note_fa: string | null;
  cpi_cutoff_date: string | null;
  truncated_for_cpi: boolean;
  has_adjustment_event: boolean;
  bars: AdjustedBar[];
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
  getHistory: (ins: string, range: '3m' | '6m' | '1y', adjusted: boolean, basis: ReturnBasis) =>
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
};
