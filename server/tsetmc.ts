import type { DailyBar, MarketCode, MarketOverviewRecord } from '../shared/types.ts';

const TSETMC_BASE = 'https://cdn.tsetmc.com/api';
const REQUEST_TIMEOUT_MS = 10_000;

const BROWSER_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'fa-IR,fa;q=0.9,en-US;q=0.8,en;q=0.7',
  Referer: 'https://tsetmc.com/',
};

function dEvenToIso(dEven: number | string | undefined): string | null {
  const s = String(dEven ?? '').trim();
  if (!/^\d{8}$/.test(s)) return null;
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
}

function isoToJalaliShort(isoDate: string): string {
  try {
    const dt = new Date(`${isoDate}T12:00:00Z`);
    const parts = new Intl.DateTimeFormat('en-US-u-ca-persian', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(dt);
    const y = parts.find((p) => p.type === 'year')?.value || '';
    const m = parts.find((p) => p.type === 'month')?.value || '';
    const d = parts.find((p) => p.type === 'day')?.value || '';
    return y && m && d ? `${y}/${m}/${d}` : isoDate;
  } catch {
    return isoDate;
  }
}

export class TsetmcFetchError extends Error {
  readonly code: string;
  readonly httpStatus?: number;
  constructor(message: string, code = 'SOURCE_UNREACHABLE', httpStatus?: number) {
    super(message);
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

async function fetchTsetmcJson<T>(relativePath: string): Promise<T> {
  // Strictly allow only fixed cdn.tsetmc.com API paths (no SSRF).
  const url = `${TSETMC_BASE}${relativePath}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'GET',
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    const e = err as Error & { cause?: { code?: string }; name?: string };
    if (e.name === 'TimeoutError' || e.name === 'AbortError') {
      throw new TsetmcFetchError(`زمان اتصال به cdn.tsetmc.com به پایان رسید (Timeout ${REQUEST_TIMEOUT_MS / 1000}s).`, 'TIMEOUT');
    }
    const causeCode = e.cause?.code ? ` (${e.cause.code})` : '';
    throw new TsetmcFetchError(`خطای شبکه در اتصال به cdn.tsetmc.com: ${e.message}${causeCode}`, 'SOURCE_UNREACHABLE');
  }

  if (res.status === 429) {
    throw new TsetmcFetchError('درخواست بیش از حد مجاز (HTTP 429). لطفاً چند دقیقه بعد دوباره تلاش کنید.', 'RATE_LIMITED', 429);
  }
  if (!res.ok) {
    throw new TsetmcFetchError(
      `سرور TSETMC پاسخ ناموفق داد (HTTP ${res.status} ${res.statusText}).`,
      res.status === 403 ? 'FORBIDDEN' : 'HTTP_ERROR',
      res.status,
    );
  }

  try {
    return (await res.json()) as T;
  } catch {
    throw new TsetmcFetchError('پاسخ دریافتی از TSETMC قالب JSON معتبر نداشت.', 'BAD_PAYLOAD');
  }
}

interface TsetmcOverviewRaw {
  marketOverview?: {
    indexLastValue?: number;
    indexChange?: number;
    indexEqualWeightedLastValue?: number;
    indexEqualWeightedChange?: number;
    marketValue?: number;
    marketActivityQTotTran?: number;
    marketActivityQTotCap?: number;
    marketActivityZTotTran?: number;
    marketStateTitle?: string;
    lastDataDEven?: number;
  };
}

export async function fetchLiveMarketOverview(market: MarketCode): Promise<MarketOverviewRecord> {
  const flow = market === 'bourse' ? 1 : 2;
  const payload = await fetchTsetmcJson<TsetmcOverviewRaw>(`/MarketData/GetMarketOverview/${flow}`);
  const ov = payload.marketOverview;
  if (!ov || typeof ov.indexLastValue !== 'number' || ov.indexLastValue <= 0) {
    throw new TsetmcFetchError('ساختار پاسخ نمای بازار TSETMC نامعتبر است.', 'BAD_PAYLOAD');
  }

  const prevIndex = ov.indexLastValue - (ov.indexChange ?? 0);
  const indexChangePct = prevIndex > 0 ? ((ov.indexChange ?? 0) / prevIndex) * 100 : 0;

  const eqVal = ov.indexEqualWeightedLastValue ?? 0;
  const prevEq = eqVal - (ov.indexEqualWeightedChange ?? 0);
  const eqChangePct = prevEq > 0 ? ((ov.indexEqualWeightedChange ?? 0) / prevEq) * 100 : 0;

  const sessionDate = dEvenToIso(ov.lastDataDEven) || new Date().toISOString().slice(0, 10);

  return {
    market,
    session_date: sessionDate,
    index: ov.indexLastValue,
    index_change_pct: Number(indexChangePct.toFixed(2)),
    equal_weight_index: eqVal,
    equal_weight_change_pct: Number(eqChangePct.toFixed(2)),
    value: Math.round(ov.marketActivityQTotCap ?? 0),
    volume: Math.round(ov.marketActivityQTotTran ?? 0),
    trades: Math.round(ov.marketActivityZTotTran ?? 0),
    market_state: ov.marketStateTitle?.trim() || 'نامشخص',
    fetched_at: new Date().toISOString(),
  };
}

interface TsetmcDailyRow {
  dEven?: number;
  priceFirst?: number;
  priceMax?: number;
  priceMin?: number;
  pClosing?: number;
  pDrCotVal?: number;
  priceYesterday?: number;
  qTotTran5J?: number;
  qTotCap?: number;
  zTotTran?: number;
}

interface TsetmcDailyResponse {
  closingPriceDaily?: TsetmcDailyRow[];
}

export async function fetchLiveDailyHistory(insCode: string, limit = 400): Promise<DailyBar[]> {
  if (!/^\d{5,25}$/.test(insCode)) {
    throw new TsetmcFetchError('شناسه ins_code نامعتبر است.', 'INVALID_INS_CODE');
  }
  const safeLimit = Math.min(Math.max(10, Math.floor(limit)), 500);
  const payload = await fetchTsetmcJson<TsetmcDailyResponse>(
    `/ClosingPrice/GetClosingPriceDailyList/${insCode}/${safeLimit}`,
  );
  const rows = payload.closingPriceDaily;
  if (!Array.isArray(rows) || rows.length === 0) {
    return [];
  }

  const fetchedAt = new Date().toISOString();
  const bars: DailyBar[] = [];

  for (const r of rows) {
    const iso = dEvenToIso(r.dEven);
    if (!iso) continue;
    const close = Number(r.pClosing ?? 0);
    const yesterday = Number(r.priceYesterday ?? 0);
    const changePct = yesterday > 0 ? ((close - yesterday) / yesterday) * 100 : 0;

    bars.push({
      ins_code: insCode,
      date: iso,
      jdate: isoToJalaliShort(iso),
      open: Number(r.priceFirst ?? close),
      high: Number(r.priceMax ?? close),
      low: Number(r.priceMin ?? close),
      close,
      last: Number(r.pDrCotVal ?? close),
      volume: Math.round(Number(r.qTotTran5J ?? 0)),
      value: Math.round(Number(r.qTotCap ?? 0)),
      trades: Math.round(Number(r.zTotTran ?? 0)),
      change_pct: Number(changePct.toFixed(2)),
      fetched_at: fetchedAt,
    });
  }

  return bars.sort((a, b) => a.date.localeCompare(b.date));
}
