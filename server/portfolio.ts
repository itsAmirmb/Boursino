import type {
  DailyBar,
  Instrument,
  PortfolioBuildResult,
  PortfolioExcludedItem,
  PortfolioSectorSummary,
  PortfolioStockItem,
  ScoreResult,
  Snapshot,
} from '../shared/types.ts';
import { toPersianDigits } from '../shared/normalize.ts';
import { adjustBars } from './adjust.ts';
import { computeCleanDailyReturns, spearmanCorrelation } from './analytics.ts';
import { getConfigHash, SCORING_CONFIG } from './config.ts';

export const PORTFOLIO_RULES = {
  /** Estimated Tehran Stock Exchange buy transaction fee (0.3712%). */
  buyFeeRate: 0.003712,
  /** Realistic minimum purchase order size on TSE in Toman (500,000 Toman = 5M Rial). */
  minOrderToman: 500_000,
  /** Minimum budget recommended for multi-sector diversification in Toman. */
  minDiversifiedBudgetToman: 2_000_000,
  /** Minimum data confidence required to include a stock in an executable portfolio. */
  minConfidenceScore: 45,
  /** Default hard cap on any single sector weight (%). */
  maxSectorWeightPct: 35,
  /** Default hard cap on any single stock weight when >= 5 positions (%). */
  maxStockWeightPct: 25,
  /** Intra-sector Spearman correlation threshold above which we prefer an uncorrelated peer. */
  intraSectorHighCorr: 0.78,
  /** Minimum paired clean daily returns for correlation calculation (reuses ECO-FR-08 rule). */
  minPairedCorrSessions: SCORING_CONFIG.correlation.min_paired_sessions,
};

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[m - 1] + s[m]) / 2 : s[m];
}

function fmtTomanFa(val: number): string {
  return toPersianDigits(Math.round(val).toLocaleString('en-US'));
}

/**
 * Water-filling weight capper: caps every entry at `maxWeight` (summing to 1)
 * and redistributes excess proportionally across uncapped entries.
 */
function capAndNormalizeWeights(
  rawWeights: number[],
  maxWeight: number,
): { weights: number[]; capped: boolean[] } {
  const n = rawWeights.length;
  const weights = new Array<number>(n).fill(0);
  const capped = new Array<boolean>(n).fill(false);
  if (n === 0) return { weights, capped };

  const effectiveCap = Math.max(maxWeight, 1 / n);
  const active = new Set<number>(rawWeights.map((_, i) => i));
  let remainingMass = 1;

  while (active.size > 0) {
    let sumRaw = 0;
    for (const i of active) sumRaw += Math.max(0.0001, rawWeights[i]);

    let newlyCapped = false;
    for (const i of [...active]) {
      const share = (Math.max(0.0001, rawWeights[i]) / sumRaw) * remainingMass;
      if (share > effectiveCap + 1e-9) {
        weights[i] = effectiveCap;
        capped[i] = true;
        remainingMass -= effectiveCap;
        active.delete(i);
        newlyCapped = true;
      }
    }

    if (!newlyCapped) {
      for (const i of active) {
        weights[i] = (Math.max(0.0001, rawWeights[i]) / sumRaw) * remainingMass;
      }
      break;
    }
  }

  return { weights, capped };
}

function buildDailyReturnMap(bars: DailyBar[]): Map<string, number> {
  const adj = adjustBars(bars, SCORING_CONFIG.adjustment_gap_threshold);
  const traded = adj.filter((b) => b.trades > 0).slice(-65);
  const clean = computeCleanDailyReturns(
    traded.map((b) => ({ date: b.date, value: b.adj_close })),
    SCORING_CONFIG.closure_gap_calendar_days,
  );
  return new Map(clean.map((r) => [r.date, r.ret]));
}

function computePairCorrelation(
  mapA: Map<string, number>,
  mapB: Map<string, number>,
): { value: number | null; n: number } {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [date, valA] of mapA.entries()) {
    const valB = mapB.get(date);
    if (valB !== undefined) {
      xs.push(valA);
      ys.push(valB);
    }
  }
  const res = spearmanCorrelation(xs, ys, PORTFOLIO_RULES.minPairedCorrSessions);
  return { value: res.value, n: res.n };
}

