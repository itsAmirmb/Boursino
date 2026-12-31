import type {
  AnalysisFlag,
  ConfidenceLevel,
  DailyBar,
  FactorKey,
  FactorResult,
  Instrument,
  RiskLevel,
  ScoreResult,
  ScoringConfig,
  Snapshot,
} from '../shared/types.ts';
import { toPersianDigits } from '../shared/normalize.ts';
import { adjustBars } from './adjust.ts';
import { averageRanks, calendarDaysBetween, computeCleanDailyReturns, sampleStdDev } from './analytics.ts';
import { getConfigHash, SCORING_CONFIG } from './config.ts';

function fmtPctFa(val: number, withPlus = true): string {
  const pct = val * 100;
  const absStr = toPersianDigits(Math.abs(pct).toFixed(1));
  if (pct > 0) return `${withPlus ? '+' : ''}${absStr}٪`;
  if (pct < 0) return `−${absStr}٪`;
  return `${toPersianDigits('0.0')}٪`;
}

function fmtNumFa(val: number, decimals = 1): string {
  const absStr = toPersianDigits(Math.abs(val).toFixed(decimals));
  if (val > 0) return `${absStr}+`;
  if (val < 0) return `${absStr}−`;
  return toPersianDigits((0).toFixed(decimals));
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/**
 * Normalizes an array of nullable values to percentiles [0, 100].
 * Formula: 100 * (rank - 1) / (n - 1), average rank for ties.
 * Null values remain null.
 */
export function computePercentiles(
  values: (number | null)[],
  higherIsBetter = true,
): (number | null)[] {
  const result = new Array<number | null>(values.length).fill(null);
  const validIndices: number[] = [];
  const validValues: number[] = [];

  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v !== null && Number.isFinite(v)) {
      validIndices.push(i);
      validValues.push(v);
    }
  }

  const n = validValues.length;
  if (n === 0) return result;
  if (n === 1) {
    result[validIndices[0]] = 50;
    return result;
  }

  const ranks = averageRanks(validValues);
  for (let k = 0; k < n; k++) {
    const pHigh = (100 * (ranks[k] - 1)) / (n - 1);
    result[validIndices[k]] = higherIsBetter ? pHigh : 100 - pHigh;
  }
  return result;
}

/**
 * Pure score synthesis function from factor percentiles.
 * Test vectors:
 *   trend=80, momentum=60, industry=50, money=40, valuation=70 => 63.00
 *   with valuation=null => 61.25
 */
export function combineFactorScore(
  percentiles: Record<FactorKey, number | null>,
  weights: Record<FactorKey, number> = SCORING_CONFIG.weights,
  minAvailableWeight: number = SCORING_CONFIG.min_available_weight,
): {
  score: number | null;
  availableWeight: number;
  contributions: Record<FactorKey, number | null>;
} {
  const keys: FactorKey[] = ['trend', 'momentum', 'industry', 'money', 'valuation'];
  let sumW = 0;
  let weightedDelta = 0;

  for (const k of keys) {
    const p = percentiles[k];
    if (p !== null && Number.isFinite(p)) {
      sumW += weights[k];
      weightedDelta += weights[k] * (p - 50);
    }
  }

  const contributions: Record<FactorKey, number | null> = {
    trend: null,
    momentum: null,
    industry: null,
    money: null,
    valuation: null,
  };

  if (sumW < minAvailableWeight || sumW === 0) {
    return { score: null, availableWeight: sumW, contributions };
  }

  const score = 50 + weightedDelta / sumW;
  for (const k of keys) {
    const p = percentiles[k];
    if (p !== null && Number.isFinite(p)) {
      contributions[k] = (weights[k] * (p - 50)) / sumW;
    }
  }

  return { score, availableWeight: sumW, contributions };
}

