import type { EconomicObservation } from '../shared/types.ts';

export type LiveTgjuSlug = 'price_dollar_rl' | 'geram18' | 'sekee';

const TGJU_URL_BY_SLUG: Record<LiveTgjuSlug, string> = {
  price_dollar_rl: 'https://api.tgju.org/v1/market/indicator/summary-table-data/price_dollar_rl',
  geram18: 'https://api.tgju.org/v1/market/indicator/summary-table-data/geram18',
  sekee: 'https://api.tgju.org/v1/market/indicator/summary-table-data/sekee',
};

const SERIES_ID_BY_SLUG: Record<LiveTgjuSlug, string> = {
  price_dollar_rl: 'usd_open',
  geram18: 'gold_18k_gram',
  sekee: 'gold_coin_emami',
};

const REQUEST_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; Boursino/1.0)',
  Accept: 'application/json',
};

function parsePositiveNumber(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? raw : null;
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[,\s٬،]/g, '').trim();
  const num = Number(cleaned);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function normalizeIsoDate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const m = raw.trim().match(/^(\d{4})[/-](\d{2})[/-](\d{2})$/);
  if (!m) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

function dedupeAndSort(obs: EconomicObservation[], maxRows = 600): EconomicObservation[] {
  const byDate = new Map<string, EconomicObservation>();
  for (const o of obs) {
    byDate.set(o.observed_date, o);
  }
  return [...byDate.values()]
    .sort((a, b) => a.observed_date.localeCompare(b.observed_date))
    .slice(-maxRows);
}

/**
 * Fetches real Iranian market daily history from TGJU public indicator endpoint.
 * Format: [open, low, high, close, change_html, pct_html, gregorian_date, jalali_date]
 * All TGJU values are natively in Iranian Rial.
 */