export interface PortfolioInput {
  budgetToman: number;
  instruments: Instrument[];
  barsByIns: Map<string, DailyBar[]>;
  snapshotsByIns: Map<string, Snapshot>;
  latestScores: ScoreResult[];
  sessionDate: string;
  fetchedAt: string;
  advancers: number;
  decliners: number;
  overrides?: {
    buyFeeRate?: number;
    minOrderToman?: number;
    maxSectorWeightPct?: number;
    maxStockWeightPct?: number;
  };
}

/**
 * Hierarchical Balanced Stock Portfolio Builder.
 * Reuses existing Boursino scoring results, adjustment, and Spearman correlation helpers.
 */
export function buildBalancedPortfolio(input: PortfolioInput): PortfolioBuildResult {
  const budgetToman = Math.floor(input.budgetToman);
  const budgetRial = budgetToman * 10;
  const buyFeeRate = input.overrides?.buyFeeRate ?? PORTFOLIO_RULES.buyFeeRate;
  const minOrderToman = input.overrides?.minOrderToman ?? PORTFOLIO_RULES.minOrderToman;
  const maxSectorWeightPct = input.overrides?.maxSectorWeightPct ?? PORTFOLIO_RULES.maxSectorWeightPct;
  const maxStockWeightPct = input.overrides?.maxStockWeightPct ?? PORTFOLIO_RULES.maxStockWeightPct;
  const minOrderRial = minOrderToman * 10;
  const configHash = getConfigHash(SCORING_CONFIG);

  const scoreByIns = new Map(input.latestScores.map((s) => [s.ins_code, s]));
  const excludedStocks: PortfolioExcludedItem[] = [];
  const excludedSectors: PortfolioExcludedItem[] = [];
  const limitations: string[] = [];

  const isDefensiveMarket = input.decliners > input.advancers;
  const marketRegimeFa = isDefensiveMarket
    ? 'بازار متمایل به احتیاط (تعداد نمادهای منفی بیشتر از مثبت است؛ وزن بیشتر به صنایع کم‌ریسک‌تر)'
    : 'بازار متعادل یا رو‌به‌رشد (ترکیب متوازن کیفیت امتیاز، نقدشوندگی و کنترل ریسک)';

  // Check absolute budget sufficiency
  if (budgetToman < minOrderToman) {
    limitations.push(
      `بودجه واردشده (${fmtTomanFa(budgetToman)} تومان) کمتر از حداقل سفارش مرسوم بورس تهران (${fmtTomanFa(minOrderToman)} تومان) است و امکان ساخت سبد قابل معامله وجود ندارد.`,
    );
    return {
      budget_toman: budgetToman,
      budget_rial: budgetRial,
      total_allocated_toman: 0,
      total_principal_toman: 0,
      total_estimated_fee_toman: 0,
      remaining_cash_toman: budgetToman,
      cash_weight_pct: 100,
      allocated_weight_pct: 0,
      buy_fee_rate_pct: Number((buyFeeRate * 100).toFixed(4)),
      min_order_toman: minOrderToman,
      selected_stock_count: 0,
      represented_sector_count: 0,
      total_available_sector_count: 0,
      weighted_avg_score: null,
      weighted_avg_risk: null,
      weighted_avg_confidence: null,
      sector_hhi: 0,
      stock_hhi: 0,
      effective_sectors: 0,
      effective_stocks: 0,
      diversification_rating_fa: 'ناممکن (بودجه ناکافی)',
      market_regime_fa: marketRegimeFa,
      sufficient_for_diversification: false,
      limitations_fa: limitations,
      data_timestamp: input.fetchedAt,
      session_date: input.sessionDate,
      method_version: SCORING_CONFIG.version,
      config_hash: configHash,
      positions: [],
      sectors: [],
      excluded_sectors: [],
      excluded_stocks: [],
    };
  }

  // Step 1 — Group non-reference instruments dynamically by actual industry
  const allIndustries = new Set<string>();
  const eligibleByIndustry = new Map<string, ScoreResult[]>();
  const stockRetMaps = new Map<string, Map<string, number>>();

  for (const ins of input.instruments) {
    if (ins.is_reference) {
      excludedStocks.push({
        name: ins.name,
        symbol: ins.symbol,
        industry: ins.industry,
        reason_fa: 'ابزار مرجع (صندوق طلا)؛ برای مقایسه بین‌بازاری نگهداری می‌شود و وارد سبد سهام نمی‌شود.',
      });
      continue;
    }

    allIndustries.add(ins.industry);
    const snap = input.snapshotsByIns.get(ins.ins_code);
    const sr = scoreByIns.get(ins.ins_code);

    if (!snap || snap.close <= 0 || !Number.isFinite(snap.close)) {
      excludedStocks.push({
        name: ins.name,
        symbol: ins.symbol,
        industry: ins.industry,
        reason_fa: 'قیمت پایانی معتبر در دسترس نیست.',
      });
      continue;
    }
    if (snap.is_halted || snap.trades <= 0) {
      excludedStocks.push({
        name: ins.name,
        symbol: ins.symbol,
        industry: ins.industry,
        reason_fa: 'نماد متوقف یا بدون معامله در نشست اخیر است.',
      });
      continue;
    }
    if (!sr || !sr.eligible || sr.score === null) {
      excludedStocks.push({
        name: ins.name,
        symbol: ins.symbol,
        industry: ins.industry,
        reason_fa: sr?.not_scored_reason || 'سهم شرایط پایه امتیازدهی را ندارد.',
      });
      continue;
    }
    if ((sr.confidence_score ?? 0) < PORTFOLIO_RULES.minConfidenceScore) {
      excludedStocks.push({
        name: ins.name,
        symbol: ins.symbol,
        industry: ins.industry,
        reason_fa: `اطمینان داده پایین است (${toPersianDigits(sr.confidence_score ?? 0)} از ۱۰۰؛ حداقل ${toPersianDigits(PORTFOLIO_RULES.minConfidenceScore)} لازم است).`,
      });
      continue;
    }
    if (snap.close * (1 + buyFeeRate) > budgetRial) {
      excludedStocks.push({
        name: ins.name,
        symbol: ins.symbol,
        industry: ins.industry,
        reason_fa: 'قیمت یک سهم به همراه کارمزد بیش از کل بودجه است.',
      });
      continue;
    }

    const arr = eligibleByIndustry.get(ins.industry) || [];
    arr.push(sr);
    eligibleByIndustry.set(ins.industry, arr);

    const bars = input.barsByIns.get(ins.ins_code) || [];
    if (bars.length >= 25) {
      stockRetMaps.set(ins.ins_code, buildDailyReturnMap(bars));
    }
  }

  // Record industries with zero eligible stocks
  for (const ind of allIndustries) {
    if (!eligibleByIndustry.has(ind)) {
      excludedSectors.push({
        name: ind,
        reason_fa: 'هیچ سهم واجد شرایط و دارای داده معتبر برای تخصیص در این صنعت وجود نداشت.',
      });
    }
  }

  // Build sector candidate objects & sector daily return series (median of member stocks)
  interface SectorCandidate {
    industry: string;
    candidates: ScoreResult[];
    avgScore: number;
    avgRisk: number;
    medianValRial: number;
    retMap: Map<string, number>;
    avgCorrToOthers: number | null;
    corrSampleN: number;
    rawWeight: number;
  }

  const sectorCandidates: SectorCandidate[] = [];

  for (const [industry, list] of eligibleByIndustry.entries()) {
    // Prefer executable stocks (not in probable buy queue) when alternatives exist
    const nonBuyQueue = list.filter((s) => !input.snapshotsByIns.get(s.ins_code)?.probable_buy_queue);
    const pool = nonBuyQueue.length > 0 ? nonBuyQueue : list;

    if (nonBuyQueue.length > 0 && nonBuyQueue.length < list.length) {
      for (const q of list.filter((s) => input.snapshotsByIns.get(s.ins_code)?.probable_buy_queue)) {
        excludedStocks.push({
          name: q.name,
          symbol: q.symbol,
          industry,
          reason_fa: 'در صف خرید احتمالی قرار دارد و جایگزین قابل معامله در همین صنعت موجود است.',
        });
      }
    }

    // Rank inside sector reusing existing score + small tie-breaker for liquidity & confidence
    const ranked = [...pool].sort((a, b) => {
      const qa = (a.score ?? 0) + Math.min(3, Math.log10(Math.max(1, a.median_value_20 / 1e9)));
      const qb = (b.score ?? 0) + Math.min(3, Math.log10(Math.max(1, b.median_value_20 / 1e9)));
      return qb - qa;
    });

    const topSlice = ranked.slice(0, Math.min(2, ranked.length));
    const avgScore = topSlice.reduce((a, b) => a + (b.score ?? 50), 0) / topSlice.length;
    const avgRisk = topSlice.reduce((a, b) => a + (b.risk_score ?? 50), 0) / topSlice.length;
    const medVal = median(ranked.map((r) => r.median_value_20));

    // Build median daily return map for sector
    const byDate = new Map<string, number[]>();
    for (const s of ranked) {
      const rm = stockRetMaps.get(s.ins_code);
      if (!rm) continue;
      for (const [d, ret] of rm.entries()) {
        const arr = byDate.get(d) || [];
        arr.push(ret);
        byDate.set(d, arr);
      }
    }
    const retMap = new Map<string, number>();
    for (const [d, vals] of byDate.entries()) {
      retMap.set(d, median(vals));
    }

    sectorCandidates.push({
      industry,
      candidates: ranked,
      avgScore,
      avgRisk,
      medianValRial: medVal,
      retMap,
      avgCorrToOthers: null,
      corrSampleN: 0,
      rawWeight: 1,
    });
  }

  // Pairwise inter-sector correlation adjustment (when sufficient paired sessions exist)
  for (let i = 0; i < sectorCandidates.length; i++) {
    const corrValues: number[] = [];
    let minN = Infinity;
    for (let j = 0; j < sectorCandidates.length; j++) {
      if (i === j) continue;
      const { value, n } = computePairCorrelation(sectorCandidates[i].retMap, sectorCandidates[j].retMap);
      if (value !== null) {
        corrValues.push(value);
        if (n < minN) minN = n;
      }
    }
    const avgCorr =
      corrValues.length > 0 ? corrValues.reduce((a, b) => a + b, 0) / corrValues.length : null;
    sectorCandidates[i].avgCorrToOthers = avgCorr !== null ? Number(avgCorr.toFixed(3)) : null;
    sectorCandidates[i].corrSampleN = minN === Infinity ? 0 : minN;

    const sc = sectorCandidates[i];
    const scoreFactor = Math.pow(Math.max(20, sc.avgScore) / 50, 1.8);
    const liqFactor = Math.pow(Math.max(0.5, Math.min(2.5, Math.log10(Math.max(10, sc.medianValRial / 1e9)))), 0.35);
    const riskExp = isDefensiveMarket ? 1.5 : 1.0;
    const riskFactor = Math.pow(1 / (1 + sc.avgRisk / 100), riskExp);
    const oppFactor = Math.min(1.25, 0.75 + 0.12 * sc.candidates.length);
    const corrPenalty = avgCorr !== null && avgCorr > 0.25 ? Math.max(0.65, 1 - 0.35 * avgCorr) : 1;

    sc.rawWeight = scoreFactor * liqFactor * riskFactor * oppFactor * corrPenalty;
  }

  // Sort sectors strongest first
  sectorCandidates.sort((a, b) => b.rawWeight - a.rawWeight);

  // Determine how many sectors the budget can realistically fund (>= minOrderToman each)
  const maxSectorsByBudget = Math.max(1, Math.floor(budgetToman / minOrderToman));
  const activeSectors = sectorCandidates.slice(0, maxSectorsByBudget);
  const droppedSectors = sectorCandidates.slice(maxSectorsByBudget);

  for (const ds of droppedSectors) {
    excludedSectors.push({
      name: ds.industry,
      reason_fa: `به دلیل محدودیت بودجه (حداقل ${fmtTomanFa(minOrderToman)} تومان برای هر جایگاه)، اولویت با صنایع جذاب‌تر بود.`,
    });
  }

  if (budgetToman < PORTFOLIO_RULES.minDiversifiedBudgetToman || activeSectors.length < 3) {
    limitations.push(
      `با بودجه ${fmtTomanFa(budgetToman)} تومان تنها امکان تنوع‌بخشی در ${toPersianDigits(activeSectors.length)} صنعت وجود دارد. برای تنوع‌بخشی مؤثرتر، حداقل ${fmtTomanFa(PORTFOLIO_RULES.minDiversifiedBudgetToman)} تومان توصیه می‌شود.`,
    );
  }

  // Step 2 — Allocate budget across active sectors with concentration cap
  const maxSecWeightFrac =
    activeSectors.length >= 3
      ? maxSectorWeightPct / 100
      : activeSectors.length === 2
        ? 0.6
        : 1.0;

  const { weights: secWeights, capped: secCapped } = capAndNormalizeWeights(
    activeSectors.map((s) => s.rawWeight),
    maxSecWeightFrac,
  );

  // Step 3 & 4 — Select stocks inside each sector (low intra-sector correlation) and allocate budget
  interface PlannedStock {
    sectorIdx: number;
    sectorRank: number;
    sectorEligibleCount: number;
    scoreResult: ScoreResult;
    priceRial: number;
    targetRial: number;
    rawStockWeight: number;
    corrNoteFa: string | null;
  }

  const planned: PlannedStock[] = [];

  for (let sIdx = 0; sIdx < activeSectors.length; sIdx++) {
    const sec = activeSectors[sIdx];
    const secBudgetRial = Math.floor(budgetRial * secWeights[sIdx]);
    const maxStocksInSector = Math.max(
      1,
      Math.min(
        3,
        sec.candidates.length,
        Math.floor(secBudgetRial / minOrderRial),
      ),
    );

    const selected: { sr: ScoreResult; corrNote: string | null; sectorRank: number }[] = [];
    const remaining = [...sec.candidates];

    while (selected.length < maxStocksInSector && remaining.length > 0) {
      if (selected.length === 0) {
        const first = remaining.shift()!;
        selected.push({ sr: first, corrNote: null, sectorRank: 1 });
        continue;
      }

      // Check correlation against already-selected stocks in this sector
      let chosenIdx = 0;
      let corrNote: string | null = null;
      const topCandidate = remaining[0];
      const topScore = topCandidate.score ?? 0;

      const topMap = stockRetMaps.get(topCandidate.ins_code);
      if (topMap) {
        const maxCorrWithSelected = selected.reduce((maxC, sel) => {
          const selMap = stockRetMaps.get(sel.sr.ins_code);
          if (!selMap) return maxC;
          const { value } = computePairCorrelation(topMap, selMap);
          return value !== null ? Math.max(maxC, value) : maxC;
        }, -1);

        if (maxCorrWithSelected > PORTFOLIO_RULES.intraSectorHighCorr) {
          // Search for a lower-correlation alternative within 12 score points
          for (let k = 1; k < remaining.length; k++) {
            const alt = remaining[k];
            if (topScore - (alt.score ?? 0) > 12) break;
            const altMap = stockRetMaps.get(alt.ins_code);
            if (!altMap) continue;
            const altMaxCorr = selected.reduce((maxC, sel) => {
              const selMap = stockRetMaps.get(sel.sr.ins_code);
              if (!selMap) return maxC;
              const { value } = computePairCorrelation(altMap, selMap);
              return value !== null ? Math.max(maxC, value) : maxC;
            }, -1);
            if (altMaxCorr < maxCorrWithSelected - 0.1) {
              chosenIdx = k;
              corrNote = `به دلیل همبستگی کمتر با سهم‌های منتخب همین صنعت (جایگزین ${topCandidate.symbol} با همبستگی ${toPersianDigits(maxCorrWithSelected.toFixed(2))}) انتخاب شد.`;
              break;
            }
          }
        }
      }

      const chosen = remaining.splice(chosenIdx, 1)[0];
      const rankInSec = sec.candidates.findIndex((c) => c.ins_code === chosen.ins_code) + 1;
      selected.push({ sr: chosen, corrNote, sectorRank: rankInSec });
    }

    // Track non-selected stocks in this sector for transparency
    for (const leftover of remaining) {
      const rIdx = sec.candidates.findIndex((c) => c.ins_code === leftover.ins_code) + 1;
      excludedStocks.push({
        name: leftover.name,
        symbol: leftover.symbol,
        industry: sec.industry,
        reason_fa: `در رتبه ${toPersianDigits(rIdx)} صنعت قرار گرفت؛ اولویت با سهم‌های برتر یا کم‌همبسته‌تر در محدوده بودجه این صنعت بود.`,
      });
    }

    // Distribute sector budget among selected stocks
    const stockRawWeights = selected.map(({ sr }) => {
      const sFactor = Math.pow(Math.max(20, sr.score ?? 50) / 50, 2.0);
      const rFactor = 1 / (1 + (sr.risk_score ?? 50) / 100);
      const lFactor = Math.pow(Math.max(0.5, Math.log10(Math.max(10, sr.median_value_20 / 1e9))), 0.3);
      return sFactor * rFactor * lFactor;
    });

    const sumStockRaw = stockRawWeights.reduce((a, b) => a + b, 0);
    selected.forEach(({ sr, corrNote, sectorRank }, idx) => {
      const snap = input.snapshotsByIns.get(sr.ins_code)!;
      const targetRial = Math.floor((stockRawWeights[idx] / sumStockRaw) * secBudgetRial);
      planned.push({
        sectorIdx: sIdx,
        sectorRank,
        sectorEligibleCount: sec.candidates.length,
        scoreResult: sr,
        priceRial: snap.close,
        targetRial,
        rawStockWeight: (secWeights[sIdx] * stockRawWeights[idx]) / sumStockRaw,
        corrNoteFa: corrNote,
      });
    });
  }

  // Enforce global single-stock cap while keeping budget invariant
  const maxStockFrac =
    planned.length >= 5
      ? maxStockWeightPct / 100
      : planned.length >= 3
        ? Math.max(0.35, maxStockWeightPct / 100)
        : planned.length === 2
          ? 0.55
          : 1.0;

  const { weights: globalStockWeights } = capAndNormalizeWeights(
    planned.map((p) => p.rawStockWeight),
    maxStockFrac,
  );
  planned.forEach((p, i) => {
    p.targetRial = Math.floor(budgetRial * globalStockWeights[i]);
  });

  // Step 4b — Convert target Rial to exact integer share quantities with buy fees
  const calcCostRial = (shares: number, priceRial: number) => {
    const principal = shares * priceRial;
    const fee = Math.round(principal * buyFeeRate);
    return { principal, fee, total: principal + fee };
  };

  const sharesArr = planned.map((p) => {
    const unitCost = p.priceRial * (1 + buyFeeRate);
    let q = Math.floor(p.targetRial / unitCost);
    while (q > 0 && calcCostRial(q, p.priceRial).total > p.targetRial) q--;
    return q;
  });

  let spentRial = planned.reduce((acc, p, i) => acc + calcCostRial(sharesArr[i], p.priceRial).total, 0);

  // Greedy leftover cash sweep: allocate remaining cash to underweight selected stocks without breaking caps
  const maxCapRial = Math.floor(budgetRial * maxStockFrac);
  let sweepGuard = 0;
  while (sweepGuard < 5000) {
    sweepGuard++;
    const cashLeft = budgetRial - spentRial;
    let bestIdx = -1;
    let bestGap = -Infinity;

    for (let i = 0; i < planned.length; i++) {
      const p = planned[i];
      const currCost = calcCostRial(sharesArr[i], p.priceRial).total;
      const nextCost = calcCostRial(sharesArr[i] + 1, p.priceRial).total;
      const delta = nextCost - currCost;
      if (delta <= cashLeft && nextCost <= maxCapRial) {
        const gap = p.targetRial - currCost;
        if (gap > bestGap) {
          bestGap = gap;
          bestIdx = i;
        }
      }
    }

    if (bestIdx === -1) break;
    const p = planned[bestIdx];
    const currCost = calcCostRial(sharesArr[bestIdx], p.priceRial).total;
    const nextCost = calcCostRial(sharesArr[bestIdx] + 1, p.priceRial).total;
    sharesArr[bestIdx] += 1;
    spentRial += nextCost - currCost;
  }

  // Filter out any 0-share positions (extreme price case)
  const positions: PortfolioStockItem[] = [];
  let totalPrincipalRial = 0;
  let totalFeeRial = 0;
  let totalAllocatedRial = 0;

  for (let i = 0; i < planned.length; i++) {
    const qty = sharesArr[i];
    const p = planned[i];
    if (qty <= 0) {
      excludedStocks.push({
        name: p.scoreResult.name,
        symbol: p.scoreResult.symbol,
        industry: p.scoreResult.industry,
        reason_fa: 'سهم بودجه تخصیص‌یافته برای خرید حداقل یک سهم کافی نبود.',
      });
      continue;
    }

    const { principal, fee, total } = calcCostRial(qty, p.priceRial);
    totalPrincipalRial += principal;
    totalFeeRial += fee;
    totalAllocatedRial += total;

    const sr = p.scoreResult;
    const sec = activeSectors[p.sectorIdx];
    const riskFlags = sr.flags.map((f) => f.label_fa);
    const riskText =
      sr.risk_level === 'high'
        ? 'ریسک بالا'
        : sr.risk_level === 'medium'
          ? 'ریسک متوسط'
          : 'ریسک پایین';

    positions.push({
      ins_code: sr.ins_code,
      symbol: sr.symbol,
      name: sr.name,
      industry: sr.industry,
      market: sr.market,
      score: sr.score!,
      overall_rank: sr.rank,
      sector_rank: p.sectorRank,
      sector_eligible_count: p.sectorEligibleCount,
      risk_score: sr.risk_score ?? 50,
      risk_level: sr.risk_level ?? 'medium',
      confidence_score: sr.confidence_score ?? 0,
      confidence_level: sr.confidence_level ?? 'low',
      median_value_20_toman: Math.round(sr.median_value_20 / 10),
      current_price_rial: p.priceRial,
      current_price_toman: Number((p.priceRial / 10).toFixed(1)),
      share_quantity: qty,
      principal_cost_toman: Math.round(principal / 10),
      estimated_fee_toman: Math.round(fee / 10),
      estimated_cost_toman: Math.round(total / 10),
      target_allocation_toman: Math.round(p.targetRial / 10),
      portfolio_weight_pct: Number(((total / budgetRial) * 100).toFixed(2)),
      sector_weight_pct: 0, // filled below
      flags: sr.flags,
      explanation: {
        why_selected_fa: `با امتیاز ${toPersianDigits(sr.score!.toFixed(1))}، میانه ارزش ۲۰ روزه ${fmtTomanFa(sr.median_value_20 / 10_000_000_000)} میلیارد تومان و اطمینان داده ${toPersianDigits(sr.confidence_score ?? 0)} انتخاب شد.${p.corrNoteFa ? ` ${p.corrNoteFa}` : ''}`,
        sector_rank_fa: `رتبه ${toPersianDigits(p.sectorRank)} از ${toPersianDigits(p.sectorEligibleCount)} سهم واجد شرایط در صنعت «${sr.industry}».`,
        diversification_fa:
          sec.avgCorrToOthers !== null
            ? `پوشش صنعت «${sr.industry}» با میانگین همبستگی ${toPersianDigits(sec.avgCorrToOthers.toFixed(2))} نسبت به سایر صنایع (n=${toPersianDigits(sec.corrSampleN)}).`
            : `پوشش صنعت «${sr.industry}» جهت کاهش تمرکز در یک بخش واحد.`,
        main_risks_fa:
          riskFlags.length > 0
            ? `${riskText} (شاخص ریسک ${toPersianDigits(sr.risk_score ?? 0)}) · هشدارها: ${riskFlags.slice(0, 2).join('، ')}.`
            : `${riskText} (شاخص ریسک ${toPersianDigits(sr.risk_score ?? 0)})؛ فاقد هشدار فوری در داده ذخیره‌شده.`,
      },
    });
  }

  // Compute exact sector summaries from final executed allocations
  const sectorMap = new Map<string, PortfolioStockItem[]>();
  for (const pos of positions) {
    const arr = sectorMap.get(pos.industry) || [];
    arr.push(pos);
    sectorMap.set(pos.industry, arr);
  }

  const sectors: PortfolioSectorSummary[] = activeSectors
    .filter((s) => sectorMap.has(s.industry))
    .map((s) => {
      const idx = activeSectors.indexOf(s);
      const list = sectorMap.get(s.industry)!;
      const allocToman = list.reduce((a, b) => a + b.estimated_cost_toman, 0);
      const weightPct = (allocToman / budgetToman) * 100;
      const avgScore = list.reduce((a, b) => a + b.score, 0) / list.length;
      const avgRisk = list.reduce((a, b) => a + b.risk_score, 0) / list.length;

      for (const pos of list) {
        pos.sector_weight_pct = allocToman > 0 ? Number(((pos.estimated_cost_toman / allocToman) * 100).toFixed(1)) : 0;
      }

      const rationaleParts = [
        `میانگین امتیاز ${toPersianDigits(avgScore.toFixed(1))}`,
        `میانگین ریسک ${toPersianDigits(Math.round(avgRisk))}`,
      ];
      if (s.avgCorrToOthers !== null) {
        rationaleParts.push(`همبستگی ${toPersianDigits(s.avgCorrToOthers.toFixed(2))} با سایر صنایع`);
      }
      if (secCapped[idx]) {
        rationaleParts.push('محدودشده با سقف تمرکز صنعت');
      }

      return {
        industry: s.industry,
        allocated_toman: allocToman,
        target_allocated_toman: Math.round(budgetToman * secWeights[idx]),
        weight_pct: Number(weightPct.toFixed(2)),
        stock_count: list.length,
        eligible_count: s.candidates.length,
        avg_score: Number(avgScore.toFixed(2)),
        avg_risk_score: Math.round(avgRisk),
        avg_corr_to_others: s.avgCorrToOthers,
        corr_sample_n: s.corrSampleN,
        capped: secCapped[idx],
        rationale_fa: rationaleParts.join(' · '),
      };
    })
    .sort((a, b) => b.allocated_toman - a.allocated_toman);

  // Compute exact integer Toman totals from rounded position rows to prevent 1-Toman drift
  const totalPrincipalToman = positions.reduce((a, p) => a + p.principal_cost_toman, 0);
  const totalFeeToman = positions.reduce((a, p) => a + p.estimated_fee_toman, 0);
  const totalAllocatedToman = positions.reduce((a, p) => a + p.estimated_cost_toman, 0);
  const remainingCashToman = Math.max(0, budgetToman - totalAllocatedToman);

  const weightedAvgScore =
    totalAllocatedToman > 0
      ? Number(
          (
            positions.reduce((a, p) => a + p.score * p.estimated_cost_toman, 0) /
            totalAllocatedToman
          ).toFixed(2),
        )
      : null;

  const weightedAvgRisk =
    totalAllocatedToman > 0
      ? Math.round(
          positions.reduce((a, p) => a + p.risk_score * p.estimated_cost_toman, 0) /
            totalAllocatedToman,
        )
      : null;

  const weightedAvgConfidence =
    totalAllocatedToman > 0
      ? Math.round(
          positions.reduce((a, p) => a + p.confidence_score * p.estimated_cost_toman, 0) /
            totalAllocatedToman,
        )
      : null;

  const sectorHhi =
    totalAllocatedToman > 0
      ? sectors.reduce((a, s) => a + Math.pow(s.allocated_toman / totalAllocatedToman, 2), 0)
      : 0;
  const stockHhi =
    totalAllocatedToman > 0
      ? positions.reduce((a, p) => a + Math.pow(p.estimated_cost_toman / totalAllocatedToman, 2), 0)
      : 0;

  const effectiveSectors = sectorHhi > 0 ? Number((1 / sectorHhi).toFixed(2)) : 0;
  const effectiveStocks = stockHhi > 0 ? Number((1 / stockHhi).toFixed(2)) : 0;

  const diversificationRatingFa =
    sectors.length >= 5 && stockHhi < 0.14
      ? 'بالا (متوازن و متنوع)'
      : sectors.length >= 3 && stockHhi < 0.25
        ? 'متوسط تا خوب'
        : 'محدود (نیازمند بودجه یا نماد بیشتر)';

  // Sort final positions by portfolio weight descending
  positions.sort((a, b) => b.estimated_cost_toman - a.estimated_cost_toman);

  if (positions.length === 1) {
    limitations.push('به دلیل بودجه یا قیمت سهم‌ها، تنها یک موقعیت خرید ایجاد شد؛ تنوع‌بخشی کامل حاصل نشده است.');
  }
  if (input.latestScores.some((s) => s.closure_affected)) {
    limitations.push('برخی پنجره‌های داده شامل تعطیلی طولانی بازار هستند؛ این فواصل از محاسبه همبستگی و نوسان حذف شده‌اند.');
  }

  return {
    budget_toman: budgetToman,
    budget_rial: budgetRial,
    total_allocated_toman: totalAllocatedToman,
    total_principal_toman: totalPrincipalToman,
    total_estimated_fee_toman: totalFeeToman,
    remaining_cash_toman: remainingCashToman,
    cash_weight_pct: Number(((remainingCashToman / budgetToman) * 100).toFixed(2)),
    allocated_weight_pct: Number(((totalAllocatedToman / budgetToman) * 100).toFixed(2)),
    buy_fee_rate_pct: Number((buyFeeRate * 100).toFixed(4)),
    min_order_toman: minOrderToman,
    selected_stock_count: positions.length,
    represented_sector_count: sectors.length,
    total_available_sector_count: allIndustries.size,
    weighted_avg_score: weightedAvgScore,
    weighted_avg_risk: weightedAvgRisk,
    weighted_avg_confidence: weightedAvgConfidence,
    sector_hhi: Number(sectorHhi.toFixed(3)),
    stock_hhi: Number(stockHhi.toFixed(3)),
    effective_sectors: effectiveSectors,
    effective_stocks: effectiveStocks,
    diversification_rating_fa: diversificationRatingFa,
    market_regime_fa: marketRegimeFa,
    sufficient_for_diversification: sectors.length >= 3 && positions.length >= 4,
    limitations_fa: limitations,
    data_timestamp: input.fetchedAt,
    session_date: input.sessionDate,
    method_version: SCORING_CONFIG.version,
    config_hash: configHash,
    positions,
    sectors,
    excluded_sectors: excludedSectors,
    excluded_stocks: excludedStocks.slice(0, 20),
  };
}
