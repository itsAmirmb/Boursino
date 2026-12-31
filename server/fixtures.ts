import type {
  DailyBar,
  EconomicObservation,
  EconomicSeriesMeta,
  Instrument,
  MarketCode,
  MarketEvent,
  MarketOverviewRecord,
  QuarantineRecord,
  Snapshot,
} from '../shared/types.ts';
import { normalizePersianText } from '../shared/normalize.ts';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function toJalaliShort(isoDate: string): string {
  try {
    const dt = new Date(isoDate + 'T12:00:00Z');
    const parts = new Intl.DateTimeFormat('en-US-u-ca-persian', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(dt);
    const y = parts.find((p) => p.type === 'year')?.value || '1405';
    const m = parts.find((p) => p.type === 'month')?.value || '01';
    const d = parts.find((p) => p.type === 'day')?.value || '01';
    return `${y}/${m}/${d}`;
  } catch {
    return isoDate;
  }
}

/**
 * Generates Tehran Stock Exchange trading dates (Saturday=6 through Wednesday=3)
 * excluding the documented 80-day 2026 closure (2026-02-28 to 2026-05-19).
 */
export function generateTradingDates(endIso: string, count: number): string[] {
  const dates: string[] = [];
  const cursor = new Date(endIso + 'T00:00:00Z');
  while (dates.length < count) {
    const iso = cursor.toISOString().slice(0, 10);
    const dow = cursor.getUTCDay(); // 0=Sun,1=Mon,2=Tue,3=Wed,4=Thu,5=Fri,6=Sat
    const isTradingDow = dow === 6 || dow === 0 || dow === 1 || dow === 2 || dow === 3;
    const inClosure = iso >= '2026-02-28' && iso <= '2026-05-18';
    if (isTradingDow && !inClosure) {
      dates.push(iso);
    }
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return dates.reverse();
}

interface StockSeedSpec {
  ins_code: string;
  symbol: string;
  name: string;
  industry: string;
  market: MarketCode;
  basePrice: number;
  drift: number;
  vol: number;
  avgValBillionRial: number;
  pe: number | null;
  eps: number | null;
  sessionsCount: number;
  capitalIncreaseAtIdx?: number; // drops raw price by 0.65 while change_pct reflects true move
  queue?: 'buy' | 'sell';
  halted?: boolean;
  is_reference?: boolean;
  seed: number;
}

const STOCK_SPECS: StockSeedSpec[] = [
  // فلزات اساسی (6 peers >= 5 => industry relative strength & P/E active)
  { ins_code: '46348559193224090', symbol: 'فولاد', name: 'فولاد مبارکه اصفهان', industry: 'فلزات اساسی', market: 'bourse', basePrice: 4120, drift: 0.0022, vol: 0.021, avgValBillionRial: 4200, pe: 6.4, eps: 644, sessionsCount: 280, capitalIncreaseAtIdx: 210, seed: 101 },
  { ins_code: '35425587644337450', symbol: 'فملی', name: 'ملی صنایع مس ایران', industry: 'فلزات اساسی', market: 'bourse', basePrice: 8250, drift: 0.0027, vol: 0.022, avgValBillionRial: 5100, pe: 7.1, eps: 1162, sessionsCount: 280, queue: 'buy', seed: 102 },
  { ins_code: '22811176775480091', symbol: 'فخوز', name: 'فولاد خوزستان', industry: 'فلزات اساسی', market: 'bourse', basePrice: 3180, drift: 0.0014, vol: 0.024, avgValBillionRial: 1650, pe: 8.2, eps: 388, sessionsCount: 280, seed: 103 },
  { ins_code: '63917421733088077', symbol: 'کاوه', name: 'فولاد کاوه جنوب کیش', industry: 'فلزات اساسی', market: 'bourse', basePrice: 2890, drift: 0.0018, vol: 0.023, avgValBillionRial: 1200, pe: 5.9, eps: 490, sessionsCount: 280, seed: 104 },
  { ins_code: '2400322364771558', symbol: 'ذوب', name: 'ذوب آهن اصفهان', industry: 'فلزات اساسی', market: 'bourse', basePrice: 1240, drift: -0.0009, vol: 0.028, avgValBillionRial: 980, pe: -4.2, eps: -295, sessionsCount: 280, queue: 'sell', seed: 105 },
  { ins_code: '33241566778899001', symbol: 'فخاس', name: 'فولاد خراسان', industry: 'فلزات اساسی', market: 'bourse', basePrice: 3650, drift: 0.0011, vol: 0.020, avgValBillionRial: 840, pe: 7.5, eps: 487, sessionsCount: 280, seed: 106 },

  // فرآورده‌های نفتی و پتروشیمی (5 peers >= 5 => industry relative strength & P/E active)
  { ins_code: '55254206302462116', symbol: 'شپنا', name: 'پالایش نفت اصفهان', industry: 'پتروشیمی و پالایشی', market: 'bourse', basePrice: 5420, drift: 0.0020, vol: 0.022, avgValBillionRial: 3400, pe: 5.3, eps: 1022, sessionsCount: 280, seed: 201 },
  { ins_code: '7745894403636165', symbol: 'شتران', name: 'پالایش نفت تهران', industry: 'پتروشیمی و پالایشی', market: 'bourse', basePrice: 3980, drift: 0.0016, vol: 0.023, avgValBillionRial: 2950, pe: null, eps: null, sessionsCount: 280, seed: 202 }, // Missing EPS test case!
  { ins_code: '2792208866509311', symbol: 'شبندر', name: 'پالایش نفت بندرعباس', industry: 'پتروشیمی و پالایشی', market: 'bourse', basePrice: 4610, drift: 0.0024, vol: 0.024, avgValBillionRial: 2700, pe: 6.0, eps: 768, sessionsCount: 280, seed: 203 },
  { ins_code: '44891482026867833', symbol: 'فارس', name: 'صنایع پتروشیمی خلیج فارس', industry: 'پتروشیمی و پالایشی', market: 'bourse', basePrice: 12800, drift: 0.0017, vol: 0.019, avgValBillionRial: 3150, pe: 8.8, eps: 1455, sessionsCount: 280, seed: 204 },
  { ins_code: '40564785774820681', symbol: 'نوری', name: 'پتروشیمی نوری', industry: 'پتروشیمی و پالایشی', market: 'bourse', basePrice: 19400, drift: 0.0025, vol: 0.020, avgValBillionRial: 1850, pe: 6.2, eps: 3129, sessionsCount: 280, seed: 205 },

  // بانک‌ها و مؤسسات اعتباری (4 peers < 5 => demonstrates graceful industry fallback)
  { ins_code: '778253364357513', symbol: 'وبملت', name: 'بانک ملت', industry: 'بانک‌ها و مؤسسات', market: 'bourse', basePrice: 2860, drift: 0.0021, vol: 0.024, avgValBillionRial: 3800, pe: 4.9, eps: 584, sessionsCount: 280, seed: 301 },
  { ins_code: '65883838195688438', symbol: 'وتجارت', name: 'بانک تجارت', industry: 'بانک‌ها و مؤسسات', market: 'bourse', basePrice: 1410, drift: 0.0013, vol: 0.026, avgValBillionRial: 2450, pe: 5.8, eps: 243, sessionsCount: 280, seed: 302 },
  { ins_code: '25244329144808274', symbol: 'وبصادر', name: 'بانک صادرات ایران', industry: 'بانک‌ها و مؤسسات', market: 'bourse', basePrice: 1090, drift: 0.0006, vol: 0.027, avgValBillionRial: 1900, pe: 6.7, eps: 163, sessionsCount: 280, seed: 303 },
  { ins_code: '17914401175772326', symbol: 'وپاسار', name: 'بانک پاسارگاد', industry: 'بانک‌ها و مؤسسات', market: 'bourse', basePrice: 3320, drift: 0.0019, vol: 0.019, avgValBillionRial: 1350, pe: 5.4, eps: 615, sessionsCount: 280, seed: 304 },

  // خودرو و ساخت قطعات
  { ins_code: '65883838195699100', symbol: 'خودرو', name: 'ایران خودرو', industry: 'خودرو و ساخت قطعات', market: 'bourse', basePrice: 2450, drift: -0.0004, vol: 0.031, avgValBillionRial: 3600, pe: -3.5, eps: -700, sessionsCount: 280, seed: 401 }, // Negative EPS test case!
  { ins_code: '44891482026899200', symbol: 'خساپا', name: 'سایپا', industry: 'خودرو و ساخت قطعات', market: 'bourse', basePrice: 1860, drift: -0.0007, vol: 0.032, avgValBillionRial: 2200, pe: -2.8, eps: -664, sessionsCount: 280, seed: 402 },
  { ins_code: '51902344112233445', symbol: 'خپارس', name: 'پارس خودرو', industry: 'خودرو و ساخت قطعات', market: 'bourse', basePrice: 1510, drift: 0.0004, vol: 0.029, avgValBillionRial: 640, pe: 11.4, eps: 132, sessionsCount: 280, seed: 403 },

  // دارویی و معدنی و فرابورس (includes ineligible edge cases!)
  { ins_code: '31245678901234567', symbol: 'برکت', name: 'گروه دارویی برکت', industry: 'مواد و محصولات دارویی', market: 'bourse', basePrice: 4180, drift: 0.0010, vol: 0.025, avgValBillionRial: 920, pe: 9.2, eps: 454, sessionsCount: 280, seed: 501 },
  { ins_code: '91234567890123456', symbol: 'آریا', name: 'پلیمر آریا ساسول', industry: 'کانی و شیمیایی فرابورس', market: 'fara', basePrice: 24500, drift: 0.0023, vol: 0.018, avgValBillionRial: 1450, pe: 6.8, eps: 3603, sessionsCount: 280, seed: 502 },
  { ins_code: '82345678901234567', symbol: 'کگهر', name: 'سنگ آهن گهرزمین', industry: 'کانی‌های فلزی', market: 'fara', basePrice: 6890, drift: 0.0018, vol: 0.021, avgValBillionRial: 1100, pe: 7.4, eps: 931, sessionsCount: 280, seed: 503 },
  { ins_code: '73456789012345678', symbol: 'آبادا', name: 'تولید نیروی برق آبادان', industry: 'نیروگاهی فرابورس', market: 'fara', basePrice: 5400, drift: 0.0009, vol: 0.022, avgValBillionRial: 410, pe: 7.9, eps: 684, sessionsCount: 84, seed: 504 }, // Ineligible: < 120 sessions
  { ins_code: '64567890123456789', symbol: 'کپشیر', name: 'پشم شیشه ایران', industry: 'کانی‌های غیرفلزی', market: 'fara', basePrice: 9120, drift: 0.0002, vol: 0.019, avgValBillionRial: 4.5, pe: 10.5, eps: 868, sessionsCount: 220, seed: 505 }, // Ineligible: median value < 10B rial

  // Reference Gold Instruments (ECO-FR-07: never ranked!)
  { ins_code: '99112233445566771', symbol: 'عیار', name: 'صندوق طلای عیار مفید', industry: 'صندوق کالایی (مرجع طلا)', market: 'fara', basePrice: 78500, drift: 0.0029, vol: 0.016, avgValBillionRial: 6200, pe: null, eps: null, sessionsCount: 280, is_reference: true, seed: 901 },
  { ins_code: '99112233445566772', symbol: 'کهربا', name: 'صندوق طلای کهربا', industry: 'صندوق کالایی (مرجع طلا)', market: 'fara', basePrice: 64200, drift: 0.0028, vol: 0.017, avgValBillionRial: 3900, pe: null, eps: null, sessionsCount: 280, is_reference: true, seed: 902 },
];

export interface GeneratedFixtureDataset {
  sessionDate: string;
  fetchedAt: string;
  marketDates: string[];
  instruments: Instrument[];
  barsByIns: Map<string, DailyBar[]>;
  snapshotsByIns: Map<string, Snapshot>;
  overviews: MarketOverviewRecord[];
  seriesMeta: EconomicSeriesMeta[];
  observations: EconomicObservation[];
  events: MarketEvent[];
  quarantine: QuarantineRecord[];
}

export function buildFixtureDataset(): GeneratedFixtureDataset {
  const sessionDate = '2026-12-30';
  const fetchedAt = '2026-12-30T13:05:00+03:30';
  const marketDates = generateTradingDates(sessionDate, 280);

  const instruments: Instrument[] = [];
  const barsByIns = new Map<string, DailyBar[]>();
  const snapshotsByIns = new Map<string, Snapshot>();

  let totalBourseVal = 0;
  let totalBourseVol = 0;
  let totalBourseTrades = 0;
  let totalFaraVal = 0;
  let totalFaraVol = 0;
  let totalFaraTrades = 0;

  for (const spec of STOCK_SPECS) {
    const rng = mulberry32(spec.seed);
    instruments.push({
      ins_code: spec.ins_code,
      symbol: spec.symbol,
      symbol_norm: normalizePersianText(spec.symbol),
      name: spec.name,
      name_norm: normalizePersianText(spec.name),
      industry: spec.industry,
      market: spec.market,
      is_reference: spec.is_reference,
      updated_at: fetchedAt,
    });

    const datesForStock = marketDates.slice(-spec.sessionsCount);
    const bars: DailyBar[] = [];
    let price = spec.basePrice * 0.68;

    for (let i = 0; i < datesForStock.length; i++) {
      const date = datesForStock[i];
      const shock = (rng() - 0.48) * 2 * spec.vol;
      // Market regime: slightly stronger drift after reopening in May 2026
      const regimeBoost = date >= '2026-09-01' ? 0.0008 : 0;
      const pctMove = Math.max(-0.049, Math.min(0.049, spec.drift + regimeBoost + shock));
      const changePct = i === 0 ? 0 : Number((pctMove * 100).toFixed(2));

      // Apply capital increase raw price drop while preserving change_pct (tests adjust.ts!)
      const isCapInc = spec.capitalIncreaseAtIdx !== undefined && i === spec.capitalIncreaseAtIdx;
      const refPrev = isCapInc ? Math.round(price * 0.62) : price;
      const nextClose = Math.max(100, Math.round(refPrev * (1 + changePct / 100)));

      const spread = Math.max(0.004, Math.abs(pctMove) + rng() * 0.015);
      const rawOpen = Math.max(100, Math.round(refPrev * (1 + (rng() - 0.5) * spread)));
      const rawLast = Math.max(100, Math.round(nextClose * (1 + (rng() - 0.5) * 0.012)));
      const high = Math.max(rawOpen, rawLast, nextClose, Math.round(Math.max(rawOpen, nextClose) * (1 + rng() * 0.01)));
      const low = Math.min(rawOpen, rawLast, nextClose, Math.round(Math.min(rawOpen, nextClose) * (1 - rng() * 0.01)));

      const val = Math.round(spec.avgValBillionRial * 1_000_000_000 * (0.6 + rng() * 0.9));
      const volume = Math.max(1000, Math.round(val / nextClose));
      const trades = Math.max(25, Math.round((val / 35_000_000) * (0.7 + rng() * 0.6)));

      bars.push({
        ins_code: spec.ins_code,
        date,
        jdate: toJalaliShort(date),
        open: rawOpen,
        high,
        low,
        close: nextClose,
        last: rawLast,
        volume,
        value: val,
        trades,
        change_pct: changePct,
        fetched_at: fetchedAt,
      });

      price = nextClose;
    }

    barsByIns.set(spec.ins_code, bars);

    const latest = bars[bars.length - 1];
    const prev = bars[bars.length - 2] || latest;
    const realNetBias = (latest.change_pct >= 0 ? 1 : -1) * (0.04 + rng() * 0.14);
    const realBuy = Math.round(latest.value * (0.55 + realNetBias));
    const realSell = Math.round(latest.value * (0.55 - realNetBias));
    const highLimit = Math.round(prev.close * 1.05);
    const lowLimit = Math.round(prev.close * 0.95);

    const snap: Snapshot = {
      ins_code: spec.ins_code,
      session_date: sessionDate,
      last: spec.queue === 'buy' ? highLimit : spec.queue === 'sell' ? lowLimit : latest.last,
      close: latest.close,
      yesterday: prev.close,
      open: latest.open,
      high: latest.high,
      low: latest.low,
      volume: latest.volume,
      value: latest.value,
      trades: latest.trades,
      pe: spec.pe,
      eps: spec.eps,
      market_cap: latest.close * Math.round(spec.avgValBillionRial * 12_500_000),
      real_buy_value: realBuy,
      real_sell_value: realSell,
      legal_buy_value: Math.max(0, latest.value - realBuy),
      legal_sell_value: Math.max(0, latest.value - realSell),
      probable_buy_queue: spec.queue === 'buy',
      probable_sell_queue: spec.queue === 'sell',
      high_limit: highLimit,
      low_limit: lowLimit,
      is_halted: Boolean(spec.halted),
      fetched_at: fetchedAt,
    };
    snapshotsByIns.set(spec.ins_code, snap);

    if (!spec.is_reference) {
      if (spec.market === 'bourse') {
        totalBourseVal += snap.value;
        totalBourseVol += snap.volume;
        totalBourseTrades += snap.trades;
      } else {
        totalFaraVal += snap.value;
        totalFaraVol += snap.volume;
        totalFaraTrades += snap.trades;
      }
    }
  }

  const overviews: MarketOverviewRecord[] = [
    {
      market: 'bourse',
      session_date: sessionDate,
      index: 3_482_140,
      index_change_pct: 1.42,
      equal_weight_index: 984_620,
      equal_weight_change_pct: 0.94,
      value: totalBourseVal,
      volume: totalBourseVol,
      trades: totalBourseTrades,
      market_state: 'بسته (پایان معاملات)',
      fetched_at: fetchedAt,
    },
    {
      market: 'fara',
      session_date: sessionDate,
      index: 31_420,
      index_change_pct: 0.88,
      equal_weight_index: 189_540,
      equal_weight_change_pct: 0.61,
      value: totalFaraVal,
      volume: totalFaraVol,
      trades: totalFaraTrades,
      market_state: 'بسته (پایان معاملات)',
      fetched_at: fetchedAt,
    },
  ];

  // Economic series aligned with Dec 31, 2026 research table (marked data_mode: "test")
  const observations: EconomicObservation[] = [];
  const fxRng = mulberry32(777);
  let usdOpen = 1_960_000; // ramps smoothly to ~2,999,000 rial
  let usdOfficial = 1_450_000; // ramps smoothly to ~2,076,584 rial

  for (let i = 0; i < marketDates.length; i++) {
    const date = marketDates[i];
    const progress = i / (marketDates.length - 1);
    const targetOpen = 1_960_000 + progress * (2_999_000 - 1_960_000);
    const targetOff = 1_450_000 + progress * (2_076_584 - 1_450_000);
    usdOpen = Math.round(targetOpen * (1 + (fxRng() - 0.5) * 0.018));
    usdOfficial = Math.round(targetOff * (1 + (fxRng() - 0.5) * 0.004));
    if (i === marketDates.length - 1) {
      usdOpen = 2_999_000;
      usdOfficial = 2_076_584;
    }

    observations.push({
      series_id: 'usd_open',
      observed_date: date,
      published_at: date,
      fetched_at: fetchedAt,
      value: usdOpen,
      source: 'fixture:alanchand-ref',
    });
    observations.push({
      series_id: 'usd_official',
      observed_date: date,
      published_at: date,
      fetched_at: fetchedAt,
      value: usdOfficial,
      source: 'fixture:cbi-ref',
    });
  }

  // Monthly CPI index ending Nov 2026 (published Dec 20, 2026) — demonstrates strict non-extrapolation!
  const cpiMonthly: { date: string; pub: string; value: number; note?: string }[] = [
    { date: '2025-11-21', pub: '2025-12-20', value: 185.4 },
    { date: '2025-12-21', pub: '2026-01-19', value: 196.1 },
    { date: '2026-01-20', pub: '2026-02-19', value: 207.8 },
    { date: '2026-02-19', pub: '2026-03-20', value: 221.3 },
    { date: '2026-03-21', pub: '2026-04-20', value: 235.6 },
    { date: '2026-04-20', pub: '2026-05-19', value: 249.4 },
    { date: '2026-05-21', pub: '2026-06-20', value: 263.8 },
    { date: '2026-06-21', pub: '2026-07-21', value: 279.1 },
    { date: '2026-07-22', pub: '2026-08-21', value: 295.7 },
    { date: '2026-08-22', pub: '2026-09-21', value: 312.9 },
    { date: '2026-09-22', pub: '2026-10-21', value: 330.2 },
    { date: '2026-10-22', pub: '2026-11-20', value: 344.8, note: 'نسخه اولیه' },
    { date: '2026-10-22', pub: '2026-12-05', value: 346.1, note: 'بازنگری مرکز آمار (نگهداری هر دو نسخه)' },
    { date: '2026-11-21', pub: '2026-12-20', value: 361.3 }, // 361.3 / 185.4 - 1 = +94.9% YoY!
  ];
  for (const row of cpiMonthly) {
    observations.push({
      series_id: 'cpi_index',
      observed_date: row.date,
      published_at: row.pub,
      fetched_at: fetchedAt,
      value: row.value,
      source: 'fixture:sci-csv',
      revision_note: row.note,
    });
  }

  // Gold reference series from Ayar fund
  const ayarBars = barsByIns.get('99112233445566771') || [];
  for (const b of ayarBars) {
    observations.push({
      series_id: 'gold_ayar',
      observed_date: b.date,
      published_at: b.date,
      fetched_at: fetchedAt,
      value: b.close,
      source: 'fixture:tsetmc-gold-ref',
    });
  }

  const seriesMeta: EconomicSeriesMeta[] = [
    {
      id: 'usd_open',
      title_fa: 'نرخ دلار بازار آزاد',
      group: 'currency',
      unit: 'ریال',
      frequency: 'daily',
      source: 'fixture:alanchand-ref',
      source_url: 'https://alanchand.com/en/iran-official-exchange-rate',
      description_fa: 'لنگر اصلی انتظارات تورمی و نرخ جایگزینی در تحلیل بازار (داده آزمایشی منطبق بر گزارش ۳۱ دسامبر ۲۰۲۶).',
      latest_observed_date: sessionDate,
      latest_published_at: sessionDate,
      latest_value: 2_999_000,
      freshness: 'end_of_day',
      revision_count: 0,
    },
    {
      id: 'usd_official',
      title_fa: 'نرخ دلار رسمی (بانک مرکزی)',
      group: 'currency',
      unit: 'ریال',
      frequency: 'daily',
      source: 'fixture:cbi-ref',
      source_url: 'https://alanchand.com/en/iran-official-exchange-rate',
      description_fa: 'نرخ رسمی اعلامی جهت محاسبه شکاف دو‌نرخی (آزاد / رسمی − ۱).',
      latest_observed_date: sessionDate,
      latest_published_at: sessionDate,
      latest_value: 2_076_584,
      freshness: 'end_of_day',
      revision_count: 0,
    },
    {
      id: 'cpi_index',
      title_fa: 'شاخص بهای مصرف‌کننده (CPI)',
      group: 'inflation',
      unit: 'شاخص (ماهانه)',
      frequency: 'monthly',
      source: 'fixture:sci-csv',
      source_url: 'https://www.iranintl.com/en/202612296287',
      description_fa: 'هرگز برون‌یابی نمی‌شود؛ بازده واقعی فقط تا آخرین ماه منتشرشده محاسبه می‌گردد. بازنگری‌ها جداگانه نگهداری می‌شوند.',
      latest_observed_date: '2026-11-21',
      latest_published_at: '2026-12-20',
      latest_value: 361.3,
      freshness: 'end_of_day',
      revision_count: 1,
    },
    {
      id: 'gold_ayar',
      title_fa: 'مرجع طلای داخلی (صندوق عیار)',
      group: 'gold',
      unit: 'ریال',
      frequency: 'daily',
      source: 'fixture:tsetmc-gold-ref',
      description_fa: 'ابزار مرجع رقیب سهام؛ هیچ‌گاه در جدول رتبه‌بندی سهام قرار نمی‌گیرد (ECO-FR-07).',
      latest_observed_date: ayarBars[ayarBars.length - 1]?.date ?? sessionDate,
      latest_published_at: ayarBars[ayarBars.length - 1]?.date ?? sessionDate,
      latest_value: ayarBars[ayarBars.length - 1]?.close ?? 78500,
      freshness: 'end_of_day',
      revision_count: 0,
    },
    {
      id: 'gold_18k_gram',
      title_fa: 'طلای ۱۸ عیار (هر گرم — بازار ایران)',
      group: 'gold',
      unit: 'ریال',
      frequency: 'daily',
      source: 'csv-import-required',
      description_fa: 'سری تاریخی قیمت هر گرم طلای ۱۸ عیار بازار ایران. تا زمان درون‌ریزی CSV معتبر، در مقایسه جایگزین به عنوان «ناموجود» نمایش داده می‌شود.',
      latest_observed_date: null,
      latest_published_at: null,
      latest_value: null,
      freshness: 'unavailable',
      revision_count: 0,
    },
    {
      id: 'gold_coin_emami',
      title_fa: 'سکه امامی (بازار ایران)',
      group: 'gold',
      unit: 'ریال',
      frequency: 'daily',
      source: 'csv-import-required',
      description_fa: 'سری تاریخی قیمت سکه امامی بازار ایران. تا زمان درون‌ریزی CSV معتبر، در مقایسه جایگزین به عنوان «ناموجود» نمایش داده می‌شود.',
      latest_observed_date: null,
      latest_published_at: null,
      latest_value: null,
      freshness: 'unavailable',
      revision_count: 0,
    },
    {
      id: 'btc_usd',
      title_fa: 'بیت‌کوین (BTC/USD — مبنای تبدیل به تومان)',
      group: 'market',
      unit: 'دلار آمریکا',
      frequency: 'daily',
      source: 'csv-import-required',
      description_fa: 'سری تاریخی قیمت بیت‌کوین به دلار. هنگام محاسبه در بک‌تست، با نرخ روز دلار بازار آزاد (usd_open) و کارمزد تبدیل به تومان تبدیل می‌شود.',
      latest_observed_date: null,
      latest_published_at: null,
      latest_value: null,
      freshness: 'unavailable',
      revision_count: 0,
    },
  ];

  const events: MarketEvent[] = [
    {
      id: 'evt-1',
      date: '2026-05-19',
      type: 'closure',
      affected_industries: [],
      summary_fa: 'بازگشایی بورس تهران پس از تعطیلی ۸۰ روزه تحت محدودیت‌های معاملاتی؛ ۴۲ شرکت بزرگ همچنان متوقف گزارش شدند.',
      source_url: 'https://www.iranintl.com/en/202605198001',
      entered_by: 'مستندات اولیه',
      created_at: '2026-12-30T10:00:00+03:30',
    },
    {
      id: 'evt-2',
      date: '2026-12-07',
      type: 'energy',
      affected_industries: ['فلزات اساسی', 'پتروشیمی و پالایشی'],
      summary_fa: 'گزارش محدودیت گاز زمستانی و ریسک کاهش تولید در صنایع انرژی‌بر (تیتر خبر — نیازمند بررسی کامل).',
      source_url: 'https://www.iranintl.com/en/202612070975',
      entered_by: 'مستندات اولیه',
      created_at: '2026-12-30T10:05:00+03:30',
    },
    {
      id: 'evt-3',
      date: '2026-12-28',
      type: 'geopolitics',
      affected_industries: ['پتروشیمی و پالایشی', 'فلزات اساسی', 'بانک‌ها و مؤسسات'],
      summary_fa: 'افزایش ریسک‌های ژئوپلیتیک و بحث تحریم‌ها و محدودیت صادراتی (تیتر خبر).',
      source_url: 'https://www.iranintl.com/en/202612285828',
      entered_by: 'مستندات اولیه',
      created_at: '2026-12-30T10:10:00+03:30',
    },
    {
      id: 'evt-4',
      date: '2026-12-29',
      type: 'hours',
      affected_industries: [],
      summary_fa: 'احتمال تغییر ساعت معاملات بورس از پیش‌فرض ۰۹:۰۰–۱۲:۳۰؛ نیازمند تایید اطلاعیه رسمی (ECO-NF-01).',
      source_url: 'https://tejaratnews.com/',
      entered_by: 'مستندات اولیه',
      created_at: '2026-12-30T10:15:00+03:30',
    },
  ];

  const quarantine: QuarantineRecord[] = [
    {
      id: 'q-init-1',
      run_id: 'run-fixture-init',
      ins_code: '46348559193224090',
      date: '2026-10-12',
      reason: 'نقض شرط قیمتی: low <= open, close, last <= high',
      raw_json: '{"open":4100,"high":4050,"low":4000,"close":4040,"last":4040}',
    },
    {
      id: 'q-init-2',
      run_id: 'run-fixture-init',
      ins_code: '65883838195699100',
      date: '2026-11-03',
      reason: 'رکورد تکراری برای یک نماد و تاریخ',
      raw_json: '{"date":"2026-11-03","trades":14200}',
    },
  ];

  return {
    sessionDate,
    fetchedAt,
    marketDates,
    instruments,
    barsByIns,
    snapshotsByIns,
    overviews,
    seriesMeta,
    observations,
    events,
    quarantine,
  };
}