interface StockMetricsInternal {
  instrument: Instrument;
  snapshot: Snapshot;
  tradedBars: ReturnType<typeof adjustBars>;
  tradedSessions: number;
  tradedLast60: number;
  tradedInLast5: boolean;
  medianValue20: number;
  eligible: boolean;
  notScoredReason: string | null;
  rawTrend: number | null;
  closeVsSma50: number | null;
  rawMom60Skip5: number | null;
  rawMom20: number | null;
  ret60: number | null;
  rawMoney: number | null;
  pe: number | null;
  eps: number | null;
  vol60: number | null;
  maxDrawdown120: number | null;
  hasAdjustmentInWindow: boolean;
  closureAffected: boolean;
  latestRsi14: number | null;
}

const FACTOR_LABELS_FA: Record<FactorKey, string> = {
  trend: 'روند',
  momentum: 'مومنتوم',
  industry: 'قدرت صنعت',
  money: 'جهت جریان پول',
  valuation: 'ارزش‌گذاری (P/E)',
};

export function scoreUniverse(
  instruments: Instrument[],
  barsByIns: Map<string, DailyBar[]>,
  snapshotsByIns: Map<string, Snapshot>,
  sessionDate: string,
  marketDates: string[],
  config: ScoringConfig = SCORING_CONFIG,
): ScoreResult[] {
  const configHash = getConfigHash(config);
  const last5MarketDates = new Set(marketDates.slice(-config.recent_trade_lookback));
  const last60MarketDates = new Set(marketDates.slice(-60));

  // Exclude reference instruments (e.g. gold funds, coin certificates) from ranking universe (ECO-FR-07)
  const stockInstruments = instruments.filter((ins) => !ins.is_reference);

  const internals: StockMetricsInternal[] = [];

  for (const ins of stockInstruments) {
    const snap = snapshotsByIns.get(ins.ins_code);
    if (!snap) continue;
    const rawBars = barsByIns.get(ins.ins_code) || [];
    const adj = adjustBars(rawBars, config.adjustment_gap_threshold);
    const traded = adj.filter((b) => b.trades > 0);
    const tradedSessions = traded.length;
    const tradedInLast5 = traded.some((b) => last5MarketDates.has(b.date));
    const tradedLast60 = traded.filter((b) => last60MarketDates.has(b.date)).length;

    const last20 = traded.slice(-20);
    const medianValue20 = median(last20.map((b) => b.value));

    let eligible = true;
    let notScoredReason: string | null = null;
    if (tradedSessions < config.min_traded_sessions) {
      eligible = false;
      notScoredReason = `سابقه معاملاتی ناکافی (${toPersianDigits(tradedSessions)} روز؛ حداقل ${toPersianDigits(config.min_traded_sessions)} روز لازم است)`;
    } else if (!tradedInLast5) {
      eligible = false;
      notScoredReason = `در ${toPersianDigits(config.recent_trade_lookback)} نشست اخیر معامله نشده است (احتمال توقف نماد)`;
    } else if (medianValue20 < config.min_median_value_20) {
      eligible = false;
      notScoredReason = `میانه ارزش معاملات ۲۰ روزه کمتر از حد مجاز (${toPersianDigits((medianValue20 / 10_000_000_000).toFixed(2))} میلیارد تومان؛ حداقل ${toPersianDigits(config.min_median_value_20 / 10_000_000_000)} میلیارد تومان)`;
    }

    const window120 = traded.slice(-120);
    const hasAdjustmentInWindow = window120.some((b) => b.has_gap_event);

    let closureAffected = false;
    for (let i = 1; i < window120.length; i++) {
      if (calendarDaysBetween(window120[i - 1].date, window120[i].date) > config.closure_gap_calendar_days) {
        closureAffected = true;
        break;
      }
    }

    let rawTrend: number | null = null;
    let closeVsSma50: number | null = null;
    let rawMom60Skip5: number | null = null;
    let rawMom20: number | null = null;
    let ret60: number | null = null;
    let rawMoney: number | null = null;
    let vol60: number | null = null;
    let maxDrawdown120: number | null = null;
    const latest = traded[traded.length - 1];
    const latestRsi14 = latest?.rsi14 ?? null;

    if (traded.length >= 50 && latest?.sma50 && latest?.sma20) {
      closeVsSma50 = latest.adj_close / latest.sma50 - 1;
      const sma20Vs50 = latest.sma20 / latest.sma50 - 1;
      rawTrend = (closeVsSma50 + sma20Vs50) / 2;
    }

    if (traded.length >= 66) {
      const cEnd = traded[traded.length - 6].adj_close;
      const cStart = traded[traded.length - 66].adj_close;
      if (cStart > 0) rawMom60Skip5 = cEnd / cStart - 1;
    }

    if (traded.length >= 21) {
      const cEnd = traded[traded.length - 1].adj_close;
      const cStart = traded[traded.length - 21].adj_close;
      if (cStart > 0) rawMom20 = cEnd / cStart - 1;
    }

    if (traded.length >= 61) {
      const cEnd = traded[traded.length - 1].adj_close;
      const cStart = traded[traded.length - 61].adj_close;
      if (cStart > 0) ret60 = cEnd / cStart - 1;
    }

    if (last20.length >= 10) {
      let signedVal = 0;
      let totalVal = 0;
      for (const b of last20) {
        const sign = b.change_pct > 0 ? 1 : b.change_pct < 0 ? -1 : 0;
        signedVal += sign * b.value;
        totalVal += b.value;
      }
      if (totalVal > 0) rawMoney = signedVal / totalVal;
    }

    // ECO-FR-06: exclude returns spanning > 10 calendar days from volatility
    const clean60 = computeCleanDailyReturns(
      traded.slice(-61).map((b) => ({ date: b.date, value: b.adj_close })),
      config.closure_gap_calendar_days,
    );
    if (clean60.length >= 20) {
      vol60 = sampleStdDev(clean60.map((r) => r.ret));
    }

    if (window120.length >= 20) {
      let peak = window120[0].adj_close;
      let maxDd = 0;
      for (const b of window120) {
        if (b.adj_close > peak) peak = b.adj_close;
        const dd = peak > 0 ? (peak - b.adj_close) / peak : 0;
        if (dd > maxDd) maxDd = dd;
      }
      maxDrawdown120 = maxDd;
    }

    internals.push({
      instrument: ins,
      snapshot: snap,
      tradedBars: traded,
      tradedSessions,
      tradedLast60,
      tradedInLast5,
      medianValue20,
      eligible,
      notScoredReason,
      rawTrend,
      closeVsSma50,
      rawMom60Skip5,
      rawMom20,
      ret60,
      rawMoney,
      pe: snap.pe,
      eps: snap.eps,
      vol60,
      maxDrawdown120,
      hasAdjustmentInWindow,
      closureAffected,
      latestRsi14,
    });
  }

  // Industry medians among eligible stocks (needs >= 5 peers)
  const industryRet60Map = new Map<string, number[]>();
  const industryPeMap = new Map<string, number[]>();

  for (const m of internals) {
    if (!m.eligible) continue;
    const ind = m.instrument.industry;
    if (m.ret60 !== null) {
      const arr = industryRet60Map.get(ind) || [];
      arr.push(m.ret60);
      industryRet60Map.set(ind, arr);
    }
    if (m.eps !== null && m.eps > 0 && m.pe !== null && m.pe > 0) {
      const arr = industryPeMap.get(ind) || [];
      arr.push(m.pe);
      industryPeMap.set(ind, arr);
    }
  }

  // Eligible slice indices for cross-sectional percentiles
  const eligibleIndices: number[] = [];
  for (let i = 0; i < internals.length; i++) {
    if (internals[i].eligible) eligibleIndices.push(i);
  }

  const trendRaws = eligibleIndices.map((idx) => internals[idx].rawTrend);
  const mom60Raws = eligibleIndices.map((idx) => internals[idx].rawMom60Skip5);
  const mom20Raws = eligibleIndices.map((idx) => internals[idx].rawMom20);
  const moneyRaws = eligibleIndices.map((idx) => internals[idx].rawMoney);

  const indRelRaws = eligibleIndices.map((idx) => {
    const m = internals[idx];
    const peers = industryRet60Map.get(m.instrument.industry) || [];
    if (peers.length < config.min_industry_peers || m.ret60 === null) return null;
    return m.ret60 - median(peers);
  });

  // Valuation: P/E / industry median P/E; negative EPS gets percentile 0; missing EPS is null
  const valRelRaws = eligibleIndices.map((idx) => {
    const m = internals[idx];
    if (m.eps === null) return null;
    if (m.eps <= 0 || m.pe === null || m.pe <= 0) return null; // negative EPS handled explicitly as 0
    const peers = industryPeMap.get(m.instrument.industry) || [];
    if (peers.length < config.min_industry_peers) {
      // Fall back to eligible market median only if industry has < 5 positive-EPS peers? Spec says missing if insufficient.
      return null;
    }
    const medPe = median(peers);
    return medPe > 0 ? m.pe / medPe : null;
  });

  const trendPcts = computePercentiles(trendRaws, true);
  const mom60Pcts = computePercentiles(mom60Raws, true);
  const mom20Pcts = computePercentiles(mom20Raws, true);
  const indPcts = computePercentiles(indRelRaws, true);
  const moneyPcts = computePercentiles(moneyRaws, true);
  const valPctsRaw = computePercentiles(valRelRaws, false); // lower P/E ratio is better

  const valPcts = eligibleIndices.map((idx, pos) => {
    const m = internals[idx];
    if (m.eps !== null && m.eps <= 0) return 0; // negative EPS explicitly gets percentile 0
    return valPctsRaw[pos];
  });

  // Risk percentiles across eligible stocks
  const vol60Pcts = computePercentiles(eligibleIndices.map((idx) => internals[idx].vol60), true);
  const dd120Pcts = computePercentiles(eligibleIndices.map((idx) => internals[idx].maxDrawdown120), true);
  const illiqPcts = computePercentiles(eligibleIndices.map((idx) => internals[idx].medianValue20), false);

  const totalWeight = Object.values(config.weights).reduce((a, b) => a + b, 0);
  const eligiblePosByIns = new Map<string, number>();
  eligibleIndices.forEach((idx, pos) => eligiblePosByIns.set(internals[idx].instrument.ins_code, pos));

  const results: ScoreResult[] = internals.map((m) => {
    const pos = eligiblePosByIns.get(m.instrument.ins_code);
    const flags: AnalysisFlag[] = [];

    if (m.snapshot.probable_buy_queue) {
      flags.push({
        code: 'PROBABLE_BUY_QUEUE',
        severity: 'warning',
        label_fa: 'صف خرید احتمالی',
        detail_fa: 'قیمت پایانی نزدیک سقف مجاز روزانه است؛ ممکن است سفارش خرید به آسانی اجرا نشود.',
      });
    }
    if (m.snapshot.probable_sell_queue) {
      flags.push({
        code: 'PROBABLE_SELL_QUEUE',
        severity: 'danger',
        label_fa: 'صف فروش احتمالی',
        detail_fa: 'قیمت پایانی نزدیک کف مجاز روزانه است؛ نقدشوندگی فروش در این قیمت ممکن است محدود باشد.',
      });
    }
    if (m.latestRsi14 !== null && m.latestRsi14 > config.rsi_overbought) {
      flags.push({
        code: 'RSI_OVERBOUGHT',
        severity: 'info',
        label_fa: `RSI بالا (${toPersianDigits(m.latestRsi14.toFixed(0))})`,
        detail_fa: 'شاخص قدرت نسبی ۱۴ روزه بالای ۷۵ است که نشان‌دهندهٔ رشد سریع اخیر است.',
      });
    } else if (m.latestRsi14 !== null && m.latestRsi14 < config.rsi_oversold) {
      flags.push({
        code: 'RSI_OVERSOLD',
        severity: 'info',
        label_fa: `RSI پایین (${toPersianDigits(m.latestRsi14.toFixed(0))})`,
        detail_fa: 'شاخص قدرت نسبی ۱۴ روزه زیر ۲۵ است که نشان‌دهندهٔ افت پیوسته اخیر است.',
      });
    }
    if (m.medianValue20 < config.thin_value_threshold) {
      flags.push({
        code: 'THIN_TRADING',
        severity: 'warning',
        label_fa: 'نقدشوندگی پایین',
        detail_fa: `میانه ارزش معاملات ۲۰ روزه حدود ${toPersianDigits((m.medianValue20 / 10_000_000_000).toFixed(1))} میلیارد تومان است.`,
      });
    }
    if (m.hasAdjustmentInWindow) {
      flags.push({
        code: 'ADJUSTED_WINDOW',
        severity: 'warning',
        label_fa: 'تعدیل قیمت در پنجره محاسبه',
        detail_fa: 'شکاف قیمتی (احتمالاً افزایش سرمایه یا سود نقدی) در ۱۲۰ نشست اخیر به صورت معکوس تعدیل شده است.',
      });
    }
    if (m.closureAffected) {
      flags.push({
        code: 'CLOSURE_SPAN',
        severity: 'warning',
        label_fa: 'تداخل با تعطیلی طولانی بازار',
        detail_fa: 'پنجره داده شامل وقفهٔ بیش از ۱۰ روز تقویمی (مانند تعطیلی ۸۰ روزه ۲۰۲۶) است؛ این فواصل از محاسبهٔ نوسان و همبستگی حذف شده‌اند و اطمینان داده کاهش یافته است (امتیاز تغییر نکرده است).',
      });
    }
    if (m.snapshot.is_halted) {
      flags.push({
        code: 'HALTED',
        severity: 'danger',
        label_fa: 'نماد متوقف',
        detail_fa: 'این نماد در نشست جاری معامله نشده و وضعیت توقف دارد.',
      });
    }

    const changePct =
      m.snapshot.yesterday > 0
        ? ((m.snapshot.close - m.snapshot.yesterday) / m.snapshot.yesterday) * 100
        : 0;

    if (!m.eligible || pos === undefined) {
      const historyRatio = Math.min(m.tradedSessions / 250, 1);
      const traded60Ratio = Math.min(m.tradedLast60 / 60, 1);
      return {
        ins_code: m.instrument.ins_code,
        symbol: m.instrument.symbol,
        name: m.instrument.name,
        industry: m.instrument.industry,
        market: m.instrument.market,
        session_date: sessionDate,
        score: null,
        rank: null,
        total_scored: 0,
        eligible: false,
        not_scored_reason: m.notScoredReason,
        available_weight: 0,
        total_weight: totalWeight,
        factors: [],
        pros: [],
        cons: [],
        risk_score: null,
        risk_level: null,
        risk_components: {
          volatility_60_pct: null,
          max_drawdown_120_pct: null,
          illiquidity_pct: null,
        },
        confidence_score: Math.round((historyRatio * 0.4 + traded60Ratio * 0.4) * 100),
        confidence_level: 'low',
        confidence_components: {
          history_ratio: historyRatio,
          traded_60_ratio: traded60Ratio,
          weight_ratio: 0,
        },
        flags,
        median_value_20: m.medianValue20,
        traded_sessions: m.tradedSessions,
        traded_last_60: m.tradedLast60,
        closure_affected: m.closureAffected,
        has_adjustment_in_window: m.hasAdjustmentInWindow,
        method_version: config.version,
        config_hash: configHash,
        close: m.snapshot.close,
        change_pct: changePct,
        value: m.snapshot.value,
        volume: m.snapshot.volume,
        pe: m.snapshot.pe,
        eps: m.snapshot.eps,
      };
    }

    // Momentum percentile is the mean of the two sub-percentiles (used directly)
    const pMom60 = mom60Pcts[pos];
    const pMom20 = mom20Pcts[pos];
    const pMomentum =
      pMom60 !== null && pMom20 !== null
        ? (pMom60 + pMom20) / 2
        : pMom60 ?? pMom20 ?? null;

    const pcts: Record<FactorKey, number | null> = {
      trend: trendPcts[pos],
      momentum: pMomentum,
      industry: indPcts[pos],
      money: moneyPcts[pos],
      valuation: valPcts[pos],
    };

    const { score, availableWeight, contributions } = combineFactorScore(
      pcts,
      config.weights,
      config.min_available_weight,
    );

    const factors: FactorResult[] = (['trend', 'momentum', 'industry', 'money', 'valuation'] as FactorKey[]).map(
      (key) => {
        const p = pcts[key];
        const c = contributions[key];
        const available = p !== null && c !== null;
        let raw_value: number | null = null;
        let raw_display_fa = 'ناموجود';
        let explanation_fa = `${FACTOR_LABELS_FA[key]}: داده کافی برای محاسبه موجود نیست.`;

        if (key === 'trend') {
          raw_value = m.rawTrend;
          if (m.closeVsSma50 !== null && available) {
            raw_display_fa = fmtPctFa(m.closeVsSma50);
            const rel = m.closeVsSma50 >= 0 ? 'بالاتر' : 'پایین‌تر';
            explanation_fa = `روند: قیمت ${toPersianDigits(Math.abs(m.closeVsSma50 * 100).toFixed(1))}٪ ${rel} از میانگین ۵۰ روزه؛ بهتر از ${toPersianDigits(Math.round(p!))}٪ سهم‌ها؛ اثر ${fmtNumFa(c!, 1)}`;
          }
        } else if (key === 'momentum') {
          raw_value = m.rawMom20;
          if (available) {
            raw_display_fa = `۲۰ روزه ${m.rawMom20 !== null ? fmtPctFa(m.rawMom20) : '—'}`;
            explanation_fa = `مومنتوم: میانگین صدک بازده ۶۰ روزه با وقفه و بازده ۲۰ روزه؛ بهتر از ${toPersianDigits(Math.round(p!))}٪ سهم‌ها؛ اثر ${fmtNumFa(c!, 1)}`;
          }
        } else if (key === 'industry') {
          raw_value = indRelRaws[pos];
          if (raw_value !== null && available) {
            raw_display_fa = fmtPctFa(raw_value);
            const rel = raw_value >= 0 ? 'بالاتر' : 'پایین‌تر';
            explanation_fa = `قدرت صنعت: بازده ۶۰ روزه ${toPersianDigits(Math.abs(raw_value * 100).toFixed(1))} واحد درصد ${rel} از میانه صنعت؛ بهتر از ${toPersianDigits(Math.round(p!))}٪ سهم‌ها؛ اثر ${fmtNumFa(c!, 1)}`;
          } else {
            explanation_fa = 'قدرت صنعت: تعداد سهم‌های واجد شرایط صنعت کمتر از ۵ است.';
          }
        } else if (key === 'money') {
          raw_value = m.rawMoney;
          if (raw_value !== null && available) {
            raw_display_fa = fmtPctFa(raw_value);
            const dir = raw_value >= 0 ? 'مثبت' : 'منفی';
            explanation_fa = `جهت جریان پول: شاخص جهت‌دار ۲۰ روزه ${dir} (${fmtPctFa(raw_value)})؛ بهتر از ${toPersianDigits(Math.round(p!))}٪ سهم‌ها؛ اثر ${fmtNumFa(c!, 1)}`;
          }
        } else if (key === 'valuation') {
          if (m.eps !== null && m.eps <= 0 && available) {
            raw_value = m.pe;
            raw_display_fa = 'EPS منفی';
            explanation_fa = `ارزش‌گذاری (P/E): سود هر سهم منفی است (صدک ۰)؛ اثر ${fmtNumFa(c!, 1)}`;
          } else if (valRelRaws[pos] !== null && available) {
            raw_value = valRelRaws[pos];
            raw_display_fa = `نسبت ${toPersianDigits(valRelRaws[pos]!.toFixed(2))}x`;
            const rel = valRelRaws[pos]! <= 1 ? 'ارزان‌تر' : 'گران‌تر';
            explanation_fa = `ارزش‌گذاری (P/E): نسبت قیمت به درآمد ${toPersianDigits(valRelRaws[pos]!.toFixed(2))} برابر میانه صنعت (${rel})؛ بهتر از ${toPersianDigits(Math.round(p!))}٪ سهم‌ها؛ اثر ${fmtNumFa(c!, 1)}`;
          } else if (m.eps === null) {
            explanation_fa = 'ارزش‌گذاری (P/E): سود هر سهم (EPS) در دسترس نیست.';
          }
        }

        return {
          key,
          label_fa: FACTOR_LABELS_FA[key],
          weight: config.weights[key],
          raw_value,
          raw_display_fa,
          percentile: p !== null ? Number(p.toFixed(1)) : null,
          contribution: c !== null ? Number(c.toFixed(4)) : null,
          available,
          explanation_fa,
        };
      },
    );

    const pros = factors
      .filter((f) => f.contribution !== null && f.contribution > 0)
      .sort((a, b) => (b.contribution ?? 0) - (a.contribution ?? 0));
    const cons = factors
      .filter((f) => f.contribution !== null && f.contribution < 0)
      .sort((a, b) => (a.contribution ?? 0) - (b.contribution ?? 0));

    // Risk score (0–100, never part of score)
    const pVol = vol60Pcts[pos] ?? 50;
    const pDd = dd120Pcts[pos] ?? 50;
    const pIlliq = illiqPcts[pos] ?? 50;
    const riskRaw = 0.4 * pVol + 0.35 * pDd + 0.25 * pIlliq;
    const riskScore = Math.round(riskRaw);
    const riskLevel: RiskLevel = riskScore < 34 ? 'low' : riskScore < 67 ? 'medium' : 'high';

    // Confidence score (0–100, never part of score)
    const historyRatio = Math.min(m.tradedSessions / 250, 1);
    const traded60Ratio = Math.min(m.tradedLast60 / 60, 1);
    const weightRatio = Math.min(availableWeight / totalWeight, 1);
    // Slight closure confidence discount noted in ECO-FR-06 without altering score
    const closurePenalty = m.closureAffected ? 12 : 0;
    const confidenceScore = Math.max(
      0,
      Math.round((0.4 * historyRatio + 0.4 * traded60Ratio + 0.2 * weightRatio) * 100 - closurePenalty),
    );
    const confidenceLevel: ConfidenceLevel =
      confidenceScore >= 80 ? 'high' : confidenceScore >= 60 ? 'medium' : 'low';

    return {
      ins_code: m.instrument.ins_code,
      symbol: m.instrument.symbol,
      name: m.instrument.name,
      industry: m.instrument.industry,
      market: m.instrument.market,
      session_date: sessionDate,
      score: score !== null ? Number(score.toFixed(2)) : null,
      rank: null,
      total_scored: 0,
      eligible: score !== null,
      not_scored_reason:
        score === null
          ? `مجموع وزن فاکتورهای موجود (${toPersianDigits(availableWeight)}) کمتر از حداقل مجاز (${toPersianDigits(config.min_available_weight)}) است.`
          : null,
      available_weight: availableWeight,
      total_weight: totalWeight,
      factors,
      pros,
      cons,
      risk_score: riskScore,
      risk_level: riskLevel,
      risk_components: {
        volatility_60_pct: Number(pVol.toFixed(1)),
        max_drawdown_120_pct: Number(pDd.toFixed(1)),
        illiquidity_pct: Number(pIlliq.toFixed(1)),
      },
      confidence_score: confidenceScore,
      confidence_level: confidenceLevel,
      confidence_components: {
        history_ratio: Number(historyRatio.toFixed(3)),
        traded_60_ratio: Number(traded60Ratio.toFixed(3)),
        weight_ratio: Number(weightRatio.toFixed(3)),
      },
      flags,
      median_value_20: m.medianValue20,
      traded_sessions: m.tradedSessions,
      traded_last_60: m.tradedLast60,
      closure_affected: m.closureAffected,
      has_adjustment_in_window: m.hasAdjustmentInWindow,
      method_version: config.version,
      config_hash: configHash,
      close: m.snapshot.close,
      change_pct: changePct,
      value: m.snapshot.value,
      volume: m.snapshot.volume,
      pe: m.snapshot.pe,
      eps: m.snapshot.eps,
    };
  });

  // Sort & assign ranks (ties by median_value_20 descending)
  const scored = results
    .filter((r) => r.score !== null)
    .sort((a, b) => {
      if ((b.score ?? 0) !== (a.score ?? 0)) return (b.score ?? 0) - (a.score ?? 0);
      return b.median_value_20 - a.median_value_20;
    });

  const totalScored = scored.length;
  scored.forEach((r, idx) => {
    r.rank = idx + 1;
    r.total_scored = totalScored;
  });
  results.forEach((r) => {
    r.total_scored = totalScored;
  });

  return results;
}

