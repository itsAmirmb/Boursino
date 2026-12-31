import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { z } from 'zod';
import type {
  AdjustedBar,
  ApiEnvelope,
  HistoryRange,
  HistoryRangeAvailability,
  MarketContextPayload,
  MarketEvent,
  MarketOverviewPayload,
  MethodPayload,
  MoverRow,
  ReturnBasis,
  SyncRunState,
} from './shared/types.ts';
import { normalizePersianText } from './shared/normalize.ts';
import { adjustBars } from './server/adjust.ts';
import {
  buildAsOfSeries,
  calendarDaysBetween,
  computeCleanDailyReturns,
  computeFxGap,
  computeRealReturn,
  computeUsdReturn,
  getLatestPublishedAsOf,
  parseEconomicCsv,
  sampleStdDev,
  spearmanCorrelation,
} from './server/analytics.ts';
import { APP_CONFIG, getConfigHash, SCORING_CONFIG } from './server/config.ts';
import { runSpecSelfTests } from './server/scoring.ts';
import { filterAndQuarantineBars } from './server/quality.ts';
import { buildBalancedPortfolio } from './server/portfolio.ts';
import { DEFAULT_BACKTEST_CONFIG, runBacktest } from './server/backtest.ts';
import { fetchAllLiveAlternativeAssets } from './server/liveAssets.ts';
import { store } from './server/store.ts';
import { fetchLiveDailyHistory, fetchLiveMarketOverview, TsetmcFetchError } from './server/tsetmc.ts';

function envelope<T>(
  data: T,
  overrides?: Partial<ApiEnvelope<T>['meta']>,
): ApiEnvelope<T> {
  return {
    data,
    meta: {
      source: store.dataMode === 'test' ? 'fixture (tsetmc schema)' : 'tsetmc (cdn.tsetmc.com)',
      session_date: store.sessionDate,
      fetched_at: store.fetchedAt,
      freshness: 'end_of_day',
      data_mode: store.dataMode,
      ...overrides,
    },
  };
}

function sendError(res: Response, status: number, code: string, message_fa: string, details?: string[]) {
  res.status(status).json({
    error: { code, message_fa, ...(details ? { details } : {}) },
  });
}

function requireBoursinoHeader(req: Request, res: Response, next: NextFunction) {
  if (req.header('X-Boursino') !== '1') {
    sendError(
      res,
      403,
      'MISSING_CSRF_HEADER',
      'برای اجرای عملیات نوشتن یا همگام‌سازی، هدر امنیتی X-Boursino: 1 الزامی است.',
    );
    return;
  }
  next();
}

function isSafeHttpUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[m - 1] + s[m]) / 2 : s[m];
}