export async function fetchTgjuSeries(
  slug: LiveTgjuSlug,
  length = 450,
): Promise<{ seriesId: string; source: string; observations: EconomicObservation[] }> {
  const baseUrl = TGJU_URL_BY_SLUG[slug];
  const seriesId = SERIES_ID_BY_SLUG[slug];
  const url = `${baseUrl}?start=0&length=${Math.max(10, Math.min(800, Math.floor(length)))}`;

  const res = await fetch(url, {
    headers: REQUEST_HEADERS,
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) {
    throw new Error(`TGJU ${slug} HTTP ${res.status}`);
  }
  const body = (await res.json()) as { data?: unknown[] };
  if (!Array.isArray(body.data) || body.data.length === 0) {
    throw new Error(`TGJU ${slug} returned empty data`);
  }

  const fetchedAt = new Date().toISOString();
  const parsed: EconomicObservation[] = [];

  for (const row of body.data) {
    if (!Array.isArray(row) || row.length < 7) continue;
    const close = parsePositiveNumber(row[3]);
    const isoDate = normalizeIsoDate(row[6]);
    if (!close || !isoDate) continue;

    parsed.push({
      series_id: seriesId,
      observed_date: isoDate,
      published_at: isoDate,
      fetched_at: fetchedAt,
      value: Math.round(close),
      source: 'tgju.org (live)',
    });
  }

  const observations = dedupeAndSort(parsed);
  if (observations.length < 10) {
    throw new Error(`TGJU ${slug} parsed insufficient valid rows (${observations.length})`);
  }
  return { seriesId, source: 'tgju.org (live)', observations };
}

/**
 * Fetches real daily BTC/USD historical prices using keyless public exchange APIs:
 * 1) Coinbase Exchange public daily candles (primary)
 * 2) CoinGecko public market_chart (fallback 1)
 * 3) Kraken public OHLC (fallback 2)
 */
export async function fetchBtcUsdDaily(): Promise<{
  seriesId: string;
  source: string;
  observations: EconomicObservation[];
}> {
  const fetchedAt = new Date().toISOString();
  const errors: string[] = [];

  // 1) Coinbase Exchange public API (350 daily OHLCV candles, no key)
  try {
    const res = await fetch('https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=86400', {
      headers: REQUEST_HEADERS,
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = (await res.json()) as unknown[];
    if (!Array.isArray(rows) || rows.length < 10) throw new Error('empty candles');

    const parsed: EconomicObservation[] = [];
    for (const r of rows) {
      if (!Array.isArray(r) || r.length < 5) continue;
      const tsSec = Number(r[0]);
      const close = parsePositiveNumber(r[4]);
      if (!Number.isFinite(tsSec) || !close) continue;
      const isoDate = new Date(tsSec * 1000).toISOString().slice(0, 10);
      parsed.push({
        series_id: 'btc_usd',
        observed_date: isoDate,
        published_at: isoDate,
        fetched_at: fetchedAt,
        value: Number(close.toFixed(2)),
        source: 'coinbase.com (live)',
      });
    }
    const observations = dedupeAndSort(parsed);
    if (observations.length >= 10) {
      return { seriesId: 'btc_usd', source: 'coinbase.com (live)', observations };
    }
    throw new Error(`insufficient rows (${observations.length})`);
  } catch (e) {
    errors.push(`coinbase: ${e instanceof Error ? e.message : 'failed'}`);
  }

  // 2) CoinGecko public API fallback (365 daily prices, no key)
  try {
    const res = await fetch(
      'https://api.coingecko.com/api/v3/coins/bitcoin/market_chart?vs_currency=usd&days=365&interval=daily',
      { headers: REQUEST_HEADERS, signal: AbortSignal.timeout(9000) },
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json()) as { prices?: unknown[] };
    if (!Array.isArray(body.prices) || body.prices.length < 10) throw new Error('empty prices');

    const parsed: EconomicObservation[] = [];
    for (const r of body.prices) {
      if (!Array.isArray(r) || r.length < 2) continue;
      const tsMs = Number(r[0]);
      const price = parsePositiveNumber(r[1]);
      if (!Number.isFinite(tsMs) || !price) continue;
      const isoDate = new Date(tsMs).toISOString().slice(0, 10);
      parsed.push({
        series_id: 'btc_usd',
        observed_date: isoDate,
        published_at: isoDate,
        fetched_at: fetchedAt,
        value: Number(price.toFixed(2)),
        source: 'coingecko.com (live)',
      });
    }
    const observations = dedupeAndSort(parsed);
    if (observations.length >= 10) {
      return { seriesId: 'btc_usd', source: 'coingecko.com (live)', observations };
    }
    throw new Error(`insufficient rows (${observations.length})`);
  } catch (e) {
    errors.push(`coingecko: ${e instanceof Error ? e.message : 'failed'}`);
  }

  // 3) Kraken public API fallback
  try {
    const res = await fetch('https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=1440', {
      headers: REQUEST_HEADERS,
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json()) as { result?: { XXBTZUSD?: unknown[] } };
    const rows = body.result?.XXBTZUSD;
    if (!Array.isArray(rows) || rows.length < 10) throw new Error('empty candles');

    const parsed: EconomicObservation[] = [];
    for (const r of rows) {
      if (!Array.isArray(r) || r.length < 5) continue;
      const tsSec = Number(r[0]);
      const close = parsePositiveNumber(r[4]);
      if (!Number.isFinite(tsSec) || !close) continue;
      const isoDate = new Date(tsSec * 1000).toISOString().slice(0, 10);
      parsed.push({
        series_id: 'btc_usd',
        observed_date: isoDate,
        published_at: isoDate,
        fetched_at: fetchedAt,
        value: Number(close.toFixed(2)),
        source: 'kraken.com (live)',
      });
    }
    const observations = dedupeAndSort(parsed);
    if (observations.length >= 10) {
      return { seriesId: 'btc_usd', source: 'kraken.com (live)', observations };
    }
    throw new Error(`insufficient rows (${observations.length})`);
  } catch (e) {
    errors.push(`kraken: ${e instanceof Error ? e.message : 'failed'}`);
  }

  throw new Error(`All BTC/USD sources failed (${errors.join('; ')})`);
}

export interface LiveAssetSyncSummary {
  series_id: string;
  ok: boolean;
  source: string | null;
  count: number;
  latest_date: string | null;
  latest_value: number | null;
  error?: string;
}

export interface LiveAssetsBatchResult {
  synced_at: string;
  ok_count: number;
  failed_count: number;
  items: {
    seriesId: string;
    source: string;
    observations: EconomicObservation[];
  }[];
  summary: LiveAssetSyncSummary[];
}

export async function fetchAllLiveAlternativeAssets(): Promise<LiveAssetsBatchResult> {
  const jobs = [
    { id: 'usd_open', run: () => fetchTgjuSeries('price_dollar_rl', 450) },
    { id: 'gold_18k_gram', run: () => fetchTgjuSeries('geram18', 450) },
    { id: 'gold_coin_emami', run: () => fetchTgjuSeries('sekee', 450) },
    { id: 'btc_usd', run: () => fetchBtcUsdDaily() },
  ];

  const settled = await Promise.allSettled(jobs.map((j) => j.run()));
  const items: LiveAssetsBatchResult['items'] = [];
  const summary: LiveAssetSyncSummary[] = [];
  let okCount = 0;
  let failedCount = 0;

  settled.forEach((res, idx) => {
    const id = jobs[idx].id;
    if (res.status === 'fulfilled') {
      const { seriesId, source, observations } = res.value;
      const last = observations[observations.length - 1];
      items.push({ seriesId, source, observations });
      summary.push({
        series_id: seriesId,
        ok: true,
        source,
        count: observations.length,
        latest_date: last?.observed_date ?? null,
        latest_value: last?.value ?? null,
      });
      okCount++;
    } else {
      failedCount++;
      summary.push({
        series_id: id,
        ok: false,
        source: null,
        count: 0,
        latest_date: null,
        latest_value: null,
        error: res.reason instanceof Error ? res.reason.message : 'fetch failed',
      });
    }
  });

  return {
    synced_at: new Date().toISOString(),
    ok_count: okCount,
    failed_count: failedCount,
    items,
    summary,
  };
}