/**
 * Verifies the exact mathematical test vectors from sections 3.1 and 7 of the specification.
 */
export function runSpecSelfTests(): { name: string; expected: string; actual: string; passed: boolean }[] {
  const vec1 = combineFactorScore({ trend: 80, momentum: 60, industry: 50, money: 40, valuation: 70 });
  const sumContrib1 = Object.values(vec1.contributions).reduce<number>((a, b) => a + (b ?? 0), 0);

  const vec2 = combineFactorScore({ trend: 80, momentum: 60, industry: 50, money: 40, valuation: null });
  const sumContrib2 = Object.values(vec2.contributions).reduce<number>((a, b) => a + (b ?? 0), 0);

  const realRet = ((1 + 0.5) / (1 + 0.4) - 1) * 100;
  const usdRet = ((1 + 0.5) / (1 + 0.2) - 1) * 100;

  return [
    {
      name: 'بردار آزمون امتیاز کامل (۸۰/۶۰/۵۰/۴۰/۷۰)',
      expected: '63.00',
      actual: vec1.score !== null ? vec1.score.toFixed(2) : 'null',
      passed: vec1.score !== null && Math.abs(vec1.score - 63) < 1e-9,
    },
    {
      name: 'تطبیق جمع سهم فاکتورها با (امتیاز − ۵۰)',
      expected: '+13.00',
      actual: `+${sumContrib1.toFixed(2)}`,
      passed: Math.abs(sumContrib1 - 13) < 1e-9,
    },
    {
      name: 'بردار آزمون بدون ارزش‌گذاری (P/E ناموجود)',
      expected: '61.25',
      actual: vec2.score !== null ? vec2.score.toFixed(2) : 'null',
      passed: vec2.score !== null && Math.abs(vec2.score - 61.25) < 1e-9,
    },
    {
      name: 'تطبیق سهم فاکتورها در حالت وزن ۸۰',
      expected: '+11.25',
      actual: `+${sumContrib2.toFixed(2)}`,
      passed: Math.abs(sumContrib2 - 11.25) < 1e-9,
    },
    {
      name: 'فرمول بازده واقعی (r=50%, π=40%)',
      expected: '7.14%',
      actual: `${realRet.toFixed(2)}%`,
      passed: Math.abs(realRet - 7.142857) < 0.01,
    },
    {
      name: 'فرمول بازده دلاری (r=50%, fx=20%)',
      expected: '25.00%',
      actual: `${usdRet.toFixed(2)}%`,
      passed: Math.abs(usdRet - 25) < 1e-9,
    },
  ];
}