function buildMarketContext(): MarketContextPayload {
  const asOf = store.sessionDate;
  const usdOpenSeries = buildAsOfSeries(store.observations, 'usd_open', asOf);
  const usdOffSeries = buildAsOfSeries(store.observations, 'usd_official', asOf);
  const goldSeries = buildAsOfSeries(store.observations, 'gold_ayar', asOf);
  const latestCpi = getLatestPublishedAsOf(store.observations, 'cpi_index', asOf);

  const openLatest = usdOpenSeries[usdOpenSeries.length - 1] ?? null;
  const offLatest = usdOffSeries[usdOffSeries.length - 1] ?? null;

  const pctChange = (arr: { value: number }[], lookback: number): number | null => {
    if (arr.length <= lookback) return null;
    const prev = arr[arr.length - 1 - lookback].value;
    const curr = arr[arr.length - 1].value;
    return prev > 0 ? (curr / prev - 1) * 100 : null;
  };

  const volPct = (arr: { date: string; value: number }[], lookback: number): number | null => {
    if (arr.length < Math.min(20, lookback)) return null;
    const slice = arr.slice(-(lookback + 1));
    const rets = computeCleanDailyReturns(slice, SCORING_CONFIG.closure_gap_calendar_days).map((r) => r.ret);
    const sd = sampleStdDev(rets);
    return sd !== null ? sd * 100 : null;
  };

  const fxGap = openLatest && offLatest ? computeFxGap(openLatest.value, offLatest.value) : null;

  // CPI YoY from stored observations published by asOf (no extrapolation)
  let cpiYoyVal: number | null = null;
  if (latestCpi) {
    const cpiHistory = buildAsOfSeries(store.observations, 'cpi_index', asOf);
    if (cpiHistory.length >= 13) {
      const priorYear = cpiHistory[cpiHistory.length - 13];
      if (priorYear.value > 0) {
        cpiYoyVal = (latestCpi.value / priorYear.value - 1) * 100;
      }
    }
  }

  // Breadth, concentration, estimated retail net flow (ECO-FR-05)
  const ordinary = store.instruments.filter((i) => !i.is_reference);
  let advancers = 0;
  let decliners = 0;
  let unchanged = 0;
  let halted = 0;
  let totalValue = 0;
  let retailNetFlow = 0;
  const stockValues: number[] = [];

  for (const ins of ordinary) {
    const snap = store.snapshotsByIns.get(ins.ins_code);
    if (!snap) continue;
    if (snap.is_halted || snap.trades === 0) {
      halted++;
      continue;
    }
    const chg = snap.yesterday > 0 ? snap.close - snap.yesterday : 0;
    if (chg > 0) advancers++;
    else if (chg < 0) decliners++;
    else unchanged++;
    totalValue += snap.value;
    stockValues.push(snap.value);
    retailNetFlow += (snap.real_buy_value ?? 0) - (snap.real_sell_value ?? 0);
  }

  stockValues.sort((a, b) => b - a);
  const top10Value = stockValues.slice(0, 10).reduce((a, b) => a + b, 0);
  const top10SharePct = totalValue > 0 ? (top10Value / totalValue) * 100 : 0;

  const bourseOv = store.overviews.find((o) => o.market === 'bourse');
  const eqVsTotalDiff = bourseOv ? bourseOv.equal_weight_change_pct - bourseOv.index_change_pct : null;

  // Cross-market 20 / 60 / 250 session comparison (ECO-FR-03, ECO-FR-04, ECO-FR-07)
  const eqIndexDates = store.marketDates;
  const computeEqBasketReturn = (lookback: number): { ret: number | null; startDate: string | null } => {
    if (eqIndexDates.length <= lookback) return { ret: null, startDate: null };
    const startDate = eqIndexDates[eqIndexDates.length - 1 - lookback];
    const rets: number[] = [];
    for (const ins of ordinary) {
      const adj = adjustBars(store.barsByIns.get(ins.ins_code) || []);
      const startBar = adj.find((b) => b.date >= startDate && b.trades > 0);
      const endBar = adj[adj.length - 1];
      if (startBar && endBar && startBar.adj_close > 0 && endBar.date !== startBar.date) {
        rets.push(endBar.adj_close / startBar.adj_close - 1);
      }
    }
    return { ret: rets.length > 0 ? median(rets) : null, startDate };
  };

  const cpiSeriesAsOf = buildAsOfSeries(store.observations, 'cpi_index', asOf);
  const cpiEndDate = cpiSeriesAsOf[cpiSeriesAsOf.length - 1]?.date ?? null;

  const crossMarket: MarketContextPayload['cross_market'] = (['20', '60', '250'] as const).map((w) => {
    const lb = Number(w);
    const { ret: eqNom, startDate } = computeEqBasketReturn(lb);
    const usdChgRaw = usdOpenSeries.length > lb ? usdOpenSeries[usdOpenSeries.length - 1].value / usdOpenSeries[usdOpenSeries.length - 1 - lb].value - 1 : null;
    const goldChgRaw = goldSeries.length > lb ? goldSeries[goldSeries.length - 1].value / goldSeries[goldSeries.length - 1 - lb].value - 1 : null;

    // Real return strictly stops at last published CPI date — NEVER extrapolates CPI!
    let eqReal: number | null = null;
    let note_fa = 'مبنای بازده: اسمی و دلاری هم‌تراز با تاریخ نشست.';
    if (eqNom !== null && startDate && cpiEndDate && cpiSeriesAsOf.length >= 2) {
      if (startDate < cpiEndDate) {
        const cpiStart = [...cpiSeriesAsOf].reverse().find((c) => c.date <= startDate) ?? cpiSeriesAsOf[0];
        const cpiEnd = cpiSeriesAsOf[cpiSeriesAsOf.length - 1];
        if (cpiStart && cpiEnd && cpiStart.value > 0 && cpiEnd.date > cpiStart.date) {
          const inflation = cpiEnd.value / cpiStart.value - 1;
          eqReal = computeRealReturn(eqNom, inflation) * 100;
          note_fa = `بازده واقعی فقط تا آخرین ماه منتشرشده شاخص CPI (${cpiEnd.date}) محاسبه شده و برون‌یابی نشده است.`;
        }
      } else {
        note_fa = `شاخص CPI برای این بازهٔ کوتاه پس از ${cpiEndDate} هنوز منتشر نشده است (برون‌یابی ممنوع).`;
      }
    }

    const eqUsd = eqNom !== null && usdChgRaw !== null ? computeUsdReturn(eqNom, usdChgRaw) * 100 : null;

    return {
      window: w,
      equities_nominal_pct: eqNom !== null ? Number((eqNom * 100).toFixed(2)) : null,
      equities_real_pct: eqReal !== null ? Number(eqReal.toFixed(2)) : null,
      equities_usd_pct: eqUsd !== null ? Number(eqUsd.toFixed(2)) : null,
      gold_nominal_pct: goldChgRaw !== null ? Number((goldChgRaw * 100).toFixed(2)) : null,
      usd_open_pct: usdChgRaw !== null ? Number((usdChgRaw * 100).toFixed(2)) : null,
      cpi_end_date: cpiEndDate,
      note_fa,
    };
  });

  // Industry strength & rolling 60-session Spearman correlations (ECO-FR-08)
  const usdRetMap = new Map(
    computeCleanDailyReturns(usdOpenSeries, SCORING_CONFIG.closure_gap_calendar_days).map((r) => [r.date, r.ret]),
  );
  const goldRetMap = new Map(
    computeCleanDailyReturns(goldSeries, SCORING_CONFIG.closure_gap_calendar_days).map((r) => [r.date, r.ret]),
  );

  const industries = [...new Set(ordinary.map((i) => i.industry))];
  const industryStrength = industries.map((ind) => {
    const members = ordinary.filter((i) => i.industry === ind);
    const eligible = store.latestScores.filter((s) => s.industry === ind && s.eligible);
    const pes = members
      .map((m) => store.snapshotsByIns.get(m.ins_code))
      .filter((s): s is NonNullable<typeof s> => Boolean(s && s.eps && s.eps > 0 && s.pe && s.pe > 0))
      .map((s) => s.pe!);

    const rets60: number[] = [];
    const dailyByDate = new Map<string, number[]>();
    let totalIndVal = 0;

    for (const m of members) {
      const snap = store.snapshotsByIns.get(m.ins_code);
      if (snap) totalIndVal += snap.value;
      const adj = adjustBars(store.barsByIns.get(m.ins_code) || []);
      const traded = adj.filter((b) => b.trades > 0);
      if (traded.length >= 61) {
        const s = traded[traded.length - 61].adj_close;
        const e = traded[traded.length - 1].adj_close;
        if (s > 0) rets60.push((e / s - 1) * 100);
      }
      const clean = computeCleanDailyReturns(
        traded.slice(-65).map((b) => ({ date: b.date, value: b.adj_close })),
        SCORING_CONFIG.closure_gap_calendar_days,
      );
      for (const r of clean) {
        const arr = dailyByDate.get(r.date) || [];
        arr.push(r.ret);
        dailyByDate.set(r.date, arr);
      }
    }

    const sortedDates = [...dailyByDate.keys()].sort().slice(-SCORING_CONFIG.correlation.rolling_window);
    const xsUsd: number[] = [];
    const ysUsd: number[] = [];
    const xsGold: number[] = [];
    const ysGold: number[] = [];

    for (const d of sortedDates) {
      const indRet = median(dailyByDate.get(d)!);
      const u = usdRetMap.get(d);
      if (u !== undefined) {
        xsUsd.push(indRet);
        ysUsd.push(u);
      }
      const g = goldRetMap.get(d);
      if (g !== undefined) {
        xsGold.push(indRet);
        ysGold.push(g);
      }
    }

    const corrUsd = spearmanCorrelation(xsUsd, ysUsd, SCORING_CONFIG.correlation.min_paired_sessions);
    const corrGold = spearmanCorrelation(xsGold, ysGold, SCORING_CONFIG.correlation.min_paired_sessions);

    return {
      industry: ind,
      stock_count: members.length,
      eligible_count: eligible.length,
      median_return_60_pct: rets60.length > 0 ? Number(median(rets60).toFixed(2)) : null,
      median_pe: pes.length > 0 ? Number(median(pes).toFixed(2)) : null,
      total_value: totalIndVal,
      corr_usd_60: {
        n: corrUsd.n,
        value: corrUsd.value !== null ? Number(corrUsd.value.toFixed(3)) : null,
        status: corrUsd.status === 'ok' ? 'علیتی نیست' : 'داده کافی نیست',
      },
      corr_gold_60: {
        n: corrGold.n,
        value: corrGold.value !== null ? Number(corrGold.value.toFixed(3)) : null,
        status: corrGold.status === 'ok' ? 'علیتی نیست' : 'داده کافی نیست',
      },
    };
  }).sort((a, b) => (b.median_return_60_pct ?? -999) - (a.median_return_60_pct ?? -999));

  const mainClosure = SCORING_CONFIG.closures[0];

  return {
    usd_open: openLatest
      ? {
          value: openLatest.value,
          observed_date: openLatest.date,
          published_at: openLatest.published_at,
          source: openLatest.source,
          change_20_pct: pctChange(usdOpenSeries, 20) !== null ? Number(pctChange(usdOpenSeries, 20)!.toFixed(2)) : null,
          change_60_pct: pctChange(usdOpenSeries, 60) !== null ? Number(pctChange(usdOpenSeries, 60)!.toFixed(2)) : null,
          volatility_20_pct: volPct(usdOpenSeries, 20) !== null ? Number(volPct(usdOpenSeries, 20)!.toFixed(2)) : null,
          volatility_60_pct: volPct(usdOpenSeries, 60) !== null ? Number(volPct(usdOpenSeries, 60)!.toFixed(2)) : null,
          freshness: 'end_of_day',
        }
      : null,
    usd_official: offLatest
      ? {
          value: offLatest.value,
          observed_date: offLatest.date,
          published_at: offLatest.published_at,
          source: offLatest.source,
          change_20_pct: pctChange(usdOffSeries, 20) !== null ? Number(pctChange(usdOffSeries, 20)!.toFixed(2)) : null,
          change_60_pct: pctChange(usdOffSeries, 60) !== null ? Number(pctChange(usdOffSeries, 60)!.toFixed(2)) : null,
          freshness: 'end_of_day',
        }
      : null,
    fx_gap_pct: fxGap !== null ? Number((fxGap * 100).toFixed(2)) : null,
    fx_source_warning: null,
    cpi_yoy_pct:
      latestCpi && cpiYoyVal !== null
        ? {
            value: Number(cpiYoyVal.toFixed(1)),
            observed_date: latestCpi.observed_date,
            published_at: latestCpi.published_at,
            source: latestCpi.source,
            freshness: 'end_of_day',
          }
        : null,
    breadth: {
      advancers,
      decliners,
      unchanged,
      halted,
      total_traded_value: totalValue,
      equal_vs_total_diff_pct: eqVsTotalDiff !== null ? Number(eqVsTotalDiff.toFixed(2)) : null,
      top10_value_share_pct: Number(top10SharePct.toFixed(1)),
      estimated_retail_net_flow: retailNetFlow,
    },
    cross_market: crossMarket,
    industry_strength: industryStrength,
    active_disruptions: {
      closure_label_fa: mainClosure.label_fa,
      closure_start: mainClosure.start,
      closure_end: mainClosure.end,
      calendar_days: calendarDaysBetween(mainClosure.start, mainClosure.end),
      hours_note_fa: SCORING_CONFIG.session_hours.verification_note_fa,
      hours_verified: SCORING_CONFIG.session_hours.verified,
    },
    recent_events: store.events.slice(0, 6),
  };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    const lastSync = store.syncRuns[store.syncRuns.length - 1] ?? null;
    res.json(
      envelope({
        status: 'ok',
        database: 'ready',
        mcp_status: APP_CONFIG.iranBourseProxyConfigured ? 'proxy_configured' : 'unavailable_in_sandbox',
        source_status: store.dataMode === 'test' ? 'fixture_mode' : 'configured',
        last_sync: lastSync,
        data_mode: store.dataMode,
      }),
    );
  });

  // Market overview
  app.get('/api/market/overview', (_req, res) => {
    const scoreByIns = new Map(store.latestScores.map((s) => [s.ins_code, s]));
    const ordinary = store.instruments.filter((i) => !i.is_reference);

    let advancers = 0;
    let decliners = 0;
    let unchanged = 0;
    let halted = 0;
    let totalValue = 0;
    let totalVolume = 0;
    let totalTrades = 0;

    const movers: MoverRow[] = [];

    for (const ins of ordinary) {
      const snap = store.snapshotsByIns.get(ins.ins_code);
      if (!snap) continue;
      if (snap.is_halted || snap.trades === 0) {
        halted++;
        continue;
      }
      const chgPct = snap.yesterday > 0 ? ((snap.close - snap.yesterday) / snap.yesterday) * 100 : 0;
      if (chgPct > 0.01) advancers++;
      else if (chgPct < -0.01) decliners++;
      else unchanged++;

      totalValue += snap.value;
      totalVolume += snap.volume;
      totalTrades += snap.trades;

      const sr = scoreByIns.get(ins.ins_code);
      movers.push({
        ins_code: ins.ins_code,
        symbol: ins.symbol,
        name: ins.name,
        industry: ins.industry,
        close: snap.close,
        change_pct: Number(chgPct.toFixed(2)),
        value: snap.value,
        volume: snap.volume,
        score: sr?.score ?? null,
        risk_level: sr?.risk_level ?? null,
        confidence_level: sr?.confidence_level ?? null,
      });
    }

    const topGainers = [...movers].sort((a, b) => b.change_pct - a.change_pct).slice(0, 5);
    const topLosers = [...movers].sort((a, b) => a.change_pct - b.change_pct).slice(0, 5);
    const mostTraded = [...movers].sort((a, b) => b.value - a.value).slice(0, 5);
    const topScored = store.latestScores
      .filter((s) => s.score !== null)
      .sort((a, b) => (a.rank ?? 9999) - (b.rank ?? 9999))
      .slice(0, 6);

    const lastSync = store.syncRuns[store.syncRuns.length - 1] ?? null;

    const payload: MarketOverviewPayload = {
      session_date: store.sessionDate,
      markets: store.overviews,
      breadth: {
        advancers,
        decliners,
        unchanged,
        halted,
        total_value: totalValue,
        total_volume: totalVolume,
        total_trades: totalTrades,
        universe_count: ordinary.length,
        scored_count: store.latestScores.filter((s) => s.score !== null).length,
      },
      top_gainers: topGainers,
      top_losers: topLosers,
      most_traded: mostTraded,
      top_scored: topScored,
      last_sync_at: lastSync?.finished_at ?? store.fetchedAt,
      sync_status: lastSync?.status ?? 'idle',
      sync_error_fa: lastSync?.error_fa ?? null,
      quarantine_count: store.quarantine.length,
    };

    res.json(envelope(payload));
  });

  // Market economic context (ECO-FR-02, 05, 06, 07, 08)
  app.get('/api/market/context', (_req, res) => {
    res.json(envelope(buildMarketContext()));
  });

  // Search instruments with Persian/Arabic ي/ك and digit normalization
  app.get('/api/instruments', (req, res) => {
    const qSchema = z.object({
      q: z.string().max(40).optional().default(''),
      limit: z.coerce.number().int().min(1).max(30).optional().default(20),
    });
    const parsed = qSchema.safeParse(req.query);
    if (!parsed.success) {
      sendError(res, 400, 'INVALID_QUERY', 'پارامترهای جستجو نامعتبر است.');
      return;
    }

    const { q, limit } = parsed.data;
    const normQ = normalizePersianText(q);
    const scoreByIns = new Map(store.latestScores.map((s) => [s.ins_code, s]));

    const matches = store.instruments
      .filter((ins) => {
        if (!normQ) return true;
        return (
          ins.symbol_norm.includes(normQ) ||
          ins.name_norm.includes(normQ) ||
          normalizePersianText(ins.industry).includes(normQ) ||
          ins.ins_code.includes(normQ)
        );
      })
      .slice(0, limit)
      .map((ins) => {
        const snap = store.snapshotsByIns.get(ins.ins_code);
        const sr = scoreByIns.get(ins.ins_code);
        const chg = snap && snap.yesterday > 0 ? ((snap.close - snap.yesterday) / snap.yesterday) * 100 : 0;
        return {
          ins_code: ins.ins_code,
          symbol: ins.symbol,
          name: ins.name,
          industry: ins.industry,
          market: ins.market,
          is_reference: Boolean(ins.is_reference),
          close: snap?.close ?? null,
          change_pct: Number(chg.toFixed(2)),
          score: sr?.score ?? null,
          rank: sr?.rank ?? null,
        };
      });

    res.json(envelope(matches));
  });

  // Instrument detail
  app.get('/api/instruments/:ins', (req, res) => {
    const ins = store.instruments.find((i) => i.ins_code === req.params.ins);
    if (!ins) {
      sendError(res, 404, 'SYMBOL_NOT_FOUND', 'نماد مورد نظر یافت نشد.');
      return;
    }
    const snap = store.snapshotsByIns.get(ins.ins_code) ?? null;
    const relatedEvents = store.events.filter(
      (e) => e.affected_industries.length === 0 || e.affected_industries.includes(ins.industry),
    );
    res.json(
      envelope({
        instrument: ins,
        snapshot: snap,
        events: relatedEvents,
      }),
    );
  });

  // Instrument history with range, adjusted/raw, and nominal/real/usd basis
  app.get('/api/instruments/:ins/history', (req, res) => {
    const ins = store.instruments.find((i) => i.ins_code === req.params.ins);
    if (!ins) {
      sendError(res, 404, 'SYMBOL_NOT_FOUND', 'نماد مورد نظر یافت نشد.');
      return;
    }

    const qSchema = z.object({
      range: z
        .enum(['1d', '1w', '1m', '3m', '6m', '1y', '2y', '3y', '5y', '10y', 'all'])
        .optional()
        .default('6m'),
      adjusted: z.enum(['true', 'false']).optional().default('true'),
      basis: z.enum(['nominal', 'real', 'usd']).optional().default('nominal'),
    });
    const parsed = qSchema.safeParse(req.query);
    if (!parsed.success) {
      sendError(res, 400, 'INVALID_QUERY', 'پارامترهای بازه یا تعدیل نامعتبر است.');
      return;
    }

    const { range, adjusted, basis } = parsed.data;
    const raw = store.barsByIns.get(ins.ins_code) || [];
    const allAdjusted = adjustBars(raw, SCORING_CONFIG.adjustment_gap_threshold);
    const sliceMap: Record<HistoryRange, number> = {
      '1d': 1,
      '1w': 5,
      '1m': 22,
      '3m': 65,
      '6m': 130,
      '1y': 260,
      '2y': 520,
      '3y': 780,
      '5y': 1250,
      '10y': 2500,
      all: allAdjusted.length,
    };
    const rangeLabelsFa: Record<HistoryRange, string> = {
      '1d': '۱ روز',
      '1w': '۱ هفته',
      '1m': '۱ ماه',
      '3m': '۳ ماه',
      '6m': '۶ ماه',
      '1y': '۱ سال',
      '2y': '۲ سال',
      '3y': '۳ سال',
      '5y': '۵ سال',
      '10y': '۱۰ سال',
      all: 'کل سابقه',
    };

    const earliestDate = allAdjusted[0]?.date ?? null;
    const latestDate = allAdjusted[allAdjusted.length - 1]?.date ?? null;
    const availableSessions = allAdjusted.length;

    const availableRanges: HistoryRangeAvailability[] = (
      ['1d', '1w', '1m', '3m', '6m', '1y', '2y', '3y', '5y', '10y', 'all'] as HistoryRange[]
    ).map((r) => ({
      range: r,
      required_sessions: r === 'all' ? 1 : sliceMap[r],
      available: r === 'all' ? availableSessions > 0 : availableSessions >= sliceMap[r],
    }));

    const requestedSessions = sliceMap[range];
    let barsSlice: AdjustedBar[] =
      range === 'all'
        ? allAdjusted.map((b) => ({ ...b }))
        : allAdjusted.slice(-requestedSessions).map((b) => ({ ...b }));

    // Downsample very long histories (>1200 daily bars) into weekly OHLCV buckets to keep charts responsive
    const rawBarCount = barsSlice.length;
    let aggregated = false;
    let aggregationInterval: 'daily' | 'weekly' = 'daily';
    if (barsSlice.length > 1200) {
      const buckets = new Map<string, AdjustedBar[]>();
      for (const b of barsSlice) {
        const dt = new Date(`${b.date}T12:00:00Z`);
        // Group by ISO week (Monday-based key)
        const day = dt.getUTCDay() || 7;
        dt.setUTCDate(dt.getUTCDate() - day + 1);
        const key = dt.toISOString().slice(0, 10);
        const arr = buckets.get(key) || [];
        arr.push(b);
        buckets.set(key, arr);
      }
      const weekly: AdjustedBar[] = [];
      for (const group of buckets.values()) {
        const first = group[0];
        const last = group[group.length - 1];
        weekly.push({
          ...last,
          open: first.open,
          high: Math.max(...group.map((g) => g.high)),
          low: Math.min(...group.map((g) => g.low)),
          close: last.close,
          last: last.last,
          adj_open: first.adj_open,
          adj_high: Math.max(...group.map((g) => g.adj_high)),
          adj_low: Math.min(...group.map((g) => g.adj_low)),
          adj_close: last.adj_close,
          adj_last: last.adj_last,
          volume: group.reduce((a, g) => a + g.volume, 0),
          value: group.reduce((a, g) => a + g.value, 0),
          trades: group.reduce((a, g) => a + g.trades, 0),
          has_gap_event: group.some((g) => g.has_gap_event),
        });
      }
      barsSlice = weekly;
      aggregated = true;
      aggregationInterval = 'weekly';
    }

    let missingHistoryNoteFa: string | null = null;
    if (availableSessions === 0) {
      missingHistoryNoteFa = 'هیچ سابقه معاملاتی برای این نماد در پایگاه داده موجود نیست.';
    } else if (range === '1d') {
      missingHistoryNoteFa =
        'داده ذخیره‌شده از نوع پایان روز (روزانه) است و کندل‌های درون‌روزی در دسترس نیست؛ آخرین نشست معاملاتی نمایش داده می‌شود.';
    } else if (range !== 'all' && availableSessions < requestedSessions) {
      missingHistoryNoteFa = `برای بازه انتخابی (${rangeLabelsFa[range]})، فقط ${availableSessions} نشست معاملاتی ذخیره‌شده از ${earliestDate} تا ${latestDate} موجود است؛ داده‌ای تولید یا شبیه‌سازی نشده است.`;
    } else if (aggregated) {
      missingHistoryNoteFa = `برای نمایش روان بازه طولانی، ${rawBarCount} کندل روزانه به ${barsSlice.length} کندل هفتگی تجمیع شده‌اند.`;
    }

    let periodReturnPct: number | null = null;
    let maxPrice: number | null = null;
    let minPrice: number | null = null;
    let avgVolume: number | null = null;
    let totalVolume = 0;

    if (barsSlice.length > 0) {
      const firstP = adjusted === 'true' ? barsSlice[0].adj_close : barsSlice[0].close;
      const lastP =
        adjusted === 'true'
          ? barsSlice[barsSlice.length - 1].adj_close
          : barsSlice[barsSlice.length - 1].close;
      if (firstP > 0) {
        periodReturnPct = Number((((lastP - firstP) / firstP) * 100).toFixed(2));
      }
      maxPrice = Math.max(...barsSlice.map((b) => (adjusted === 'true' ? b.adj_high : b.high)));
      minPrice = Math.min(...barsSlice.map((b) => (adjusted === 'true' ? b.adj_low : b.low)));
      totalVolume = barsSlice.reduce((a, b) => a + b.volume, 0);
      avgVolume = Math.round(totalVolume / barsSlice.length);
    }

    // Apply return basis transformation (ECO-FR-03, ECO-FR-04)
    let basisNoteFa: string | null = null;
    let cpiCutoffDate: string | null = null;
    let truncatedForCpi = false;

    if (basis === 'usd' && barsSlice.length > 0) {
      const usdMap = new Map(
        buildAsOfSeries(store.observations, 'usd_open', store.sessionDate).map((o) => [o.date, o.value]),
      );
      const baseDate = barsSlice[0].date;
      const baseFx = usdMap.get(baseDate) ?? [...usdMap.values()][0];
      const basePrice = adjusted === 'true' ? barsSlice[0].adj_close : barsSlice[0].close;

      for (const b of barsSlice) {
        const fx = usdMap.get(b.date);
        const p = adjusted === 'true' ? b.adj_close : b.close;
        if (fx && fx > 0 && baseFx > 0 && basePrice > 0) {
          const nomRet = p / basePrice - 1;
          const fxRet = fx / baseFx - 1;
          const usdRet = computeUsdReturn(nomRet, fxRet);
          b.basis_return_pct = Number((usdRet * 100).toFixed(2));
          b.basis_close = Number((100 * (1 + usdRet)).toFixed(2));
        } else {
          b.basis_return_pct = null;
          b.basis_close = null;
        }
      }
      basisNoteFa = 'نمودار شاخص دلاری (پایه ۱۰۰ در ابتدای بازه) بر اساس نرخ دلار بازار آزاد محاسبه شده است.';
    } else if (basis === 'real' && barsSlice.length > 0) {
      const cpiSeries = buildAsOfSeries(store.observations, 'cpi_index', store.sessionDate);
      const lastCpi = cpiSeries[cpiSeries.length - 1];
      cpiCutoffDate = lastCpi?.date ?? null;
      const startPrice = adjusted === 'true' ? barsSlice[0].adj_close : barsSlice[0].close;
      const baseCpi =
        [...cpiSeries].reverse().find((c) => c.date <= barsSlice[0].date) ?? cpiSeries[0];

      for (const b of barsSlice) {
        if (!lastCpi || b.date > lastCpi.date) {
          // Strict ECO-FR-04: NEVER extrapolate CPI!
          b.basis_return_pct = null;
          b.basis_close = null;
          truncatedForCpi = true;
          continue;
        }
        const currCpi = [...cpiSeries].reverse().find((c) => c.date <= b.date);
        const p = adjusted === 'true' ? b.adj_close : b.close;
        if (currCpi && baseCpi && baseCpi.value > 0 && startPrice > 0) {
          const nomRet = p / startPrice - 1;
          const inf = currCpi.value / baseCpi.value - 1;
          const realRet = computeRealReturn(nomRet, inf);
          b.basis_return_pct = Number((realRet * 100).toFixed(2));
          b.basis_close = Number((100 * (1 + realRet)).toFixed(2));
        }
      }
      basisNoteFa = cpiCutoffDate
        ? `شاخص بازده واقعی (پایه ۱۰۰) فقط تا آخرین ماه منتشرشده شاخص CPI (${cpiCutoffDate}) نمایش داده شده و برون‌یابی نشده است.`
        : 'داده CPI در دسترس نیست.';
    }

    res.json(
      envelope({
        ins_code: ins.ins_code,
        symbol: ins.symbol,
        range,
        adjusted: adjusted === 'true',
        basis: basis as ReturnBasis,
        basis_note_fa: basisNoteFa,
        cpi_cutoff_date: cpiCutoffDate,
        truncated_for_cpi: truncatedForCpi,
        has_adjustment_event: allAdjusted.some((b) => b.has_gap_event),
        available_sessions: availableSessions,
        earliest_date: earliestDate,
        latest_date: latestDate,
        period_return_pct: periodReturnPct,
        max_price: maxPrice,
        min_price: minPrice,
        avg_volume: avgVolume,
        total_volume: totalVolume,
        missing_history_note_fa: missingHistoryNoteFa,
        available_ranges: availableRanges,
        aggregated,
        aggregation_interval: aggregationInterval,
        raw_bar_count: rawBarCount,
        displayed_bar_count: barsSlice.length,
        bars: barsSlice,
      }),
    );
  });

  // Instrument analysis (score, factors, risk, confidence, flags, score history)
  app.get('/api/instruments/:ins/analysis', (req, res) => {
    const ins = store.instruments.find((i) => i.ins_code === req.params.ins);
    if (!ins) {
      sendError(res, 404, 'SYMBOL_NOT_FOUND', 'نماد مورد نظر یافت نشد.');
      return;
    }
    if (ins.is_reference) {
      res.json(
        envelope({
          is_reference: true,
          message_fa: 'این ابزار مرجع (صندوق طلا) برای مقایسه بین‌بازاری نگهداری می‌شود و وارد رتبه‌بندی سهام نمی‌شود (ECO-FR-07).',
          analysis: null,
          score_history: [],
        }),
      );
      return;
    }
    const analysis = store.latestScores.find((s) => s.ins_code === ins.ins_code) ?? null;
    if (!analysis) {
      sendError(res, 404, 'ANALYSIS_NOT_FOUND', 'تحلیل این نماد در آخرین اجرای امتیازدهی یافت نشد.');
      return;
    }
    const scoreHistory = store.scoreHistoryByIns.get(ins.ins_code) || [];
    res.json(
      envelope({
        is_reference: false,
        analysis,
        score_history: scoreHistory,
      }),
    );
  });

  // Refresh single instrument (protected by X-Boursino: 1)
  app.post('/api/instruments/:ins/refresh', requireBoursinoHeader, async (req, res) => {
    const ins = store.instruments.find((i) => i.ins_code === req.params.ins);
    if (!ins) {
      sendError(res, 404, 'SYMBOL_NOT_FOUND', 'نماد مورد نظر یافت نشد.');
      return;
    }
    const todayIso = new Date().toISOString().slice(0, 10);
    try {
      const rawBars = await fetchLiveDailyHistory(ins.ins_code, 400);
      if (rawBars.length === 0) {
        throw new TsetmcFetchError('سابقه قیمتی جدیدی برای این نماد برگردانده نشد.', 'EMPTY_HISTORY');
      }
      const { accepted, quarantined } = filterAndQuarantineBars(rawBars, `refresh-${ins.ins_code}`, todayIso);
      store.applyLiveInstrumentBars(ins.ins_code, accepted, quarantined);
      store.recomputeHistoricalAndCurrentScores();
      const analysis = store.latestScores.find((s) => s.ins_code === ins.ins_code) ?? null;
      res.json(
        envelope({
          refreshed: true,
          warning_fa: `داده‌های ${ins.symbol} (${accepted.length} نشست) مستقیماً از cdn.tsetmc.com به‌روزرسانی شد.`,
          analysis,
          score_history: store.scoreHistoryByIns.get(ins.ins_code) || [],
        }),
      );
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'خطای نامشخص شبکه';
      const analysis = store.latestScores.find((s) => s.ins_code === ins.ins_code) ?? null;
      res.json(
        envelope(
          {
            refreshed: false,
            warning_fa: `دریافت زنده از TSETMC ناموفق بود (${detail}). نکته: اگر در پیش‌نمایش ابری هستید، سرور در خارج از ایران اجرا می‌شود و تغییر اینترنت شما IP سرور را عوض نمی‌کند. برای دریافت مستقیم با اینترنت ایران، اپلیکیشن را روی سیستم خودتان با npm run dev اجرا کنید.`,
            analysis,
            score_history: store.scoreHistoryByIns.get(ins.ins_code) || [],
          },
          { freshness: 'stale' },
        ),
      );
    }
  });

  // Rankings with combined URL-persisted filters
  app.get('/api/rankings', (req, res) => {
    const qSchema = z.object({
      industry: z.string().max(80).optional().default(''),
      risk: z.enum(['', 'low', 'medium', 'high']).optional().default(''),
      min_confidence: z.coerce.number().min(0).max(100).optional().default(0),
      min_value: z.coerce.number().min(0).optional().default(0), // in billion toman
      search: z.string().max(40).optional().default(''),
      include_unscored: z.enum(['true', 'false']).optional().default('true'),
      sort: z
        .enum(['score_desc', 'score_asc', 'change_desc', 'value_desc', 'risk_asc', 'confidence_desc'])
        .optional()
        .default('score_desc'),
      page: z.coerce.number().int().min(1).optional().default(1),
      size: z.coerce.number().int().min(1).max(100).optional().default(50),
    });
    const parsed = qSchema.safeParse(req.query);
    if (!parsed.success) {
      sendError(res, 400, 'INVALID_QUERY', 'فیلترهای جدول رتبه‌بندی نامعتبر است.');
      return;
    }

    const { industry, risk, min_confidence, min_value, search, include_unscored, sort, page, size } = parsed.data;
    const normSearch = normalizePersianText(search);
    const minValRial = min_value * 10_000_000_000;

    let rows = [...store.latestScores];

    if (include_unscored === 'false') {
      rows = rows.filter((r) => r.score !== null);
    }
    if (industry) {
      rows = rows.filter((r) => r.industry === industry);
    }
    if (risk) {
      rows = rows.filter((r) => r.risk_level === risk);
    }
    if (min_confidence > 0) {
      rows = rows.filter((r) => (r.confidence_score ?? 0) >= min_confidence);
    }
    if (minValRial > 0) {
      rows = rows.filter((r) => r.median_value_20 >= minValRial);
    }
    if (normSearch) {
      rows = rows.filter(
        (r) =>
          normalizePersianText(r.symbol).includes(normSearch) ||
          normalizePersianText(r.name).includes(normSearch) ||
          normalizePersianText(r.industry).includes(normSearch),
      );
    }

    rows.sort((a, b) => {
      if (sort === 'score_desc') {
        if (a.score === null && b.score === null) return b.median_value_20 - a.median_value_20;
        if (a.score === null) return 1;
        if (b.score === null) return -1;
        return b.score - a.score || b.median_value_20 - a.median_value_20;
      }
      if (sort === 'score_asc') {
        if (a.score === null) return 1;
        if (b.score === null) return -1;
        return a.score - b.score;
      }
      if (sort === 'change_desc') return b.change_pct - a.change_pct;
      if (sort === 'value_desc') return b.value - a.value;
      if (sort === 'risk_asc') return (a.risk_score ?? 999) - (b.risk_score ?? 999);
      if (sort === 'confidence_desc') return (b.confidence_score ?? -1) - (a.confidence_score ?? -1);
      return 0;
    });

    const total = rows.length;
    const start = (page - 1) * size;
    const items = rows.slice(start, start + size);
    const industries = [...new Set(store.instruments.filter((i) => !i.is_reference).map((i) => i.industry))];

    res.json(
      envelope({
        total,
        page,
        size,
        industries,
        scored_count: store.latestScores.filter((s) => s.score !== null).length,
        unscored_count: store.latestScores.filter((s) => s.score === null).length,
        items,
      }),
    );
  });

  // Side-by-side compare (P1: 2 to 4 symbols)
  app.get('/api/compare', (req, res) => {
    const raw = String(req.query.symbols || '');
    const codes = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 4);
    const items = codes
      .map((code) => store.latestScores.find((s) => s.ins_code === code))
      .filter((s): s is NonNullable<typeof s> => Boolean(s));

    res.json(envelope({ items }));
  });

  // Economic series list
  app.get('/api/economy/series', (_req, res) => {
    res.json(envelope(store.seriesMeta));
  });

  // Economic series observations (including revision history per ECO-FR-01)
  app.get('/api/economy/series/:id', (req, res) => {
    const meta = store.seriesMeta.find((s) => s.id === req.params.id);
    if (!meta) {
      sendError(res, 404, 'SERIES_NOT_FOUND', 'سری اقتصادی مورد نظر یافت نشد.');
      return;
    }
    const fromDate = typeof req.query.from === 'string' ? req.query.from : '';
    const toDate = typeof req.query.to === 'string' ? req.query.to : '';
    const rows = store.observations
      .filter((o) => o.series_id === meta.id)
      .filter((o) => (!fromDate || o.observed_date >= fromDate) && (!toDate || o.observed_date <= toDate))
      .sort((a, b) => {
        if (a.observed_date !== b.observed_date) return a.observed_date.localeCompare(b.observed_date);
        return a.published_at.localeCompare(b.published_at);
      });

    res.json(envelope({ meta, observations: rows }));
  });

  // Live alternative asset price charts (USD, 18K Gold, Emami Coin, Ayar Gold ETF, BTC in Toman & USD)
  app.get('/api/economy/asset-charts', (req, res) => {
    const qSchema = z.object({
      range: z.enum(['1w', '1m', '3m', '6m', '1y', 'all']).optional().default('6m'),
    });
    const parsed = qSchema.safeParse(req.query);
    if (!parsed.success) {
      sendError(res, 400, 'INVALID_QUERY', 'بازه زمانی نامعتبر است.');
      return;
    }
    const daysMap = { '1w': 7, '1m': 30, '3m': 90, '6m': 180, '1y': 365, all: 9999 };
    const limitDays = daysMap[parsed.data.range];

    const latestBySeries = (seriesId: string) => {
      const m = new Map<string, number>();
      const rows = store.observations
        .filter((o) => o.series_id === seriesId && Number.isFinite(o.value) && o.value > 0)
        .sort((a, b) => {
          if (a.observed_date !== b.observed_date) return a.observed_date.localeCompare(b.observed_date);
          return a.published_at.localeCompare(b.published_at);
        });
      for (const r of rows) m.set(r.observed_date, r.value);
      return [...m.entries()].map(([date, value]) => ({ date, value }));
    };

    const cutoffFor = (pts: { date: string; value: number }[]) => {
      if (parsed.data.range === 'all' || pts.length === 0) return pts;
      const lastDate = new Date(`${pts[pts.length - 1].date}T12:00:00Z`);
      lastDate.setUTCDate(lastDate.getUTCDate() - limitDays);
      const cut = lastDate.toISOString().slice(0, 10);
      return pts.filter((p) => p.date >= cut);
    };

    const buildCard = (
      id: string,
      titleFa: string,
      unitFa: string,
      rawPts: { date: string; value: number }[],
      divideBy10: boolean,
    ) => {
      const meta = store.seriesMeta.find((s) => s.id === id);
      const converted = rawPts.map((p) => ({
        date: p.date,
        value: divideBy10 ? Number((p.value / 10).toFixed(1)) : Number(p.value.toFixed(2)),
      }));
      const sliced = cutoffFor(converted);
      const first = sliced[0];
      const last = sliced[sliced.length - 1];
      const changePct =
        first && last && first.value > 0
          ? Number((((last.value - first.value) / first.value) * 100).toFixed(2))
          : null;
      return {
        id,
        title_fa: titleFa,
        unit_fa: unitFa,
        source: meta?.source ?? '—',
        is_live: Boolean(meta?.source?.includes('(live)')),
        latest_date: last?.date ?? null,
        latest_value: last?.value ?? null,
        change_pct: changePct,
        points: sliced,
      };
    };

    const usdPts = latestBySeries('usd_open');
    const g18Pts = latestBySeries('gold_18k_gram');
    const coinPts = latestBySeries('gold_coin_emami');
    const ayarPts = latestBySeries('gold_ayar');
    const btcUsdPts = latestBySeries('btc_usd');

    // Compute BTC in Toman using nearest prior/equal usd_open rate
    const btcTomanPts: { date: string; value: number }[] = [];
    for (const bp of btcUsdPts) {
      let fx: number | null = null;
      for (const up of usdPts) {
        if (up.date <= bp.date) fx = up.value;
        else break;
      }
      if (fx !== null) {
        btcTomanPts.push({ date: bp.date, value: Math.round((bp.value * fx) / 10) });
      }
    }

    const btcMeta = store.seriesMeta.find((s) => s.id === 'btc_usd');
    const usdMeta = store.seriesMeta.find((s) => s.id === 'usd_open');
    const btcTomanSliced = cutoffFor(btcTomanPts);
    const btcFirst = btcTomanSliced[0];
    const btcLast = btcTomanSliced[btcTomanSliced.length - 1];
    const btcUsdSliced = cutoffFor(btcUsdPts);
    const btcUsdLast = btcUsdSliced[btcUsdSliced.length - 1];

    res.json(
      envelope({
        range: parsed.data.range,
        assets: [
          buildCard('usd_open', 'دلار آزاد آمریکا', 'تومان', usdPts, true),
          buildCard('gold_18k_gram', 'طلای ۱۸ عیار (هر گرم)', 'تومان', g18Pts, true),
          buildCard('gold_coin_emami', 'سکه امامی', 'تومان', coinPts, true),
          buildCard('gold_ayar', 'صندوق طلای عیار', 'تومان', ayarPts, true),
          {
            id: 'btc_toman',
            title_fa: 'بیت‌کوین (BTC)',
            unit_fa: 'تومان',
            source: `${btcMeta?.source ?? '—'} × ${usdMeta?.source ?? 'usd_open'}`,
            is_live: Boolean(btcMeta?.source?.includes('(live)')),
            latest_date: btcLast?.date ?? null,
            latest_value: btcLast?.value ?? null,
            latest_usd_value: btcUsdLast?.value ?? null,
            change_pct:
              btcFirst && btcLast && btcFirst.value > 0
                ? Number((((btcLast.value - btcFirst.value) / btcFirst.value) * 100).toFixed(2))
                : null,
            points: btcTomanSliced,
            usd_points: btcUsdSliced,
          },
        ],
      }),
    );
  });

  // Live sync for USD, 18K Gold, Emami Coin (TGJU) and BTC/USD (Coinbase/CoinGecko/Kraken)
  app.post('/api/economy/sync', requireBoursinoHeader, async (_req, res) => {
    const batch = await fetchAllLiveAlternativeAssets();
    for (const item of batch.items) {
      store.replaceSeriesObservations(item.seriesId, item.observations, item.source);
    }
    res.json(
      envelope({
        synced_at: batch.synced_at,
        ok_count: batch.ok_count,
        failed_count: batch.failed_count,
        summary: batch.summary,
        message_fa:
          batch.ok_count > 0
            ? `${batch.ok_count} سری زنده (دلار، طلا، سکه و بیت‌کوین) با موفقیت به‌روزرسانی شدند.`
            : 'دریافت داده زنده از منابع خارجی ناموفق بود؛ داده‌های قبلی حفظ شدند.',
      }),
    );
  });

  // CSV Import for CPI and other published series (ECO-FR-11, ECO-NF-03)
  app.post('/api/economy/import', requireBoursinoHeader, (req, res) => {
    const bodySchema = z.object({
      series_id: z.string().min(2).max(40),
      csv: z.string().min(10).max(200_000),
    });
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 400, 'INVALID_BODY', 'ساختار درخواست درون‌ریزی CSV نامعتبر است.');
      return;
    }

    const { series_id, csv } = parsed.data;
    const meta = store.seriesMeta.find((s) => s.id === series_id);
    if (!meta) {
      sendError(res, 404, 'SERIES_NOT_FOUND', `سری «${series_id}» یافت نشد.`);
      return;
    }

    const result = parseEconomicCsv(series_id, csv, new Date().toISOString());
    if (!result.ok) {
      sendError(res, 422, 'CSV_VALIDATION_ERROR', result.message_fa, [`line:${result.line}`]);
      return;
    }

    const stats = store.addImportedObservations(result.observations);
    res.json(
      envelope({
        series_id,
        parsed_rows: result.observations.length,
        added: stats.added,
        skipped_duplicates: stats.skippedDuplicates,
        message_fa:
          stats.added > 0
            ? `${stats.added} مشاهده جدید ذخیره شد (${stats.skippedDuplicates} رکورد تکراری نادیده گرفته شد).`
            : `همهٔ ${stats.skippedDuplicates} رکورد از قبل موجود بودند؛ رکورد تکراری اضافه نشد.`,
      }),
    );
  });

  // Events register (ECO-FR-09)
  app.get('/api/events', (_req, res) => {
    res.json(envelope(store.events));
  });

  app.post('/api/events', requireBoursinoHeader, (req, res) => {
    const bodySchema = z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'تاریخ باید با فرمت YYYY-MM-DD باشد'),
      type: z.enum(['closure', 'policy', 'geopolitics', 'energy', 'hours', 'limits']),
      affected_industries: z.array(z.string().max(60)).optional().default([]),
      summary_fa: z.string().trim().min(5, 'خلاصه فارسی باید حداقل ۵ کاراکتر باشد').max(280),
      source_url: z.string().trim().min(8, 'لینک منبع معتبر الزامی است').max(500),
      entered_by: z.string().trim().min(2).max(60).optional().default('کاربر محلی'),
    });
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(
        res,
        422,
        'INVALID_EVENT',
        parsed.error.issues[0]?.message || 'اطلاعات رویداد نامعتبر است.',
      );
      return;
    }
    if (!isSafeHttpUrl(parsed.data.source_url)) {
      sendError(res, 422, 'INVALID_SOURCE_URL', 'لینک منبع باید با http:// یا https:// شروع شود.');
      return;
    }

    const evt: MarketEvent = {
      id: `evt-${crypto.randomUUID().slice(0, 8)}`,
      ...parsed.data,
      created_at: new Date().toISOString(),
    };
    store.addEvent(evt);
    res.status(201).json(envelope(evt));
  });

  // Sync trigger (protected by X-Boursino: 1) — attempts real TSETMC fetch from the backend server
  app.post('/api/sync', requireBoursinoHeader, async (_req, res) => {
    const runId = `sync-${crypto.randomUUID().slice(0, 8)}`;
    const startedAt = new Date().toISOString();
    const todayIso = startedAt.slice(0, 10);

    try {
      // 1) Probe live Bourse & Fara overviews first (fails fast if server IP is blocked outside Iran)
      const [bourseOv, faraOv] = await Promise.all([
        fetchLiveMarketOverview('bourse'),
        fetchLiveMarketOverview('fara'),
      ]);

      // 2) Fetch daily history for tracked instruments with polite concurrency (3 at a time)
      let okCount = 0;
      let failedCount = 0;
      let quarantinedNew = 0;
      const list = store.instruments;

      for (let i = 0; i < list.length; i += 3) {
        const batch = list.slice(i, i + 3);
        await Promise.all(
          batch.map(async (ins) => {
            try {
              const rawBars = await fetchLiveDailyHistory(ins.ins_code, 400);
              const { accepted, quarantined } = filterAndQuarantineBars(rawBars, runId, todayIso);
              if (accepted.length > 0) {
                store.applyLiveInstrumentBars(ins.ins_code, accepted, quarantined);
                okCount++;
                quarantinedNew += quarantined.length;
              } else {
                failedCount++;
              }
            } catch {
              failedCount++;
            }
          }),
        );
      }

      if (okCount === 0) {
        throw new TsetmcFetchError(
          'نمای بازار دریافت شد اما سابقه قیمتی نمادها در دسترس نبود.',
          'PARTIAL_FAILURE',
        );
      }

      store.applyLiveOverviews([bourseOv, faraOv]);

      const run: SyncRunState = {
        id: runId,
        started_at: startedAt,
        finished_at: new Date().toISOString(),
        status: 'completed',
        ok_count: okCount,
        failed_count: failedCount,
        quarantined_count: store.quarantine.length,
        source_reachable: true,
        error_code: null,
        error_fa: null,
        note_fa: `همگام‌سازی زنده از cdn.tsetmc.com انجام شد: ${okCount} نماد به‌روزرسانی شد، ${failedCount} نماد ناموفق، ${quarantinedNew} ردیف قرنطینه گردید.`,
      };
      store.addSyncRun(run);
      res.status(200).json(envelope(run, { freshness: 'end_of_day', data_mode: 'real' }));
    } catch (err) {
      const code = err instanceof TsetmcFetchError ? err.code : 'SOURCE_UNREACHABLE';
      const rawMsg = err instanceof Error ? err.message : 'خطای نامشخص شبکه';

      // Even when TSETMC is blocked outside Iran, still refresh USD, Gold, Coin & BTC live!
      let altOkCount = 0;
      try {
        const batch = await fetchAllLiveAlternativeAssets();
        for (const item of batch.items) {
          store.replaceSeriesObservations(item.seriesId, item.observations, item.source);
        }
        altOkCount = batch.ok_count;
      } catch {
        // non-fatal
      }

      const altMsg =
        altOkCount > 0
          ? ` در همین حال، ${altOkCount} سری زنده (دلار، طلای ۱۸ عیار، سکه امامی و بیت‌کوین) با موفقیت به‌روزرسانی شدند.`
          : '';

      const run: SyncRunState = {
        id: runId,
        started_at: startedAt,
        finished_at: new Date().toISOString(),
        status: 'failed',
        ok_count: altOkCount,
        failed_count: store.instruments.length,
        quarantined_count: store.quarantine.length,
        source_reachable: altOkCount > 0,
        error_code: code,
        error_fa:
          `اتصال سرور به cdn.tsetmc.com ناموفق بود (${rawMsg}). ` +
          'حتی اگر مرورگر شما با اینترنت ایران متصل باشد، سرور پیش‌نمایش ابری خارج از ایران قرار دارد. ' +
          'برای دریافت مستقیم بورس با IP ایران، پروژه را روی سیستم خودتان با npm run dev اجرا کنید.' +
          altMsg,
        note_fa:
          altOkCount > 0
            ? 'قیمت‌های دلار، طلا، سکه و بیت‌کوین از منابع زنده دریافت شدند.'
            : 'دادهٔ جعلی تولید نشد و رکورد تکراری اضافه نگردید.',
      };
      store.addSyncRun(run);
      res.status(202).json(envelope(run, { freshness: altOkCount > 0 ? 'end_of_day' : 'stale' }));
    }
  });

  app.get('/api/sync/:id', (req, res) => {
    const run = store.syncRuns.find((r) => r.id === req.params.id);
    if (!run) {
      sendError(res, 404, 'SYNC_NOT_FOUND', 'گزارش همگام‌سازی یافت نشد.');
      return;
    }
    res.json(envelope(run));
  });

  // Method & self-verification endpoint
  app.get('/api/method', (_req, res) => {
    const payload: MethodPayload = {
      config: SCORING_CONFIG,
      config_hash: getConfigHash(SCORING_CONFIG),
      self_tests: runSpecSelfTests(),
      quarantine_count: store.quarantine.length,
      latest_run: store.scoreRuns[store.scoreRuns.length - 1] ?? null,
    };
    res.json(envelope(payload));
  });

  // Quarantine inspection endpoint
  app.get('/api/quality/quarantine', (_req, res) => {
    res.json(envelope(store.quarantine));
  });

  // Intelligent Balanced Portfolio Builder (reuses existing scoring & correlation engines)
  app.post('/api/portfolio/build', requireBoursinoHeader, (req, res) => {
    const bodySchema = z.object({
      budget_toman: z
        .number({ message: 'مبلغ سرمایه‌گذاری باید عدد باشد.' })
        .finite('مبلغ سرمایه‌گذاری نامعتبر است.')
        .positive('مبلغ سرمایه‌گذاری باید بزرگ‌تر از صفر باشد.')
        .max(100_000_000_000_000, 'مبلغ واردشده خارج از محدوده مجاز است.'),
    });
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(
        res,
        422,
        'INVALID_BUDGET',
        parsed.error.issues[0]?.message || 'مبلغ سرمایه‌گذاری نامعتبر است.',
      );
      return;
    }

    const ordinary = store.instruments.filter((i) => !i.is_reference);
    let advancers = 0;
    let decliners = 0;
    for (const ins of ordinary) {
      const snap = store.snapshotsByIns.get(ins.ins_code);
      if (!snap || snap.is_halted || snap.trades === 0 || snap.yesterday <= 0) continue;
      if (snap.close > snap.yesterday) advancers++;
      else if (snap.close < snap.yesterday) decliners++;
    }

    const result = buildBalancedPortfolio({
      budgetToman: parsed.data.budget_toman,
      instruments: store.instruments,
      barsByIns: store.barsByIns,
      snapshotsByIns: store.snapshotsByIns,
      latestScores: store.latestScores,
      sessionDate: store.sessionDate,
      fetchedAt: store.fetchedAt,
      advancers,
      decliners,
    });

    res.json(envelope(result));
  });

  // Portfolio Builder Backtesting Engine endpoints
  app.get('/api/backtests', (_req, res) => {
    const dates = store.marketDates;
    const minEligibleIdx = Math.min(Math.max(0, 125), Math.max(0, dates.length - 2));
    const defaultConstruction = dates[minEligibleIdx] ?? dates[0] ?? null;
    const defaultEvaluation = dates[dates.length - 1] ?? null;

    res.json(
      envelope({
        runs: store.listBacktests(),
        available_date_bounds: {
          min_date: dates[0] ?? null,
          recommended_min_construction_date: defaultConstruction,
          max_date: defaultEvaluation,
          total_sessions: dates.length,
        },
        defaults: DEFAULT_BACKTEST_CONFIG,
      }),
    );
  });

  app.get('/api/backtests/:id', (req, res) => {
    const id = req.params.id;
    if (!/^bt-[a-f0-9-]{4,24}$/i.test(id)) {
      sendError(res, 400, 'INVALID_ID', 'شناسه بک‌تست نامعتبر است.');
      return;
    }
    const found = store.getBacktest(id);
    if (!found) {
      sendError(res, 404, 'BACKTEST_NOT_FOUND', 'گزارش بک‌تست مورد نظر یافت نشد.');
      return;
    }
    res.json(envelope(found));
  });

  app.post('/api/backtests/run', requireBoursinoHeader, (req, res) => {
    const bodySchema = z.object({
      initial_capital_toman: z
        .number({ message: 'سرمایه اولیه باید عدد باشد.' })
        .finite('سرمایه اولیه نامعتبر است.')
        .min(500_000, 'سرمایه اولیه برای شبیه‌سازی باید حداقل ۵۰۰,۰۰۰ تومان باشد.')
        .max(100_000_000_000_000, 'سرمایه اولیه خارج از محدوده مجاز است.'),
      construction_date: z
        .string({ message: 'تاریخ ساخت سبد الزامی است.' })
        .regex(/^\d{4}-\d{2}-\d{2}$/, 'فرمت تاریخ ساخت سبد باید YYYY-MM-DD باشد.'),
      evaluation_date: z
        .string({ message: 'تاریخ ارزیابی الزامی است.' })
        .regex(/^\d{4}-\d{2}-\d{2}$/, 'فرمت تاریخ ارزیابی باید YYYY-MM-DD باشد.'),
      strategy: z
        .object({
          buy_fee_rate_pct: z.number().min(0).max(5).optional(),
          sell_fee_rate_pct: z.number().min(0).max(5).optional(),
          max_sector_weight_pct: z.number().min(15).max(100).optional(),
          max_stock_weight_pct: z.number().min(10).max(100).optional(),
          min_order_toman: z.number().min(100_000).max(100_000_000).optional(),
        })
        .optional(),
    });

    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(
        res,
        422,
        'INVALID_BACKTEST_PARAMS',
        parsed.error.issues[0]?.message || 'پارامترهای بک‌تست نامعتبر است.',
      );
      return;
    }

    try {
      const result = runBacktest(store.getHistoricalDataProvider(), {
        initialCapitalToman: parsed.data.initial_capital_toman,
        constructionDate: parsed.data.construction_date,
        evaluationDate: parsed.data.evaluation_date,
        strategy: parsed.data.strategy,
      });
      store.saveBacktest(result);
      res.status(201).json(envelope(result));
    } catch (e) {
      sendError(
        res,
        422,
        'BACKTEST_FAILED',
        e instanceof Error ? e.message : 'اجرای شبیه‌سازی تاریخی ناموفق بود.',
      );
    }
  });

  app.delete('/api/backtests/:id', requireBoursinoHeader, (req, res) => {
    const id = req.params.id;
    if (!/^bt-[a-f0-9-]{4,24}$/i.test(id)) {
      sendError(res, 400, 'INVALID_ID', 'شناسه بک‌تست نامعتبر است.');
      return;
    }
    const deleted = store.deleteBacktest(id);
    if (!deleted) {
      sendError(res, 404, 'BACKTEST_NOT_FOUND', 'گزارش بک‌تست مورد نظر یافت نشد.');
      return;
    }
    res.json(envelope({ deleted: true, id }));
  });

  // Central error handler (no stack traces leaked to client)
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[boursino-server-error]', err.message);
    sendError(res, 500, 'INTERNAL_ERROR', 'خطای داخلی سرور رخ داد.');
  });

  // Mount Vite middleware in dev, static dist in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(APP_CONFIG.port, '0.0.0.0', () => {
    console.log(
      JSON.stringify({
        event: 'boursino_started',
        port: APP_CONFIG.port,
        data_mode: APP_CONFIG.dataMode,
        config_version: SCORING_CONFIG.version,
        config_hash: getConfigHash(SCORING_CONFIG),
      }),
    );

    // Non-blocking startup sync for live USD, 18K Gold, Emami Coin (TGJU) & BTC/USD (Coinbase/CoinGecko)
    fetchAllLiveAlternativeAssets()
      .then((batch) => {
        for (const item of batch.items) {
          store.replaceSeriesObservations(item.seriesId, item.observations, item.source);
        }
        console.log(
          JSON.stringify({
            event: 'boursino_live_assets_synced',
            ok_count: batch.ok_count,
            failed_count: batch.failed_count,
          }),
        );
      })
      .catch(() => {
        // Non-fatal: keep stored/fixture series
      });
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
