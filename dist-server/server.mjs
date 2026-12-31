// server.ts
import express from "express";
import fs2 from "node:fs";
import path2 from "node:path";
import crypto3 from "node:crypto";
import { z } from "zod";

// shared/normalize.ts
var PERSIAN_DIGITS = "\u06F0\u06F1\u06F2\u06F3\u06F4\u06F5\u06F6\u06F7\u06F8\u06F9";
var ARABIC_DIGITS = "\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669";
function normalizePersianText(input) {
  if (!input) return "";
  let out = input.replace(/\u0643/g, "\u06A9").replace(/\u064A/g, "\u06CC").replace(/\u0649/g, "\u06CC").replace(/\u0629/g, "\u0647").replace(/[\u064B-\u065F\u0670]/g, "").replace(/\u200C/g, " ").replace(/\u0640/g, "");
  for (let i = 0; i < 10; i++) {
    out = out.replaceAll(PERSIAN_DIGITS[i], String(i)).replaceAll(ARABIC_DIGITS[i], String(i));
  }
  return out.replace(/\s+/g, " ").trim().toLowerCase();
}
function toPersianDigits(input) {
  const s = String(input);
  let out = "";
  for (const ch of s) {
    const code = ch.charCodeAt(0);
    if (code >= 48 && code <= 57) {
      out += PERSIAN_DIGITS[code - 48];
    } else if (ch === ".") {
      out += "\u066B";
    } else if (ch === "-") {
      out += "\u2212";
    } else {
      out += ch;
    }
  }
  return out;
}

// server/config.ts
import crypto from "node:crypto";
var SCORING_CONFIG = {
  version: "mvp-1.0.0",
  weights: {
    trend: 25,
    momentum: 30,
    industry: 10,
    money: 15,
    valuation: 20
  },
  min_available_weight: 70,
  min_traded_sessions: 120,
  recent_trade_lookback: 5,
  min_median_value_20: 1e10,
  // 10 billion rial (1 billion toman)
  min_industry_peers: 5,
  adjustment_gap_threshold: 1e-3,
  // 0.1%
  closure_gap_calendar_days: 10,
  // ECO-FR-06
  rsi_overbought: 75,
  rsi_oversold: 25,
  thin_value_threshold: 3e10,
  // 30 billion rial (3 billion toman)
  session_hours: {
    start: "09:00",
    end: "12:30",
    days_fa: "\u0634\u0646\u0628\u0647 \u062A\u0627 \u0686\u0647\u0627\u0631\u0634\u0646\u0628\u0647",
    verified: false,
    verification_note_fa: "\u0633\u0627\u0639\u062A \u0645\u0639\u0627\u0645\u0644\u0627\u062A \u06F0\u06F9:\u06F0\u06F0 \u062A\u0627 \u06F1\u06F2:\u06F3\u06F0 \u0628\u0631 \u0627\u0633\u0627\u0633 \u067E\u06CC\u0634\u200C\u0641\u0631\u0636 \u0645\u0634\u062E\u0635\u0627\u062A \u062B\u0628\u062A \u0634\u062F\u0647 \u0627\u0633\u062A. \u06AF\u0632\u0627\u0631\u0634\u200C\u0647\u0627\u06CC \u06F2\u06F9 \u062F\u0633\u0627\u0645\u0628\u0631 \u06F2\u06F0\u06F2\u06F6 \u0627\u062D\u062A\u0645\u0627\u0644 \u062A\u063A\u06CC\u06CC\u0631 \u0633\u0627\u0639\u062A \u0631\u0627 \u0645\u0637\u0631\u062D \u06A9\u0631\u062F\u0647\u200C\u0627\u0646\u062F \u0648 \u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u0631\u0627\u0633\u062A\u06CC\u200C\u0622\u0632\u0645\u0627\u06CC\u06CC \u0628\u0627 \u0627\u0637\u0644\u0627\u0639\u06CC\u0647 \u0631\u0633\u0645\u06CC \u0628\u0648\u0631\u0633 \u067E\u06CC\u0634 \u0627\u0632 \u0627\u0646\u062A\u0634\u0627\u0631 \u0646\u0647\u0627\u06CC\u06CC \u0627\u0633\u062A (ECO-NF-01)."
  },
  closures: [
    {
      id: "closure-2026-spring",
      start: "2026-02-28",
      end: "2026-05-19",
      label_fa: "\u062A\u0639\u0637\u06CC\u0644\u06CC \u06F8\u06F0 \u0631\u0648\u0632\u0647 \u0628\u0627\u0632\u0627\u0631 (\u0628\u0627\u0632\u06AF\u0634\u0627\u06CC\u06CC \u06F1\u06F9 \u0645\u0647 \u06F2\u06F0\u06F2\u06F6 / \u06F2\u06F9 \u0627\u0631\u062F\u06CC\u0628\u0647\u0634\u062A \u06F1\u06F4\u06F0\u06F5)"
    }
  ],
  correlation: {
    rolling_window: 60,
    min_paired_sessions: 40
  }
};
function getConfigHash(config = SCORING_CONFIG) {
  const canonical = JSON.stringify({
    version: config.version,
    weights: config.weights,
    min_available_weight: config.min_available_weight,
    min_traded_sessions: config.min_traded_sessions,
    recent_trade_lookback: config.recent_trade_lookback,
    min_median_value_20: config.min_median_value_20,
    min_industry_peers: config.min_industry_peers,
    adjustment_gap_threshold: config.adjustment_gap_threshold,
    closure_gap_calendar_days: config.closure_gap_calendar_days
  });
  return crypto.createHash("sha256").update(canonical).digest("hex").slice(0, 12);
}
var APP_CONFIG = {
  dataMode: process.env.BOURSINO_DATA_MODE === "real" ? "real" : "test",
  dbPath: process.env.BOURSINO_DB_PATH || "data/boursino_store.json",
  iranBourseProxyConfigured: Boolean(process.env.IRAN_BOURSE_PROXY),
  fxApiConfigured: Boolean(process.env.FX_API_URL),
  logLevel: process.env.LOG_LEVEL || "info",
  port: Number(process.env.PORT || 3e3)
};

// server/adjust.ts
function adjustBars(rawBars, gapThreshold = SCORING_CONFIG.adjustment_gap_threshold) {
  if (rawBars.length === 0) return [];
  const sorted = [...rawBars].sort((a, b) => a.date.localeCompare(b.date));
  const n = sorted.length;
  const factors = new Array(n).fill(1);
  const gapEvents = new Array(n).fill(false);
  let cumulativeFactor = 1;
  for (let i = n - 1; i >= 1; i--) {
    const curr = sorted[i];
    const prev = sorted[i - 1];
    if (curr.trades > 0 && prev.close > 0 && curr.close > 0) {
      const denom = 1 + curr.change_pct / 100;
      if (denom > 0.05) {
        const impliedYesterday = curr.close / denom;
        const ratio = impliedYesterday / prev.close;
        if (Math.abs(ratio - 1) > gapThreshold && ratio > 0.05 && ratio < 20) {
          cumulativeFactor *= ratio;
          gapEvents[i] = true;
        }
      }
    }
    factors[i - 1] = cumulativeFactor;
  }
  const adjusted = sorted.map((bar, i) => {
    const f = factors[i];
    return {
      ...bar,
      adj_factor: f,
      adj_open: Math.round(bar.open * f),
      adj_high: Math.round(bar.high * f),
      adj_low: Math.round(bar.low * f),
      adj_close: Math.round(bar.close * f),
      adj_last: Math.round(bar.last * f),
      sma20: null,
      sma50: null,
      rsi14: null,
      has_gap_event: gapEvents[i]
    };
  });
  const tradedCloses = [];
  let avgGain = 0;
  let avgLoss = 0;
  let rsiInitialized = false;
  for (let i = 0; i < adjusted.length; i++) {
    const bar = adjusted[i];
    if (bar.trades > 0) {
      const c = bar.adj_close;
      tradedCloses.push(c);
      const len = tradedCloses.length;
      if (len >= 20) {
        let sum20 = 0;
        for (let k = len - 20; k < len; k++) sum20 += tradedCloses[k];
        bar.sma20 = sum20 / 20;
      }
      if (len >= 50) {
        let sum50 = 0;
        for (let k = len - 50; k < len; k++) sum50 += tradedCloses[k];
        bar.sma50 = sum50 / 50;
      }
      if (len >= 2) {
        const diff = c - tradedCloses[len - 2];
        const gain = diff > 0 ? diff : 0;
        const loss = diff < 0 ? -diff : 0;
        if (len <= 15) {
          avgGain += gain;
          avgLoss += loss;
          if (len === 15) {
            avgGain /= 14;
            avgLoss /= 14;
            rsiInitialized = true;
            const rs = avgLoss === 0 ? Infinity : avgGain / avgLoss;
            bar.rsi14 = avgLoss === 0 ? 100 : 100 - 100 / (1 + rs);
          }
        } else if (rsiInitialized) {
          avgGain = (avgGain * 13 + gain) / 14;
          avgLoss = (avgLoss * 13 + loss) / 14;
          const rs = avgLoss === 0 ? Infinity : avgGain / avgLoss;
          bar.rsi14 = avgLoss === 0 ? 100 : 100 - 100 / (1 + rs);
        }
      }
    } else if (i > 0) {
      bar.sma20 = adjusted[i - 1].sma20;
      bar.sma50 = adjusted[i - 1].sma50;
      bar.rsi14 = adjusted[i - 1].rsi14;
    }
  }
  return adjusted;
}

// server/analytics.ts
function computeRealReturn(nominalReturn, inflationRate) {
  return (1 + nominalReturn) / (1 + inflationRate) - 1;
}
function computeUsdReturn(nominalReturn, fxChangeRate) {
  return (1 + nominalReturn) / (1 + fxChangeRate) - 1;
}
function computeFxGap(openRate, officialRate) {
  if (!officialRate || officialRate <= 0) return null;
  return openRate / officialRate - 1;
}
function calendarDaysBetween(isoA, isoB) {
  const msA = Date.parse(isoA + "T00:00:00Z");
  const msB = Date.parse(isoB + "T00:00:00Z");
  return Math.abs(Math.round((msB - msA) / 864e5));
}
function computeCleanDailyReturns(points, maxGapDays = SCORING_CONFIG.closure_gap_calendar_days) {
  const out = [];
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    if (prev.value <= 0 || curr.value <= 0) continue;
    if (calendarDaysBetween(prev.date, curr.date) > maxGapDays) continue;
    out.push({ date: curr.date, ret: curr.value / prev.value - 1 });
  }
  return out;
}
function sampleStdDev(values) {
  if (values.length < 2) return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}
function averageRanks(values) {
  const indexed = values.map((v, i2) => ({ v, i: i2 })).sort((a, b) => a.v - b.v);
  const ranks = new Array(values.length);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && indexed[j + 1].v === indexed[i].v) {
      j++;
    }
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) {
      ranks[indexed[k].i] = avgRank;
    }
    i = j + 1;
  }
  return ranks;
}
function spearmanCorrelation(xs, ys, minPaired = SCORING_CONFIG.correlation.min_paired_sessions) {
  const n = Math.min(xs.length, ys.length);
  if (n < minPaired) {
    return { n, value: null, status: "insufficient_data" };
  }
  const rx = averageRanks(xs.slice(0, n));
  const ry = averageRanks(ys.slice(0, n));
  const meanX = rx.reduce((a, b) => a + b, 0) / n;
  const meanY = ry.reduce((a, b) => a + b, 0) / n;
  let cov = 0;
  let varX = 0;
  let varY = 0;
  for (let i = 0; i < n; i++) {
    const dx = rx[i] - meanX;
    const dy = ry[i] - meanY;
    cov += dx * dy;
    varX += dx * dx;
    varY += dy * dy;
  }
  if (varX === 0 || varY === 0) {
    return { n, value: null, status: "insufficient_data" };
  }
  return { n, value: cov / Math.sqrt(varX * varY), status: "ok" };
}
function getLatestPublishedAsOf(observations, seriesId, asOfDate) {
  const eligible = observations.filter((o) => o.series_id === seriesId && o.published_at <= asOfDate && o.observed_date <= asOfDate).sort((a, b) => {
    if (a.observed_date !== b.observed_date) return b.observed_date.localeCompare(a.observed_date);
    return b.published_at.localeCompare(a.published_at);
  });
  return eligible[0] ?? null;
}
function buildAsOfSeries(observations, seriesId, asOfDate) {
  const byDate = /* @__PURE__ */ new Map();
  for (const obs of observations) {
    if (obs.series_id !== seriesId) continue;
    if (obs.published_at > asOfDate) continue;
    const existing = byDate.get(obs.observed_date);
    if (!existing || obs.published_at >= existing.published_at) {
      byDate.set(obs.observed_date, obs);
    }
  }
  return [...byDate.values()].sort((a, b) => a.observed_date.localeCompare(b.observed_date)).map((o) => ({
    date: o.observed_date,
    value: o.value,
    published_at: o.published_at,
    source: o.source
  }));
}
function parseEconomicCsv(seriesId, csvText, fetchedAt) {
  const lines = csvText.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n").map((l) => l.trim());
  const nonEmpty = lines.map((text, idx) => ({ text, lineNo: idx + 1 })).filter((entry) => entry.text.length > 0);
  if (nonEmpty.length < 2) {
    return {
      ok: false,
      line: 1,
      message_fa: "\u0641\u0627\u06CC\u0644 CSV \u0628\u0627\u06CC\u062F \u0634\u0627\u0645\u0644 \u0633\u0637\u0631 \u0633\u0631\u0633\u062A\u0648\u0646 \u0648 \u062D\u062F\u0627\u0642\u0644 \u06CC\u06A9 \u0633\u0637\u0631 \u062F\u0627\u062F\u0647 \u0628\u0627\u0634\u062F."
    };
  }
  const headerCols = nonEmpty[0].text.split(",").map((c) => c.trim().toLowerCase());
  const required = ["observed_date", "published_at", "value", "source"];
  for (const col of required) {
    if (!headerCols.includes(col)) {
      return {
        ok: false,
        line: nonEmpty[0].lineNo,
        message_fa: `\u0633\u062A\u0648\u0646 \u0627\u0644\u0632\u0627\u0645\u06CC \xAB${col}\xBB \u062F\u0631 \u0633\u0631\u0633\u062A\u0648\u0646 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.`
      };
    }
  }
  const idxDate = headerCols.indexOf("observed_date");
  const idxPub = headerCols.indexOf("published_at");
  const idxVal = headerCols.indexOf("value");
  const idxSrc = headerCols.indexOf("source");
  const idxNote = headerCols.indexOf("revision_note");
  const observations = [];
  const isoRe = /^\d{4}-\d{2}-\d{2}$/;
  for (let i = 1; i < nonEmpty.length; i++) {
    const { text, lineNo } = nonEmpty[i];
    const cols = text.split(",").map((c) => c.trim());
    const observed_date = cols[idxDate] || "";
    const published_at = cols[idxPub] || "";
    const rawVal = cols[idxVal] || "";
    const source = cols[idxSrc] || "";
    const revision_note = idxNote >= 0 ? cols[idxNote] || void 0 : void 0;
    if (!isoRe.test(observed_date)) {
      return { ok: false, line: lineNo, message_fa: `\u062E\u0637 ${lineNo}: \u0641\u0631\u0645\u062A observed_date \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A (YYYY-MM-DD \u0644\u0627\u0632\u0645 \u0627\u0633\u062A).` };
    }
    if (!isoRe.test(published_at)) {
      return { ok: false, line: lineNo, message_fa: `\u062E\u0637 ${lineNo}: \u0641\u0631\u0645\u062A published_at \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A (YYYY-MM-DD \u0644\u0627\u0632\u0645 \u0627\u0633\u062A).` };
    }
    if (published_at < observed_date) {
      return { ok: false, line: lineNo, message_fa: `\u062E\u0637 ${lineNo}: \u062A\u0627\u0631\u06CC\u062E \u0627\u0646\u062A\u0634\u0627\u0631 \u0646\u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u062F \u0642\u0628\u0644 \u0627\u0632 \u062A\u0627\u0631\u06CC\u062E \u0645\u0634\u0627\u0647\u062F\u0647 \u0628\u0627\u0634\u062F.` };
    }
    const numVal = Number(rawVal);
    if (!rawVal || !Number.isFinite(numVal) || numVal <= 0) {
      return { ok: false, line: lineNo, message_fa: `\u062E\u0637 ${lineNo}: \u0645\u0642\u062F\u0627\u0631 \u0639\u062F\u062F\u06CC \xAB${rawVal}\xBB \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.` };
    }
    if (!source || source.length < 2) {
      return { ok: false, line: lineNo, message_fa: `\u062E\u0637 ${lineNo}: \u0646\u0627\u0645 \u0645\u0646\u0628\u0639 \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A.` };
    }
    observations.push({
      series_id: seriesId,
      observed_date,
      published_at,
      fetched_at: fetchedAt,
      value: numVal,
      source,
      revision_note
    });
  }
  return { ok: true, observations };
}

// server/scoring.ts
function fmtPctFa(val, withPlus = true) {
  const pct = val * 100;
  const absStr = toPersianDigits(Math.abs(pct).toFixed(1));
  if (pct > 0) return `${withPlus ? "+" : ""}${absStr}\u066A`;
  if (pct < 0) return `\u2212${absStr}\u066A`;
  return `${toPersianDigits("0.0")}\u066A`;
}
function fmtNumFa(val, decimals = 1) {
  const absStr = toPersianDigits(Math.abs(val).toFixed(decimals));
  if (val > 0) return `${absStr}+`;
  if (val < 0) return `${absStr}\u2212`;
  return toPersianDigits(0 .toFixed(decimals));
}
function median(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}
function computePercentiles(values, higherIsBetter = true) {
  const result = new Array(values.length).fill(null);
  const validIndices = [];
  const validValues = [];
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
    const pHigh = 100 * (ranks[k] - 1) / (n - 1);
    result[validIndices[k]] = higherIsBetter ? pHigh : 100 - pHigh;
  }
  return result;
}
function combineFactorScore(percentiles, weights = SCORING_CONFIG.weights, minAvailableWeight = SCORING_CONFIG.min_available_weight) {
  const keys = ["trend", "momentum", "industry", "money", "valuation"];
  let sumW = 0;
  let weightedDelta = 0;
  for (const k of keys) {
    const p = percentiles[k];
    if (p !== null && Number.isFinite(p)) {
      sumW += weights[k];
      weightedDelta += weights[k] * (p - 50);
    }
  }
  const contributions = {
    trend: null,
    momentum: null,
    industry: null,
    money: null,
    valuation: null
  };
  if (sumW < minAvailableWeight || sumW === 0) {
    return { score: null, availableWeight: sumW, contributions };
  }
  const score = 50 + weightedDelta / sumW;
  for (const k of keys) {
    const p = percentiles[k];
    if (p !== null && Number.isFinite(p)) {
      contributions[k] = weights[k] * (p - 50) / sumW;
    }
  }
  return { score, availableWeight: sumW, contributions };
}
var FACTOR_LABELS_FA = {
  trend: "\u0631\u0648\u0646\u062F",
  momentum: "\u0645\u0648\u0645\u0646\u062A\u0648\u0645",
  industry: "\u0642\u062F\u0631\u062A \u0635\u0646\u0639\u062A",
  money: "\u062C\u0647\u062A \u062C\u0631\u06CC\u0627\u0646 \u067E\u0648\u0644",
  valuation: "\u0627\u0631\u0632\u0634\u200C\u06AF\u0630\u0627\u0631\u06CC (P/E)"
};
function scoreUniverse(instruments, barsByIns, snapshotsByIns, sessionDate, marketDates, config = SCORING_CONFIG) {
  const configHash = getConfigHash(config);
  const last5MarketDates = new Set(marketDates.slice(-config.recent_trade_lookback));
  const last60MarketDates = new Set(marketDates.slice(-60));
  const stockInstruments = instruments.filter((ins) => !ins.is_reference);
  const internals = [];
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
    let notScoredReason = null;
    if (tradedSessions < config.min_traded_sessions) {
      eligible = false;
      notScoredReason = `\u0633\u0627\u0628\u0642\u0647 \u0645\u0639\u0627\u0645\u0644\u0627\u062A\u06CC \u0646\u0627\u06A9\u0627\u0641\u06CC (${toPersianDigits(tradedSessions)} \u0631\u0648\u0632\u061B \u062D\u062F\u0627\u0642\u0644 ${toPersianDigits(config.min_traded_sessions)} \u0631\u0648\u0632 \u0644\u0627\u0632\u0645 \u0627\u0633\u062A)`;
    } else if (!tradedInLast5) {
      eligible = false;
      notScoredReason = `\u062F\u0631 ${toPersianDigits(config.recent_trade_lookback)} \u0646\u0634\u0633\u062A \u0627\u062E\u06CC\u0631 \u0645\u0639\u0627\u0645\u0644\u0647 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A (\u0627\u062D\u062A\u0645\u0627\u0644 \u062A\u0648\u0642\u0641 \u0646\u0645\u0627\u062F)`;
    } else if (medianValue20 < config.min_median_value_20) {
      eligible = false;
      notScoredReason = `\u0645\u06CC\u0627\u0646\u0647 \u0627\u0631\u0632\u0634 \u0645\u0639\u0627\u0645\u0644\u0627\u062A \u06F2\u06F0 \u0631\u0648\u0632\u0647 \u06A9\u0645\u062A\u0631 \u0627\u0632 \u062D\u062F \u0645\u062C\u0627\u0632 (${toPersianDigits((medianValue20 / 1e10).toFixed(2))} \u0645\u06CC\u0644\u06CC\u0627\u0631\u062F \u062A\u0648\u0645\u0627\u0646\u061B \u062D\u062F\u0627\u0642\u0644 ${toPersianDigits(config.min_median_value_20 / 1e10)} \u0645\u06CC\u0644\u06CC\u0627\u0631\u062F \u062A\u0648\u0645\u0627\u0646)`;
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
    let rawTrend = null;
    let closeVsSma50 = null;
    let rawMom60Skip5 = null;
    let rawMom20 = null;
    let ret60 = null;
    let rawMoney = null;
    let vol60 = null;
    let maxDrawdown120 = null;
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
    const clean60 = computeCleanDailyReturns(
      traded.slice(-61).map((b) => ({ date: b.date, value: b.adj_close })),
      config.closure_gap_calendar_days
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
      latestRsi14
    });
  }
  const industryRet60Map = /* @__PURE__ */ new Map();
  const industryPeMap = /* @__PURE__ */ new Map();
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
  const eligibleIndices = [];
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
  const valRelRaws = eligibleIndices.map((idx) => {
    const m = internals[idx];
    if (m.eps === null) return null;
    if (m.eps <= 0 || m.pe === null || m.pe <= 0) return null;
    const peers = industryPeMap.get(m.instrument.industry) || [];
    if (peers.length < config.min_industry_peers) {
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
  const valPctsRaw = computePercentiles(valRelRaws, false);
  const valPcts = eligibleIndices.map((idx, pos) => {
    const m = internals[idx];
    if (m.eps !== null && m.eps <= 0) return 0;
    return valPctsRaw[pos];
  });
  const vol60Pcts = computePercentiles(eligibleIndices.map((idx) => internals[idx].vol60), true);
  const dd120Pcts = computePercentiles(eligibleIndices.map((idx) => internals[idx].maxDrawdown120), true);
  const illiqPcts = computePercentiles(eligibleIndices.map((idx) => internals[idx].medianValue20), false);
  const totalWeight = Object.values(config.weights).reduce((a, b) => a + b, 0);
  const eligiblePosByIns = /* @__PURE__ */ new Map();
  eligibleIndices.forEach((idx, pos) => eligiblePosByIns.set(internals[idx].instrument.ins_code, pos));
  const results = internals.map((m) => {
    const pos = eligiblePosByIns.get(m.instrument.ins_code);
    const flags = [];
    if (m.snapshot.probable_buy_queue) {
      flags.push({
        code: "PROBABLE_BUY_QUEUE",
        severity: "warning",
        label_fa: "\u0635\u0641 \u062E\u0631\u06CC\u062F \u0627\u062D\u062A\u0645\u0627\u0644\u06CC",
        detail_fa: "\u0642\u06CC\u0645\u062A \u067E\u0627\u06CC\u0627\u0646\u06CC \u0646\u0632\u062F\u06CC\u06A9 \u0633\u0642\u0641 \u0645\u062C\u0627\u0632 \u0631\u0648\u0632\u0627\u0646\u0647 \u0627\u0633\u062A\u061B \u0645\u0645\u06A9\u0646 \u0627\u0633\u062A \u0633\u0641\u0627\u0631\u0634 \u062E\u0631\u06CC\u062F \u0628\u0647 \u0622\u0633\u0627\u0646\u06CC \u0627\u062C\u0631\u0627 \u0646\u0634\u0648\u062F."
      });
    }
    if (m.snapshot.probable_sell_queue) {
      flags.push({
        code: "PROBABLE_SELL_QUEUE",
        severity: "danger",
        label_fa: "\u0635\u0641 \u0641\u0631\u0648\u0634 \u0627\u062D\u062A\u0645\u0627\u0644\u06CC",
        detail_fa: "\u0642\u06CC\u0645\u062A \u067E\u0627\u06CC\u0627\u0646\u06CC \u0646\u0632\u062F\u06CC\u06A9 \u06A9\u0641 \u0645\u062C\u0627\u0632 \u0631\u0648\u0632\u0627\u0646\u0647 \u0627\u0633\u062A\u061B \u0646\u0642\u062F\u0634\u0648\u0646\u062F\u06AF\u06CC \u0641\u0631\u0648\u0634 \u062F\u0631 \u0627\u06CC\u0646 \u0642\u06CC\u0645\u062A \u0645\u0645\u06A9\u0646 \u0627\u0633\u062A \u0645\u062D\u062F\u0648\u062F \u0628\u0627\u0634\u062F."
      });
    }
    if (m.latestRsi14 !== null && m.latestRsi14 > config.rsi_overbought) {
      flags.push({
        code: "RSI_OVERBOUGHT",
        severity: "info",
        label_fa: `RSI \u0628\u0627\u0644\u0627 (${toPersianDigits(m.latestRsi14.toFixed(0))})`,
        detail_fa: "\u0634\u0627\u062E\u0635 \u0642\u062F\u0631\u062A \u0646\u0633\u0628\u06CC \u06F1\u06F4 \u0631\u0648\u0632\u0647 \u0628\u0627\u0644\u0627\u06CC \u06F7\u06F5 \u0627\u0633\u062A \u06A9\u0647 \u0646\u0634\u0627\u0646\u200C\u062F\u0647\u0646\u062F\u0647\u0654 \u0631\u0634\u062F \u0633\u0631\u06CC\u0639 \u0627\u062E\u06CC\u0631 \u0627\u0633\u062A."
      });
    } else if (m.latestRsi14 !== null && m.latestRsi14 < config.rsi_oversold) {
      flags.push({
        code: "RSI_OVERSOLD",
        severity: "info",
        label_fa: `RSI \u067E\u0627\u06CC\u06CC\u0646 (${toPersianDigits(m.latestRsi14.toFixed(0))})`,
        detail_fa: "\u0634\u0627\u062E\u0635 \u0642\u062F\u0631\u062A \u0646\u0633\u0628\u06CC \u06F1\u06F4 \u0631\u0648\u0632\u0647 \u0632\u06CC\u0631 \u06F2\u06F5 \u0627\u0633\u062A \u06A9\u0647 \u0646\u0634\u0627\u0646\u200C\u062F\u0647\u0646\u062F\u0647\u0654 \u0627\u0641\u062A \u067E\u06CC\u0648\u0633\u062A\u0647 \u0627\u062E\u06CC\u0631 \u0627\u0633\u062A."
      });
    }
    if (m.medianValue20 < config.thin_value_threshold) {
      flags.push({
        code: "THIN_TRADING",
        severity: "warning",
        label_fa: "\u0646\u0642\u062F\u0634\u0648\u0646\u062F\u06AF\u06CC \u067E\u0627\u06CC\u06CC\u0646",
        detail_fa: `\u0645\u06CC\u0627\u0646\u0647 \u0627\u0631\u0632\u0634 \u0645\u0639\u0627\u0645\u0644\u0627\u062A \u06F2\u06F0 \u0631\u0648\u0632\u0647 \u062D\u062F\u0648\u062F ${toPersianDigits((m.medianValue20 / 1e10).toFixed(1))} \u0645\u06CC\u0644\u06CC\u0627\u0631\u062F \u062A\u0648\u0645\u0627\u0646 \u0627\u0633\u062A.`
      });
    }
    if (m.hasAdjustmentInWindow) {
      flags.push({
        code: "ADJUSTED_WINDOW",
        severity: "warning",
        label_fa: "\u062A\u0639\u062F\u06CC\u0644 \u0642\u06CC\u0645\u062A \u062F\u0631 \u067E\u0646\u062C\u0631\u0647 \u0645\u062D\u0627\u0633\u0628\u0647",
        detail_fa: "\u0634\u06A9\u0627\u0641 \u0642\u06CC\u0645\u062A\u06CC (\u0627\u062D\u062A\u0645\u0627\u0644\u0627\u064B \u0627\u0641\u0632\u0627\u06CC\u0634 \u0633\u0631\u0645\u0627\u06CC\u0647 \u06CC\u0627 \u0633\u0648\u062F \u0646\u0642\u062F\u06CC) \u062F\u0631 \u06F1\u06F2\u06F0 \u0646\u0634\u0633\u062A \u0627\u062E\u06CC\u0631 \u0628\u0647 \u0635\u0648\u0631\u062A \u0645\u0639\u06A9\u0648\u0633 \u062A\u0639\u062F\u06CC\u0644 \u0634\u062F\u0647 \u0627\u0633\u062A."
      });
    }
    if (m.closureAffected) {
      flags.push({
        code: "CLOSURE_SPAN",
        severity: "warning",
        label_fa: "\u062A\u062F\u0627\u062E\u0644 \u0628\u0627 \u062A\u0639\u0637\u06CC\u0644\u06CC \u0637\u0648\u0644\u0627\u0646\u06CC \u0628\u0627\u0632\u0627\u0631",
        detail_fa: "\u067E\u0646\u062C\u0631\u0647 \u062F\u0627\u062F\u0647 \u0634\u0627\u0645\u0644 \u0648\u0642\u0641\u0647\u0654 \u0628\u06CC\u0634 \u0627\u0632 \u06F1\u06F0 \u0631\u0648\u0632 \u062A\u0642\u0648\u06CC\u0645\u06CC (\u0645\u0627\u0646\u0646\u062F \u062A\u0639\u0637\u06CC\u0644\u06CC \u06F8\u06F0 \u0631\u0648\u0632\u0647 \u06F2\u06F0\u06F2\u06F6) \u0627\u0633\u062A\u061B \u0627\u06CC\u0646 \u0641\u0648\u0627\u0635\u0644 \u0627\u0632 \u0645\u062D\u0627\u0633\u0628\u0647\u0654 \u0646\u0648\u0633\u0627\u0646 \u0648 \u0647\u0645\u0628\u0633\u062A\u06AF\u06CC \u062D\u0630\u0641 \u0634\u062F\u0647\u200C\u0627\u0646\u062F \u0648 \u0627\u0637\u0645\u06CC\u0646\u0627\u0646 \u062F\u0627\u062F\u0647 \u06A9\u0627\u0647\u0634 \u06CC\u0627\u0641\u062A\u0647 \u0627\u0633\u062A (\u0627\u0645\u062A\u06CC\u0627\u0632 \u062A\u063A\u06CC\u06CC\u0631 \u0646\u06A9\u0631\u062F\u0647 \u0627\u0633\u062A)."
      });
    }
    if (m.snapshot.is_halted) {
      flags.push({
        code: "HALTED",
        severity: "danger",
        label_fa: "\u0646\u0645\u0627\u062F \u0645\u062A\u0648\u0642\u0641",
        detail_fa: "\u0627\u06CC\u0646 \u0646\u0645\u0627\u062F \u062F\u0631 \u0646\u0634\u0633\u062A \u062C\u0627\u0631\u06CC \u0645\u0639\u0627\u0645\u0644\u0647 \u0646\u0634\u062F\u0647 \u0648 \u0648\u0636\u0639\u06CC\u062A \u062A\u0648\u0642\u0641 \u062F\u0627\u0631\u062F."
      });
    }
    const changePct = m.snapshot.yesterday > 0 ? (m.snapshot.close - m.snapshot.yesterday) / m.snapshot.yesterday * 100 : 0;
    if (!m.eligible || pos === void 0) {
      const historyRatio2 = Math.min(m.tradedSessions / 250, 1);
      const traded60Ratio2 = Math.min(m.tradedLast60 / 60, 1);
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
          illiquidity_pct: null
        },
        confidence_score: Math.round((historyRatio2 * 0.4 + traded60Ratio2 * 0.4) * 100),
        confidence_level: "low",
        confidence_components: {
          history_ratio: historyRatio2,
          traded_60_ratio: traded60Ratio2,
          weight_ratio: 0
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
        eps: m.snapshot.eps
      };
    }
    const pMom60 = mom60Pcts[pos];
    const pMom20 = mom20Pcts[pos];
    const pMomentum = pMom60 !== null && pMom20 !== null ? (pMom60 + pMom20) / 2 : pMom60 ?? pMom20 ?? null;
    const pcts = {
      trend: trendPcts[pos],
      momentum: pMomentum,
      industry: indPcts[pos],
      money: moneyPcts[pos],
      valuation: valPcts[pos]
    };
    const { score, availableWeight, contributions } = combineFactorScore(
      pcts,
      config.weights,
      config.min_available_weight
    );
    const factors = ["trend", "momentum", "industry", "money", "valuation"].map(
      (key) => {
        const p = pcts[key];
        const c = contributions[key];
        const available = p !== null && c !== null;
        let raw_value = null;
        let raw_display_fa = "\u0646\u0627\u0645\u0648\u062C\u0648\u062F";
        let explanation_fa = `${FACTOR_LABELS_FA[key]}: \u062F\u0627\u062F\u0647 \u06A9\u0627\u0641\u06CC \u0628\u0631\u0627\u06CC \u0645\u062D\u0627\u0633\u0628\u0647 \u0645\u0648\u062C\u0648\u062F \u0646\u06CC\u0633\u062A.`;
        if (key === "trend") {
          raw_value = m.rawTrend;
          if (m.closeVsSma50 !== null && available) {
            raw_display_fa = fmtPctFa(m.closeVsSma50);
            const rel = m.closeVsSma50 >= 0 ? "\u0628\u0627\u0644\u0627\u062A\u0631" : "\u067E\u0627\u06CC\u06CC\u0646\u200C\u062A\u0631";
            explanation_fa = `\u0631\u0648\u0646\u062F: \u0642\u06CC\u0645\u062A ${toPersianDigits(Math.abs(m.closeVsSma50 * 100).toFixed(1))}\u066A ${rel} \u0627\u0632 \u0645\u06CC\u0627\u0646\u06AF\u06CC\u0646 \u06F5\u06F0 \u0631\u0648\u0632\u0647\u061B \u0628\u0647\u062A\u0631 \u0627\u0632 ${toPersianDigits(Math.round(p))}\u066A \u0633\u0647\u0645\u200C\u0647\u0627\u061B \u0627\u062B\u0631 ${fmtNumFa(c, 1)}`;
          }
        } else if (key === "momentum") {
          raw_value = m.rawMom20;
          if (available) {
            raw_display_fa = `\u06F2\u06F0 \u0631\u0648\u0632\u0647 ${m.rawMom20 !== null ? fmtPctFa(m.rawMom20) : "\u2014"}`;
            explanation_fa = `\u0645\u0648\u0645\u0646\u062A\u0648\u0645: \u0645\u06CC\u0627\u0646\u06AF\u06CC\u0646 \u0635\u062F\u06A9 \u0628\u0627\u0632\u062F\u0647 \u06F6\u06F0 \u0631\u0648\u0632\u0647 \u0628\u0627 \u0648\u0642\u0641\u0647 \u0648 \u0628\u0627\u0632\u062F\u0647 \u06F2\u06F0 \u0631\u0648\u0632\u0647\u061B \u0628\u0647\u062A\u0631 \u0627\u0632 ${toPersianDigits(Math.round(p))}\u066A \u0633\u0647\u0645\u200C\u0647\u0627\u061B \u0627\u062B\u0631 ${fmtNumFa(c, 1)}`;
          }
        } else if (key === "industry") {
          raw_value = indRelRaws[pos];
          if (raw_value !== null && available) {
            raw_display_fa = fmtPctFa(raw_value);
            const rel = raw_value >= 0 ? "\u0628\u0627\u0644\u0627\u062A\u0631" : "\u067E\u0627\u06CC\u06CC\u0646\u200C\u062A\u0631";
            explanation_fa = `\u0642\u062F\u0631\u062A \u0635\u0646\u0639\u062A: \u0628\u0627\u0632\u062F\u0647 \u06F6\u06F0 \u0631\u0648\u0632\u0647 ${toPersianDigits(Math.abs(raw_value * 100).toFixed(1))} \u0648\u0627\u062D\u062F \u062F\u0631\u0635\u062F ${rel} \u0627\u0632 \u0645\u06CC\u0627\u0646\u0647 \u0635\u0646\u0639\u062A\u061B \u0628\u0647\u062A\u0631 \u0627\u0632 ${toPersianDigits(Math.round(p))}\u066A \u0633\u0647\u0645\u200C\u0647\u0627\u061B \u0627\u062B\u0631 ${fmtNumFa(c, 1)}`;
          } else {
            explanation_fa = "\u0642\u062F\u0631\u062A \u0635\u0646\u0639\u062A: \u062A\u0639\u062F\u0627\u062F \u0633\u0647\u0645\u200C\u0647\u0627\u06CC \u0648\u0627\u062C\u062F \u0634\u0631\u0627\u06CC\u0637 \u0635\u0646\u0639\u062A \u06A9\u0645\u062A\u0631 \u0627\u0632 \u06F5 \u0627\u0633\u062A.";
          }
        } else if (key === "money") {
          raw_value = m.rawMoney;
          if (raw_value !== null && available) {
            raw_display_fa = fmtPctFa(raw_value);
            const dir = raw_value >= 0 ? "\u0645\u062B\u0628\u062A" : "\u0645\u0646\u0641\u06CC";
            explanation_fa = `\u062C\u0647\u062A \u062C\u0631\u06CC\u0627\u0646 \u067E\u0648\u0644: \u0634\u0627\u062E\u0635 \u062C\u0647\u062A\u200C\u062F\u0627\u0631 \u06F2\u06F0 \u0631\u0648\u0632\u0647 ${dir} (${fmtPctFa(raw_value)})\u061B \u0628\u0647\u062A\u0631 \u0627\u0632 ${toPersianDigits(Math.round(p))}\u066A \u0633\u0647\u0645\u200C\u0647\u0627\u061B \u0627\u062B\u0631 ${fmtNumFa(c, 1)}`;
          }
        } else if (key === "valuation") {
          if (m.eps !== null && m.eps <= 0 && available) {
            raw_value = m.pe;
            raw_display_fa = "EPS \u0645\u0646\u0641\u06CC";
            explanation_fa = `\u0627\u0631\u0632\u0634\u200C\u06AF\u0630\u0627\u0631\u06CC (P/E): \u0633\u0648\u062F \u0647\u0631 \u0633\u0647\u0645 \u0645\u0646\u0641\u06CC \u0627\u0633\u062A (\u0635\u062F\u06A9 \u06F0)\u061B \u0627\u062B\u0631 ${fmtNumFa(c, 1)}`;
          } else if (valRelRaws[pos] !== null && available) {
            raw_value = valRelRaws[pos];
            raw_display_fa = `\u0646\u0633\u0628\u062A ${toPersianDigits(valRelRaws[pos].toFixed(2))}x`;
            const rel = valRelRaws[pos] <= 1 ? "\u0627\u0631\u0632\u0627\u0646\u200C\u062A\u0631" : "\u06AF\u0631\u0627\u0646\u200C\u062A\u0631";
            explanation_fa = `\u0627\u0631\u0632\u0634\u200C\u06AF\u0630\u0627\u0631\u06CC (P/E): \u0646\u0633\u0628\u062A \u0642\u06CC\u0645\u062A \u0628\u0647 \u062F\u0631\u0622\u0645\u062F ${toPersianDigits(valRelRaws[pos].toFixed(2))} \u0628\u0631\u0627\u0628\u0631 \u0645\u06CC\u0627\u0646\u0647 \u0635\u0646\u0639\u062A (${rel})\u061B \u0628\u0647\u062A\u0631 \u0627\u0632 ${toPersianDigits(Math.round(p))}\u066A \u0633\u0647\u0645\u200C\u0647\u0627\u061B \u0627\u062B\u0631 ${fmtNumFa(c, 1)}`;
          } else if (m.eps === null) {
            explanation_fa = "\u0627\u0631\u0632\u0634\u200C\u06AF\u0630\u0627\u0631\u06CC (P/E): \u0633\u0648\u062F \u0647\u0631 \u0633\u0647\u0645 (EPS) \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.";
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
          explanation_fa
        };
      }
    );
    const pros = factors.filter((f) => f.contribution !== null && f.contribution > 0).sort((a, b) => (b.contribution ?? 0) - (a.contribution ?? 0));
    const cons = factors.filter((f) => f.contribution !== null && f.contribution < 0).sort((a, b) => (a.contribution ?? 0) - (b.contribution ?? 0));
    const pVol = vol60Pcts[pos] ?? 50;
    const pDd = dd120Pcts[pos] ?? 50;
    const pIlliq = illiqPcts[pos] ?? 50;
    const riskRaw = 0.4 * pVol + 0.35 * pDd + 0.25 * pIlliq;
    const riskScore = Math.round(riskRaw);
    const riskLevel = riskScore < 34 ? "low" : riskScore < 67 ? "medium" : "high";
    const historyRatio = Math.min(m.tradedSessions / 250, 1);
    const traded60Ratio = Math.min(m.tradedLast60 / 60, 1);
    const weightRatio = Math.min(availableWeight / totalWeight, 1);
    const closurePenalty = m.closureAffected ? 12 : 0;
    const confidenceScore = Math.max(
      0,
      Math.round((0.4 * historyRatio + 0.4 * traded60Ratio + 0.2 * weightRatio) * 100 - closurePenalty)
    );
    const confidenceLevel = confidenceScore >= 80 ? "high" : confidenceScore >= 60 ? "medium" : "low";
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
      not_scored_reason: score === null ? `\u0645\u062C\u0645\u0648\u0639 \u0648\u0632\u0646 \u0641\u0627\u06A9\u062A\u0648\u0631\u0647\u0627\u06CC \u0645\u0648\u062C\u0648\u062F (${toPersianDigits(availableWeight)}) \u06A9\u0645\u062A\u0631 \u0627\u0632 \u062D\u062F\u0627\u0642\u0644 \u0645\u062C\u0627\u0632 (${toPersianDigits(config.min_available_weight)}) \u0627\u0633\u062A.` : null,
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
        illiquidity_pct: Number(pIlliq.toFixed(1))
      },
      confidence_score: confidenceScore,
      confidence_level: confidenceLevel,
      confidence_components: {
        history_ratio: Number(historyRatio.toFixed(3)),
        traded_60_ratio: Number(traded60Ratio.toFixed(3)),
        weight_ratio: Number(weightRatio.toFixed(3))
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
      eps: m.snapshot.eps
    };
  });
  const scored = results.filter((r) => r.score !== null).sort((a, b) => {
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
function runSpecSelfTests() {
  const vec1 = combineFactorScore({ trend: 80, momentum: 60, industry: 50, money: 40, valuation: 70 });
  const sumContrib1 = Object.values(vec1.contributions).reduce((a, b) => a + (b ?? 0), 0);
  const vec2 = combineFactorScore({ trend: 80, momentum: 60, industry: 50, money: 40, valuation: null });
  const sumContrib2 = Object.values(vec2.contributions).reduce((a, b) => a + (b ?? 0), 0);
  const realRet = ((1 + 0.5) / (1 + 0.4) - 1) * 100;
  const usdRet = ((1 + 0.5) / (1 + 0.2) - 1) * 100;
  return [
    {
      name: "\u0628\u0631\u062F\u0627\u0631 \u0622\u0632\u0645\u0648\u0646 \u0627\u0645\u062A\u06CC\u0627\u0632 \u06A9\u0627\u0645\u0644 (\u06F8\u06F0/\u06F6\u06F0/\u06F5\u06F0/\u06F4\u06F0/\u06F7\u06F0)",
      expected: "63.00",
      actual: vec1.score !== null ? vec1.score.toFixed(2) : "null",
      passed: vec1.score !== null && Math.abs(vec1.score - 63) < 1e-9
    },
    {
      name: "\u062A\u0637\u0628\u06CC\u0642 \u062C\u0645\u0639 \u0633\u0647\u0645 \u0641\u0627\u06A9\u062A\u0648\u0631\u0647\u0627 \u0628\u0627 (\u0627\u0645\u062A\u06CC\u0627\u0632 \u2212 \u06F5\u06F0)",
      expected: "+13.00",
      actual: `+${sumContrib1.toFixed(2)}`,
      passed: Math.abs(sumContrib1 - 13) < 1e-9
    },
    {
      name: "\u0628\u0631\u062F\u0627\u0631 \u0622\u0632\u0645\u0648\u0646 \u0628\u062F\u0648\u0646 \u0627\u0631\u0632\u0634\u200C\u06AF\u0630\u0627\u0631\u06CC (P/E \u0646\u0627\u0645\u0648\u062C\u0648\u062F)",
      expected: "61.25",
      actual: vec2.score !== null ? vec2.score.toFixed(2) : "null",
      passed: vec2.score !== null && Math.abs(vec2.score - 61.25) < 1e-9
    },
    {
      name: "\u062A\u0637\u0628\u06CC\u0642 \u0633\u0647\u0645 \u0641\u0627\u06A9\u062A\u0648\u0631\u0647\u0627 \u062F\u0631 \u062D\u0627\u0644\u062A \u0648\u0632\u0646 \u06F8\u06F0",
      expected: "+11.25",
      actual: `+${sumContrib2.toFixed(2)}`,
      passed: Math.abs(sumContrib2 - 11.25) < 1e-9
    },
    {
      name: "\u0641\u0631\u0645\u0648\u0644 \u0628\u0627\u0632\u062F\u0647 \u0648\u0627\u0642\u0639\u06CC (r=50%, \u03C0=40%)",
      expected: "7.14%",
      actual: `${realRet.toFixed(2)}%`,
      passed: Math.abs(realRet - 7.142857) < 0.01
    },
    {
      name: "\u0641\u0631\u0645\u0648\u0644 \u0628\u0627\u0632\u062F\u0647 \u062F\u0644\u0627\u0631\u06CC (r=50%, fx=20%)",
      expected: "25.00%",
      actual: `${usdRet.toFixed(2)}%`,
      passed: Math.abs(usdRet - 25) < 1e-9
    }
  ];
}

// server/quality.ts
function validateDailyBar(bar, todayIso) {
  if (!bar.date || !/^\d{4}-\d{2}-\d{2}$/.test(bar.date)) {
    return { valid: false, reason: "\u0641\u0631\u0645\u062A \u062A\u0627\u0631\u06CC\u062E \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A" };
  }
  if (bar.date > todayIso) {
    return { valid: false, reason: "\u062A\u0627\u0631\u06CC\u062E \u062F\u0631 \u0622\u06CC\u0646\u062F\u0647 \u0627\u0633\u062A" };
  }
  if (bar.volume < 0 || bar.value < 0 || bar.trades < 0) {
    return { valid: false, reason: "\u062D\u062C\u0645\u060C \u0627\u0631\u0632\u0634 \u06CC\u0627 \u062A\u0639\u062F\u0627\u062F \u0645\u0639\u0627\u0645\u0644\u0627\u062A \u0645\u0646\u0641\u06CC \u0627\u0633\u062A" };
  }
  if (bar.trades > 0) {
    if (bar.open <= 0 || bar.high <= 0 || bar.low <= 0 || bar.close <= 0 || bar.last <= 0) {
      return { valid: false, reason: "\u0642\u06CC\u0645\u062A \u0635\u0641\u0631 \u06CC\u0627 \u0645\u0646\u0641\u06CC \u062F\u0631 \u0631\u0648\u0632 \u062F\u0627\u0631\u0627\u06CC \u0645\u0639\u0627\u0645\u0644\u0647" };
    }
    const eps = 1e-6;
    if (bar.low - eps > bar.open || bar.open - eps > bar.high || bar.low - eps > bar.close || bar.close - eps > bar.high || bar.low - eps > bar.last || bar.last - eps > bar.high) {
      return {
        valid: false,
        reason: "\u0646\u0642\u0636 \u0634\u0631\u0637 \u0642\u06CC\u0645\u062A\u06CC: low <= open, close, last <= high"
      };
    }
  }
  return { valid: true };
}
function filterAndQuarantineBars(bars, runId, todayIso) {
  const seenDates = /* @__PURE__ */ new Set();
  const accepted = [];
  const quarantined = [];
  for (const bar of bars) {
    const key = `${bar.ins_code}:${bar.date}`;
    if (seenDates.has(key)) {
      quarantined.push({
        id: `q-${runId}-${bar.ins_code}-${bar.date}-dup`,
        run_id: runId,
        ins_code: bar.ins_code,
        date: bar.date,
        reason: "\u0631\u06A9\u0648\u0631\u062F \u062A\u06A9\u0631\u0627\u0631\u06CC \u0628\u0631\u0627\u06CC \u06CC\u06A9 \u0646\u0645\u0627\u062F \u0648 \u062A\u0627\u0631\u06CC\u062E",
        raw_json: JSON.stringify(bar)
      });
      continue;
    }
    const check = validateDailyBar(bar, todayIso);
    if (!check.valid) {
      quarantined.push({
        id: `q-${runId}-${bar.ins_code}-${bar.date}-${quarantined.length}`,
        run_id: runId,
        ins_code: bar.ins_code,
        date: bar.date,
        reason: check.reason || "\u062E\u0637\u0627\u06CC \u0627\u0639\u062A\u0628\u0627\u0631\u0633\u0646\u062C\u06CC \u0646\u0627\u0645\u0634\u062E\u0635",
        raw_json: JSON.stringify(bar)
      });
      continue;
    }
    seenDates.add(key);
    accepted.push(bar);
  }
  return { accepted, quarantined };
}

// server/portfolio.ts
var PORTFOLIO_RULES = {
  /** Estimated Tehran Stock Exchange buy transaction fee (0.3712%). */
  buyFeeRate: 3712e-6,
  /** Realistic minimum purchase order size on TSE in Toman (500,000 Toman = 5M Rial). */
  minOrderToman: 5e5,
  /** Minimum budget recommended for multi-sector diversification in Toman. */
  minDiversifiedBudgetToman: 2e6,
  /** Minimum data confidence required to include a stock in an executable portfolio. */
  minConfidenceScore: 45,
  /** Default hard cap on any single sector weight (%). */
  maxSectorWeightPct: 35,
  /** Default hard cap on any single stock weight when >= 5 positions (%). */
  maxStockWeightPct: 25,
  /** Intra-sector Spearman correlation threshold above which we prefer an uncorrelated peer. */
  intraSectorHighCorr: 0.78,
  /** Minimum paired clean daily returns for correlation calculation (reuses ECO-FR-08 rule). */
  minPairedCorrSessions: SCORING_CONFIG.correlation.min_paired_sessions
};
function median2(values) {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[m - 1] + s[m]) / 2 : s[m];
}
function fmtTomanFa(val) {
  return toPersianDigits(Math.round(val).toLocaleString("en-US"));
}
function capAndNormalizeWeights(rawWeights, maxWeight) {
  const n = rawWeights.length;
  const weights = new Array(n).fill(0);
  const capped = new Array(n).fill(false);
  if (n === 0) return { weights, capped };
  const effectiveCap = Math.max(maxWeight, 1 / n);
  const active = new Set(rawWeights.map((_, i) => i));
  let remainingMass = 1;
  while (active.size > 0) {
    let sumRaw = 0;
    for (const i of active) sumRaw += Math.max(1e-4, rawWeights[i]);
    let newlyCapped = false;
    for (const i of [...active]) {
      const share = Math.max(1e-4, rawWeights[i]) / sumRaw * remainingMass;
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
        weights[i] = Math.max(1e-4, rawWeights[i]) / sumRaw * remainingMass;
      }
      break;
    }
  }
  return { weights, capped };
}
function buildDailyReturnMap(bars) {
  const adj = adjustBars(bars, SCORING_CONFIG.adjustment_gap_threshold);
  const traded = adj.filter((b) => b.trades > 0).slice(-65);
  const clean = computeCleanDailyReturns(
    traded.map((b) => ({ date: b.date, value: b.adj_close })),
    SCORING_CONFIG.closure_gap_calendar_days
  );
  return new Map(clean.map((r) => [r.date, r.ret]));
}
function computePairCorrelation(mapA, mapB) {
  const xs = [];
  const ys = [];
  for (const [date, valA] of mapA.entries()) {
    const valB = mapB.get(date);
    if (valB !== void 0) {
      xs.push(valA);
      ys.push(valB);
    }
  }
  const res = spearmanCorrelation(xs, ys, PORTFOLIO_RULES.minPairedCorrSessions);
  return { value: res.value, n: res.n };
}
function buildBalancedPortfolio(input) {
  const budgetToman = Math.floor(input.budgetToman);
  const budgetRial = budgetToman * 10;
  const buyFeeRate = input.overrides?.buyFeeRate ?? PORTFOLIO_RULES.buyFeeRate;
  const minOrderToman = input.overrides?.minOrderToman ?? PORTFOLIO_RULES.minOrderToman;
  const maxSectorWeightPct = input.overrides?.maxSectorWeightPct ?? PORTFOLIO_RULES.maxSectorWeightPct;
  const maxStockWeightPct = input.overrides?.maxStockWeightPct ?? PORTFOLIO_RULES.maxStockWeightPct;
  const minOrderRial = minOrderToman * 10;
  const configHash = getConfigHash(SCORING_CONFIG);
  const scoreByIns = new Map(input.latestScores.map((s) => [s.ins_code, s]));
  const excludedStocks = [];
  const excludedSectors = [];
  const limitations = [];
  const isDefensiveMarket = input.decliners > input.advancers;
  const marketRegimeFa = isDefensiveMarket ? "\u0628\u0627\u0632\u0627\u0631 \u0645\u062A\u0645\u0627\u06CC\u0644 \u0628\u0647 \u0627\u062D\u062A\u06CC\u0627\u0637 (\u062A\u0639\u062F\u0627\u062F \u0646\u0645\u0627\u062F\u0647\u0627\u06CC \u0645\u0646\u0641\u06CC \u0628\u06CC\u0634\u062A\u0631 \u0627\u0632 \u0645\u062B\u0628\u062A \u0627\u0633\u062A\u061B \u0648\u0632\u0646 \u0628\u06CC\u0634\u062A\u0631 \u0628\u0647 \u0635\u0646\u0627\u06CC\u0639 \u06A9\u0645\u200C\u0631\u06CC\u0633\u06A9\u200C\u062A\u0631)" : "\u0628\u0627\u0632\u0627\u0631 \u0645\u062A\u0639\u0627\u062F\u0644 \u06CC\u0627 \u0631\u0648\u200C\u0628\u0647\u200C\u0631\u0634\u062F (\u062A\u0631\u06A9\u06CC\u0628 \u0645\u062A\u0648\u0627\u0632\u0646 \u06A9\u06CC\u0641\u06CC\u062A \u0627\u0645\u062A\u06CC\u0627\u0632\u060C \u0646\u0642\u062F\u0634\u0648\u0646\u062F\u06AF\u06CC \u0648 \u06A9\u0646\u062A\u0631\u0644 \u0631\u06CC\u0633\u06A9)";
  if (budgetToman < minOrderToman) {
    limitations.push(
      `\u0628\u0648\u062F\u062C\u0647 \u0648\u0627\u0631\u062F\u0634\u062F\u0647 (${fmtTomanFa(budgetToman)} \u062A\u0648\u0645\u0627\u0646) \u06A9\u0645\u062A\u0631 \u0627\u0632 \u062D\u062F\u0627\u0642\u0644 \u0633\u0641\u0627\u0631\u0634 \u0645\u0631\u0633\u0648\u0645 \u0628\u0648\u0631\u0633 \u062A\u0647\u0631\u0627\u0646 (${fmtTomanFa(minOrderToman)} \u062A\u0648\u0645\u0627\u0646) \u0627\u0633\u062A \u0648 \u0627\u0645\u06A9\u0627\u0646 \u0633\u0627\u062E\u062A \u0633\u0628\u062F \u0642\u0627\u0628\u0644 \u0645\u0639\u0627\u0645\u0644\u0647 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F.`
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
      diversification_rating_fa: "\u0646\u0627\u0645\u0645\u06A9\u0646 (\u0628\u0648\u062F\u062C\u0647 \u0646\u0627\u06A9\u0627\u0641\u06CC)",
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
      excluded_stocks: []
    };
  }
  const allIndustries = /* @__PURE__ */ new Set();
  const eligibleByIndustry = /* @__PURE__ */ new Map();
  const stockRetMaps = /* @__PURE__ */ new Map();
  for (const ins of input.instruments) {
    if (ins.is_reference) {
      excludedStocks.push({
        name: ins.name,
        symbol: ins.symbol,
        industry: ins.industry,
        reason_fa: "\u0627\u0628\u0632\u0627\u0631 \u0645\u0631\u062C\u0639 (\u0635\u0646\u062F\u0648\u0642 \u0637\u0644\u0627)\u061B \u0628\u0631\u0627\u06CC \u0645\u0642\u0627\u06CC\u0633\u0647 \u0628\u06CC\u0646\u200C\u0628\u0627\u0632\u0627\u0631\u06CC \u0646\u06AF\u0647\u062F\u0627\u0631\u06CC \u0645\u06CC\u200C\u0634\u0648\u062F \u0648 \u0648\u0627\u0631\u062F \u0633\u0628\u062F \u0633\u0647\u0627\u0645 \u0646\u0645\u06CC\u200C\u0634\u0648\u062F."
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
        reason_fa: "\u0642\u06CC\u0645\u062A \u067E\u0627\u06CC\u0627\u0646\u06CC \u0645\u0639\u062A\u0628\u0631 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A."
      });
      continue;
    }
    if (snap.is_halted || snap.trades <= 0) {
      excludedStocks.push({
        name: ins.name,
        symbol: ins.symbol,
        industry: ins.industry,
        reason_fa: "\u0646\u0645\u0627\u062F \u0645\u062A\u0648\u0642\u0641 \u06CC\u0627 \u0628\u062F\u0648\u0646 \u0645\u0639\u0627\u0645\u0644\u0647 \u062F\u0631 \u0646\u0634\u0633\u062A \u0627\u062E\u06CC\u0631 \u0627\u0633\u062A."
      });
      continue;
    }
    if (!sr || !sr.eligible || sr.score === null) {
      excludedStocks.push({
        name: ins.name,
        symbol: ins.symbol,
        industry: ins.industry,
        reason_fa: sr?.not_scored_reason || "\u0633\u0647\u0645 \u0634\u0631\u0627\u06CC\u0637 \u067E\u0627\u06CC\u0647 \u0627\u0645\u062A\u06CC\u0627\u0632\u062F\u0647\u06CC \u0631\u0627 \u0646\u062F\u0627\u0631\u062F."
      });
      continue;
    }
    if ((sr.confidence_score ?? 0) < PORTFOLIO_RULES.minConfidenceScore) {
      excludedStocks.push({
        name: ins.name,
        symbol: ins.symbol,
        industry: ins.industry,
        reason_fa: `\u0627\u0637\u0645\u06CC\u0646\u0627\u0646 \u062F\u0627\u062F\u0647 \u067E\u0627\u06CC\u06CC\u0646 \u0627\u0633\u062A (${toPersianDigits(sr.confidence_score ?? 0)} \u0627\u0632 \u06F1\u06F0\u06F0\u061B \u062D\u062F\u0627\u0642\u0644 ${toPersianDigits(PORTFOLIO_RULES.minConfidenceScore)} \u0644\u0627\u0632\u0645 \u0627\u0633\u062A).`
      });
      continue;
    }
    if (snap.close * (1 + buyFeeRate) > budgetRial) {
      excludedStocks.push({
        name: ins.name,
        symbol: ins.symbol,
        industry: ins.industry,
        reason_fa: "\u0642\u06CC\u0645\u062A \u06CC\u06A9 \u0633\u0647\u0645 \u0628\u0647 \u0647\u0645\u0631\u0627\u0647 \u06A9\u0627\u0631\u0645\u0632\u062F \u0628\u06CC\u0634 \u0627\u0632 \u06A9\u0644 \u0628\u0648\u062F\u062C\u0647 \u0627\u0633\u062A."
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
  for (const ind of allIndustries) {
    if (!eligibleByIndustry.has(ind)) {
      excludedSectors.push({
        name: ind,
        reason_fa: "\u0647\u06CC\u0686 \u0633\u0647\u0645 \u0648\u0627\u062C\u062F \u0634\u0631\u0627\u06CC\u0637 \u0648 \u062F\u0627\u0631\u0627\u06CC \u062F\u0627\u062F\u0647 \u0645\u0639\u062A\u0628\u0631 \u0628\u0631\u0627\u06CC \u062A\u062E\u0635\u06CC\u0635 \u062F\u0631 \u0627\u06CC\u0646 \u0635\u0646\u0639\u062A \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0634\u062A."
      });
    }
  }
  const sectorCandidates = [];
  for (const [industry, list] of eligibleByIndustry.entries()) {
    const nonBuyQueue = list.filter((s) => !input.snapshotsByIns.get(s.ins_code)?.probable_buy_queue);
    const pool = nonBuyQueue.length > 0 ? nonBuyQueue : list;
    if (nonBuyQueue.length > 0 && nonBuyQueue.length < list.length) {
      for (const q of list.filter((s) => input.snapshotsByIns.get(s.ins_code)?.probable_buy_queue)) {
        excludedStocks.push({
          name: q.name,
          symbol: q.symbol,
          industry,
          reason_fa: "\u062F\u0631 \u0635\u0641 \u062E\u0631\u06CC\u062F \u0627\u062D\u062A\u0645\u0627\u0644\u06CC \u0642\u0631\u0627\u0631 \u062F\u0627\u0631\u062F \u0648 \u062C\u0627\u06CC\u06AF\u0632\u06CC\u0646 \u0642\u0627\u0628\u0644 \u0645\u0639\u0627\u0645\u0644\u0647 \u062F\u0631 \u0647\u0645\u06CC\u0646 \u0635\u0646\u0639\u062A \u0645\u0648\u062C\u0648\u062F \u0627\u0633\u062A."
        });
      }
    }
    const ranked = [...pool].sort((a, b) => {
      const qa = (a.score ?? 0) + Math.min(3, Math.log10(Math.max(1, a.median_value_20 / 1e9)));
      const qb = (b.score ?? 0) + Math.min(3, Math.log10(Math.max(1, b.median_value_20 / 1e9)));
      return qb - qa;
    });
    const topSlice = ranked.slice(0, Math.min(2, ranked.length));
    const avgScore = topSlice.reduce((a, b) => a + (b.score ?? 50), 0) / topSlice.length;
    const avgRisk = topSlice.reduce((a, b) => a + (b.risk_score ?? 50), 0) / topSlice.length;
    const medVal = median2(ranked.map((r) => r.median_value_20));
    const byDate = /* @__PURE__ */ new Map();
    for (const s of ranked) {
      const rm = stockRetMaps.get(s.ins_code);
      if (!rm) continue;
      for (const [d, ret] of rm.entries()) {
        const arr = byDate.get(d) || [];
        arr.push(ret);
        byDate.set(d, arr);
      }
    }
    const retMap = /* @__PURE__ */ new Map();
    for (const [d, vals] of byDate.entries()) {
      retMap.set(d, median2(vals));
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
      rawWeight: 1
    });
  }
  for (let i = 0; i < sectorCandidates.length; i++) {
    const corrValues = [];
    let minN = Infinity;
    for (let j = 0; j < sectorCandidates.length; j++) {
      if (i === j) continue;
      const { value, n } = computePairCorrelation(sectorCandidates[i].retMap, sectorCandidates[j].retMap);
      if (value !== null) {
        corrValues.push(value);
        if (n < minN) minN = n;
      }
    }
    const avgCorr = corrValues.length > 0 ? corrValues.reduce((a, b) => a + b, 0) / corrValues.length : null;
    sectorCandidates[i].avgCorrToOthers = avgCorr !== null ? Number(avgCorr.toFixed(3)) : null;
    sectorCandidates[i].corrSampleN = minN === Infinity ? 0 : minN;
    const sc = sectorCandidates[i];
    const scoreFactor = Math.pow(Math.max(20, sc.avgScore) / 50, 1.8);
    const liqFactor = Math.pow(Math.max(0.5, Math.min(2.5, Math.log10(Math.max(10, sc.medianValRial / 1e9)))), 0.35);
    const riskExp = isDefensiveMarket ? 1.5 : 1;
    const riskFactor = Math.pow(1 / (1 + sc.avgRisk / 100), riskExp);
    const oppFactor = Math.min(1.25, 0.75 + 0.12 * sc.candidates.length);
    const corrPenalty = avgCorr !== null && avgCorr > 0.25 ? Math.max(0.65, 1 - 0.35 * avgCorr) : 1;
    sc.rawWeight = scoreFactor * liqFactor * riskFactor * oppFactor * corrPenalty;
  }
  sectorCandidates.sort((a, b) => b.rawWeight - a.rawWeight);
  const maxSectorsByBudget = Math.max(1, Math.floor(budgetToman / minOrderToman));
  const activeSectors = sectorCandidates.slice(0, maxSectorsByBudget);
  const droppedSectors = sectorCandidates.slice(maxSectorsByBudget);
  for (const ds of droppedSectors) {
    excludedSectors.push({
      name: ds.industry,
      reason_fa: `\u0628\u0647 \u062F\u0644\u06CC\u0644 \u0645\u062D\u062F\u0648\u062F\u06CC\u062A \u0628\u0648\u062F\u062C\u0647 (\u062D\u062F\u0627\u0642\u0644 ${fmtTomanFa(minOrderToman)} \u062A\u0648\u0645\u0627\u0646 \u0628\u0631\u0627\u06CC \u0647\u0631 \u062C\u0627\u06CC\u06AF\u0627\u0647)\u060C \u0627\u0648\u0644\u0648\u06CC\u062A \u0628\u0627 \u0635\u0646\u0627\u06CC\u0639 \u062C\u0630\u0627\u0628\u200C\u062A\u0631 \u0628\u0648\u062F.`
    });
  }
  if (budgetToman < PORTFOLIO_RULES.minDiversifiedBudgetToman || activeSectors.length < 3) {
    limitations.push(
      `\u0628\u0627 \u0628\u0648\u062F\u062C\u0647 ${fmtTomanFa(budgetToman)} \u062A\u0648\u0645\u0627\u0646 \u062A\u0646\u0647\u0627 \u0627\u0645\u06A9\u0627\u0646 \u062A\u0646\u0648\u0639\u200C\u0628\u062E\u0634\u06CC \u062F\u0631 ${toPersianDigits(activeSectors.length)} \u0635\u0646\u0639\u062A \u0648\u062C\u0648\u062F \u062F\u0627\u0631\u062F. \u0628\u0631\u0627\u06CC \u062A\u0646\u0648\u0639\u200C\u0628\u062E\u0634\u06CC \u0645\u0624\u062B\u0631\u062A\u0631\u060C \u062D\u062F\u0627\u0642\u0644 ${fmtTomanFa(PORTFOLIO_RULES.minDiversifiedBudgetToman)} \u062A\u0648\u0645\u0627\u0646 \u062A\u0648\u0635\u06CC\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F.`
    );
  }
  const maxSecWeightFrac = activeSectors.length >= 3 ? maxSectorWeightPct / 100 : activeSectors.length === 2 ? 0.6 : 1;
  const { weights: secWeights, capped: secCapped } = capAndNormalizeWeights(
    activeSectors.map((s) => s.rawWeight),
    maxSecWeightFrac
  );
  const planned = [];
  for (let sIdx = 0; sIdx < activeSectors.length; sIdx++) {
    const sec = activeSectors[sIdx];
    const secBudgetRial = Math.floor(budgetRial * secWeights[sIdx]);
    const maxStocksInSector = Math.max(
      1,
      Math.min(
        3,
        sec.candidates.length,
        Math.floor(secBudgetRial / minOrderRial)
      )
    );
    const selected = [];
    const remaining = [...sec.candidates];
    while (selected.length < maxStocksInSector && remaining.length > 0) {
      if (selected.length === 0) {
        const first = remaining.shift();
        selected.push({ sr: first, corrNote: null, sectorRank: 1 });
        continue;
      }
      let chosenIdx = 0;
      let corrNote = null;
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
              corrNote = `\u0628\u0647 \u062F\u0644\u06CC\u0644 \u0647\u0645\u0628\u0633\u062A\u06AF\u06CC \u06A9\u0645\u062A\u0631 \u0628\u0627 \u0633\u0647\u0645\u200C\u0647\u0627\u06CC \u0645\u0646\u062A\u062E\u0628 \u0647\u0645\u06CC\u0646 \u0635\u0646\u0639\u062A (\u062C\u0627\u06CC\u06AF\u0632\u06CC\u0646 ${topCandidate.symbol} \u0628\u0627 \u0647\u0645\u0628\u0633\u062A\u06AF\u06CC ${toPersianDigits(maxCorrWithSelected.toFixed(2))}) \u0627\u0646\u062A\u062E\u0627\u0628 \u0634\u062F.`;
              break;
            }
          }
        }
      }
      const chosen = remaining.splice(chosenIdx, 1)[0];
      const rankInSec = sec.candidates.findIndex((c) => c.ins_code === chosen.ins_code) + 1;
      selected.push({ sr: chosen, corrNote, sectorRank: rankInSec });
    }
    for (const leftover of remaining) {
      const rIdx = sec.candidates.findIndex((c) => c.ins_code === leftover.ins_code) + 1;
      excludedStocks.push({
        name: leftover.name,
        symbol: leftover.symbol,
        industry: sec.industry,
        reason_fa: `\u062F\u0631 \u0631\u062A\u0628\u0647 ${toPersianDigits(rIdx)} \u0635\u0646\u0639\u062A \u0642\u0631\u0627\u0631 \u06AF\u0631\u0641\u062A\u061B \u0627\u0648\u0644\u0648\u06CC\u062A \u0628\u0627 \u0633\u0647\u0645\u200C\u0647\u0627\u06CC \u0628\u0631\u062A\u0631 \u06CC\u0627 \u06A9\u0645\u200C\u0647\u0645\u0628\u0633\u062A\u0647\u200C\u062A\u0631 \u062F\u0631 \u0645\u062D\u062F\u0648\u062F\u0647 \u0628\u0648\u062F\u062C\u0647 \u0627\u06CC\u0646 \u0635\u0646\u0639\u062A \u0628\u0648\u062F.`
      });
    }
    const stockRawWeights = selected.map(({ sr }) => {
      const sFactor = Math.pow(Math.max(20, sr.score ?? 50) / 50, 2);
      const rFactor = 1 / (1 + (sr.risk_score ?? 50) / 100);
      const lFactor = Math.pow(Math.max(0.5, Math.log10(Math.max(10, sr.median_value_20 / 1e9))), 0.3);
      return sFactor * rFactor * lFactor;
    });
    const sumStockRaw = stockRawWeights.reduce((a, b) => a + b, 0);
    selected.forEach(({ sr, corrNote, sectorRank }, idx) => {
      const snap = input.snapshotsByIns.get(sr.ins_code);
      const targetRial = Math.floor(stockRawWeights[idx] / sumStockRaw * secBudgetRial);
      planned.push({
        sectorIdx: sIdx,
        sectorRank,
        sectorEligibleCount: sec.candidates.length,
        scoreResult: sr,
        priceRial: snap.close,
        targetRial,
        rawStockWeight: secWeights[sIdx] * stockRawWeights[idx] / sumStockRaw,
        corrNoteFa: corrNote
      });
    });
  }
  const maxStockFrac = planned.length >= 5 ? maxStockWeightPct / 100 : planned.length >= 3 ? Math.max(0.35, maxStockWeightPct / 100) : planned.length === 2 ? 0.55 : 1;
  const { weights: globalStockWeights } = capAndNormalizeWeights(
    planned.map((p) => p.rawStockWeight),
    maxStockFrac
  );
  planned.forEach((p, i) => {
    p.targetRial = Math.floor(budgetRial * globalStockWeights[i]);
  });
  const calcCostRial = (shares, priceRial) => {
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
  const maxCapRial = Math.floor(budgetRial * maxStockFrac);
  let sweepGuard = 0;
  while (sweepGuard < 5e3) {
    sweepGuard++;
    const cashLeft = budgetRial - spentRial;
    let bestIdx = -1;
    let bestGap = -Infinity;
    for (let i = 0; i < planned.length; i++) {
      const p2 = planned[i];
      const currCost2 = calcCostRial(sharesArr[i], p2.priceRial).total;
      const nextCost2 = calcCostRial(sharesArr[i] + 1, p2.priceRial).total;
      const delta = nextCost2 - currCost2;
      if (delta <= cashLeft && nextCost2 <= maxCapRial) {
        const gap = p2.targetRial - currCost2;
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
  const positions = [];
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
        reason_fa: "\u0633\u0647\u0645 \u0628\u0648\u062F\u062C\u0647 \u062A\u062E\u0635\u06CC\u0635\u200C\u06CC\u0627\u0641\u062A\u0647 \u0628\u0631\u0627\u06CC \u062E\u0631\u06CC\u062F \u062D\u062F\u0627\u0642\u0644 \u06CC\u06A9 \u0633\u0647\u0645 \u06A9\u0627\u0641\u06CC \u0646\u0628\u0648\u062F."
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
    const riskText = sr.risk_level === "high" ? "\u0631\u06CC\u0633\u06A9 \u0628\u0627\u0644\u0627" : sr.risk_level === "medium" ? "\u0631\u06CC\u0633\u06A9 \u0645\u062A\u0648\u0633\u0637" : "\u0631\u06CC\u0633\u06A9 \u067E\u0627\u06CC\u06CC\u0646";
    positions.push({
      ins_code: sr.ins_code,
      symbol: sr.symbol,
      name: sr.name,
      industry: sr.industry,
      market: sr.market,
      score: sr.score,
      overall_rank: sr.rank,
      sector_rank: p.sectorRank,
      sector_eligible_count: p.sectorEligibleCount,
      risk_score: sr.risk_score ?? 50,
      risk_level: sr.risk_level ?? "medium",
      confidence_score: sr.confidence_score ?? 0,
      confidence_level: sr.confidence_level ?? "low",
      median_value_20_toman: Math.round(sr.median_value_20 / 10),
      current_price_rial: p.priceRial,
      current_price_toman: Number((p.priceRial / 10).toFixed(1)),
      share_quantity: qty,
      principal_cost_toman: Math.round(principal / 10),
      estimated_fee_toman: Math.round(fee / 10),
      estimated_cost_toman: Math.round(total / 10),
      target_allocation_toman: Math.round(p.targetRial / 10),
      portfolio_weight_pct: Number((total / budgetRial * 100).toFixed(2)),
      sector_weight_pct: 0,
      // filled below
      flags: sr.flags,
      explanation: {
        why_selected_fa: `\u0628\u0627 \u0627\u0645\u062A\u06CC\u0627\u0632 ${toPersianDigits(sr.score.toFixed(1))}\u060C \u0645\u06CC\u0627\u0646\u0647 \u0627\u0631\u0632\u0634 \u06F2\u06F0 \u0631\u0648\u0632\u0647 ${fmtTomanFa(sr.median_value_20 / 1e10)} \u0645\u06CC\u0644\u06CC\u0627\u0631\u062F \u062A\u0648\u0645\u0627\u0646 \u0648 \u0627\u0637\u0645\u06CC\u0646\u0627\u0646 \u062F\u0627\u062F\u0647 ${toPersianDigits(sr.confidence_score ?? 0)} \u0627\u0646\u062A\u062E\u0627\u0628 \u0634\u062F.${p.corrNoteFa ? ` ${p.corrNoteFa}` : ""}`,
        sector_rank_fa: `\u0631\u062A\u0628\u0647 ${toPersianDigits(p.sectorRank)} \u0627\u0632 ${toPersianDigits(p.sectorEligibleCount)} \u0633\u0647\u0645 \u0648\u0627\u062C\u062F \u0634\u0631\u0627\u06CC\u0637 \u062F\u0631 \u0635\u0646\u0639\u062A \xAB${sr.industry}\xBB.`,
        diversification_fa: sec.avgCorrToOthers !== null ? `\u067E\u0648\u0634\u0634 \u0635\u0646\u0639\u062A \xAB${sr.industry}\xBB \u0628\u0627 \u0645\u06CC\u0627\u0646\u06AF\u06CC\u0646 \u0647\u0645\u0628\u0633\u062A\u06AF\u06CC ${toPersianDigits(sec.avgCorrToOthers.toFixed(2))} \u0646\u0633\u0628\u062A \u0628\u0647 \u0633\u0627\u06CC\u0631 \u0635\u0646\u0627\u06CC\u0639 (n=${toPersianDigits(sec.corrSampleN)}).` : `\u067E\u0648\u0634\u0634 \u0635\u0646\u0639\u062A \xAB${sr.industry}\xBB \u062C\u0647\u062A \u06A9\u0627\u0647\u0634 \u062A\u0645\u0631\u06A9\u0632 \u062F\u0631 \u06CC\u06A9 \u0628\u062E\u0634 \u0648\u0627\u062D\u062F.`,
        main_risks_fa: riskFlags.length > 0 ? `${riskText} (\u0634\u0627\u062E\u0635 \u0631\u06CC\u0633\u06A9 ${toPersianDigits(sr.risk_score ?? 0)}) \xB7 \u0647\u0634\u062F\u0627\u0631\u0647\u0627: ${riskFlags.slice(0, 2).join("\u060C ")}.` : `${riskText} (\u0634\u0627\u062E\u0635 \u0631\u06CC\u0633\u06A9 ${toPersianDigits(sr.risk_score ?? 0)})\u061B \u0641\u0627\u0642\u062F \u0647\u0634\u062F\u0627\u0631 \u0641\u0648\u0631\u06CC \u062F\u0631 \u062F\u0627\u062F\u0647 \u0630\u062E\u06CC\u0631\u0647\u200C\u0634\u062F\u0647.`
      }
    });
  }
  const sectorMap = /* @__PURE__ */ new Map();
  for (const pos of positions) {
    const arr = sectorMap.get(pos.industry) || [];
    arr.push(pos);
    sectorMap.set(pos.industry, arr);
  }
  const sectors = activeSectors.filter((s) => sectorMap.has(s.industry)).map((s) => {
    const idx = activeSectors.indexOf(s);
    const list = sectorMap.get(s.industry);
    const allocToman = list.reduce((a, b) => a + b.estimated_cost_toman, 0);
    const weightPct = allocToman / budgetToman * 100;
    const avgScore = list.reduce((a, b) => a + b.score, 0) / list.length;
    const avgRisk = list.reduce((a, b) => a + b.risk_score, 0) / list.length;
    for (const pos of list) {
      pos.sector_weight_pct = allocToman > 0 ? Number((pos.estimated_cost_toman / allocToman * 100).toFixed(1)) : 0;
    }
    const rationaleParts = [
      `\u0645\u06CC\u0627\u0646\u06AF\u06CC\u0646 \u0627\u0645\u062A\u06CC\u0627\u0632 ${toPersianDigits(avgScore.toFixed(1))}`,
      `\u0645\u06CC\u0627\u0646\u06AF\u06CC\u0646 \u0631\u06CC\u0633\u06A9 ${toPersianDigits(Math.round(avgRisk))}`
    ];
    if (s.avgCorrToOthers !== null) {
      rationaleParts.push(`\u0647\u0645\u0628\u0633\u062A\u06AF\u06CC ${toPersianDigits(s.avgCorrToOthers.toFixed(2))} \u0628\u0627 \u0633\u0627\u06CC\u0631 \u0635\u0646\u0627\u06CC\u0639`);
    }
    if (secCapped[idx]) {
      rationaleParts.push("\u0645\u062D\u062F\u0648\u062F\u0634\u062F\u0647 \u0628\u0627 \u0633\u0642\u0641 \u062A\u0645\u0631\u06A9\u0632 \u0635\u0646\u0639\u062A");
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
      rationale_fa: rationaleParts.join(" \xB7 ")
    };
  }).sort((a, b) => b.allocated_toman - a.allocated_toman);
  const totalPrincipalToman = positions.reduce((a, p) => a + p.principal_cost_toman, 0);
  const totalFeeToman = positions.reduce((a, p) => a + p.estimated_fee_toman, 0);
  const totalAllocatedToman = positions.reduce((a, p) => a + p.estimated_cost_toman, 0);
  const remainingCashToman = Math.max(0, budgetToman - totalAllocatedToman);
  const weightedAvgScore = totalAllocatedToman > 0 ? Number(
    (positions.reduce((a, p) => a + p.score * p.estimated_cost_toman, 0) / totalAllocatedToman).toFixed(2)
  ) : null;
  const weightedAvgRisk = totalAllocatedToman > 0 ? Math.round(
    positions.reduce((a, p) => a + p.risk_score * p.estimated_cost_toman, 0) / totalAllocatedToman
  ) : null;
  const weightedAvgConfidence = totalAllocatedToman > 0 ? Math.round(
    positions.reduce((a, p) => a + p.confidence_score * p.estimated_cost_toman, 0) / totalAllocatedToman
  ) : null;
  const sectorHhi = totalAllocatedToman > 0 ? sectors.reduce((a, s) => a + Math.pow(s.allocated_toman / totalAllocatedToman, 2), 0) : 0;
  const stockHhi = totalAllocatedToman > 0 ? positions.reduce((a, p) => a + Math.pow(p.estimated_cost_toman / totalAllocatedToman, 2), 0) : 0;
  const effectiveSectors = sectorHhi > 0 ? Number((1 / sectorHhi).toFixed(2)) : 0;
  const effectiveStocks = stockHhi > 0 ? Number((1 / stockHhi).toFixed(2)) : 0;
  const diversificationRatingFa = sectors.length >= 5 && stockHhi < 0.14 ? "\u0628\u0627\u0644\u0627 (\u0645\u062A\u0648\u0627\u0632\u0646 \u0648 \u0645\u062A\u0646\u0648\u0639)" : sectors.length >= 3 && stockHhi < 0.25 ? "\u0645\u062A\u0648\u0633\u0637 \u062A\u0627 \u062E\u0648\u0628" : "\u0645\u062D\u062F\u0648\u062F (\u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u0628\u0648\u062F\u062C\u0647 \u06CC\u0627 \u0646\u0645\u0627\u062F \u0628\u06CC\u0634\u062A\u0631)";
  positions.sort((a, b) => b.estimated_cost_toman - a.estimated_cost_toman);
  if (positions.length === 1) {
    limitations.push("\u0628\u0647 \u062F\u0644\u06CC\u0644 \u0628\u0648\u062F\u062C\u0647 \u06CC\u0627 \u0642\u06CC\u0645\u062A \u0633\u0647\u0645\u200C\u0647\u0627\u060C \u062A\u0646\u0647\u0627 \u06CC\u06A9 \u0645\u0648\u0642\u0639\u06CC\u062A \u062E\u0631\u06CC\u062F \u0627\u06CC\u062C\u0627\u062F \u0634\u062F\u061B \u062A\u0646\u0648\u0639\u200C\u0628\u062E\u0634\u06CC \u06A9\u0627\u0645\u0644 \u062D\u0627\u0635\u0644 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.");
  }
  if (input.latestScores.some((s) => s.closure_affected)) {
    limitations.push("\u0628\u0631\u062E\u06CC \u067E\u0646\u062C\u0631\u0647\u200C\u0647\u0627\u06CC \u062F\u0627\u062F\u0647 \u0634\u0627\u0645\u0644 \u062A\u0639\u0637\u06CC\u0644\u06CC \u0637\u0648\u0644\u0627\u0646\u06CC \u0628\u0627\u0632\u0627\u0631 \u0647\u0633\u062A\u0646\u062F\u061B \u0627\u06CC\u0646 \u0641\u0648\u0627\u0635\u0644 \u0627\u0632 \u0645\u062D\u0627\u0633\u0628\u0647 \u0647\u0645\u0628\u0633\u062A\u06AF\u06CC \u0648 \u0646\u0648\u0633\u0627\u0646 \u062D\u0630\u0641 \u0634\u062F\u0647\u200C\u0627\u0646\u062F.");
  }
  return {
    budget_toman: budgetToman,
    budget_rial: budgetRial,
    total_allocated_toman: totalAllocatedToman,
    total_principal_toman: totalPrincipalToman,
    total_estimated_fee_toman: totalFeeToman,
    remaining_cash_toman: remainingCashToman,
    cash_weight_pct: Number((remainingCashToman / budgetToman * 100).toFixed(2)),
    allocated_weight_pct: Number((totalAllocatedToman / budgetToman * 100).toFixed(2)),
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
    excluded_stocks: excludedStocks.slice(0, 20)
  };
}

// server/backtest.ts
import crypto2 from "node:crypto";

// server/alternativeBenchmarks.ts
var ALTERNATIVE_ASSET_SPECS = [
  {
    key: "usd_open",
    seriesId: "usd_open",
    titleFa: "\u062F\u0644\u0627\u0631 \u0622\u0632\u0627\u062F \u0622\u0645\u0631\u06CC\u06A9\u0627",
    category: "currency",
    unitLabelFa: "\u062F\u0644\u0627\u0631",
    buyFeeRatePct: 0.5,
    sellFeeRatePct: 0.5,
    feeNoteFa: "\u0628\u0631\u0622\u0648\u0631\u062F \u0627\u0633\u067E\u0631\u062F \u0635\u0631\u0627\u0641\u06CC \u0622\u0632\u0627\u062F (\u06F0\u066B\u06F5\u066A \u062E\u0631\u06CC\u062F \u0648 \u06F0\u066B\u06F5\u066A \u0641\u0631\u0648\u0634).",
    pricingRouteFa: "\u0646\u0631\u062E \u062F\u0644\u0627\u0631 \u0628\u0627\u0632\u0627\u0631 \u0622\u0632\u0627\u062F \u0627\u06CC\u0631\u0627\u0646 (\u062A\u0628\u062F\u06CC\u0644 \u0631\u06CC\u0627\u0644 \u0628\u0647 \u062A\u0648\u0645\u0627\u0646 \xF7 \u06F1\u06F0).",
    isRial: true,
    unavailableHintFa: "\u0633\u0631\u06CC \u062A\u0627\u0631\u06CC\u062E\u06CC \u0646\u0631\u062E \u062F\u0644\u0627\u0631 \u0622\u0632\u0627\u062F \u062F\u0631 \u067E\u0627\u06CC\u06AF\u0627\u0647 \u062F\u0627\u062F\u0647 \u0645\u0648\u062C\u0648\u062F \u0646\u06CC\u0633\u062A. \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC\u062F \u0622\u0646 \u0631\u0627 \u062F\u0631 \u0628\u062E\u0634 \u0627\u0642\u062A\u0635\u0627\u062F (CSV) \u062F\u0631\u0648\u0646\u200C\u0631\u06CC\u0632\u06CC \u06A9\u0646\u06CC\u062F."
  },
  {
    key: "gold_ayar",
    seriesId: "gold_ayar",
    titleFa: "\u0637\u0644\u0627 \u2014 \u0635\u0646\u062F\u0648\u0642 \u0639\u06CC\u0627\u0631 (\u0628\u0648\u0631\u0633 \u06A9\u0627\u0644\u0627)",
    category: "gold",
    unitLabelFa: "\u0648\u0627\u062D\u062F \u0635\u0646\u062F\u0648\u0642",
    buyFeeRatePct: 0.116,
    sellFeeRatePct: 0.116,
    feeNoteFa: "\u06A9\u0627\u0631\u0645\u0632\u062F \u0627\u0633\u062A\u0627\u0646\u062F\u0627\u0631\u062F \u0645\u0639\u0627\u0645\u0644\u0627\u062A \u0635\u0646\u062F\u0648\u0642\u200C\u0647\u0627\u06CC \u06A9\u0627\u0644\u0627\u06CC\u06CC \u0637\u0644\u0627 (\u06F0\u066B\u06F1\u06F1\u06F6\u066A \u062E\u0631\u06CC\u062F \u0648 \u0641\u0631\u0648\u0634).",
    pricingRouteFa: "\u0642\u06CC\u0645\u062A \u067E\u0627\u06CC\u0627\u0646\u06CC \u0635\u0646\u062F\u0648\u0642 \u0637\u0644\u0627\u06CC \u0639\u06CC\u0627\u0631 \u0645\u0641\u06CC\u062F \u062F\u0631 \u0628\u0648\u0631\u0633 \u06A9\u0627\u0644\u0627 (\u0631\u06CC\u0627\u0644 \xF7 \u06F1\u06F0 = \u062A\u0648\u0645\u0627\u0646).",
    isRial: true,
    unavailableHintFa: "\u062F\u0627\u062F\u0647 \u062A\u0627\u0631\u06CC\u062E\u06CC \u0635\u0646\u062F\u0648\u0642 \u0637\u0644\u0627\u06CC \u0639\u06CC\u0627\u0631 \u0628\u0631\u0627\u06CC \u0628\u0627\u0632\u0647 \u0627\u0646\u062A\u062E\u0627\u0628\u06CC \u0645\u0648\u062C\u0648\u062F \u0646\u06CC\u0633\u062A."
  },
  {
    key: "gold_18k_gram",
    seriesId: "gold_18k_gram",
    titleFa: "\u0637\u0644\u0627\u06CC \u06F1\u06F8 \u0639\u06CC\u0627\u0631 (\u0647\u0631 \u06AF\u0631\u0645)",
    category: "gold",
    unitLabelFa: "\u06AF\u0631\u0645",
    buyFeeRatePct: 1.5,
    sellFeeRatePct: 1,
    feeNoteFa: "\u0628\u0631\u0622\u0648\u0631\u062F \u0627\u062E\u062A\u0644\u0627\u0641 \u062E\u0631\u06CC\u062F/\u0641\u0631\u0648\u0634 \u0648 \u0627\u062C\u0631\u062A \u0622\u0628\u200C\u0634\u062F\u0647/\u06F1\u06F8 \u0639\u06CC\u0627\u0631 (\u06F1\u066B\u06F5\u066A \u062E\u0631\u06CC\u062F\u060C \u06F1\u066A \u0641\u0631\u0648\u0634).",
    pricingRouteFa: "\u0642\u06CC\u0645\u062A \u0647\u0631 \u06AF\u0631\u0645 \u0637\u0644\u0627\u06CC \u06F1\u06F8 \u0639\u06CC\u0627\u0631 \u0628\u0627\u0632\u0627\u0631 \u0627\u06CC\u0631\u0627\u0646 (\u0631\u06CC\u0627\u0644 \xF7 \u06F1\u06F0 = \u062A\u0648\u0645\u0627\u0646).",
    isRial: true,
    unavailableHintFa: "\u062F\u0627\u062F\u0647 \u062A\u0627\u0631\u06CC\u062E\u06CC \u0642\u06CC\u0645\u062A \u0647\u0631 \u06AF\u0631\u0645 \u0637\u0644\u0627\u06CC \u06F1\u06F8 \u0639\u06CC\u0627\u0631 \u062F\u0631 \u067E\u0627\u06CC\u06AF\u0627\u0647 \u062F\u0627\u062F\u0647 \u0645\u062A\u0635\u0644 \u0646\u06CC\u0633\u062A \u0648 \u0645\u0642\u062F\u0627\u0631 \u0633\u0627\u062E\u062A\u06AF\u06CC \u062C\u0627\u06CC\u06AF\u0632\u06CC\u0646 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A. \u0628\u0631\u0627\u06CC \u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC\u060C CSV \u0648\u0627\u0642\u0639\u06CC \u0631\u0627 \u062F\u0631 \u0635\u0641\u062D\u0647 \xAB\u0627\u0642\u062A\u0635\u0627\u062F\xBB \u062F\u0631\u0648\u0646\u200C\u0631\u06CC\u0632\u06CC \u06A9\u0646\u06CC\u062F."
  },
  {
    key: "gold_coin_emami",
    seriesId: "gold_coin_emami",
    titleFa: "\u0633\u06A9\u0647 \u0627\u0645\u0627\u0645\u06CC",
    category: "gold",
    unitLabelFa: "\u0639\u062F\u062F \u0633\u06A9\u0647",
    buyFeeRatePct: 1,
    sellFeeRatePct: 1,
    feeNoteFa: "\u0628\u0631\u0622\u0648\u0631\u062F \u0627\u0633\u067E\u0631\u062F \u062E\u0631\u06CC\u062F/\u0641\u0631\u0648\u0634 \u0633\u06A9\u0647 \u0628\u0627\u0646\u06A9\u06CC (\u06F1\u066A \u062E\u0631\u06CC\u062F \u0648 \u06F1\u066A \u0641\u0631\u0648\u0634).",
    pricingRouteFa: "\u0642\u06CC\u0645\u062A \u0633\u06A9\u0647 \u0627\u0645\u0627\u0645\u06CC \u0628\u0627\u0632\u0627\u0631 \u0627\u06CC\u0631\u0627\u0646 (\u0631\u06CC\u0627\u0644 \xF7 \u06F1\u06F0 = \u062A\u0648\u0645\u0627\u0646).",
    isRial: true,
    unavailableHintFa: "\u062F\u0627\u062F\u0647 \u062A\u0627\u0631\u06CC\u062E\u06CC \u0633\u06A9\u0647 \u0627\u0645\u0627\u0645\u06CC \u062F\u0631 \u067E\u0627\u06CC\u06AF\u0627\u0647 \u062F\u0627\u062F\u0647 \u0645\u062A\u0635\u0644 \u0646\u06CC\u0633\u062A \u0648 \u0645\u0642\u062F\u0627\u0631 \u0633\u0627\u062E\u062A\u06AF\u06CC \u062C\u0627\u06CC\u06AF\u0632\u06CC\u0646 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A. \u0628\u0631\u0627\u06CC \u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC\u060C CSV \u0648\u0627\u0642\u0639\u06CC \u0631\u0627 \u062F\u0631 \u0635\u0641\u062D\u0647 \xAB\u0627\u0642\u062A\u0635\u0627\u062F\xBB \u062F\u0631\u0648\u0646\u200C\u0631\u06CC\u0632\u06CC \u06A9\u0646\u06CC\u062F."
  },
  {
    key: "btc_toman",
    seriesId: "btc_usd",
    titleFa: "\u0628\u06CC\u062A\u200C\u06A9\u0648\u06CC\u0646 (BTC)",
    category: "crypto",
    unitLabelFa: "BTC",
    buyFeeRatePct: 0.85,
    sellFeeRatePct: 0.85,
    feeNoteFa: "\u0628\u0631\u0622\u0648\u0631\u062F \u0647\u0632\u06CC\u0646\u0647 \u062A\u0628\u062F\u06CC\u0644 \u0631\u06CC\u0627\u0644/\u062A\u062A\u0631 \u0648 \u06A9\u0627\u0631\u0645\u0632\u062F \u0635\u0631\u0627\u0641\u06CC \u0631\u0645\u0632\u0627\u0631\u0632 (\u06F0\u066B\u06F5\u066A \u062A\u0628\u062F\u06CC\u0644 \u0627\u0631\u0632 + \u06F0\u066B\u06F3\u06F5\u066A \u0645\u0639\u0627\u0645\u0644\u0647 \u062F\u0631 \u0647\u0631 \u0637\u0631\u0641).",
    pricingRouteFa: "BTC/USD \xD7 \u0646\u0631\u062E \u062F\u0644\u0627\u0631 \u0628\u0627\u0632\u0627\u0631 \u0622\u0632\u0627\u062F (usd_open) \xF7 \u06F1\u06F0 (\u062A\u0628\u062F\u06CC\u0644 \u0628\u0647 \u062A\u0648\u0645\u0627\u0646).",
    isRial: false,
    needsUsdConversion: true,
    unavailableHintFa: "\u062F\u0627\u062F\u0647 \u062A\u0627\u0631\u06CC\u062E\u06CC BTC/USD \u062F\u0631 \u067E\u0627\u06CC\u06AF\u0627\u0647 \u062F\u0627\u062F\u0647 \u0645\u062A\u0635\u0644 \u0646\u06CC\u0633\u062A \u0648 \u0642\u06CC\u0645\u062A \u0628\u06CC\u0646\u200C\u0627\u0644\u0645\u0644\u0644\u06CC \u0628\u062F\u0648\u0646 \u0647\u0645\u200C\u062A\u0631\u0627\u0632\u06CC \u062A\u0627\u0631\u06CC\u062E\u06CC \u062C\u0627\u06CC\u06AF\u0632\u06CC\u0646 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A. \u0628\u0631\u0627\u06CC \u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC\u060C CSV \u0648\u0627\u0642\u0639\u06CC BTC/USD \u0631\u0627 \u062F\u0631 \u0635\u0641\u062D\u0647 \xAB\u0627\u0642\u062A\u0635\u0627\u062F\xBB \u062F\u0631\u0648\u0646\u200C\u0631\u06CC\u0632\u06CC \u06A9\u0646\u06CC\u062F."
  }
];
function findNearestOnOrBefore(series, targetDate) {
  let found = null;
  for (const pt of series) {
    if (pt.date <= targetDate) found = pt;
    else break;
  }
  return found;
}
function buildTomanSeries(spec, observations, asOfDate) {
  const rawSeries = buildAsOfSeries(observations, spec.seriesId, asOfDate).filter((p) => Number.isFinite(p.value) && p.value > 0);
  if (rawSeries.length === 0) return [];
  if (!spec.needsUsdConversion) {
    return rawSeries.map((p) => ({
      date: p.date,
      valueToman: spec.isRial ? p.value / 10 : p.value
    }));
  }
  const usdSeries = buildAsOfSeries(observations, "usd_open", asOfDate).filter((p) => Number.isFinite(p.value) && p.value > 0);
  if (usdSeries.length === 0) return [];
  const converted = [];
  for (const pt of rawSeries) {
    const fx = findNearestOnOrBefore(usdSeries, pt.date);
    if (!fx) continue;
    converted.push({
      date: pt.date,
      valueToman: pt.value * fx.value / 10
    });
  }
  return converted;
}
function makeUnavailable(spec, initialCapitalToman, dataMode, source, reasonFa) {
  return {
    key: spec.key,
    series_id: spec.seriesId,
    title_fa: spec.titleFa,
    category: spec.category,
    status: "unavailable",
    unavailable_reason_fa: reasonFa,
    source,
    data_mode: dataMode,
    pricing_route_fa: spec.pricingRouteFa,
    unit_label_fa: spec.unitLabelFa,
    latest_available_date: null,
    buy_fee_rate_pct: spec.buyFeeRatePct,
    sell_fee_rate_pct: spec.sellFeeRatePct,
    fee_note_fa: spec.feeNoteFa,
    initial_capital_toman: initialCapitalToman,
    entry_date: null,
    exit_date: null,
    entry_price_toman: null,
    exit_price_toman: null,
    initial_quantity: null,
    final_quantity: null,
    buy_fee_toman: null,
    estimated_sell_fee_toman: null,
    final_value_toman: null,
    final_net_value_toman: null,
    pnl_toman: null,
    return_pct: null,
    max_drawdown_pct: null,
    curve: []
  };
}
function evaluateAlternativeBenchmarks(params) {
  const {
    observations,
    seriesMeta,
    simDates,
    initialCapitalToman,
    constructionDate,
    evaluationDate,
    dataMode
  } = params;
  const metaById = new Map(seriesMeta.map((m) => [m.id, m]));
  const results = [];
  for (const spec of ALTERNATIVE_ASSET_SPECS) {
    const meta = metaById.get(spec.seriesId);
    const usdMeta = metaById.get("usd_open");
    const sourceLabel = spec.needsUsdConversion && meta?.source ? `${meta.source} \xD7 ${usdMeta?.source || "usd_open"}` : meta?.source ?? null;
    const isLive = Boolean(meta?.source?.includes("(live)"));
    const assetDataMode = isLive ? "real" : dataMode;
    const tomanSeries = buildTomanSeries(spec, observations, evaluationDate);
    if (tomanSeries.length === 0) {
      results.push(
        makeUnavailable(spec, initialCapitalToman, assetDataMode, sourceLabel, spec.unavailableHintFa)
      );
      continue;
    }
    const mapped = tomanSeries.map((p) => ({ date: p.date, value: p.valueToman }));
    const entryPt = findNearestOnOrBefore(mapped, constructionDate);
    const exitPt = findNearestOnOrBefore(mapped, evaluationDate);
    if (!entryPt) {
      results.push(
        makeUnavailable(
          spec,
          initialCapitalToman,
          dataMode,
          sourceLabel,
          `\u062F\u0627\u062F\u0647 \u062A\u0627\u0631\u06CC\u062E\u06CC \xAB${spec.titleFa}\xBB \u0628\u0631\u0627\u06CC \u062A\u0627\u0631\u06CC\u062E \u0634\u0631\u0648\u0639 (${constructionDate}) \u06CC\u0627 \u067E\u06CC\u0634 \u0627\u0632 \u0622\u0646 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A (\u0642\u062F\u06CC\u0645\u06CC\u200C\u062A\u0631\u06CC\u0646 \u0631\u06A9\u0648\u0631\u062F: ${tomanSeries[0].date}).`
        )
      );
      continue;
    }
    if (!exitPt || exitPt.value <= 0 || entryPt.value <= 0) {
      results.push(
        makeUnavailable(
          spec,
          initialCapitalToman,
          dataMode,
          sourceLabel,
          `\u062F\u0627\u062F\u0647 \u062A\u0627\u0631\u06CC\u062E\u06CC \u0645\u0639\u062A\u0628\u0631 \xAB${spec.titleFa}\xBB \u062F\u0631 \u062A\u0627\u0631\u06CC\u062E \u0627\u0631\u0632\u06CC\u0627\u0628\u06CC (${evaluationDate}) \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.`
        )
      );
      continue;
    }
    const buyFeeRate = spec.buyFeeRatePct / 100;
    const sellFeeRate = spec.sellFeeRatePct / 100;
    const principalToman = initialCapitalToman / (1 + buyFeeRate);
    const buyFeeToman = Math.round(initialCapitalToman - principalToman);
    const quantity = principalToman / entryPt.value;
    let peakVal = initialCapitalToman;
    let maxDrawdownPct = 0;
    const curve = [];
    for (const date of simDates) {
      const pt = findNearestOnOrBefore(mapped, date) ?? entryPt;
      const valToman = quantity * pt.value;
      if (valToman > peakVal) peakVal = valToman;
      const ddPct = peakVal > 0 ? (valToman - peakVal) / peakVal * 100 : 0;
      if (ddPct < maxDrawdownPct) maxDrawdownPct = ddPct;
      const retPct = (valToman - initialCapitalToman) / initialCapitalToman * 100;
      curve.push({
        date,
        value_toman: Math.round(valToman),
        return_pct: Number(retPct.toFixed(2)),
        drawdown_pct: Number(ddPct.toFixed(2))
      });
    }
    const finalValueToman = Math.round(quantity * exitPt.value);
    const estSellFeeToman = Math.round(finalValueToman * sellFeeRate);
    const finalNetValueToman = finalValueToman - estSellFeeToman;
    const pnlToman = finalValueToman - initialCapitalToman;
    const returnPct = (finalValueToman - initialCapitalToman) / initialCapitalToman * 100;
    results.push({
      key: spec.key,
      series_id: spec.seriesId,
      title_fa: spec.titleFa,
      category: spec.category,
      status: "available",
      unavailable_reason_fa: null,
      source: sourceLabel,
      data_mode: assetDataMode,
      pricing_route_fa: spec.pricingRouteFa,
      unit_label_fa: spec.unitLabelFa,
      latest_available_date: exitPt.date,
      buy_fee_rate_pct: spec.buyFeeRatePct,
      sell_fee_rate_pct: spec.sellFeeRatePct,
      fee_note_fa: spec.feeNoteFa,
      initial_capital_toman: initialCapitalToman,
      entry_date: entryPt.date,
      exit_date: exitPt.date,
      entry_price_toman: Number(entryPt.value.toFixed(spec.category === "crypto" ? 0 : 1)),
      exit_price_toman: Number(exitPt.value.toFixed(spec.category === "crypto" ? 0 : 1)),
      initial_quantity: Number(quantity.toFixed(spec.category === "crypto" ? 6 : 4)),
      final_quantity: Number(quantity.toFixed(spec.category === "crypto" ? 6 : 4)),
      buy_fee_toman: buyFeeToman,
      estimated_sell_fee_toman: estSellFeeToman,
      final_value_toman: finalValueToman,
      final_net_value_toman: finalNetValueToman,
      pnl_toman: pnlToman,
      return_pct: Number(returnPct.toFixed(2)),
      max_drawdown_pct: Number(maxDrawdownPct.toFixed(2)),
      curve
    });
  }
  return results;
}
function generateComparisonInsightsFa(params) {
  const { portfolioReturnPct, portfolioMaxDdPct, alternatives } = params;
  const available = alternatives.filter(
    (a) => a.status === "available" && a.return_pct !== null && a.max_drawdown_pct !== null
  );
  if (available.length === 0) {
    return ["\u0647\u06CC\u0686 \u0633\u0631\u06CC \u062A\u0627\u0631\u06CC\u062E\u06CC \u062C\u0627\u06CC\u06AF\u0632\u06CC\u0646\u06CC \u0628\u0631\u0627\u06CC \u0645\u0642\u0627\u06CC\u0633\u0647 \u062F\u0631 \u0627\u06CC\u0646 \u0628\u0627\u0632\u0647 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u0628\u0648\u062F."];
  }
  const insights = [];
  const scenarios = [
    { label: "\u0633\u0628\u062F \u067E\u06CC\u0634\u0646\u0647\u0627\u062F\u06CC \u0628\u0648\u0631\u0633\u06CC\u0646\u0648", ret: portfolioReturnPct, dd: portfolioMaxDdPct },
    ...available.map((a) => ({ label: a.title_fa, ret: a.return_pct, dd: a.max_drawdown_pct }))
  ];
  const top = [...scenarios].sort((a, b) => b.ret - a.ret)[0];
  insights.push(
    `\u062F\u0631 \u0627\u06CC\u0646 \u0628\u0627\u0632\u0647\u060C \xAB${top.label}\xBB \u0628\u0627 \u0628\u0627\u0632\u062F\u0647 ${top.ret > 0 ? "+" : ""}${toPersianDigits(top.ret.toFixed(2))}\u066A \u0628\u0627\u0644\u0627\u062A\u0631\u06CC\u0646 \u0628\u0627\u0632\u062F\u0647 \u0631\u0627 \u062B\u0628\u062A \u06A9\u0631\u062F.`
  );
  for (const alt of available) {
    const diff = portfolioReturnPct - alt.return_pct;
    if (Math.abs(diff) < 0.05) {
      insights.push(`\u0628\u0627\u0632\u062F\u0647 \u0633\u0628\u062F \u0628\u0648\u0631\u0633\u06CC\u0646\u0648 \u062A\u0642\u0631\u06CC\u0628\u0627\u064B \u0647\u0645\u200C\u0633\u0637\u062D \xAB${alt.title_fa}\xBB \u0628\u0648\u062F\u0647 \u0627\u0633\u062A.`);
    } else if (diff > 0) {
      insights.push(
        `\u0633\u0628\u062F \u0628\u0648\u0631\u0633\u06CC\u0646\u0648 ${toPersianDigits(diff.toFixed(2))} \u0648\u0627\u062D\u062F \u062F\u0631\u0635\u062F \u0628\u0647\u062A\u0631 \u0627\u0632 \xAB${alt.title_fa}\xBB \u0639\u0645\u0644 \u06A9\u0631\u062F.`
      );
    } else {
      insights.push(
        `\xAB${alt.title_fa}\xBB ${toPersianDigits(Math.abs(diff).toFixed(2))} \u0648\u0627\u062D\u062F \u062F\u0631\u0635\u062F \u0628\u0627\u0632\u062F\u0647 \u0628\u06CC\u0634\u062A\u0631\u06CC \u0646\u0633\u0628\u062A \u0628\u0647 \u0633\u0628\u062F \u0628\u0648\u0631\u0633\u06CC\u0646\u0648 \u062F\u0627\u0634\u062A.`
      );
    }
  }
  const worstDdAlt = [...available].sort((a, b) => a.max_drawdown_pct - b.max_drawdown_pct)[0];
  if (worstDdAlt && portfolioMaxDdPct > worstDdAlt.max_drawdown_pct + 0.5) {
    insights.push(
      `\u062D\u062F\u0627\u06A9\u062B\u0631 \u0627\u0641\u062A \u0627\u0632 \u0642\u0644\u0647 \u0633\u0628\u062F \u0628\u0648\u0631\u0633\u06CC\u0646\u0648 (${toPersianDigits(Math.abs(portfolioMaxDdPct).toFixed(2))}\u066A) \u06A9\u0645\u062A\u0631 \u0627\u0632 \xAB${worstDdAlt.title_fa}\xBB (${toPersianDigits(Math.abs(worstDdAlt.max_drawdown_pct).toFixed(2))}\u066A) \u0628\u0648\u062F.`
    );
  } else if (worstDdAlt && worstDdAlt.max_drawdown_pct > portfolioMaxDdPct + 0.5) {
    insights.push(
      `\xAB${worstDdAlt.title_fa}\xBB \u0627\u0641\u062A \u0627\u0632 \u0642\u0644\u0647 \u06A9\u0645\u062A\u0631\u06CC (${toPersianDigits(Math.abs(worstDdAlt.max_drawdown_pct).toFixed(2))}\u066A) \u0646\u0633\u0628\u062A \u0628\u0647 \u0633\u0628\u062F \u0628\u0648\u0631\u0633\u06CC\u0646\u0648 (${toPersianDigits(Math.abs(portfolioMaxDdPct).toFixed(2))}\u066A) \u062A\u062C\u0631\u0628\u0647 \u06A9\u0631\u062F.`
    );
  }
  const unavailableCount = alternatives.filter((a) => a.status === "unavailable").length;
  if (unavailableCount > 0) {
    insights.push(
      `${toPersianDigits(unavailableCount)} \u062F\u0627\u0631\u0627\u06CC\u06CC \u062C\u0627\u06CC\u06AF\u0632\u06CC\u0646 \u0628\u0647 \u062F\u0644\u06CC\u0644 \u0646\u0628\u0648\u062F \u0633\u0631\u06CC \u062A\u0627\u0631\u06CC\u062E\u06CC \u062F\u0631 \u067E\u0627\u06CC\u06AF\u0627\u0647 \u062F\u0627\u062F\u0647 \u0645\u062D\u0627\u0633\u0628\u0647 \u0646\u0634\u062F\u0646\u062F\u061B \u0647\u06CC\u0686 \u062F\u0627\u062F\u0647 \u0633\u0627\u062E\u062A\u06AF\u06CC \u062C\u0627\u06CC\u06AF\u0632\u06CC\u0646 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.`
    );
  }
  return insights;
}

// server/backtest.ts
var DEFAULT_BACKTEST_CONFIG = {
  buy_fee_rate_pct: Number((PORTFOLIO_RULES.buyFeeRate * 100).toFixed(4)),
  sell_fee_rate_pct: 0.88,
  // Standard estimated TSE equity sell fee (includes 0.5% tax)
  max_sector_weight_pct: PORTFOLIO_RULES.maxSectorWeightPct,
  max_stock_weight_pct: PORTFOLIO_RULES.maxStockWeightPct,
  min_order_toman: PORTFOLIO_RULES.minOrderToman
};
var PointInTimeDataFilter = class {
  constructor(provider) {
    this.provider = provider;
  }
  resolveTradingDateOnOrBefore(requestedDate) {
    const dates = this.provider.getMarketDates();
    let resolved = null;
    for (const d of dates) {
      if (d <= requestedDate) resolved = d;
      else break;
    }
    return resolved;
  }
  buildSnapshotAt(asOfDate) {
    const marketDates = this.provider.getMarketDates().filter((d) => d <= asOfDate);
    const barsByIns = /* @__PURE__ */ new Map();
    const snapshotsByIns = /* @__PURE__ */ new Map();
    const instruments = [];
    let advancers = 0;
    let decliners = 0;
    for (const ins of this.provider.getInstruments()) {
      const histBars = this.provider.getBars(ins.ins_code).filter((b) => b.date <= asOfDate);
      if (histBars.length === 0) continue;
      instruments.push(ins);
      barsByIns.set(ins.ins_code, histBars);
      const latest = histBars[histBars.length - 1];
      const prev = histBars.length >= 2 ? histBars[histBars.length - 2] : latest;
      const snap = {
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
        pe: null,
        // Excluded to prevent look-ahead leakage (no historical P/E timestamps)
        eps: null,
        market_cap: 0,
        probable_buy_queue: prev.close > 0 && latest.close >= prev.close * 1.048,
        probable_sell_queue: prev.close > 0 && latest.close <= prev.close * 0.952,
        high_limit: Math.round(prev.close * 1.05),
        low_limit: Math.round(prev.close * 0.95),
        is_halted: latest.trades === 0 || latest.date !== asOfDate,
        fetched_at: `${asOfDate}T13:00:00+03:30`
      };
      snapshotsByIns.set(ins.ins_code, snap);
      if (!ins.is_reference && !snap.is_halted && prev.close > 0) {
        if (latest.close > prev.close) advancers++;
        else if (latest.close < prev.close) decliners++;
      }
    }
    return { marketDates, instruments, barsByIns, snapshotsByIns, advancers, decliners };
  }
};
function buildHistoricalPortfolioAt(filter, budgetToman, constructionDate, config) {
  const pit = filter.buildSnapshotAt(constructionDate);
  const historicalScores = scoreUniverse(
    pit.instruments,
    pit.barsByIns,
    pit.snapshotsByIns,
    constructionDate,
    pit.marketDates,
    SCORING_CONFIG
  );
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
      maxStockWeightPct: config.max_stock_weight_pct
    }
  });
  return { snapshot, pit };
}
function runBacktest(provider, params) {
  const initialCapitalToman = Math.floor(params.initialCapitalToman);
  if (!Number.isFinite(initialCapitalToman) || initialCapitalToman <= 0) {
    throw new Error("\u0633\u0631\u0645\u0627\u06CC\u0647 \u0627\u0648\u0644\u06CC\u0647 \u0628\u0627\u06CC\u062F \u0639\u062F\u062F\u06CC \u0645\u062B\u0628\u062A \u0628\u0627\u0634\u062F.");
  }
  const config = {
    buy_fee_rate_pct: params.strategy?.buy_fee_rate_pct ?? DEFAULT_BACKTEST_CONFIG.buy_fee_rate_pct,
    sell_fee_rate_pct: params.strategy?.sell_fee_rate_pct ?? DEFAULT_BACKTEST_CONFIG.sell_fee_rate_pct,
    max_sector_weight_pct: params.strategy?.max_sector_weight_pct ?? DEFAULT_BACKTEST_CONFIG.max_sector_weight_pct,
    max_stock_weight_pct: params.strategy?.max_stock_weight_pct ?? DEFAULT_BACKTEST_CONFIG.max_stock_weight_pct,
    min_order_toman: params.strategy?.min_order_toman ?? DEFAULT_BACKTEST_CONFIG.min_order_toman
  };
  const sellFeeRate = config.sell_fee_rate_pct / 100;
  const buyFeeRate = config.buy_fee_rate_pct / 100;
  const filter = new PointInTimeDataFilter(provider);
  const actualConstructionDate = filter.resolveTradingDateOnOrBefore(params.constructionDate);
  const actualEvaluationDate = filter.resolveTradingDateOnOrBefore(params.evaluationDate);
  if (!actualConstructionDate) {
    throw new Error("\u062F\u0627\u062F\u0647 \u062A\u0627\u0631\u06CC\u062E\u06CC \u0628\u0631\u0627\u06CC \u062A\u0627\u0631\u06CC\u062E \u0633\u0627\u062E\u062A \u0633\u0628\u062F \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A. \u0644\u0637\u0641\u0627\u064B \u062A\u0627\u0631\u06CC\u062E \u062C\u062F\u06CC\u062F\u062A\u0631\u06CC \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F.");
  }
  if (!actualEvaluationDate || actualEvaluationDate <= actualConstructionDate) {
    throw new Error("\u062A\u0627\u0631\u06CC\u062E \u0627\u0631\u0632\u06CC\u0627\u0628\u06CC \u0628\u0627\u06CC\u062F \u062D\u062F\u0627\u0642\u0644 \u06CC\u06A9 \u0646\u0634\u0633\u062A \u0645\u0639\u0627\u0645\u0644\u0627\u062A\u06CC \u067E\u0633 \u0627\u0632 \u062A\u0627\u0631\u06CC\u062E \u0633\u0627\u062E\u062A \u0633\u0628\u062F \u0628\u0627\u0634\u062F.");
  }
  const { snapshot } = buildHistoricalPortfolioAt(
    filter,
    initialCapitalToman,
    actualConstructionDate,
    config
  );
  const simDates = provider.getMarketDates().filter((d) => d >= actualConstructionDate && d <= actualEvaluationDate);
  const adjByIns = /* @__PURE__ */ new Map();
  const entryAdjByIns = /* @__PURE__ */ new Map();
  for (const pos of snapshot.positions) {
    const rawUpToEval = provider.getBars(pos.ins_code).filter((b) => b.date <= actualEvaluationDate);
    const adj = adjustBars(rawUpToEval, SCORING_CONFIG.adjustment_gap_threshold);
    adjByIns.set(pos.ins_code, adj);
    const entryBar = [...adj].reverse().find((b) => b.date <= actualConstructionDate);
    entryAdjByIns.set(pos.ins_code, entryBar?.adj_close ?? pos.current_price_rial);
  }
  const ordinaryNonRef = provider.getInstruments().filter((i) => !i.is_reference);
  const marketAdjByIns = /* @__PURE__ */ new Map();
  const marketEntryByIns = /* @__PURE__ */ new Map();
  for (const ins of ordinaryNonRef) {
    const rawUpToEval = provider.getBars(ins.ins_code).filter((b) => b.date <= actualEvaluationDate);
    if (rawUpToEval.length === 0) continue;
    const adj = adjustBars(rawUpToEval, SCORING_CONFIG.adjustment_gap_threshold);
    const entry = [...adj].reverse().find((b) => b.date <= actualConstructionDate);
    if (!entry || entry.adj_close <= 0) continue;
    marketEntryByIns.set(ins.ins_code, entry.adj_close);
    const m = /* @__PURE__ */ new Map();
    for (const b of adj) {
      if (b.date >= actualConstructionDate) m.set(b.date, b.adj_close);
    }
    marketAdjByIns.set(ins.ins_code, m);
  }
  const ewCount = snapshot.positions.length;
  const ewPerStockPrincipalToman = ewCount > 0 ? initialCapitalToman / ewCount / (1 + buyFeeRate) : 0;
  const lastKnownAdj = /* @__PURE__ */ new Map();
  const lastKnownMarketAdj = /* @__PURE__ */ new Map();
  let peakEquity = initialCapitalToman;
  let maxDrawdownPct = 0;
  const equityCurve = [];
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
    let mSum = 0;
    let mCnt = 0;
    for (const [insCode, map] of marketAdjByIns.entries()) {
      const entryVal = marketEntryByIns.get(insCode);
      const dVal = map.get(date);
      if (dVal && dVal > 0) lastKnownMarketAdj.set(insCode, dVal);
      const curr = lastKnownMarketAdj.get(insCode) ?? entryVal;
      mSum += curr / entryVal;
      mCnt++;
    }
    const marketRatio = mCnt > 0 ? mSum / mCnt : 1;
    const marketVal = initialCapitalToman * marketRatio;
    if (totalPortfolioVal > peakEquity) peakEquity = totalPortfolioVal;
    const ddPct = peakEquity > 0 ? (totalPortfolioVal - peakEquity) / peakEquity * 100 : 0;
    if (ddPct < maxDrawdownPct) maxDrawdownPct = ddPct;
    equityCurve.push({
      date,
      portfolio_value_toman: Math.round(totalPortfolioVal),
      portfolio_return_pct: Number(((totalPortfolioVal - initialCapitalToman) / initialCapitalToman * 100).toFixed(2)),
      equal_weight_value_toman: Math.round(eqWeightVal),
      equal_weight_return_pct: Number(((eqWeightVal - initialCapitalToman) / initialCapitalToman * 100).toFixed(2)),
      market_index_value_toman: Math.round(marketVal),
      market_index_return_pct: Number(((marketRatio - 1) * 100).toFixed(2)),
      cash_value_toman: initialCapitalToman,
      drawdown_pct: Number(ddPct.toFixed(2))
    });
  }
  const positions = snapshot.positions.map((pos) => {
    const adjList = adjByIns.get(pos.ins_code) || [];
    const evalBar = adjList[adjList.length - 1];
    const entryAdj = entryAdjByIns.get(pos.ins_code) || 1;
    const currAdj = evalBar?.adj_close ?? entryAdj;
    const ratio = entryAdj > 0 ? currAdj / entryAdj : 1;
    const currentValueToman = Math.round(pos.principal_cost_toman * ratio);
    const estSellFeeToman = Math.round(currentValueToman * sellFeeRate);
    const netAfterSellToman = currentValueToman - estSellFeeToman;
    const pnlToman = currentValueToman - pos.estimated_cost_toman;
    const returnPct = pos.estimated_cost_toman > 0 ? pnlToman / pos.estimated_cost_toman * 100 : 0;
    const corpActionCount = adjList.filter(
      (b) => b.date > actualConstructionDate && b.date <= actualEvaluationDate && b.has_gap_event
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
      sector_rank: pos.sector_rank
    };
  });
  const lastPt = equityCurve[equityCurve.length - 1];
  const finalPortfolioValToman = lastPt?.portfolio_value_toman ?? initialCapitalToman;
  const totalSellFeesToman = positions.reduce((a, p) => a + p.estimated_sell_fee_toman, 0);
  const finalNetLiquidationToman = finalPortfolioValToman - totalSellFeesToman;
  const totalPnlToman = finalPortfolioValToman - initialCapitalToman;
  const totalReturnPct = (finalPortfolioValToman - initialCapitalToman) / initialCapitalToman * 100;
  const marketBenchReturn = lastPt?.market_index_return_pct ?? 0;
  const ewBenchReturn = lastPt?.equal_weight_return_pct ?? 0;
  const cleanRets = computeCleanDailyReturns(
    equityCurve.map((p) => ({ date: p.date, value: p.portfolio_value_toman })),
    SCORING_CONFIG.closure_gap_calendar_days
  ).map((r) => r.ret);
  let volatilityAnnualizedPct = null;
  let sharpeRatio = null;
  let sharpeNoteFa = "\u062F\u0627\u062F\u0647 \u06A9\u0627\u0641\u06CC \u0628\u0631\u0627\u06CC \u0645\u062D\u0627\u0633\u0628\u0647 \u0646\u0633\u0628\u062A \u0634\u0627\u0631\u067E \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F (\u062D\u062F\u0627\u0642\u0644 \u06F2\u06F0 \u0646\u0634\u0633\u062A \u062A\u0645\u06CC\u0632 \u0644\u0627\u0632\u0645 \u0627\u0633\u062A).";
  if (cleanRets.length >= 20) {
    const dailySd = sampleStdDev(cleanRets);
    const meanDaily = cleanRets.reduce((a, b) => a + b, 0) / cleanRets.length;
    if (dailySd !== null && dailySd > 0) {
      const annFactor = Math.sqrt(240);
      volatilityAnnualizedPct = Number((dailySd * annFactor * 100).toFixed(2));
      sharpeRatio = Number((meanDaily / dailySd * annFactor).toFixed(2));
      sharpeNoteFa = "\u0646\u0633\u0628\u062A \u0634\u0627\u0631\u067E \u0627\u0633\u0645\u06CC \u0633\u0627\u0644\u0627\u0646\u0647 (\u0645\u0628\u0646\u0627\u06CC \u0646\u0631\u062E \u0628\u062F\u0648\u0646 \u0631\u06CC\u0633\u06A9 \u0635\u0641\u0631\u061B \u0628\u062F\u0648\u0646 \u0627\u062D\u062A\u0633\u0627\u0628 \u0646\u0631\u062E \u0627\u0648\u0631\u0627\u0642 \u062E\u0632\u0627\u0646\u0647).";
    }
  }
  const sortedByRet = [...positions].sort((a, b) => b.return_pct - a.return_pct);
  const bestStock = sortedByRet[0] ? { symbol: sortedByRet[0].symbol, name: sortedByRet[0].name, return_pct: sortedByRet[0].return_pct } : null;
  const worstStock = sortedByRet[sortedByRet.length - 1] ? {
    symbol: sortedByRet[sortedByRet.length - 1].symbol,
    name: sortedByRet[sortedByRet.length - 1].name,
    return_pct: sortedByRet[sortedByRet.length - 1].return_pct
  } : null;
  const limitationsFa = [
    ...snapshot.limitations_fa,
    "\u0628\u0631\u0627\u06CC \u062C\u0644\u0648\u06AF\u06CC\u0631\u06CC \u0627\u0632 \u0633\u0648\u06AF\u06CC\u0631\u06CC \u0622\u06CC\u0646\u062F\u0647\u200C\u0646\u06AF\u0631\u06CC (Look-ahead Bias)\u060C \u0646\u0633\u0628\u062A P/E \u0648 \u0633\u0648\u062F \u0647\u0631 \u0633\u0647\u0645 (EPS) \u062F\u0631 \u0633\u0627\u062E\u062A \u0633\u0628\u062F \u062A\u0627\u0631\u06CC\u062E\u06CC \u062D\u0630\u0641 \u0634\u062F\u0647 \u0648 \u0627\u0645\u062A\u06CC\u0627\u0632\u062F\u0647\u06CC \u0631\u0648\u06CC \u06F8\u06F0\u066A \u0648\u0632\u0646 \u0641\u0627\u06A9\u062A\u0648\u0631\u0647\u0627\u06CC \u0642\u06CC\u0645\u062A\u06CC \u0628\u0627\u0632\u0645\u0642\u06CC\u0627\u0633 \u0634\u062F\u0647 \u0627\u0633\u062A.",
    "\u0639\u0645\u0644\u06A9\u0631\u062F \u0634\u0627\u062E\u0635 \u0628\u0627\u0632\u0627\u0631 \u0627\u0632 \u0645\u06CC\u0627\u0646\u06AF\u06CC\u0646 \u0647\u0645\u200C\u0648\u0632\u0646 \u0646\u0645\u0627\u062F\u0647\u0627\u06CC \u0645\u0648\u062C\u0648\u062F \u062F\u0631 \u062A\u0627\u0631\u06CC\u062E \u0633\u0627\u062E\u062A \u0645\u062D\u0627\u0633\u0628\u0647 \u0634\u062F\u0647 \u0627\u0633\u062A (\u0633\u0631\u06CC \u0631\u0633\u0645\u06CC index_history \u0634\u0627\u062E\u0635 \u06A9\u0644 \u0647\u0646\u0648\u0632 \u0645\u062A\u0635\u0644 \u0646\u06CC\u0633\u062A)."
  ];
  const missingDatasetsFa = [
    "\u062A\u0627\u0631\u06CC\u062E\u0686\u0647 \u0631\u0633\u0645\u06CC \u0631\u0648\u0632\u0627\u0646\u0647 \u0634\u0627\u062E\u0635 \u06A9\u0644 \u0628\u0648\u0631\u0633 \u062A\u0647\u0631\u0627\u0646 (index_history)",
    "\u062A\u0627\u0631\u06CC\u062E\u0686\u0647 \u0646\u0642\u0637\u0647\u200C\u0628\u0647\u200C\u0646\u0642\u0637\u0647 P/E \u0648 EPS \u0628\u0627 \u0628\u0631\u0686\u0633\u0628 \u0632\u0645\u0627\u0646 \u0627\u0646\u062A\u0634\u0627\u0631 \u0635\u0648\u0631\u062A\u200C\u0647\u0627\u06CC \u0645\u0627\u0644\u06CC (\u06A9\u062F\u0627\u0644)",
    "\u0641\u0647\u0631\u0633\u062A \u0646\u0645\u0627\u062F\u0647\u0627\u06CC \u062D\u0630\u0641\u200C\u0634\u062F\u0647 \u0627\u0632 \u062A\u0627\u0628\u0644\u0648 \u062F\u0631 \u06AF\u0630\u0634\u062A\u0647 (\u062C\u0647\u062A \u0631\u0641\u0639 \u06A9\u0627\u0645\u0644 \u0633\u0648\u06AF\u06CC\u0631\u06CC \u0628\u0642\u0627 / Survivorship Bias)"
  ];
  if (actualConstructionDate !== params.constructionDate) {
    limitationsFa.unshift(
      `\u062A\u0627\u0631\u06CC\u062E \u0633\u0627\u062E\u062A \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 (${params.constructionDate}) \u0631\u0648\u0632 \u0645\u0639\u0627\u0645\u0644\u0627\u062A\u06CC \u0646\u0628\u0648\u062F\u061B \u0622\u062E\u0631\u06CC\u0646 \u0646\u0634\u0633\u062A \u0645\u0639\u0627\u0645\u0644\u0627\u062A\u06CC \u0642\u0628\u0644 \u0627\u0632 \u0622\u0646 (${actualConstructionDate}) \u0645\u0628\u0646\u0627 \u0642\u0631\u0627\u0631 \u06AF\u0631\u0641\u062A.`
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
    dataMode: provider.getDataMode()
  });
  const comparisonInsightsFa = generateComparisonInsightsFa({
    portfolioReturnPct: Number(totalReturnPct.toFixed(2)),
    portfolioMaxDdPct: Number(maxDrawdownPct.toFixed(2)),
    alternatives: alternativeBenchmarks
  });
  return {
    id: `bt-${crypto2.randomUUID().slice(0, 8)}`,
    created_at: (/* @__PURE__ */ new Date()).toISOString(),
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
    market_benchmark_label_fa: "\u0634\u0627\u062E\u0635 \u0647\u0645\u200C\u0648\u0632\u0646 \u0628\u0627\u0632\u0627\u0631 (\u062A\u0642\u0631\u06CC\u0628 \u0627\u0632 \u062F\u0627\u062F\u0647\u200C\u0647\u0627\u06CC \u0645\u0648\u062C\u0648\u062F)",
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
    comparison_insights_fa: comparisonInsightsFa
  };
}

// server/liveAssets.ts
var TGJU_URL_BY_SLUG = {
  price_dollar_rl: "https://api.tgju.org/v1/market/indicator/summary-table-data/price_dollar_rl",
  geram18: "https://api.tgju.org/v1/market/indicator/summary-table-data/geram18",
  sekee: "https://api.tgju.org/v1/market/indicator/summary-table-data/sekee"
};
var SERIES_ID_BY_SLUG = {
  price_dollar_rl: "usd_open",
  geram18: "gold_18k_gram",
  sekee: "gold_coin_emami"
};
var REQUEST_HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; Boursino/1.0)",
  Accept: "application/json"
};
function parsePositiveNumber(raw) {
  if (typeof raw === "number") return Number.isFinite(raw) && raw > 0 ? raw : null;
  if (typeof raw !== "string") return null;
  const cleaned = raw.replace(/[,\s٬،]/g, "").trim();
  const num = Number(cleaned);
  return Number.isFinite(num) && num > 0 ? num : null;
}
function normalizeIsoDate(raw) {
  if (typeof raw !== "string") return null;
  const m = raw.trim().match(/^(\d{4})[/-](\d{2})[/-](\d{2})$/);
  if (!m) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}
function dedupeAndSort(obs, maxRows = 600) {
  const byDate = /* @__PURE__ */ new Map();
  for (const o of obs) {
    byDate.set(o.observed_date, o);
  }
  return [...byDate.values()].sort((a, b) => a.observed_date.localeCompare(b.observed_date)).slice(-maxRows);
}
async function fetchTgjuSeries(slug, length = 450) {
  const baseUrl = TGJU_URL_BY_SLUG[slug];
  const seriesId = SERIES_ID_BY_SLUG[slug];
  const url = `${baseUrl}?start=0&length=${Math.max(10, Math.min(800, Math.floor(length)))}`;
  const res = await fetch(url, {
    headers: REQUEST_HEADERS,
    signal: AbortSignal.timeout(9e3)
  });
  if (!res.ok) {
    throw new Error(`TGJU ${slug} HTTP ${res.status}`);
  }
  const body = await res.json();
  if (!Array.isArray(body.data) || body.data.length === 0) {
    throw new Error(`TGJU ${slug} returned empty data`);
  }
  const fetchedAt = (/* @__PURE__ */ new Date()).toISOString();
  const parsed = [];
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
      source: "tgju.org (live)"
    });
  }
  const observations = dedupeAndSort(parsed);
  if (observations.length < 10) {
    throw new Error(`TGJU ${slug} parsed insufficient valid rows (${observations.length})`);
  }
  return { seriesId, source: "tgju.org (live)", observations };
}
async function fetchBtcUsdDaily() {
  const fetchedAt = (/* @__PURE__ */ new Date()).toISOString();
  const errors = [];
  try {
    const res = await fetch("https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=86400", {
      headers: REQUEST_HEADERS,
      signal: AbortSignal.timeout(9e3)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length < 10) throw new Error("empty candles");
    const parsed = [];
    for (const r of rows) {
      if (!Array.isArray(r) || r.length < 5) continue;
      const tsSec = Number(r[0]);
      const close = parsePositiveNumber(r[4]);
      if (!Number.isFinite(tsSec) || !close) continue;
      const isoDate = new Date(tsSec * 1e3).toISOString().slice(0, 10);
      parsed.push({
        series_id: "btc_usd",
        observed_date: isoDate,
        published_at: isoDate,
        fetched_at: fetchedAt,
        value: Number(close.toFixed(2)),
        source: "coinbase.com (live)"
      });
    }
    const observations = dedupeAndSort(parsed);
    if (observations.length >= 10) {
      return { seriesId: "btc_usd", source: "coinbase.com (live)", observations };
    }
    throw new Error(`insufficient rows (${observations.length})`);
  } catch (e) {
    errors.push(`coinbase: ${e instanceof Error ? e.message : "failed"}`);
  }
  try {
    const res = await fetch(
      "https://api.coingecko.com/api/v3/coins/bitcoin/market_chart?vs_currency=usd&days=365&interval=daily",
      { headers: REQUEST_HEADERS, signal: AbortSignal.timeout(9e3) }
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    if (!Array.isArray(body.prices) || body.prices.length < 10) throw new Error("empty prices");
    const parsed = [];
    for (const r of body.prices) {
      if (!Array.isArray(r) || r.length < 2) continue;
      const tsMs = Number(r[0]);
      const price = parsePositiveNumber(r[1]);
      if (!Number.isFinite(tsMs) || !price) continue;
      const isoDate = new Date(tsMs).toISOString().slice(0, 10);
      parsed.push({
        series_id: "btc_usd",
        observed_date: isoDate,
        published_at: isoDate,
        fetched_at: fetchedAt,
        value: Number(price.toFixed(2)),
        source: "coingecko.com (live)"
      });
    }
    const observations = dedupeAndSort(parsed);
    if (observations.length >= 10) {
      return { seriesId: "btc_usd", source: "coingecko.com (live)", observations };
    }
    throw new Error(`insufficient rows (${observations.length})`);
  } catch (e) {
    errors.push(`coingecko: ${e instanceof Error ? e.message : "failed"}`);
  }
  try {
    const res = await fetch("https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=1440", {
      headers: REQUEST_HEADERS,
      signal: AbortSignal.timeout(9e3)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    const rows = body.result?.XXBTZUSD;
    if (!Array.isArray(rows) || rows.length < 10) throw new Error("empty candles");
    const parsed = [];
    for (const r of rows) {
      if (!Array.isArray(r) || r.length < 5) continue;
      const tsSec = Number(r[0]);
      const close = parsePositiveNumber(r[4]);
      if (!Number.isFinite(tsSec) || !close) continue;
      const isoDate = new Date(tsSec * 1e3).toISOString().slice(0, 10);
      parsed.push({
        series_id: "btc_usd",
        observed_date: isoDate,
        published_at: isoDate,
        fetched_at: fetchedAt,
        value: Number(close.toFixed(2)),
        source: "kraken.com (live)"
      });
    }
    const observations = dedupeAndSort(parsed);
    if (observations.length >= 10) {
      return { seriesId: "btc_usd", source: "kraken.com (live)", observations };
    }
    throw new Error(`insufficient rows (${observations.length})`);
  } catch (e) {
    errors.push(`kraken: ${e instanceof Error ? e.message : "failed"}`);
  }
  throw new Error(`All BTC/USD sources failed (${errors.join("; ")})`);
}
async function fetchAllLiveAlternativeAssets() {
  const jobs = [
    { id: "usd_open", run: () => fetchTgjuSeries("price_dollar_rl", 450) },
    { id: "gold_18k_gram", run: () => fetchTgjuSeries("geram18", 450) },
    { id: "gold_coin_emami", run: () => fetchTgjuSeries("sekee", 450) },
    { id: "btc_usd", run: () => fetchBtcUsdDaily() }
  ];
  const settled = await Promise.allSettled(jobs.map((j) => j.run()));
  const items = [];
  const summary = [];
  let okCount = 0;
  let failedCount = 0;
  settled.forEach((res, idx) => {
    const id = jobs[idx].id;
    if (res.status === "fulfilled") {
      const { seriesId, source, observations } = res.value;
      const last = observations[observations.length - 1];
      items.push({ seriesId, source, observations });
      summary.push({
        series_id: seriesId,
        ok: true,
        source,
        count: observations.length,
        latest_date: last?.observed_date ?? null,
        latest_value: last?.value ?? null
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
        error: res.reason instanceof Error ? res.reason.message : "fetch failed"
      });
    }
  });
  return {
    synced_at: (/* @__PURE__ */ new Date()).toISOString(),
    ok_count: okCount,
    failed_count: failedCount,
    items,
    summary
  };
}

// server/store.ts
import fs from "node:fs";
import path from "node:path";

// server/fixtures.ts
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = a + 1831565813 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function toJalaliShort(isoDate) {
  try {
    const dt = /* @__PURE__ */ new Date(isoDate + "T12:00:00Z");
    const parts = new Intl.DateTimeFormat("en-US-u-ca-persian", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(dt);
    const y = parts.find((p) => p.type === "year")?.value || "1405";
    const m = parts.find((p) => p.type === "month")?.value || "01";
    const d = parts.find((p) => p.type === "day")?.value || "01";
    return `${y}/${m}/${d}`;
  } catch {
    return isoDate;
  }
}
function generateTradingDates(endIso, count) {
  const dates = [];
  const cursor = /* @__PURE__ */ new Date(endIso + "T00:00:00Z");
  while (dates.length < count) {
    const iso = cursor.toISOString().slice(0, 10);
    const dow = cursor.getUTCDay();
    const isTradingDow = dow === 6 || dow === 0 || dow === 1 || dow === 2 || dow === 3;
    const inClosure = iso >= "2026-02-28" && iso <= "2026-05-18";
    if (isTradingDow && !inClosure) {
      dates.push(iso);
    }
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return dates.reverse();
}
var STOCK_SPECS = [
  // فلزات اساسی (6 peers >= 5 => industry relative strength & P/E active)
  { ins_code: "46348559193224090", symbol: "\u0641\u0648\u0644\u0627\u062F", name: "\u0641\u0648\u0644\u0627\u062F \u0645\u0628\u0627\u0631\u06A9\u0647 \u0627\u0635\u0641\u0647\u0627\u0646", industry: "\u0641\u0644\u0632\u0627\u062A \u0627\u0633\u0627\u0633\u06CC", market: "bourse", basePrice: 4120, drift: 22e-4, vol: 0.021, avgValBillionRial: 4200, pe: 6.4, eps: 644, sessionsCount: 280, capitalIncreaseAtIdx: 210, seed: 101 },
  { ins_code: "35425587644337450", symbol: "\u0641\u0645\u0644\u06CC", name: "\u0645\u0644\u06CC \u0635\u0646\u0627\u06CC\u0639 \u0645\u0633 \u0627\u06CC\u0631\u0627\u0646", industry: "\u0641\u0644\u0632\u0627\u062A \u0627\u0633\u0627\u0633\u06CC", market: "bourse", basePrice: 8250, drift: 27e-4, vol: 0.022, avgValBillionRial: 5100, pe: 7.1, eps: 1162, sessionsCount: 280, queue: "buy", seed: 102 },
  { ins_code: "22811176775480091", symbol: "\u0641\u062E\u0648\u0632", name: "\u0641\u0648\u0644\u0627\u062F \u062E\u0648\u0632\u0633\u062A\u0627\u0646", industry: "\u0641\u0644\u0632\u0627\u062A \u0627\u0633\u0627\u0633\u06CC", market: "bourse", basePrice: 3180, drift: 14e-4, vol: 0.024, avgValBillionRial: 1650, pe: 8.2, eps: 388, sessionsCount: 280, seed: 103 },
  { ins_code: "63917421733088077", symbol: "\u06A9\u0627\u0648\u0647", name: "\u0641\u0648\u0644\u0627\u062F \u06A9\u0627\u0648\u0647 \u062C\u0646\u0648\u0628 \u06A9\u06CC\u0634", industry: "\u0641\u0644\u0632\u0627\u062A \u0627\u0633\u0627\u0633\u06CC", market: "bourse", basePrice: 2890, drift: 18e-4, vol: 0.023, avgValBillionRial: 1200, pe: 5.9, eps: 490, sessionsCount: 280, seed: 104 },
  { ins_code: "2400322364771558", symbol: "\u0630\u0648\u0628", name: "\u0630\u0648\u0628 \u0622\u0647\u0646 \u0627\u0635\u0641\u0647\u0627\u0646", industry: "\u0641\u0644\u0632\u0627\u062A \u0627\u0633\u0627\u0633\u06CC", market: "bourse", basePrice: 1240, drift: -9e-4, vol: 0.028, avgValBillionRial: 980, pe: -4.2, eps: -295, sessionsCount: 280, queue: "sell", seed: 105 },
  { ins_code: "33241566778899001", symbol: "\u0641\u062E\u0627\u0633", name: "\u0641\u0648\u0644\u0627\u062F \u062E\u0631\u0627\u0633\u0627\u0646", industry: "\u0641\u0644\u0632\u0627\u062A \u0627\u0633\u0627\u0633\u06CC", market: "bourse", basePrice: 3650, drift: 11e-4, vol: 0.02, avgValBillionRial: 840, pe: 7.5, eps: 487, sessionsCount: 280, seed: 106 },
  // فرآورده‌های نفتی و پتروشیمی (5 peers >= 5 => industry relative strength & P/E active)
  { ins_code: "55254206302462116", symbol: "\u0634\u067E\u0646\u0627", name: "\u067E\u0627\u0644\u0627\u06CC\u0634 \u0646\u0641\u062A \u0627\u0635\u0641\u0647\u0627\u0646", industry: "\u067E\u062A\u0631\u0648\u0634\u06CC\u0645\u06CC \u0648 \u067E\u0627\u0644\u0627\u06CC\u0634\u06CC", market: "bourse", basePrice: 5420, drift: 2e-3, vol: 0.022, avgValBillionRial: 3400, pe: 5.3, eps: 1022, sessionsCount: 280, seed: 201 },
  { ins_code: "7745894403636165", symbol: "\u0634\u062A\u0631\u0627\u0646", name: "\u067E\u0627\u0644\u0627\u06CC\u0634 \u0646\u0641\u062A \u062A\u0647\u0631\u0627\u0646", industry: "\u067E\u062A\u0631\u0648\u0634\u06CC\u0645\u06CC \u0648 \u067E\u0627\u0644\u0627\u06CC\u0634\u06CC", market: "bourse", basePrice: 3980, drift: 16e-4, vol: 0.023, avgValBillionRial: 2950, pe: null, eps: null, sessionsCount: 280, seed: 202 },
  // Missing EPS test case!
  { ins_code: "2792208866509311", symbol: "\u0634\u0628\u0646\u062F\u0631", name: "\u067E\u0627\u0644\u0627\u06CC\u0634 \u0646\u0641\u062A \u0628\u0646\u062F\u0631\u0639\u0628\u0627\u0633", industry: "\u067E\u062A\u0631\u0648\u0634\u06CC\u0645\u06CC \u0648 \u067E\u0627\u0644\u0627\u06CC\u0634\u06CC", market: "bourse", basePrice: 4610, drift: 24e-4, vol: 0.024, avgValBillionRial: 2700, pe: 6, eps: 768, sessionsCount: 280, seed: 203 },
  { ins_code: "44891482026867833", symbol: "\u0641\u0627\u0631\u0633", name: "\u0635\u0646\u0627\u06CC\u0639 \u067E\u062A\u0631\u0648\u0634\u06CC\u0645\u06CC \u062E\u0644\u06CC\u062C \u0641\u0627\u0631\u0633", industry: "\u067E\u062A\u0631\u0648\u0634\u06CC\u0645\u06CC \u0648 \u067E\u0627\u0644\u0627\u06CC\u0634\u06CC", market: "bourse", basePrice: 12800, drift: 17e-4, vol: 0.019, avgValBillionRial: 3150, pe: 8.8, eps: 1455, sessionsCount: 280, seed: 204 },
  { ins_code: "40564785774820681", symbol: "\u0646\u0648\u0631\u06CC", name: "\u067E\u062A\u0631\u0648\u0634\u06CC\u0645\u06CC \u0646\u0648\u0631\u06CC", industry: "\u067E\u062A\u0631\u0648\u0634\u06CC\u0645\u06CC \u0648 \u067E\u0627\u0644\u0627\u06CC\u0634\u06CC", market: "bourse", basePrice: 19400, drift: 25e-4, vol: 0.02, avgValBillionRial: 1850, pe: 6.2, eps: 3129, sessionsCount: 280, seed: 205 },
  // بانک‌ها و مؤسسات اعتباری (4 peers < 5 => demonstrates graceful industry fallback)
  { ins_code: "778253364357513", symbol: "\u0648\u0628\u0645\u0644\u062A", name: "\u0628\u0627\u0646\u06A9 \u0645\u0644\u062A", industry: "\u0628\u0627\u0646\u06A9\u200C\u0647\u0627 \u0648 \u0645\u0624\u0633\u0633\u0627\u062A", market: "bourse", basePrice: 2860, drift: 21e-4, vol: 0.024, avgValBillionRial: 3800, pe: 4.9, eps: 584, sessionsCount: 280, seed: 301 },
  { ins_code: "65883838195688438", symbol: "\u0648\u062A\u062C\u0627\u0631\u062A", name: "\u0628\u0627\u0646\u06A9 \u062A\u062C\u0627\u0631\u062A", industry: "\u0628\u0627\u0646\u06A9\u200C\u0647\u0627 \u0648 \u0645\u0624\u0633\u0633\u0627\u062A", market: "bourse", basePrice: 1410, drift: 13e-4, vol: 0.026, avgValBillionRial: 2450, pe: 5.8, eps: 243, sessionsCount: 280, seed: 302 },
  { ins_code: "25244329144808274", symbol: "\u0648\u0628\u0635\u0627\u062F\u0631", name: "\u0628\u0627\u0646\u06A9 \u0635\u0627\u062F\u0631\u0627\u062A \u0627\u06CC\u0631\u0627\u0646", industry: "\u0628\u0627\u0646\u06A9\u200C\u0647\u0627 \u0648 \u0645\u0624\u0633\u0633\u0627\u062A", market: "bourse", basePrice: 1090, drift: 6e-4, vol: 0.027, avgValBillionRial: 1900, pe: 6.7, eps: 163, sessionsCount: 280, seed: 303 },
  { ins_code: "17914401175772326", symbol: "\u0648\u067E\u0627\u0633\u0627\u0631", name: "\u0628\u0627\u0646\u06A9 \u067E\u0627\u0633\u0627\u0631\u06AF\u0627\u062F", industry: "\u0628\u0627\u0646\u06A9\u200C\u0647\u0627 \u0648 \u0645\u0624\u0633\u0633\u0627\u062A", market: "bourse", basePrice: 3320, drift: 19e-4, vol: 0.019, avgValBillionRial: 1350, pe: 5.4, eps: 615, sessionsCount: 280, seed: 304 },
  // خودرو و ساخت قطعات
  { ins_code: "65883838195699100", symbol: "\u062E\u0648\u062F\u0631\u0648", name: "\u0627\u06CC\u0631\u0627\u0646 \u062E\u0648\u062F\u0631\u0648", industry: "\u062E\u0648\u062F\u0631\u0648 \u0648 \u0633\u0627\u062E\u062A \u0642\u0637\u0639\u0627\u062A", market: "bourse", basePrice: 2450, drift: -4e-4, vol: 0.031, avgValBillionRial: 3600, pe: -3.5, eps: -700, sessionsCount: 280, seed: 401 },
  // Negative EPS test case!
  { ins_code: "44891482026899200", symbol: "\u062E\u0633\u0627\u067E\u0627", name: "\u0633\u0627\u06CC\u067E\u0627", industry: "\u062E\u0648\u062F\u0631\u0648 \u0648 \u0633\u0627\u062E\u062A \u0642\u0637\u0639\u0627\u062A", market: "bourse", basePrice: 1860, drift: -7e-4, vol: 0.032, avgValBillionRial: 2200, pe: -2.8, eps: -664, sessionsCount: 280, seed: 402 },
  { ins_code: "51902344112233445", symbol: "\u062E\u067E\u0627\u0631\u0633", name: "\u067E\u0627\u0631\u0633 \u062E\u0648\u062F\u0631\u0648", industry: "\u062E\u0648\u062F\u0631\u0648 \u0648 \u0633\u0627\u062E\u062A \u0642\u0637\u0639\u0627\u062A", market: "bourse", basePrice: 1510, drift: 4e-4, vol: 0.029, avgValBillionRial: 640, pe: 11.4, eps: 132, sessionsCount: 280, seed: 403 },
  // دارویی و معدنی و فرابورس (includes ineligible edge cases!)
  { ins_code: "31245678901234567", symbol: "\u0628\u0631\u06A9\u062A", name: "\u06AF\u0631\u0648\u0647 \u062F\u0627\u0631\u0648\u06CC\u06CC \u0628\u0631\u06A9\u062A", industry: "\u0645\u0648\u0627\u062F \u0648 \u0645\u062D\u0635\u0648\u0644\u0627\u062A \u062F\u0627\u0631\u0648\u06CC\u06CC", market: "bourse", basePrice: 4180, drift: 1e-3, vol: 0.025, avgValBillionRial: 920, pe: 9.2, eps: 454, sessionsCount: 280, seed: 501 },
  { ins_code: "91234567890123456", symbol: "\u0622\u0631\u06CC\u0627", name: "\u067E\u0644\u06CC\u0645\u0631 \u0622\u0631\u06CC\u0627 \u0633\u0627\u0633\u0648\u0644", industry: "\u06A9\u0627\u0646\u06CC \u0648 \u0634\u06CC\u0645\u06CC\u0627\u06CC\u06CC \u0641\u0631\u0627\u0628\u0648\u0631\u0633", market: "fara", basePrice: 24500, drift: 23e-4, vol: 0.018, avgValBillionRial: 1450, pe: 6.8, eps: 3603, sessionsCount: 280, seed: 502 },
  { ins_code: "82345678901234567", symbol: "\u06A9\u06AF\u0647\u0631", name: "\u0633\u0646\u06AF \u0622\u0647\u0646 \u06AF\u0647\u0631\u0632\u0645\u06CC\u0646", industry: "\u06A9\u0627\u0646\u06CC\u200C\u0647\u0627\u06CC \u0641\u0644\u0632\u06CC", market: "fara", basePrice: 6890, drift: 18e-4, vol: 0.021, avgValBillionRial: 1100, pe: 7.4, eps: 931, sessionsCount: 280, seed: 503 },
  { ins_code: "73456789012345678", symbol: "\u0622\u0628\u0627\u062F\u0627", name: "\u062A\u0648\u0644\u06CC\u062F \u0646\u06CC\u0631\u0648\u06CC \u0628\u0631\u0642 \u0622\u0628\u0627\u062F\u0627\u0646", industry: "\u0646\u06CC\u0631\u0648\u06AF\u0627\u0647\u06CC \u0641\u0631\u0627\u0628\u0648\u0631\u0633", market: "fara", basePrice: 5400, drift: 9e-4, vol: 0.022, avgValBillionRial: 410, pe: 7.9, eps: 684, sessionsCount: 84, seed: 504 },
  // Ineligible: < 120 sessions
  { ins_code: "64567890123456789", symbol: "\u06A9\u067E\u0634\u06CC\u0631", name: "\u067E\u0634\u0645 \u0634\u06CC\u0634\u0647 \u0627\u06CC\u0631\u0627\u0646", industry: "\u06A9\u0627\u0646\u06CC\u200C\u0647\u0627\u06CC \u063A\u06CC\u0631\u0641\u0644\u0632\u06CC", market: "fara", basePrice: 9120, drift: 2e-4, vol: 0.019, avgValBillionRial: 4.5, pe: 10.5, eps: 868, sessionsCount: 220, seed: 505 },
  // Ineligible: median value < 10B rial
  // Reference Gold Instruments (ECO-FR-07: never ranked!)
  { ins_code: "99112233445566771", symbol: "\u0639\u06CC\u0627\u0631", name: "\u0635\u0646\u062F\u0648\u0642 \u0637\u0644\u0627\u06CC \u0639\u06CC\u0627\u0631 \u0645\u0641\u06CC\u062F", industry: "\u0635\u0646\u062F\u0648\u0642 \u06A9\u0627\u0644\u0627\u06CC\u06CC (\u0645\u0631\u062C\u0639 \u0637\u0644\u0627)", market: "fara", basePrice: 78500, drift: 29e-4, vol: 0.016, avgValBillionRial: 6200, pe: null, eps: null, sessionsCount: 280, is_reference: true, seed: 901 },
  { ins_code: "99112233445566772", symbol: "\u06A9\u0647\u0631\u0628\u0627", name: "\u0635\u0646\u062F\u0648\u0642 \u0637\u0644\u0627\u06CC \u06A9\u0647\u0631\u0628\u0627", industry: "\u0635\u0646\u062F\u0648\u0642 \u06A9\u0627\u0644\u0627\u06CC\u06CC (\u0645\u0631\u062C\u0639 \u0637\u0644\u0627)", market: "fara", basePrice: 64200, drift: 28e-4, vol: 0.017, avgValBillionRial: 3900, pe: null, eps: null, sessionsCount: 280, is_reference: true, seed: 902 }
];
function buildFixtureDataset() {
  const sessionDate = "2026-12-30";
  const fetchedAt = "2026-12-30T13:05:00+03:30";
  const marketDates = generateTradingDates(sessionDate, 280);
  const instruments = [];
  const barsByIns = /* @__PURE__ */ new Map();
  const snapshotsByIns = /* @__PURE__ */ new Map();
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
      updated_at: fetchedAt
    });
    const datesForStock = marketDates.slice(-spec.sessionsCount);
    const bars = [];
    let price = spec.basePrice * 0.68;
    for (let i = 0; i < datesForStock.length; i++) {
      const date = datesForStock[i];
      const shock = (rng() - 0.48) * 2 * spec.vol;
      const regimeBoost = date >= "2026-09-01" ? 8e-4 : 0;
      const pctMove = Math.max(-0.049, Math.min(0.049, spec.drift + regimeBoost + shock));
      const changePct = i === 0 ? 0 : Number((pctMove * 100).toFixed(2));
      const isCapInc = spec.capitalIncreaseAtIdx !== void 0 && i === spec.capitalIncreaseAtIdx;
      const refPrev = isCapInc ? Math.round(price * 0.62) : price;
      const nextClose = Math.max(100, Math.round(refPrev * (1 + changePct / 100)));
      const spread = Math.max(4e-3, Math.abs(pctMove) + rng() * 0.015);
      const rawOpen = Math.max(100, Math.round(refPrev * (1 + (rng() - 0.5) * spread)));
      const rawLast = Math.max(100, Math.round(nextClose * (1 + (rng() - 0.5) * 0.012)));
      const high = Math.max(rawOpen, rawLast, nextClose, Math.round(Math.max(rawOpen, nextClose) * (1 + rng() * 0.01)));
      const low = Math.min(rawOpen, rawLast, nextClose, Math.round(Math.min(rawOpen, nextClose) * (1 - rng() * 0.01)));
      const val = Math.round(spec.avgValBillionRial * 1e9 * (0.6 + rng() * 0.9));
      const volume = Math.max(1e3, Math.round(val / nextClose));
      const trades = Math.max(25, Math.round(val / 35e6 * (0.7 + rng() * 0.6)));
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
        fetched_at: fetchedAt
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
    const snap = {
      ins_code: spec.ins_code,
      session_date: sessionDate,
      last: spec.queue === "buy" ? highLimit : spec.queue === "sell" ? lowLimit : latest.last,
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
      market_cap: latest.close * Math.round(spec.avgValBillionRial * 125e5),
      real_buy_value: realBuy,
      real_sell_value: realSell,
      legal_buy_value: Math.max(0, latest.value - realBuy),
      legal_sell_value: Math.max(0, latest.value - realSell),
      probable_buy_queue: spec.queue === "buy",
      probable_sell_queue: spec.queue === "sell",
      high_limit: highLimit,
      low_limit: lowLimit,
      is_halted: Boolean(spec.halted),
      fetched_at: fetchedAt
    };
    snapshotsByIns.set(spec.ins_code, snap);
    if (!spec.is_reference) {
      if (spec.market === "bourse") {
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
  const overviews = [
    {
      market: "bourse",
      session_date: sessionDate,
      index: 3482140,
      index_change_pct: 1.42,
      equal_weight_index: 984620,
      equal_weight_change_pct: 0.94,
      value: totalBourseVal,
      volume: totalBourseVol,
      trades: totalBourseTrades,
      market_state: "\u0628\u0633\u062A\u0647 (\u067E\u0627\u06CC\u0627\u0646 \u0645\u0639\u0627\u0645\u0644\u0627\u062A)",
      fetched_at: fetchedAt
    },
    {
      market: "fara",
      session_date: sessionDate,
      index: 31420,
      index_change_pct: 0.88,
      equal_weight_index: 189540,
      equal_weight_change_pct: 0.61,
      value: totalFaraVal,
      volume: totalFaraVol,
      trades: totalFaraTrades,
      market_state: "\u0628\u0633\u062A\u0647 (\u067E\u0627\u06CC\u0627\u0646 \u0645\u0639\u0627\u0645\u0644\u0627\u062A)",
      fetched_at: fetchedAt
    }
  ];
  const observations = [];
  const fxRng = mulberry32(777);
  let usdOpen = 196e4;
  let usdOfficial = 145e4;
  for (let i = 0; i < marketDates.length; i++) {
    const date = marketDates[i];
    const progress = i / (marketDates.length - 1);
    const targetOpen = 196e4 + progress * (2999e3 - 196e4);
    const targetOff = 145e4 + progress * (2076584 - 145e4);
    usdOpen = Math.round(targetOpen * (1 + (fxRng() - 0.5) * 0.018));
    usdOfficial = Math.round(targetOff * (1 + (fxRng() - 0.5) * 4e-3));
    if (i === marketDates.length - 1) {
      usdOpen = 2999e3;
      usdOfficial = 2076584;
    }
    observations.push({
      series_id: "usd_open",
      observed_date: date,
      published_at: date,
      fetched_at: fetchedAt,
      value: usdOpen,
      source: "fixture:alanchand-ref"
    });
    observations.push({
      series_id: "usd_official",
      observed_date: date,
      published_at: date,
      fetched_at: fetchedAt,
      value: usdOfficial,
      source: "fixture:cbi-ref"
    });
  }
  const cpiMonthly = [
    { date: "2025-11-21", pub: "2025-12-20", value: 185.4 },
    { date: "2025-12-21", pub: "2026-01-19", value: 196.1 },
    { date: "2026-01-20", pub: "2026-02-19", value: 207.8 },
    { date: "2026-02-19", pub: "2026-03-20", value: 221.3 },
    { date: "2026-03-21", pub: "2026-04-20", value: 235.6 },
    { date: "2026-04-20", pub: "2026-05-19", value: 249.4 },
    { date: "2026-05-21", pub: "2026-06-20", value: 263.8 },
    { date: "2026-06-21", pub: "2026-07-21", value: 279.1 },
    { date: "2026-07-22", pub: "2026-08-21", value: 295.7 },
    { date: "2026-08-22", pub: "2026-09-21", value: 312.9 },
    { date: "2026-09-22", pub: "2026-10-21", value: 330.2 },
    { date: "2026-10-22", pub: "2026-11-20", value: 344.8, note: "\u0646\u0633\u062E\u0647 \u0627\u0648\u0644\u06CC\u0647" },
    { date: "2026-10-22", pub: "2026-12-05", value: 346.1, note: "\u0628\u0627\u0632\u0646\u06AF\u0631\u06CC \u0645\u0631\u06A9\u0632 \u0622\u0645\u0627\u0631 (\u0646\u06AF\u0647\u062F\u0627\u0631\u06CC \u0647\u0631 \u062F\u0648 \u0646\u0633\u062E\u0647)" },
    { date: "2026-11-21", pub: "2026-12-20", value: 361.3 }
    // 361.3 / 185.4 - 1 = +94.9% YoY!
  ];
  for (const row of cpiMonthly) {
    observations.push({
      series_id: "cpi_index",
      observed_date: row.date,
      published_at: row.pub,
      fetched_at: fetchedAt,
      value: row.value,
      source: "fixture:sci-csv",
      revision_note: row.note
    });
  }
  const ayarBars = barsByIns.get("99112233445566771") || [];
  for (const b of ayarBars) {
    observations.push({
      series_id: "gold_ayar",
      observed_date: b.date,
      published_at: b.date,
      fetched_at: fetchedAt,
      value: b.close,
      source: "fixture:tsetmc-gold-ref"
    });
  }
  const seriesMeta = [
    {
      id: "usd_open",
      title_fa: "\u0646\u0631\u062E \u062F\u0644\u0627\u0631 \u0628\u0627\u0632\u0627\u0631 \u0622\u0632\u0627\u062F",
      group: "currency",
      unit: "\u0631\u06CC\u0627\u0644",
      frequency: "daily",
      source: "fixture:alanchand-ref",
      source_url: "https://alanchand.com/en/iran-official-exchange-rate",
      description_fa: "\u0644\u0646\u06AF\u0631 \u0627\u0635\u0644\u06CC \u0627\u0646\u062A\u0638\u0627\u0631\u0627\u062A \u062A\u0648\u0631\u0645\u06CC \u0648 \u0646\u0631\u062E \u062C\u0627\u06CC\u06AF\u0632\u06CC\u0646\u06CC \u062F\u0631 \u062A\u062D\u0644\u06CC\u0644 \u0628\u0627\u0632\u0627\u0631 (\u062F\u0627\u062F\u0647 \u0622\u0632\u0645\u0627\u06CC\u0634\u06CC \u0645\u0646\u0637\u0628\u0642 \u0628\u0631 \u06AF\u0632\u0627\u0631\u0634 \u06F3\u06F1 \u062F\u0633\u0627\u0645\u0628\u0631 \u06F2\u06F0\u06F2\u06F6).",
      latest_observed_date: sessionDate,
      latest_published_at: sessionDate,
      latest_value: 2999e3,
      freshness: "end_of_day",
      revision_count: 0
    },
    {
      id: "usd_official",
      title_fa: "\u0646\u0631\u062E \u062F\u0644\u0627\u0631 \u0631\u0633\u0645\u06CC (\u0628\u0627\u0646\u06A9 \u0645\u0631\u06A9\u0632\u06CC)",
      group: "currency",
      unit: "\u0631\u06CC\u0627\u0644",
      frequency: "daily",
      source: "fixture:cbi-ref",
      source_url: "https://alanchand.com/en/iran-official-exchange-rate",
      description_fa: "\u0646\u0631\u062E \u0631\u0633\u0645\u06CC \u0627\u0639\u0644\u0627\u0645\u06CC \u062C\u0647\u062A \u0645\u062D\u0627\u0633\u0628\u0647 \u0634\u06A9\u0627\u0641 \u062F\u0648\u200C\u0646\u0631\u062E\u06CC (\u0622\u0632\u0627\u062F / \u0631\u0633\u0645\u06CC \u2212 \u06F1).",
      latest_observed_date: sessionDate,
      latest_published_at: sessionDate,
      latest_value: 2076584,
      freshness: "end_of_day",
      revision_count: 0
    },
    {
      id: "cpi_index",
      title_fa: "\u0634\u0627\u062E\u0635 \u0628\u0647\u0627\u06CC \u0645\u0635\u0631\u0641\u200C\u06A9\u0646\u0646\u062F\u0647 (CPI)",
      group: "inflation",
      unit: "\u0634\u0627\u062E\u0635 (\u0645\u0627\u0647\u0627\u0646\u0647)",
      frequency: "monthly",
      source: "fixture:sci-csv",
      source_url: "https://www.iranintl.com/en/202612296287",
      description_fa: "\u0647\u0631\u06AF\u0632 \u0628\u0631\u0648\u0646\u200C\u06CC\u0627\u0628\u06CC \u0646\u0645\u06CC\u200C\u0634\u0648\u062F\u061B \u0628\u0627\u0632\u062F\u0647 \u0648\u0627\u0642\u0639\u06CC \u0641\u0642\u0637 \u062A\u0627 \u0622\u062E\u0631\u06CC\u0646 \u0645\u0627\u0647 \u0645\u0646\u062A\u0634\u0631\u0634\u062F\u0647 \u0645\u062D\u0627\u0633\u0628\u0647 \u0645\u06CC\u200C\u06AF\u0631\u062F\u062F. \u0628\u0627\u0632\u0646\u06AF\u0631\u06CC\u200C\u0647\u0627 \u062C\u062F\u0627\u06AF\u0627\u0646\u0647 \u0646\u06AF\u0647\u062F\u0627\u0631\u06CC \u0645\u06CC\u200C\u0634\u0648\u0646\u062F.",
      latest_observed_date: "2026-11-21",
      latest_published_at: "2026-12-20",
      latest_value: 361.3,
      freshness: "end_of_day",
      revision_count: 1
    },
    {
      id: "gold_ayar",
      title_fa: "\u0645\u0631\u062C\u0639 \u0637\u0644\u0627\u06CC \u062F\u0627\u062E\u0644\u06CC (\u0635\u0646\u062F\u0648\u0642 \u0639\u06CC\u0627\u0631)",
      group: "gold",
      unit: "\u0631\u06CC\u0627\u0644",
      frequency: "daily",
      source: "fixture:tsetmc-gold-ref",
      description_fa: "\u0627\u0628\u0632\u0627\u0631 \u0645\u0631\u062C\u0639 \u0631\u0642\u06CC\u0628 \u0633\u0647\u0627\u0645\u061B \u0647\u06CC\u0686\u200C\u06AF\u0627\u0647 \u062F\u0631 \u062C\u062F\u0648\u0644 \u0631\u062A\u0628\u0647\u200C\u0628\u0646\u062F\u06CC \u0633\u0647\u0627\u0645 \u0642\u0631\u0627\u0631 \u0646\u0645\u06CC\u200C\u06AF\u06CC\u0631\u062F (ECO-FR-07).",
      latest_observed_date: ayarBars[ayarBars.length - 1]?.date ?? sessionDate,
      latest_published_at: ayarBars[ayarBars.length - 1]?.date ?? sessionDate,
      latest_value: ayarBars[ayarBars.length - 1]?.close ?? 78500,
      freshness: "end_of_day",
      revision_count: 0
    },
    {
      id: "gold_18k_gram",
      title_fa: "\u0637\u0644\u0627\u06CC \u06F1\u06F8 \u0639\u06CC\u0627\u0631 (\u0647\u0631 \u06AF\u0631\u0645 \u2014 \u0628\u0627\u0632\u0627\u0631 \u0627\u06CC\u0631\u0627\u0646)",
      group: "gold",
      unit: "\u0631\u06CC\u0627\u0644",
      frequency: "daily",
      source: "csv-import-required",
      description_fa: "\u0633\u0631\u06CC \u062A\u0627\u0631\u06CC\u062E\u06CC \u0642\u06CC\u0645\u062A \u0647\u0631 \u06AF\u0631\u0645 \u0637\u0644\u0627\u06CC \u06F1\u06F8 \u0639\u06CC\u0627\u0631 \u0628\u0627\u0632\u0627\u0631 \u0627\u06CC\u0631\u0627\u0646. \u062A\u0627 \u0632\u0645\u0627\u0646 \u062F\u0631\u0648\u0646\u200C\u0631\u06CC\u0632\u06CC CSV \u0645\u0639\u062A\u0628\u0631\u060C \u062F\u0631 \u0645\u0642\u0627\u06CC\u0633\u0647 \u062C\u0627\u06CC\u06AF\u0632\u06CC\u0646 \u0628\u0647 \u0639\u0646\u0648\u0627\u0646 \xAB\u0646\u0627\u0645\u0648\u062C\u0648\u062F\xBB \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F.",
      latest_observed_date: null,
      latest_published_at: null,
      latest_value: null,
      freshness: "unavailable",
      revision_count: 0
    },
    {
      id: "gold_coin_emami",
      title_fa: "\u0633\u06A9\u0647 \u0627\u0645\u0627\u0645\u06CC (\u0628\u0627\u0632\u0627\u0631 \u0627\u06CC\u0631\u0627\u0646)",
      group: "gold",
      unit: "\u0631\u06CC\u0627\u0644",
      frequency: "daily",
      source: "csv-import-required",
      description_fa: "\u0633\u0631\u06CC \u062A\u0627\u0631\u06CC\u062E\u06CC \u0642\u06CC\u0645\u062A \u0633\u06A9\u0647 \u0627\u0645\u0627\u0645\u06CC \u0628\u0627\u0632\u0627\u0631 \u0627\u06CC\u0631\u0627\u0646. \u062A\u0627 \u0632\u0645\u0627\u0646 \u062F\u0631\u0648\u0646\u200C\u0631\u06CC\u0632\u06CC CSV \u0645\u0639\u062A\u0628\u0631\u060C \u062F\u0631 \u0645\u0642\u0627\u06CC\u0633\u0647 \u062C\u0627\u06CC\u06AF\u0632\u06CC\u0646 \u0628\u0647 \u0639\u0646\u0648\u0627\u0646 \xAB\u0646\u0627\u0645\u0648\u062C\u0648\u062F\xBB \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F.",
      latest_observed_date: null,
      latest_published_at: null,
      latest_value: null,
      freshness: "unavailable",
      revision_count: 0
    },
    {
      id: "btc_usd",
      title_fa: "\u0628\u06CC\u062A\u200C\u06A9\u0648\u06CC\u0646 (BTC/USD \u2014 \u0645\u0628\u0646\u0627\u06CC \u062A\u0628\u062F\u06CC\u0644 \u0628\u0647 \u062A\u0648\u0645\u0627\u0646)",
      group: "market",
      unit: "\u062F\u0644\u0627\u0631 \u0622\u0645\u0631\u06CC\u06A9\u0627",
      frequency: "daily",
      source: "csv-import-required",
      description_fa: "\u0633\u0631\u06CC \u062A\u0627\u0631\u06CC\u062E\u06CC \u0642\u06CC\u0645\u062A \u0628\u06CC\u062A\u200C\u06A9\u0648\u06CC\u0646 \u0628\u0647 \u062F\u0644\u0627\u0631. \u0647\u0646\u06AF\u0627\u0645 \u0645\u062D\u0627\u0633\u0628\u0647 \u062F\u0631 \u0628\u06A9\u200C\u062A\u0633\u062A\u060C \u0628\u0627 \u0646\u0631\u062E \u0631\u0648\u0632 \u062F\u0644\u0627\u0631 \u0628\u0627\u0632\u0627\u0631 \u0622\u0632\u0627\u062F (usd_open) \u0648 \u06A9\u0627\u0631\u0645\u0632\u062F \u062A\u0628\u062F\u06CC\u0644 \u0628\u0647 \u062A\u0648\u0645\u0627\u0646 \u062A\u0628\u062F\u06CC\u0644 \u0645\u06CC\u200C\u0634\u0648\u062F.",
      latest_observed_date: null,
      latest_published_at: null,
      latest_value: null,
      freshness: "unavailable",
      revision_count: 0
    }
  ];
  const events = [
    {
      id: "evt-1",
      date: "2026-05-19",
      type: "closure",
      affected_industries: [],
      summary_fa: "\u0628\u0627\u0632\u06AF\u0634\u0627\u06CC\u06CC \u0628\u0648\u0631\u0633 \u062A\u0647\u0631\u0627\u0646 \u067E\u0633 \u0627\u0632 \u062A\u0639\u0637\u06CC\u0644\u06CC \u06F8\u06F0 \u0631\u0648\u0632\u0647 \u062A\u062D\u062A \u0645\u062D\u062F\u0648\u062F\u06CC\u062A\u200C\u0647\u0627\u06CC \u0645\u0639\u0627\u0645\u0644\u0627\u062A\u06CC\u061B \u06F4\u06F2 \u0634\u0631\u06A9\u062A \u0628\u0632\u0631\u06AF \u0647\u0645\u0686\u0646\u0627\u0646 \u0645\u062A\u0648\u0642\u0641 \u06AF\u0632\u0627\u0631\u0634 \u0634\u062F\u0646\u062F.",
      source_url: "https://www.iranintl.com/en/202605198001",
      entered_by: "\u0645\u0633\u062A\u0646\u062F\u0627\u062A \u0627\u0648\u0644\u06CC\u0647",
      created_at: "2026-12-30T10:00:00+03:30"
    },
    {
      id: "evt-2",
      date: "2026-12-07",
      type: "energy",
      affected_industries: ["\u0641\u0644\u0632\u0627\u062A \u0627\u0633\u0627\u0633\u06CC", "\u067E\u062A\u0631\u0648\u0634\u06CC\u0645\u06CC \u0648 \u067E\u0627\u0644\u0627\u06CC\u0634\u06CC"],
      summary_fa: "\u06AF\u0632\u0627\u0631\u0634 \u0645\u062D\u062F\u0648\u062F\u06CC\u062A \u06AF\u0627\u0632 \u0632\u0645\u0633\u062A\u0627\u0646\u06CC \u0648 \u0631\u06CC\u0633\u06A9 \u06A9\u0627\u0647\u0634 \u062A\u0648\u0644\u06CC\u062F \u062F\u0631 \u0635\u0646\u0627\u06CC\u0639 \u0627\u0646\u0631\u0698\u06CC\u200C\u0628\u0631 (\u062A\u06CC\u062A\u0631 \u062E\u0628\u0631 \u2014 \u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u0628\u0631\u0631\u0633\u06CC \u06A9\u0627\u0645\u0644).",
      source_url: "https://www.iranintl.com/en/202612070975",
      entered_by: "\u0645\u0633\u062A\u0646\u062F\u0627\u062A \u0627\u0648\u0644\u06CC\u0647",
      created_at: "2026-12-30T10:05:00+03:30"
    },
    {
      id: "evt-3",
      date: "2026-12-28",
      type: "geopolitics",
      affected_industries: ["\u067E\u062A\u0631\u0648\u0634\u06CC\u0645\u06CC \u0648 \u067E\u0627\u0644\u0627\u06CC\u0634\u06CC", "\u0641\u0644\u0632\u0627\u062A \u0627\u0633\u0627\u0633\u06CC", "\u0628\u0627\u0646\u06A9\u200C\u0647\u0627 \u0648 \u0645\u0624\u0633\u0633\u0627\u062A"],
      summary_fa: "\u0627\u0641\u0632\u0627\u06CC\u0634 \u0631\u06CC\u0633\u06A9\u200C\u0647\u0627\u06CC \u0698\u0626\u0648\u067E\u0644\u06CC\u062A\u06CC\u06A9 \u0648 \u0628\u062D\u062B \u062A\u062D\u0631\u06CC\u0645\u200C\u0647\u0627 \u0648 \u0645\u062D\u062F\u0648\u062F\u06CC\u062A \u0635\u0627\u062F\u0631\u0627\u062A\u06CC (\u062A\u06CC\u062A\u0631 \u062E\u0628\u0631).",
      source_url: "https://www.iranintl.com/en/202612285828",
      entered_by: "\u0645\u0633\u062A\u0646\u062F\u0627\u062A \u0627\u0648\u0644\u06CC\u0647",
      created_at: "2026-12-30T10:10:00+03:30"
    },
    {
      id: "evt-4",
      date: "2026-12-29",
      type: "hours",
      affected_industries: [],
      summary_fa: "\u0627\u062D\u062A\u0645\u0627\u0644 \u062A\u063A\u06CC\u06CC\u0631 \u0633\u0627\u0639\u062A \u0645\u0639\u0627\u0645\u0644\u0627\u062A \u0628\u0648\u0631\u0633 \u0627\u0632 \u067E\u06CC\u0634\u200C\u0641\u0631\u0636 \u06F0\u06F9:\u06F0\u06F0\u2013\u06F1\u06F2:\u06F3\u06F0\u061B \u0646\u06CC\u0627\u0632\u0645\u0646\u062F \u062A\u0627\u06CC\u06CC\u062F \u0627\u0637\u0644\u0627\u0639\u06CC\u0647 \u0631\u0633\u0645\u06CC (ECO-NF-01).",
      source_url: "https://tejaratnews.com/",
      entered_by: "\u0645\u0633\u062A\u0646\u062F\u0627\u062A \u0627\u0648\u0644\u06CC\u0647",
      created_at: "2026-12-30T10:15:00+03:30"
    }
  ];
  const quarantine = [
    {
      id: "q-init-1",
      run_id: "run-fixture-init",
      ins_code: "46348559193224090",
      date: "2026-10-12",
      reason: "\u0646\u0642\u0636 \u0634\u0631\u0637 \u0642\u06CC\u0645\u062A\u06CC: low <= open, close, last <= high",
      raw_json: '{"open":4100,"high":4050,"low":4000,"close":4040,"last":4040}'
    },
    {
      id: "q-init-2",
      run_id: "run-fixture-init",
      ins_code: "65883838195699100",
      date: "2026-11-03",
      reason: "\u0631\u06A9\u0648\u0631\u062F \u062A\u06A9\u0631\u0627\u0631\u06CC \u0628\u0631\u0627\u06CC \u06CC\u06A9 \u0646\u0645\u0627\u062F \u0648 \u062A\u0627\u0631\u06CC\u062E",
      raw_json: '{"date":"2026-11-03","trades":14200}'
    }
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
    quarantine
  };
}

// server/store.ts
var BoursinoStore = class {
  constructor() {
    this.dataMode = APP_CONFIG.dataMode;
    this.scoreRuns = [];
    this.latestScores = [];
    this.scoreHistoryByIns = /* @__PURE__ */ new Map();
    this.syncRuns = [];
    this.backtests = [];
    this.overlayPath = path.resolve(process.cwd(), APP_CONFIG.dbPath);
    const base = buildFixtureDataset();
    this.sessionDate = base.sessionDate;
    this.fetchedAt = base.fetchedAt;
    this.marketDates = base.marketDates;
    this.instruments = base.instruments;
    this.barsByIns = base.barsByIns;
    this.snapshotsByIns = base.snapshotsByIns;
    this.overviews = base.overviews;
    this.seriesMeta = base.seriesMeta;
    this.observations = [...base.observations];
    this.events = [...base.events];
    this.quarantine = [...base.quarantine];
    this.loadOverlay();
    this.recomputeHistoricalAndCurrentScores();
  }
  loadOverlay() {
    try {
      const baseDir = path.resolve(process.cwd(), "data");
      if (!this.overlayPath.startsWith(baseDir + path.sep)) {
        return;
      }
      if (!fs.existsSync(this.overlayPath)) return;
      const raw = JSON.parse(fs.readFileSync(this.overlayPath, "utf-8"));
      if (Array.isArray(raw.events) && raw.events.length > 0) {
        const existingIds = new Set(this.events.map((e) => e.id));
        for (const e of raw.events) {
          if (!existingIds.has(e.id)) this.events.push(e);
        }
      }
      if (Array.isArray(raw.customObservations)) {
        for (const o of raw.customObservations) {
          this.appendObservationIfNew(o);
        }
      }
      if (Array.isArray(raw.quarantine)) {
        const existingIds = new Set(this.quarantine.map((q) => q.id));
        for (const q of raw.quarantine) {
          if (!existingIds.has(q.id)) this.quarantine.push(q);
        }
      }
      if (Array.isArray(raw.syncRuns)) {
        this.syncRuns = raw.syncRuns.slice(-20);
      }
      if (Array.isArray(raw.backtests)) {
        this.backtests = raw.backtests.slice(0, 25);
      }
    } catch {
    }
  }
  saveOverlay() {
    try {
      const baseDir = path.resolve(process.cwd(), "data");
      if (!this.overlayPath.startsWith(baseDir + path.sep)) return;
      if (!fs.existsSync(baseDir)) {
        fs.mkdirSync(baseDir, { recursive: true });
      }
      const overlay = {
        events: this.events,
        customObservations: this.observations.filter((o) => !o.source.startsWith("fixture:")).slice(-3e3),
        quarantine: this.quarantine,
        syncRuns: this.syncRuns.slice(-20),
        backtests: this.backtests.slice(0, 25)
      };
      fs.writeFileSync(this.overlayPath, JSON.stringify(overlay, null, 2), "utf-8");
    } catch {
    }
  }
  appendObservationIfNew(obs) {
    const exists = this.observations.some(
      (o) => o.series_id === obs.series_id && o.observed_date === obs.observed_date && o.published_at === obs.published_at && o.value === obs.value && o.source === obs.source
    );
    if (exists) return false;
    this.observations.push(obs);
    return true;
  }
  addImportedObservations(newObs) {
    let added = 0;
    let skippedDuplicates = 0;
    for (const o of newObs) {
      if (this.appendObservationIfNew(o)) added++;
      else skippedDuplicates++;
    }
    if (added > 0) {
      this.refreshSeriesMetaFromObservations();
      this.saveOverlay();
    }
    return { added, skippedDuplicates };
  }
  replaceSeriesObservations(seriesId, newObs, sourceLabel) {
    if (newObs.length === 0) return;
    this.observations = this.observations.filter((o) => {
      if (o.series_id !== seriesId) return true;
      const isAuto = o.source.startsWith("fixture:") || o.source.endsWith("(live)");
      return !isAuto;
    });
    this.observations.push(...newObs);
    const meta = this.seriesMeta.find((m) => m.id === seriesId);
    if (meta) {
      meta.source = sourceLabel;
      meta.freshness = "end_of_day";
    }
    this.refreshSeriesMetaFromObservations();
    this.saveOverlay();
  }
  refreshSeriesMetaFromObservations() {
    for (const meta of this.seriesMeta) {
      const rows = this.observations.filter((o) => o.series_id === meta.id).sort((a, b) => {
        if (a.observed_date !== b.observed_date) return b.observed_date.localeCompare(a.observed_date);
        return b.published_at.localeCompare(a.published_at);
      });
      if (rows.length > 0) {
        meta.latest_observed_date = rows[0].observed_date;
        meta.latest_published_at = rows[0].published_at;
        meta.latest_value = rows[0].value;
        meta.freshness = "end_of_day";
      }
      const dateCounts = /* @__PURE__ */ new Map();
      for (const r of rows) {
        dateCounts.set(r.observed_date, (dateCounts.get(r.observed_date) || 0) + 1);
      }
      let revisions = 0;
      for (const c of dateCounts.values()) {
        if (c > 1) revisions += c - 1;
      }
      meta.revision_count = revisions;
    }
  }
  addEvent(evt) {
    this.events.unshift(evt);
    this.saveOverlay();
  }
  addSyncRun(run) {
    const idx = this.syncRuns.findIndex((r) => r.id === run.id);
    if (idx >= 0) this.syncRuns[idx] = run;
    else this.syncRuns.push(run);
    this.saveOverlay();
  }
  getHistoricalDataProvider() {
    return {
      getInstruments: () => this.instruments,
      getBars: (insCode) => this.barsByIns.get(insCode) || [],
      getMarketDates: () => this.marketDates,
      getDataMode: () => this.dataMode,
      getObservations: () => this.observations,
      getSeriesMeta: () => this.seriesMeta
    };
  }
  saveBacktest(run) {
    this.backtests.unshift(run);
    if (this.backtests.length > 25) {
      this.backtests = this.backtests.slice(0, 25);
    }
    this.saveOverlay();
  }
  listBacktests() {
    return this.backtests.map((b) => ({
      id: b.id,
      created_at: b.created_at,
      initial_capital_toman: b.initial_capital_toman,
      construction_date: b.actual_construction_date,
      evaluation_date: b.actual_evaluation_date,
      total_return_pct: b.total_return_pct,
      market_benchmark_return_pct: b.market_benchmark_return_pct,
      excess_return_vs_market_pct: b.excess_return_vs_market_pct,
      max_drawdown_pct: b.max_drawdown_pct,
      position_count: b.positions.length,
      data_mode: b.data_mode
    }));
  }
  getBacktest(id) {
    return this.backtests.find((b) => b.id === id);
  }
  deleteBacktest(id) {
    const idx = this.backtests.findIndex((b) => b.id === id);
    if (idx === -1) return false;
    this.backtests.splice(idx, 1);
    this.saveOverlay();
    return true;
  }
  applyLiveInstrumentBars(insCode, acceptedBars, quarantined) {
    if (quarantined.length > 0) {
      this.quarantine.push(...quarantined);
    }
    if (acceptedBars.length === 0) return;
    this.barsByIns.set(insCode, acceptedBars);
    const latest = acceptedBars[acceptedBars.length - 1];
    const prev = acceptedBars[acceptedBars.length - 2] || latest;
    const existing = this.snapshotsByIns.get(insCode);
    if (existing) {
      this.snapshotsByIns.set(insCode, {
        ...existing,
        session_date: latest.date,
        open: latest.open,
        high: latest.high,
        low: latest.low,
        close: latest.close,
        last: latest.last,
        yesterday: prev.close,
        volume: latest.volume,
        value: latest.value,
        trades: latest.trades,
        is_halted: latest.trades === 0,
        fetched_at: (/* @__PURE__ */ new Date()).toISOString()
      });
    }
    for (const b of acceptedBars) {
      if (!this.marketDates.includes(b.date)) {
        this.marketDates.push(b.date);
      }
    }
    this.marketDates.sort();
  }
  applyLiveOverviews(overviews) {
    if (overviews.length === 0) return;
    this.overviews = overviews;
    const bourse = overviews.find((o) => o.market === "bourse") || overviews[0];
    this.sessionDate = bourse.session_date;
    this.fetchedAt = (/* @__PURE__ */ new Date()).toISOString();
    this.dataMode = "real";
    this.recomputeHistoricalAndCurrentScores();
    this.saveOverlay();
  }
  recomputeHistoricalAndCurrentScores() {
    const configHash = getConfigHash(SCORING_CONFIG);
    this.scoreRuns = [];
    this.scoreHistoryByIns.clear();
    const offsets = [100, 80, 60, 40, 20, 0];
    for (const offset of offsets) {
      const endIdx = this.marketDates.length - offset;
      if (endIdx < 130) continue;
      const runDates = this.marketDates.slice(0, endIdx);
      const runDate = runDates[runDates.length - 1];
      const subBars = /* @__PURE__ */ new Map();
      const subSnaps = /* @__PURE__ */ new Map();
      for (const ins of this.instruments) {
        const bars = (this.barsByIns.get(ins.ins_code) || []).filter((b) => b.date <= runDate);
        if (bars.length === 0) continue;
        subBars.set(ins.ins_code, bars);
        const lastBar = bars[bars.length - 1];
        const prevBar = bars[bars.length - 2] || lastBar;
        const baseSnap = this.snapshotsByIns.get(ins.ins_code);
        if (!baseSnap) continue;
        subSnaps.set(ins.ins_code, {
          ...baseSnap,
          session_date: runDate,
          close: lastBar.close,
          last: lastBar.last,
          yesterday: prevBar.close,
          open: lastBar.open,
          high: lastBar.high,
          low: lastBar.low,
          volume: lastBar.volume,
          value: lastBar.value,
          trades: lastBar.trades
        });
      }
      const scored = scoreUniverse(
        this.instruments,
        subBars,
        subSnaps,
        runDate,
        runDates,
        SCORING_CONFIG
      );
      const scoredCount = scored.filter((s) => s.score !== null).length;
      const runId = `run-${runDate}`;
      this.scoreRuns.push({
        id: runId,
        session_date: runDate,
        created_at: `${runDate}T13:10:00+03:30`,
        config_version: SCORING_CONFIG.version,
        config_hash: configHash,
        universe_size: this.instruments.filter((i) => !i.is_reference).length,
        scored_count: scoredCount
      });
      for (const s of scored) {
        if (s.score !== null && s.rank !== null && s.risk_score !== null && s.confidence_score !== null) {
          const hist = this.scoreHistoryByIns.get(s.ins_code) || [];
          hist.push({
            session_date: runDate,
            score: s.score,
            rank: s.rank,
            risk_score: s.risk_score,
            confidence_score: s.confidence_score
          });
          this.scoreHistoryByIns.set(s.ins_code, hist);
        }
      }
      if (offset === 0) {
        this.latestScores = scored;
      }
    }
    if (this.latestScores.length === 0) {
      this.latestScores = scoreUniverse(
        this.instruments,
        this.barsByIns,
        this.snapshotsByIns,
        this.sessionDate,
        this.marketDates,
        SCORING_CONFIG
      );
    }
    this.refreshSeriesMetaFromObservations();
  }
};
var store = new BoursinoStore();

// server/tsetmc.ts
var TSETMC_BASE = "https://cdn.tsetmc.com/api";
var REQUEST_TIMEOUT_MS = 1e4;
var BROWSER_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "application/json, text/plain, */*",
  "Accept-Language": "fa-IR,fa;q=0.9,en-US;q=0.8,en;q=0.7",
  Referer: "https://tsetmc.com/"
};
function dEvenToIso(dEven) {
  const s = String(dEven ?? "").trim();
  if (!/^\d{8}$/.test(s)) return null;
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
}
function isoToJalaliShort(isoDate) {
  try {
    const dt = /* @__PURE__ */ new Date(`${isoDate}T12:00:00Z`);
    const parts = new Intl.DateTimeFormat("en-US-u-ca-persian", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(dt);
    const y = parts.find((p) => p.type === "year")?.value || "";
    const m = parts.find((p) => p.type === "month")?.value || "";
    const d = parts.find((p) => p.type === "day")?.value || "";
    return y && m && d ? `${y}/${m}/${d}` : isoDate;
  } catch {
    return isoDate;
  }
}
var TsetmcFetchError = class extends Error {
  constructor(message, code = "SOURCE_UNREACHABLE", httpStatus) {
    super(message);
    this.code = code;
    this.httpStatus = httpStatus;
  }
};
async function fetchTsetmcJson(relativePath) {
  const url = `${TSETMC_BASE}${relativePath}`;
  let res;
  try {
    res = await fetch(url, {
      method: "GET",
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
  } catch (err) {
    const e = err;
    if (e.name === "TimeoutError" || e.name === "AbortError") {
      throw new TsetmcFetchError(`\u0632\u0645\u0627\u0646 \u0627\u062A\u0635\u0627\u0644 \u0628\u0647 cdn.tsetmc.com \u0628\u0647 \u067E\u0627\u06CC\u0627\u0646 \u0631\u0633\u06CC\u062F (Timeout ${REQUEST_TIMEOUT_MS / 1e3}s).`, "TIMEOUT");
    }
    const causeCode = e.cause?.code ? ` (${e.cause.code})` : "";
    throw new TsetmcFetchError(`\u062E\u0637\u0627\u06CC \u0634\u0628\u06A9\u0647 \u062F\u0631 \u0627\u062A\u0635\u0627\u0644 \u0628\u0647 cdn.tsetmc.com: ${e.message}${causeCode}`, "SOURCE_UNREACHABLE");
  }
  if (res.status === 429) {
    throw new TsetmcFetchError("\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0628\u06CC\u0634 \u0627\u0632 \u062D\u062F \u0645\u062C\u0627\u0632 (HTTP 429). \u0644\u0637\u0641\u0627\u064B \u0686\u0646\u062F \u062F\u0642\u06CC\u0642\u0647 \u0628\u0639\u062F \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646\u06CC\u062F.", "RATE_LIMITED", 429);
  }
  if (!res.ok) {
    throw new TsetmcFetchError(
      `\u0633\u0631\u0648\u0631 TSETMC \u067E\u0627\u0633\u062E \u0646\u0627\u0645\u0648\u0641\u0642 \u062F\u0627\u062F (HTTP ${res.status} ${res.statusText}).`,
      res.status === 403 ? "FORBIDDEN" : "HTTP_ERROR",
      res.status
    );
  }
  try {
    return await res.json();
  } catch {
    throw new TsetmcFetchError("\u067E\u0627\u0633\u062E \u062F\u0631\u06CC\u0627\u0641\u062A\u06CC \u0627\u0632 TSETMC \u0642\u0627\u0644\u0628 JSON \u0645\u0639\u062A\u0628\u0631 \u0646\u062F\u0627\u0634\u062A.", "BAD_PAYLOAD");
  }
}
async function fetchLiveMarketOverview(market) {
  const flow = market === "bourse" ? 1 : 2;
  const payload = await fetchTsetmcJson(`/MarketData/GetMarketOverview/${flow}`);
  const ov = payload.marketOverview;
  if (!ov || typeof ov.indexLastValue !== "number" || ov.indexLastValue <= 0) {
    throw new TsetmcFetchError("\u0633\u0627\u062E\u062A\u0627\u0631 \u067E\u0627\u0633\u062E \u0646\u0645\u0627\u06CC \u0628\u0627\u0632\u0627\u0631 TSETMC \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.", "BAD_PAYLOAD");
  }
  const prevIndex = ov.indexLastValue - (ov.indexChange ?? 0);
  const indexChangePct = prevIndex > 0 ? (ov.indexChange ?? 0) / prevIndex * 100 : 0;
  const eqVal = ov.indexEqualWeightedLastValue ?? 0;
  const prevEq = eqVal - (ov.indexEqualWeightedChange ?? 0);
  const eqChangePct = prevEq > 0 ? (ov.indexEqualWeightedChange ?? 0) / prevEq * 100 : 0;
  const sessionDate = dEvenToIso(ov.lastDataDEven) || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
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
    market_state: ov.marketStateTitle?.trim() || "\u0646\u0627\u0645\u0634\u062E\u0635",
    fetched_at: (/* @__PURE__ */ new Date()).toISOString()
  };
}
async function fetchLiveDailyHistory(insCode, limit = 400) {
  if (!/^\d{5,25}$/.test(insCode)) {
    throw new TsetmcFetchError("\u0634\u0646\u0627\u0633\u0647 ins_code \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.", "INVALID_INS_CODE");
  }
  const safeLimit = Math.min(Math.max(10, Math.floor(limit)), 500);
  const payload = await fetchTsetmcJson(
    `/ClosingPrice/GetClosingPriceDailyList/${insCode}/${safeLimit}`
  );
  const rows = payload.closingPriceDaily;
  if (!Array.isArray(rows) || rows.length === 0) {
    return [];
  }
  const fetchedAt = (/* @__PURE__ */ new Date()).toISOString();
  const bars = [];
  for (const r of rows) {
    const iso = dEvenToIso(r.dEven);
    if (!iso) continue;
    const close = Number(r.pClosing ?? 0);
    const yesterday = Number(r.priceYesterday ?? 0);
    const changePct = yesterday > 0 ? (close - yesterday) / yesterday * 100 : 0;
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
      fetched_at: fetchedAt
    });
  }
  return bars.sort((a, b) => a.date.localeCompare(b.date));
}

// server.ts
function envelope(data, overrides) {
  return {
    data,
    meta: {
      source: store.dataMode === "test" ? "fixture (tsetmc schema)" : "tsetmc (cdn.tsetmc.com)",
      session_date: store.sessionDate,
      fetched_at: store.fetchedAt,
      freshness: "end_of_day",
      data_mode: store.dataMode,
      ...overrides
    }
  };
}
function sendError(res, status, code, message_fa, details) {
  res.status(status).json({
    error: { code, message_fa, ...details ? { details } : {} }
  });
}
function requireBoursinoHeader(req, res, next) {
  if (req.header("X-Boursino") !== "1") {
    sendError(
      res,
      403,
      "MISSING_CSRF_HEADER",
      "\u0628\u0631\u0627\u06CC \u0627\u062C\u0631\u0627\u06CC \u0639\u0645\u0644\u06CC\u0627\u062A \u0646\u0648\u0634\u062A\u0646 \u06CC\u0627 \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC\u060C \u0647\u062F\u0631 \u0627\u0645\u0646\u06CC\u062A\u06CC X-Boursino: 1 \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A."
    );
    return;
  }
  next();
}
function isSafeHttpUrl(urlStr) {
  try {
    const parsed = new URL(urlStr);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}
function median3(values) {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[m - 1] + s[m]) / 2 : s[m];
}
function buildMarketContext() {
  const asOf = store.sessionDate;
  const usdOpenSeries = buildAsOfSeries(store.observations, "usd_open", asOf);
  const usdOffSeries = buildAsOfSeries(store.observations, "usd_official", asOf);
  const goldSeries = buildAsOfSeries(store.observations, "gold_ayar", asOf);
  const latestCpi = getLatestPublishedAsOf(store.observations, "cpi_index", asOf);
  const openLatest = usdOpenSeries[usdOpenSeries.length - 1] ?? null;
  const offLatest = usdOffSeries[usdOffSeries.length - 1] ?? null;
  const pctChange = (arr, lookback) => {
    if (arr.length <= lookback) return null;
    const prev = arr[arr.length - 1 - lookback].value;
    const curr = arr[arr.length - 1].value;
    return prev > 0 ? (curr / prev - 1) * 100 : null;
  };
  const volPct = (arr, lookback) => {
    if (arr.length < Math.min(20, lookback)) return null;
    const slice = arr.slice(-(lookback + 1));
    const rets = computeCleanDailyReturns(slice, SCORING_CONFIG.closure_gap_calendar_days).map((r) => r.ret);
    const sd = sampleStdDev(rets);
    return sd !== null ? sd * 100 : null;
  };
  const fxGap = openLatest && offLatest ? computeFxGap(openLatest.value, offLatest.value) : null;
  let cpiYoyVal = null;
  if (latestCpi) {
    const cpiHistory = buildAsOfSeries(store.observations, "cpi_index", asOf);
    if (cpiHistory.length >= 13) {
      const priorYear = cpiHistory[cpiHistory.length - 13];
      if (priorYear.value > 0) {
        cpiYoyVal = (latestCpi.value / priorYear.value - 1) * 100;
      }
    }
  }
  const ordinary = store.instruments.filter((i) => !i.is_reference);
  let advancers = 0;
  let decliners = 0;
  let unchanged = 0;
  let halted = 0;
  let totalValue = 0;
  let retailNetFlow = 0;
  const stockValues = [];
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
  const top10SharePct = totalValue > 0 ? top10Value / totalValue * 100 : 0;
  const bourseOv = store.overviews.find((o) => o.market === "bourse");
  const eqVsTotalDiff = bourseOv ? bourseOv.equal_weight_change_pct - bourseOv.index_change_pct : null;
  const eqIndexDates = store.marketDates;
  const computeEqBasketReturn = (lookback) => {
    if (eqIndexDates.length <= lookback) return { ret: null, startDate: null };
    const startDate = eqIndexDates[eqIndexDates.length - 1 - lookback];
    const rets = [];
    for (const ins of ordinary) {
      const adj = adjustBars(store.barsByIns.get(ins.ins_code) || []);
      const startBar = adj.find((b) => b.date >= startDate && b.trades > 0);
      const endBar = adj[adj.length - 1];
      if (startBar && endBar && startBar.adj_close > 0 && endBar.date !== startBar.date) {
        rets.push(endBar.adj_close / startBar.adj_close - 1);
      }
    }
    return { ret: rets.length > 0 ? median3(rets) : null, startDate };
  };
  const cpiSeriesAsOf = buildAsOfSeries(store.observations, "cpi_index", asOf);
  const cpiEndDate = cpiSeriesAsOf[cpiSeriesAsOf.length - 1]?.date ?? null;
  const crossMarket = ["20", "60", "250"].map((w) => {
    const lb = Number(w);
    const { ret: eqNom, startDate } = computeEqBasketReturn(lb);
    const usdChgRaw = usdOpenSeries.length > lb ? usdOpenSeries[usdOpenSeries.length - 1].value / usdOpenSeries[usdOpenSeries.length - 1 - lb].value - 1 : null;
    const goldChgRaw = goldSeries.length > lb ? goldSeries[goldSeries.length - 1].value / goldSeries[goldSeries.length - 1 - lb].value - 1 : null;
    let eqReal = null;
    let note_fa = "\u0645\u0628\u0646\u0627\u06CC \u0628\u0627\u0632\u062F\u0647: \u0627\u0633\u0645\u06CC \u0648 \u062F\u0644\u0627\u0631\u06CC \u0647\u0645\u200C\u062A\u0631\u0627\u0632 \u0628\u0627 \u062A\u0627\u0631\u06CC\u062E \u0646\u0634\u0633\u062A.";
    if (eqNom !== null && startDate && cpiEndDate && cpiSeriesAsOf.length >= 2) {
      if (startDate < cpiEndDate) {
        const cpiStart = [...cpiSeriesAsOf].reverse().find((c) => c.date <= startDate) ?? cpiSeriesAsOf[0];
        const cpiEnd = cpiSeriesAsOf[cpiSeriesAsOf.length - 1];
        if (cpiStart && cpiEnd && cpiStart.value > 0 && cpiEnd.date > cpiStart.date) {
          const inflation = cpiEnd.value / cpiStart.value - 1;
          eqReal = computeRealReturn(eqNom, inflation) * 100;
          note_fa = `\u0628\u0627\u0632\u062F\u0647 \u0648\u0627\u0642\u0639\u06CC \u0641\u0642\u0637 \u062A\u0627 \u0622\u062E\u0631\u06CC\u0646 \u0645\u0627\u0647 \u0645\u0646\u062A\u0634\u0631\u0634\u062F\u0647 \u0634\u0627\u062E\u0635 CPI (${cpiEnd.date}) \u0645\u062D\u0627\u0633\u0628\u0647 \u0634\u062F\u0647 \u0648 \u0628\u0631\u0648\u0646\u200C\u06CC\u0627\u0628\u06CC \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.`;
        }
      } else {
        note_fa = `\u0634\u0627\u062E\u0635 CPI \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u0628\u0627\u0632\u0647\u0654 \u06A9\u0648\u062A\u0627\u0647 \u067E\u0633 \u0627\u0632 ${cpiEndDate} \u0647\u0646\u0648\u0632 \u0645\u0646\u062A\u0634\u0631 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A (\u0628\u0631\u0648\u0646\u200C\u06CC\u0627\u0628\u06CC \u0645\u0645\u0646\u0648\u0639).`;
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
      note_fa
    };
  });
  const usdRetMap = new Map(
    computeCleanDailyReturns(usdOpenSeries, SCORING_CONFIG.closure_gap_calendar_days).map((r) => [r.date, r.ret])
  );
  const goldRetMap = new Map(
    computeCleanDailyReturns(goldSeries, SCORING_CONFIG.closure_gap_calendar_days).map((r) => [r.date, r.ret])
  );
  const industries = [...new Set(ordinary.map((i) => i.industry))];
  const industryStrength = industries.map((ind) => {
    const members = ordinary.filter((i) => i.industry === ind);
    const eligible = store.latestScores.filter((s) => s.industry === ind && s.eligible);
    const pes = members.map((m) => store.snapshotsByIns.get(m.ins_code)).filter((s) => Boolean(s && s.eps && s.eps > 0 && s.pe && s.pe > 0)).map((s) => s.pe);
    const rets60 = [];
    const dailyByDate = /* @__PURE__ */ new Map();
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
        SCORING_CONFIG.closure_gap_calendar_days
      );
      for (const r of clean) {
        const arr = dailyByDate.get(r.date) || [];
        arr.push(r.ret);
        dailyByDate.set(r.date, arr);
      }
    }
    const sortedDates = [...dailyByDate.keys()].sort().slice(-SCORING_CONFIG.correlation.rolling_window);
    const xsUsd = [];
    const ysUsd = [];
    const xsGold = [];
    const ysGold = [];
    for (const d of sortedDates) {
      const indRet = median3(dailyByDate.get(d));
      const u = usdRetMap.get(d);
      if (u !== void 0) {
        xsUsd.push(indRet);
        ysUsd.push(u);
      }
      const g = goldRetMap.get(d);
      if (g !== void 0) {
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
      median_return_60_pct: rets60.length > 0 ? Number(median3(rets60).toFixed(2)) : null,
      median_pe: pes.length > 0 ? Number(median3(pes).toFixed(2)) : null,
      total_value: totalIndVal,
      corr_usd_60: {
        n: corrUsd.n,
        value: corrUsd.value !== null ? Number(corrUsd.value.toFixed(3)) : null,
        status: corrUsd.status === "ok" ? "\u0639\u0644\u06CC\u062A\u06CC \u0646\u06CC\u0633\u062A" : "\u062F\u0627\u062F\u0647 \u06A9\u0627\u0641\u06CC \u0646\u06CC\u0633\u062A"
      },
      corr_gold_60: {
        n: corrGold.n,
        value: corrGold.value !== null ? Number(corrGold.value.toFixed(3)) : null,
        status: corrGold.status === "ok" ? "\u0639\u0644\u06CC\u062A\u06CC \u0646\u06CC\u0633\u062A" : "\u062F\u0627\u062F\u0647 \u06A9\u0627\u0641\u06CC \u0646\u06CC\u0633\u062A"
      }
    };
  }).sort((a, b) => (b.median_return_60_pct ?? -999) - (a.median_return_60_pct ?? -999));
  const mainClosure = SCORING_CONFIG.closures[0];
  return {
    usd_open: openLatest ? {
      value: openLatest.value,
      observed_date: openLatest.date,
      published_at: openLatest.published_at,
      source: openLatest.source,
      change_20_pct: pctChange(usdOpenSeries, 20) !== null ? Number(pctChange(usdOpenSeries, 20).toFixed(2)) : null,
      change_60_pct: pctChange(usdOpenSeries, 60) !== null ? Number(pctChange(usdOpenSeries, 60).toFixed(2)) : null,
      volatility_20_pct: volPct(usdOpenSeries, 20) !== null ? Number(volPct(usdOpenSeries, 20).toFixed(2)) : null,
      volatility_60_pct: volPct(usdOpenSeries, 60) !== null ? Number(volPct(usdOpenSeries, 60).toFixed(2)) : null,
      freshness: "end_of_day"
    } : null,
    usd_official: offLatest ? {
      value: offLatest.value,
      observed_date: offLatest.date,
      published_at: offLatest.published_at,
      source: offLatest.source,
      change_20_pct: pctChange(usdOffSeries, 20) !== null ? Number(pctChange(usdOffSeries, 20).toFixed(2)) : null,
      change_60_pct: pctChange(usdOffSeries, 60) !== null ? Number(pctChange(usdOffSeries, 60).toFixed(2)) : null,
      freshness: "end_of_day"
    } : null,
    fx_gap_pct: fxGap !== null ? Number((fxGap * 100).toFixed(2)) : null,
    fx_source_warning: null,
    cpi_yoy_pct: latestCpi && cpiYoyVal !== null ? {
      value: Number(cpiYoyVal.toFixed(1)),
      observed_date: latestCpi.observed_date,
      published_at: latestCpi.published_at,
      source: latestCpi.source,
      freshness: "end_of_day"
    } : null,
    breadth: {
      advancers,
      decliners,
      unchanged,
      halted,
      total_traded_value: totalValue,
      equal_vs_total_diff_pct: eqVsTotalDiff !== null ? Number(eqVsTotalDiff.toFixed(2)) : null,
      top10_value_share_pct: Number(top10SharePct.toFixed(1)),
      estimated_retail_net_flow: retailNetFlow
    },
    cross_market: crossMarket,
    industry_strength: industryStrength,
    active_disruptions: {
      closure_label_fa: mainClosure.label_fa,
      closure_start: mainClosure.start,
      closure_end: mainClosure.end,
      calendar_days: calendarDaysBetween(mainClosure.start, mainClosure.end),
      hours_note_fa: SCORING_CONFIG.session_hours.verification_note_fa,
      hours_verified: SCORING_CONFIG.session_hours.verified
    },
    recent_events: store.events.slice(0, 6)
  };
}
async function startServer() {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));
  app.get("/api/health", (_req, res) => {
    const lastSync = store.syncRuns[store.syncRuns.length - 1] ?? null;
    res.json(
      envelope({
        status: "ok",
        database: "ready",
        mcp_status: APP_CONFIG.iranBourseProxyConfigured ? "proxy_configured" : "unavailable_in_sandbox",
        source_status: store.dataMode === "test" ? "fixture_mode" : "configured",
        last_sync: lastSync,
        data_mode: store.dataMode
      })
    );
  });
  app.get("/api/market/overview", (_req, res) => {
    const scoreByIns = new Map(store.latestScores.map((s) => [s.ins_code, s]));
    const ordinary = store.instruments.filter((i) => !i.is_reference);
    let advancers = 0;
    let decliners = 0;
    let unchanged = 0;
    let halted = 0;
    let totalValue = 0;
    let totalVolume = 0;
    let totalTrades = 0;
    const movers = [];
    for (const ins of ordinary) {
      const snap = store.snapshotsByIns.get(ins.ins_code);
      if (!snap) continue;
      if (snap.is_halted || snap.trades === 0) {
        halted++;
        continue;
      }
      const chgPct = snap.yesterday > 0 ? (snap.close - snap.yesterday) / snap.yesterday * 100 : 0;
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
        confidence_level: sr?.confidence_level ?? null
      });
    }
    const topGainers = [...movers].sort((a, b) => b.change_pct - a.change_pct).slice(0, 5);
    const topLosers = [...movers].sort((a, b) => a.change_pct - b.change_pct).slice(0, 5);
    const mostTraded = [...movers].sort((a, b) => b.value - a.value).slice(0, 5);
    const topScored = store.latestScores.filter((s) => s.score !== null).sort((a, b) => (a.rank ?? 9999) - (b.rank ?? 9999)).slice(0, 6);
    const lastSync = store.syncRuns[store.syncRuns.length - 1] ?? null;
    const payload = {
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
        scored_count: store.latestScores.filter((s) => s.score !== null).length
      },
      top_gainers: topGainers,
      top_losers: topLosers,
      most_traded: mostTraded,
      top_scored: topScored,
      last_sync_at: lastSync?.finished_at ?? store.fetchedAt,
      sync_status: lastSync?.status ?? "idle",
      sync_error_fa: lastSync?.error_fa ?? null,
      quarantine_count: store.quarantine.length
    };
    res.json(envelope(payload));
  });
  app.get("/api/market/context", (_req, res) => {
    res.json(envelope(buildMarketContext()));
  });
  app.get("/api/instruments", (req, res) => {
    const qSchema = z.object({
      q: z.string().max(40).optional().default(""),
      limit: z.coerce.number().int().min(1).max(30).optional().default(20)
    });
    const parsed = qSchema.safeParse(req.query);
    if (!parsed.success) {
      sendError(res, 400, "INVALID_QUERY", "\u067E\u0627\u0631\u0627\u0645\u062A\u0631\u0647\u0627\u06CC \u062C\u0633\u062A\u062C\u0648 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.");
      return;
    }
    const { q, limit } = parsed.data;
    const normQ = normalizePersianText(q);
    const scoreByIns = new Map(store.latestScores.map((s) => [s.ins_code, s]));
    const matches = store.instruments.filter((ins) => {
      if (!normQ) return true;
      return ins.symbol_norm.includes(normQ) || ins.name_norm.includes(normQ) || normalizePersianText(ins.industry).includes(normQ) || ins.ins_code.includes(normQ);
    }).slice(0, limit).map((ins) => {
      const snap = store.snapshotsByIns.get(ins.ins_code);
      const sr = scoreByIns.get(ins.ins_code);
      const chg = snap && snap.yesterday > 0 ? (snap.close - snap.yesterday) / snap.yesterday * 100 : 0;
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
        rank: sr?.rank ?? null
      };
    });
    res.json(envelope(matches));
  });
  app.get("/api/instruments/:ins", (req, res) => {
    const ins = store.instruments.find((i) => i.ins_code === req.params.ins);
    if (!ins) {
      sendError(res, 404, "SYMBOL_NOT_FOUND", "\u0646\u0645\u0627\u062F \u0645\u0648\u0631\u062F \u0646\u0638\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
      return;
    }
    const snap = store.snapshotsByIns.get(ins.ins_code) ?? null;
    const relatedEvents = store.events.filter(
      (e) => e.affected_industries.length === 0 || e.affected_industries.includes(ins.industry)
    );
    res.json(
      envelope({
        instrument: ins,
        snapshot: snap,
        events: relatedEvents
      })
    );
  });
  app.get("/api/instruments/:ins/history", (req, res) => {
    const ins = store.instruments.find((i) => i.ins_code === req.params.ins);
    if (!ins) {
      sendError(res, 404, "SYMBOL_NOT_FOUND", "\u0646\u0645\u0627\u062F \u0645\u0648\u0631\u062F \u0646\u0638\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
      return;
    }
    const qSchema = z.object({
      range: z.enum(["1d", "1w", "1m", "3m", "6m", "1y", "2y", "3y", "5y", "10y", "all"]).optional().default("6m"),
      adjusted: z.enum(["true", "false"]).optional().default("true"),
      basis: z.enum(["nominal", "real", "usd"]).optional().default("nominal")
    });
    const parsed = qSchema.safeParse(req.query);
    if (!parsed.success) {
      sendError(res, 400, "INVALID_QUERY", "\u067E\u0627\u0631\u0627\u0645\u062A\u0631\u0647\u0627\u06CC \u0628\u0627\u0632\u0647 \u06CC\u0627 \u062A\u0639\u062F\u06CC\u0644 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.");
      return;
    }
    const { range, adjusted, basis } = parsed.data;
    const raw = store.barsByIns.get(ins.ins_code) || [];
    const allAdjusted = adjustBars(raw, SCORING_CONFIG.adjustment_gap_threshold);
    const sliceMap = {
      "1d": 1,
      "1w": 5,
      "1m": 22,
      "3m": 65,
      "6m": 130,
      "1y": 260,
      "2y": 520,
      "3y": 780,
      "5y": 1250,
      "10y": 2500,
      all: allAdjusted.length
    };
    const rangeLabelsFa = {
      "1d": "\u06F1 \u0631\u0648\u0632",
      "1w": "\u06F1 \u0647\u0641\u062A\u0647",
      "1m": "\u06F1 \u0645\u0627\u0647",
      "3m": "\u06F3 \u0645\u0627\u0647",
      "6m": "\u06F6 \u0645\u0627\u0647",
      "1y": "\u06F1 \u0633\u0627\u0644",
      "2y": "\u06F2 \u0633\u0627\u0644",
      "3y": "\u06F3 \u0633\u0627\u0644",
      "5y": "\u06F5 \u0633\u0627\u0644",
      "10y": "\u06F1\u06F0 \u0633\u0627\u0644",
      all: "\u06A9\u0644 \u0633\u0627\u0628\u0642\u0647"
    };
    const earliestDate = allAdjusted[0]?.date ?? null;
    const latestDate = allAdjusted[allAdjusted.length - 1]?.date ?? null;
    const availableSessions = allAdjusted.length;
    const availableRanges = ["1d", "1w", "1m", "3m", "6m", "1y", "2y", "3y", "5y", "10y", "all"].map((r) => ({
      range: r,
      required_sessions: r === "all" ? 1 : sliceMap[r],
      available: r === "all" ? availableSessions > 0 : availableSessions >= sliceMap[r]
    }));
    const requestedSessions = sliceMap[range];
    let barsSlice = range === "all" ? allAdjusted.map((b) => ({ ...b })) : allAdjusted.slice(-requestedSessions).map((b) => ({ ...b }));
    const rawBarCount = barsSlice.length;
    let aggregated = false;
    let aggregationInterval = "daily";
    if (barsSlice.length > 1200) {
      const buckets = /* @__PURE__ */ new Map();
      for (const b of barsSlice) {
        const dt = /* @__PURE__ */ new Date(`${b.date}T12:00:00Z`);
        const day = dt.getUTCDay() || 7;
        dt.setUTCDate(dt.getUTCDate() - day + 1);
        const key = dt.toISOString().slice(0, 10);
        const arr = buckets.get(key) || [];
        arr.push(b);
        buckets.set(key, arr);
      }
      const weekly = [];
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
          has_gap_event: group.some((g) => g.has_gap_event)
        });
      }
      barsSlice = weekly;
      aggregated = true;
      aggregationInterval = "weekly";
    }
    let missingHistoryNoteFa = null;
    if (availableSessions === 0) {
      missingHistoryNoteFa = "\u0647\u06CC\u0686 \u0633\u0627\u0628\u0642\u0647 \u0645\u0639\u0627\u0645\u0644\u0627\u062A\u06CC \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u0646\u0645\u0627\u062F \u062F\u0631 \u067E\u0627\u06CC\u06AF\u0627\u0647 \u062F\u0627\u062F\u0647 \u0645\u0648\u062C\u0648\u062F \u0646\u06CC\u0633\u062A.";
    } else if (range === "1d") {
      missingHistoryNoteFa = "\u062F\u0627\u062F\u0647 \u0630\u062E\u06CC\u0631\u0647\u200C\u0634\u062F\u0647 \u0627\u0632 \u0646\u0648\u0639 \u067E\u0627\u06CC\u0627\u0646 \u0631\u0648\u0632 (\u0631\u0648\u0632\u0627\u0646\u0647) \u0627\u0633\u062A \u0648 \u06A9\u0646\u062F\u0644\u200C\u0647\u0627\u06CC \u062F\u0631\u0648\u0646\u200C\u0631\u0648\u0632\u06CC \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A\u061B \u0622\u062E\u0631\u06CC\u0646 \u0646\u0634\u0633\u062A \u0645\u0639\u0627\u0645\u0644\u0627\u062A\u06CC \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F.";
    } else if (range !== "all" && availableSessions < requestedSessions) {
      missingHistoryNoteFa = `\u0628\u0631\u0627\u06CC \u0628\u0627\u0632\u0647 \u0627\u0646\u062A\u062E\u0627\u0628\u06CC (${rangeLabelsFa[range]})\u060C \u0641\u0642\u0637 ${availableSessions} \u0646\u0634\u0633\u062A \u0645\u0639\u0627\u0645\u0644\u0627\u062A\u06CC \u0630\u062E\u06CC\u0631\u0647\u200C\u0634\u062F\u0647 \u0627\u0632 ${earliestDate} \u062A\u0627 ${latestDate} \u0645\u0648\u062C\u0648\u062F \u0627\u0633\u062A\u061B \u062F\u0627\u062F\u0647\u200C\u0627\u06CC \u062A\u0648\u0644\u06CC\u062F \u06CC\u0627 \u0634\u0628\u06CC\u0647\u200C\u0633\u0627\u0632\u06CC \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.`;
    } else if (aggregated) {
      missingHistoryNoteFa = `\u0628\u0631\u0627\u06CC \u0646\u0645\u0627\u06CC\u0634 \u0631\u0648\u0627\u0646 \u0628\u0627\u0632\u0647 \u0637\u0648\u0644\u0627\u0646\u06CC\u060C ${rawBarCount} \u06A9\u0646\u062F\u0644 \u0631\u0648\u0632\u0627\u0646\u0647 \u0628\u0647 ${barsSlice.length} \u06A9\u0646\u062F\u0644 \u0647\u0641\u062A\u06AF\u06CC \u062A\u062C\u0645\u06CC\u0639 \u0634\u062F\u0647\u200C\u0627\u0646\u062F.`;
    }
    let periodReturnPct = null;
    let maxPrice = null;
    let minPrice = null;
    let avgVolume = null;
    let totalVolume = 0;
    if (barsSlice.length > 0) {
      const firstP = adjusted === "true" ? barsSlice[0].adj_close : barsSlice[0].close;
      const lastP = adjusted === "true" ? barsSlice[barsSlice.length - 1].adj_close : barsSlice[barsSlice.length - 1].close;
      if (firstP > 0) {
        periodReturnPct = Number(((lastP - firstP) / firstP * 100).toFixed(2));
      }
      maxPrice = Math.max(...barsSlice.map((b) => adjusted === "true" ? b.adj_high : b.high));
      minPrice = Math.min(...barsSlice.map((b) => adjusted === "true" ? b.adj_low : b.low));
      totalVolume = barsSlice.reduce((a, b) => a + b.volume, 0);
      avgVolume = Math.round(totalVolume / barsSlice.length);
    }
    let basisNoteFa = null;
    let cpiCutoffDate = null;
    let truncatedForCpi = false;
    if (basis === "usd" && barsSlice.length > 0) {
      const usdMap = new Map(
        buildAsOfSeries(store.observations, "usd_open", store.sessionDate).map((o) => [o.date, o.value])
      );
      const baseDate = barsSlice[0].date;
      const baseFx = usdMap.get(baseDate) ?? [...usdMap.values()][0];
      const basePrice = adjusted === "true" ? barsSlice[0].adj_close : barsSlice[0].close;
      for (const b of barsSlice) {
        const fx = usdMap.get(b.date);
        const p = adjusted === "true" ? b.adj_close : b.close;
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
      basisNoteFa = "\u0646\u0645\u0648\u062F\u0627\u0631 \u0634\u0627\u062E\u0635 \u062F\u0644\u0627\u0631\u06CC (\u067E\u0627\u06CC\u0647 \u06F1\u06F0\u06F0 \u062F\u0631 \u0627\u0628\u062A\u062F\u0627\u06CC \u0628\u0627\u0632\u0647) \u0628\u0631 \u0627\u0633\u0627\u0633 \u0646\u0631\u062E \u062F\u0644\u0627\u0631 \u0628\u0627\u0632\u0627\u0631 \u0622\u0632\u0627\u062F \u0645\u062D\u0627\u0633\u0628\u0647 \u0634\u062F\u0647 \u0627\u0633\u062A.";
    } else if (basis === "real" && barsSlice.length > 0) {
      const cpiSeries = buildAsOfSeries(store.observations, "cpi_index", store.sessionDate);
      const lastCpi = cpiSeries[cpiSeries.length - 1];
      cpiCutoffDate = lastCpi?.date ?? null;
      const startPrice = adjusted === "true" ? barsSlice[0].adj_close : barsSlice[0].close;
      const baseCpi = [...cpiSeries].reverse().find((c) => c.date <= barsSlice[0].date) ?? cpiSeries[0];
      for (const b of barsSlice) {
        if (!lastCpi || b.date > lastCpi.date) {
          b.basis_return_pct = null;
          b.basis_close = null;
          truncatedForCpi = true;
          continue;
        }
        const currCpi = [...cpiSeries].reverse().find((c) => c.date <= b.date);
        const p = adjusted === "true" ? b.adj_close : b.close;
        if (currCpi && baseCpi && baseCpi.value > 0 && startPrice > 0) {
          const nomRet = p / startPrice - 1;
          const inf = currCpi.value / baseCpi.value - 1;
          const realRet = computeRealReturn(nomRet, inf);
          b.basis_return_pct = Number((realRet * 100).toFixed(2));
          b.basis_close = Number((100 * (1 + realRet)).toFixed(2));
        }
      }
      basisNoteFa = cpiCutoffDate ? `\u0634\u0627\u062E\u0635 \u0628\u0627\u0632\u062F\u0647 \u0648\u0627\u0642\u0639\u06CC (\u067E\u0627\u06CC\u0647 \u06F1\u06F0\u06F0) \u0641\u0642\u0637 \u062A\u0627 \u0622\u062E\u0631\u06CC\u0646 \u0645\u0627\u0647 \u0645\u0646\u062A\u0634\u0631\u0634\u062F\u0647 \u0634\u0627\u062E\u0635 CPI (${cpiCutoffDate}) \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0634\u062F\u0647 \u0648 \u0628\u0631\u0648\u0646\u200C\u06CC\u0627\u0628\u06CC \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.` : "\u062F\u0627\u062F\u0647 CPI \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.";
    }
    res.json(
      envelope({
        ins_code: ins.ins_code,
        symbol: ins.symbol,
        range,
        adjusted: adjusted === "true",
        basis,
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
        bars: barsSlice
      })
    );
  });
  app.get("/api/instruments/:ins/analysis", (req, res) => {
    const ins = store.instruments.find((i) => i.ins_code === req.params.ins);
    if (!ins) {
      sendError(res, 404, "SYMBOL_NOT_FOUND", "\u0646\u0645\u0627\u062F \u0645\u0648\u0631\u062F \u0646\u0638\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
      return;
    }
    if (ins.is_reference) {
      res.json(
        envelope({
          is_reference: true,
          message_fa: "\u0627\u06CC\u0646 \u0627\u0628\u0632\u0627\u0631 \u0645\u0631\u062C\u0639 (\u0635\u0646\u062F\u0648\u0642 \u0637\u0644\u0627) \u0628\u0631\u0627\u06CC \u0645\u0642\u0627\u06CC\u0633\u0647 \u0628\u06CC\u0646\u200C\u0628\u0627\u0632\u0627\u0631\u06CC \u0646\u06AF\u0647\u062F\u0627\u0631\u06CC \u0645\u06CC\u200C\u0634\u0648\u062F \u0648 \u0648\u0627\u0631\u062F \u0631\u062A\u0628\u0647\u200C\u0628\u0646\u062F\u06CC \u0633\u0647\u0627\u0645 \u0646\u0645\u06CC\u200C\u0634\u0648\u062F (ECO-FR-07).",
          analysis: null,
          score_history: []
        })
      );
      return;
    }
    const analysis = store.latestScores.find((s) => s.ins_code === ins.ins_code) ?? null;
    if (!analysis) {
      sendError(res, 404, "ANALYSIS_NOT_FOUND", "\u062A\u062D\u0644\u06CC\u0644 \u0627\u06CC\u0646 \u0646\u0645\u0627\u062F \u062F\u0631 \u0622\u062E\u0631\u06CC\u0646 \u0627\u062C\u0631\u0627\u06CC \u0627\u0645\u062A\u06CC\u0627\u0632\u062F\u0647\u06CC \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
      return;
    }
    const scoreHistory = store.scoreHistoryByIns.get(ins.ins_code) || [];
    res.json(
      envelope({
        is_reference: false,
        analysis,
        score_history: scoreHistory
      })
    );
  });
  app.post("/api/instruments/:ins/refresh", requireBoursinoHeader, async (req, res) => {
    const ins = store.instruments.find((i) => i.ins_code === req.params.ins);
    if (!ins) {
      sendError(res, 404, "SYMBOL_NOT_FOUND", "\u0646\u0645\u0627\u062F \u0645\u0648\u0631\u062F \u0646\u0638\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
      return;
    }
    const todayIso = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    try {
      const rawBars = await fetchLiveDailyHistory(ins.ins_code, 400);
      if (rawBars.length === 0) {
        throw new TsetmcFetchError("\u0633\u0627\u0628\u0642\u0647 \u0642\u06CC\u0645\u062A\u06CC \u062C\u062F\u06CC\u062F\u06CC \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u0646\u0645\u0627\u062F \u0628\u0631\u06AF\u0631\u062F\u0627\u0646\u062F\u0647 \u0646\u0634\u062F.", "EMPTY_HISTORY");
      }
      const { accepted, quarantined } = filterAndQuarantineBars(rawBars, `refresh-${ins.ins_code}`, todayIso);
      store.applyLiveInstrumentBars(ins.ins_code, accepted, quarantined);
      store.recomputeHistoricalAndCurrentScores();
      const analysis = store.latestScores.find((s) => s.ins_code === ins.ins_code) ?? null;
      res.json(
        envelope({
          refreshed: true,
          warning_fa: `\u062F\u0627\u062F\u0647\u200C\u0647\u0627\u06CC ${ins.symbol} (${accepted.length} \u0646\u0634\u0633\u062A) \u0645\u0633\u062A\u0642\u06CC\u0645\u0627\u064B \u0627\u0632 cdn.tsetmc.com \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0634\u062F.`,
          analysis,
          score_history: store.scoreHistoryByIns.get(ins.ins_code) || []
        })
      );
    } catch (err) {
      const detail = err instanceof Error ? err.message : "\u062E\u0637\u0627\u06CC \u0646\u0627\u0645\u0634\u062E\u0635 \u0634\u0628\u06A9\u0647";
      const analysis = store.latestScores.find((s) => s.ins_code === ins.ins_code) ?? null;
      res.json(
        envelope(
          {
            refreshed: false,
            warning_fa: `\u062F\u0631\u06CC\u0627\u0641\u062A \u0632\u0646\u062F\u0647 \u0627\u0632 TSETMC \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F (${detail}). \u0646\u06A9\u062A\u0647: \u0627\u06AF\u0631 \u062F\u0631 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0627\u0628\u0631\u06CC \u0647\u0633\u062A\u06CC\u062F\u060C \u0633\u0631\u0648\u0631 \u062F\u0631 \u062E\u0627\u0631\u062C \u0627\u0632 \u0627\u06CC\u0631\u0627\u0646 \u0627\u062C\u0631\u0627 \u0645\u06CC\u200C\u0634\u0648\u062F \u0648 \u062A\u063A\u06CC\u06CC\u0631 \u0627\u06CC\u0646\u062A\u0631\u0646\u062A \u0634\u0645\u0627 IP \u0633\u0631\u0648\u0631 \u0631\u0627 \u0639\u0648\u0636 \u0646\u0645\u06CC\u200C\u06A9\u0646\u062F. \u0628\u0631\u0627\u06CC \u062F\u0631\u06CC\u0627\u0641\u062A \u0645\u0633\u062A\u0642\u06CC\u0645 \u0628\u0627 \u0627\u06CC\u0646\u062A\u0631\u0646\u062A \u0627\u06CC\u0631\u0627\u0646\u060C \u0627\u067E\u0644\u06CC\u06A9\u06CC\u0634\u0646 \u0631\u0627 \u0631\u0648\u06CC \u0633\u06CC\u0633\u062A\u0645 \u062E\u0648\u062F\u062A\u0627\u0646 \u0628\u0627 npm run dev \u0627\u062C\u0631\u0627 \u06A9\u0646\u06CC\u062F.`,
            analysis,
            score_history: store.scoreHistoryByIns.get(ins.ins_code) || []
          },
          { freshness: "stale" }
        )
      );
    }
  });
  app.get("/api/rankings", (req, res) => {
    const qSchema = z.object({
      industry: z.string().max(80).optional().default(""),
      risk: z.enum(["", "low", "medium", "high"]).optional().default(""),
      min_confidence: z.coerce.number().min(0).max(100).optional().default(0),
      min_value: z.coerce.number().min(0).optional().default(0),
      // in billion toman
      search: z.string().max(40).optional().default(""),
      include_unscored: z.enum(["true", "false"]).optional().default("true"),
      sort: z.enum(["score_desc", "score_asc", "change_desc", "value_desc", "risk_asc", "confidence_desc"]).optional().default("score_desc"),
      page: z.coerce.number().int().min(1).optional().default(1),
      size: z.coerce.number().int().min(1).max(100).optional().default(50)
    });
    const parsed = qSchema.safeParse(req.query);
    if (!parsed.success) {
      sendError(res, 400, "INVALID_QUERY", "\u0641\u06CC\u0644\u062A\u0631\u0647\u0627\u06CC \u062C\u062F\u0648\u0644 \u0631\u062A\u0628\u0647\u200C\u0628\u0646\u062F\u06CC \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.");
      return;
    }
    const { industry, risk, min_confidence, min_value, search, include_unscored, sort, page, size } = parsed.data;
    const normSearch = normalizePersianText(search);
    const minValRial = min_value * 1e10;
    let rows = [...store.latestScores];
    if (include_unscored === "false") {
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
        (r) => normalizePersianText(r.symbol).includes(normSearch) || normalizePersianText(r.name).includes(normSearch) || normalizePersianText(r.industry).includes(normSearch)
      );
    }
    rows.sort((a, b) => {
      if (sort === "score_desc") {
        if (a.score === null && b.score === null) return b.median_value_20 - a.median_value_20;
        if (a.score === null) return 1;
        if (b.score === null) return -1;
        return b.score - a.score || b.median_value_20 - a.median_value_20;
      }
      if (sort === "score_asc") {
        if (a.score === null) return 1;
        if (b.score === null) return -1;
        return a.score - b.score;
      }
      if (sort === "change_desc") return b.change_pct - a.change_pct;
      if (sort === "value_desc") return b.value - a.value;
      if (sort === "risk_asc") return (a.risk_score ?? 999) - (b.risk_score ?? 999);
      if (sort === "confidence_desc") return (b.confidence_score ?? -1) - (a.confidence_score ?? -1);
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
        items
      })
    );
  });
  app.get("/api/compare", (req, res) => {
    const raw = String(req.query.symbols || "");
    const codes = raw.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 4);
    const items = codes.map((code) => store.latestScores.find((s) => s.ins_code === code)).filter((s) => Boolean(s));
    res.json(envelope({ items }));
  });
  app.get("/api/economy/series", (_req, res) => {
    res.json(envelope(store.seriesMeta));
  });
  app.get("/api/economy/series/:id", (req, res) => {
    const meta = store.seriesMeta.find((s) => s.id === req.params.id);
    if (!meta) {
      sendError(res, 404, "SERIES_NOT_FOUND", "\u0633\u0631\u06CC \u0627\u0642\u062A\u0635\u0627\u062F\u06CC \u0645\u0648\u0631\u062F \u0646\u0638\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
      return;
    }
    const fromDate = typeof req.query.from === "string" ? req.query.from : "";
    const toDate = typeof req.query.to === "string" ? req.query.to : "";
    const rows = store.observations.filter((o) => o.series_id === meta.id).filter((o) => (!fromDate || o.observed_date >= fromDate) && (!toDate || o.observed_date <= toDate)).sort((a, b) => {
      if (a.observed_date !== b.observed_date) return a.observed_date.localeCompare(b.observed_date);
      return a.published_at.localeCompare(b.published_at);
    });
    res.json(envelope({ meta, observations: rows }));
  });
  app.get("/api/economy/asset-charts", (req, res) => {
    const qSchema = z.object({
      range: z.enum(["1w", "1m", "3m", "6m", "1y", "all"]).optional().default("6m")
    });
    const parsed = qSchema.safeParse(req.query);
    if (!parsed.success) {
      sendError(res, 400, "INVALID_QUERY", "\u0628\u0627\u0632\u0647 \u0632\u0645\u0627\u0646\u06CC \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.");
      return;
    }
    const daysMap = { "1w": 7, "1m": 30, "3m": 90, "6m": 180, "1y": 365, all: 9999 };
    const limitDays = daysMap[parsed.data.range];
    const latestBySeries = (seriesId) => {
      const m = /* @__PURE__ */ new Map();
      const rows = store.observations.filter((o) => o.series_id === seriesId && Number.isFinite(o.value) && o.value > 0).sort((a, b) => {
        if (a.observed_date !== b.observed_date) return a.observed_date.localeCompare(b.observed_date);
        return a.published_at.localeCompare(b.published_at);
      });
      for (const r of rows) m.set(r.observed_date, r.value);
      return [...m.entries()].map(([date, value]) => ({ date, value }));
    };
    const cutoffFor = (pts) => {
      if (parsed.data.range === "all" || pts.length === 0) return pts;
      const lastDate = /* @__PURE__ */ new Date(`${pts[pts.length - 1].date}T12:00:00Z`);
      lastDate.setUTCDate(lastDate.getUTCDate() - limitDays);
      const cut = lastDate.toISOString().slice(0, 10);
      return pts.filter((p) => p.date >= cut);
    };
    const buildCard = (id, titleFa, unitFa, rawPts, divideBy10) => {
      const meta = store.seriesMeta.find((s) => s.id === id);
      const converted = rawPts.map((p) => ({
        date: p.date,
        value: divideBy10 ? Number((p.value / 10).toFixed(1)) : Number(p.value.toFixed(2))
      }));
      const sliced = cutoffFor(converted);
      const first = sliced[0];
      const last = sliced[sliced.length - 1];
      const changePct = first && last && first.value > 0 ? Number(((last.value - first.value) / first.value * 100).toFixed(2)) : null;
      return {
        id,
        title_fa: titleFa,
        unit_fa: unitFa,
        source: meta?.source ?? "\u2014",
        is_live: Boolean(meta?.source?.includes("(live)")),
        latest_date: last?.date ?? null,
        latest_value: last?.value ?? null,
        change_pct: changePct,
        points: sliced
      };
    };
    const usdPts = latestBySeries("usd_open");
    const g18Pts = latestBySeries("gold_18k_gram");
    const coinPts = latestBySeries("gold_coin_emami");
    const ayarPts = latestBySeries("gold_ayar");
    const btcUsdPts = latestBySeries("btc_usd");
    const btcTomanPts = [];
    for (const bp of btcUsdPts) {
      let fx = null;
      for (const up of usdPts) {
        if (up.date <= bp.date) fx = up.value;
        else break;
      }
      if (fx !== null) {
        btcTomanPts.push({ date: bp.date, value: Math.round(bp.value * fx / 10) });
      }
    }
    const btcMeta = store.seriesMeta.find((s) => s.id === "btc_usd");
    const usdMeta = store.seriesMeta.find((s) => s.id === "usd_open");
    const btcTomanSliced = cutoffFor(btcTomanPts);
    const btcFirst = btcTomanSliced[0];
    const btcLast = btcTomanSliced[btcTomanSliced.length - 1];
    const btcUsdSliced = cutoffFor(btcUsdPts);
    const btcUsdLast = btcUsdSliced[btcUsdSliced.length - 1];
    res.json(
      envelope({
        range: parsed.data.range,
        assets: [
          buildCard("usd_open", "\u062F\u0644\u0627\u0631 \u0622\u0632\u0627\u062F \u0622\u0645\u0631\u06CC\u06A9\u0627", "\u062A\u0648\u0645\u0627\u0646", usdPts, true),
          buildCard("gold_18k_gram", "\u0637\u0644\u0627\u06CC \u06F1\u06F8 \u0639\u06CC\u0627\u0631 (\u0647\u0631 \u06AF\u0631\u0645)", "\u062A\u0648\u0645\u0627\u0646", g18Pts, true),
          buildCard("gold_coin_emami", "\u0633\u06A9\u0647 \u0627\u0645\u0627\u0645\u06CC", "\u062A\u0648\u0645\u0627\u0646", coinPts, true),
          buildCard("gold_ayar", "\u0635\u0646\u062F\u0648\u0642 \u0637\u0644\u0627\u06CC \u0639\u06CC\u0627\u0631", "\u062A\u0648\u0645\u0627\u0646", ayarPts, true),
          {
            id: "btc_toman",
            title_fa: "\u0628\u06CC\u062A\u200C\u06A9\u0648\u06CC\u0646 (BTC)",
            unit_fa: "\u062A\u0648\u0645\u0627\u0646",
            source: `${btcMeta?.source ?? "\u2014"} \xD7 ${usdMeta?.source ?? "usd_open"}`,
            is_live: Boolean(btcMeta?.source?.includes("(live)")),
            latest_date: btcLast?.date ?? null,
            latest_value: btcLast?.value ?? null,
            latest_usd_value: btcUsdLast?.value ?? null,
            change_pct: btcFirst && btcLast && btcFirst.value > 0 ? Number(((btcLast.value - btcFirst.value) / btcFirst.value * 100).toFixed(2)) : null,
            points: btcTomanSliced,
            usd_points: btcUsdSliced
          }
        ]
      })
    );
  });
  app.post("/api/economy/sync", requireBoursinoHeader, async (_req, res) => {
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
        message_fa: batch.ok_count > 0 ? `${batch.ok_count} \u0633\u0631\u06CC \u0632\u0646\u062F\u0647 (\u062F\u0644\u0627\u0631\u060C \u0637\u0644\u0627\u060C \u0633\u06A9\u0647 \u0648 \u0628\u06CC\u062A\u200C\u06A9\u0648\u06CC\u0646) \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0634\u062F\u0646\u062F.` : "\u062F\u0631\u06CC\u0627\u0641\u062A \u062F\u0627\u062F\u0647 \u0632\u0646\u062F\u0647 \u0627\u0632 \u0645\u0646\u0627\u0628\u0639 \u062E\u0627\u0631\u062C\u06CC \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F\u061B \u062F\u0627\u062F\u0647\u200C\u0647\u0627\u06CC \u0642\u0628\u0644\u06CC \u062D\u0641\u0638 \u0634\u062F\u0646\u062F."
      })
    );
  });
  app.post("/api/economy/import", requireBoursinoHeader, (req, res) => {
    const bodySchema = z.object({
      series_id: z.string().min(2).max(40),
      csv: z.string().min(10).max(2e5)
    });
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 400, "INVALID_BODY", "\u0633\u0627\u062E\u062A\u0627\u0631 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062F\u0631\u0648\u0646\u200C\u0631\u06CC\u0632\u06CC CSV \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.");
      return;
    }
    const { series_id, csv } = parsed.data;
    const meta = store.seriesMeta.find((s) => s.id === series_id);
    if (!meta) {
      sendError(res, 404, "SERIES_NOT_FOUND", `\u0633\u0631\u06CC \xAB${series_id}\xBB \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.`);
      return;
    }
    const result = parseEconomicCsv(series_id, csv, (/* @__PURE__ */ new Date()).toISOString());
    if (!result.ok) {
      sendError(res, 422, "CSV_VALIDATION_ERROR", result.message_fa, [`line:${result.line}`]);
      return;
    }
    const stats = store.addImportedObservations(result.observations);
    res.json(
      envelope({
        series_id,
        parsed_rows: result.observations.length,
        added: stats.added,
        skipped_duplicates: stats.skippedDuplicates,
        message_fa: stats.added > 0 ? `${stats.added} \u0645\u0634\u0627\u0647\u062F\u0647 \u062C\u062F\u06CC\u062F \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F (${stats.skippedDuplicates} \u0631\u06A9\u0648\u0631\u062F \u062A\u06A9\u0631\u0627\u0631\u06CC \u0646\u0627\u062F\u06CC\u062F\u0647 \u06AF\u0631\u0641\u062A\u0647 \u0634\u062F).` : `\u0647\u0645\u0647\u0654 ${stats.skippedDuplicates} \u0631\u06A9\u0648\u0631\u062F \u0627\u0632 \u0642\u0628\u0644 \u0645\u0648\u062C\u0648\u062F \u0628\u0648\u062F\u0646\u062F\u061B \u0631\u06A9\u0648\u0631\u062F \u062A\u06A9\u0631\u0627\u0631\u06CC \u0627\u0636\u0627\u0641\u0647 \u0646\u0634\u062F.`
      })
    );
  });
  app.get("/api/events", (_req, res) => {
    res.json(envelope(store.events));
  });
  app.post("/api/events", requireBoursinoHeader, (req, res) => {
    const bodySchema = z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "\u062A\u0627\u0631\u06CC\u062E \u0628\u0627\u06CC\u062F \u0628\u0627 \u0641\u0631\u0645\u062A YYYY-MM-DD \u0628\u0627\u0634\u062F"),
      type: z.enum(["closure", "policy", "geopolitics", "energy", "hours", "limits"]),
      affected_industries: z.array(z.string().max(60)).optional().default([]),
      summary_fa: z.string().trim().min(5, "\u062E\u0644\u0627\u0635\u0647 \u0641\u0627\u0631\u0633\u06CC \u0628\u0627\u06CC\u062F \u062D\u062F\u0627\u0642\u0644 \u06F5 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631 \u0628\u0627\u0634\u062F").max(280),
      source_url: z.string().trim().min(8, "\u0644\u06CC\u0646\u06A9 \u0645\u0646\u0628\u0639 \u0645\u0639\u062A\u0628\u0631 \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A").max(500),
      entered_by: z.string().trim().min(2).max(60).optional().default("\u06A9\u0627\u0631\u0628\u0631 \u0645\u062D\u0644\u06CC")
    });
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(
        res,
        422,
        "INVALID_EVENT",
        parsed.error.issues[0]?.message || "\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0631\u0648\u06CC\u062F\u0627\u062F \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A."
      );
      return;
    }
    if (!isSafeHttpUrl(parsed.data.source_url)) {
      sendError(res, 422, "INVALID_SOURCE_URL", "\u0644\u06CC\u0646\u06A9 \u0645\u0646\u0628\u0639 \u0628\u0627\u06CC\u062F \u0628\u0627 http:// \u06CC\u0627 https:// \u0634\u0631\u0648\u0639 \u0634\u0648\u062F.");
      return;
    }
    const evt = {
      id: `evt-${crypto3.randomUUID().slice(0, 8)}`,
      ...parsed.data,
      created_at: (/* @__PURE__ */ new Date()).toISOString()
    };
    store.addEvent(evt);
    res.status(201).json(envelope(evt));
  });
  app.post("/api/sync", requireBoursinoHeader, async (_req, res) => {
    const runId = `sync-${crypto3.randomUUID().slice(0, 8)}`;
    const startedAt = (/* @__PURE__ */ new Date()).toISOString();
    const todayIso = startedAt.slice(0, 10);
    try {
      const [bourseOv, faraOv] = await Promise.all([
        fetchLiveMarketOverview("bourse"),
        fetchLiveMarketOverview("fara")
      ]);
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
          })
        );
      }
      if (okCount === 0) {
        throw new TsetmcFetchError(
          "\u0646\u0645\u0627\u06CC \u0628\u0627\u0632\u0627\u0631 \u062F\u0631\u06CC\u0627\u0641\u062A \u0634\u062F \u0627\u0645\u0627 \u0633\u0627\u0628\u0642\u0647 \u0642\u06CC\u0645\u062A\u06CC \u0646\u0645\u0627\u062F\u0647\u0627 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u0628\u0648\u062F.",
          "PARTIAL_FAILURE"
        );
      }
      store.applyLiveOverviews([bourseOv, faraOv]);
      const run = {
        id: runId,
        started_at: startedAt,
        finished_at: (/* @__PURE__ */ new Date()).toISOString(),
        status: "completed",
        ok_count: okCount,
        failed_count: failedCount,
        quarantined_count: store.quarantine.length,
        source_reachable: true,
        error_code: null,
        error_fa: null,
        note_fa: `\u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u0632\u0646\u062F\u0647 \u0627\u0632 cdn.tsetmc.com \u0627\u0646\u062C\u0627\u0645 \u0634\u062F: ${okCount} \u0646\u0645\u0627\u062F \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0634\u062F\u060C ${failedCount} \u0646\u0645\u0627\u062F \u0646\u0627\u0645\u0648\u0641\u0642\u060C ${quarantinedNew} \u0631\u062F\u06CC\u0641 \u0642\u0631\u0646\u0637\u06CC\u0646\u0647 \u06AF\u0631\u062F\u06CC\u062F.`
      };
      store.addSyncRun(run);
      res.status(200).json(envelope(run, { freshness: "end_of_day", data_mode: "real" }));
    } catch (err) {
      const code = err instanceof TsetmcFetchError ? err.code : "SOURCE_UNREACHABLE";
      const rawMsg = err instanceof Error ? err.message : "\u062E\u0637\u0627\u06CC \u0646\u0627\u0645\u0634\u062E\u0635 \u0634\u0628\u06A9\u0647";
      let altOkCount = 0;
      try {
        const batch = await fetchAllLiveAlternativeAssets();
        for (const item of batch.items) {
          store.replaceSeriesObservations(item.seriesId, item.observations, item.source);
        }
        altOkCount = batch.ok_count;
      } catch {
      }
      const altMsg = altOkCount > 0 ? ` \u062F\u0631 \u0647\u0645\u06CC\u0646 \u062D\u0627\u0644\u060C ${altOkCount} \u0633\u0631\u06CC \u0632\u0646\u062F\u0647 (\u062F\u0644\u0627\u0631\u060C \u0637\u0644\u0627\u06CC \u06F1\u06F8 \u0639\u06CC\u0627\u0631\u060C \u0633\u06A9\u0647 \u0627\u0645\u0627\u0645\u06CC \u0648 \u0628\u06CC\u062A\u200C\u06A9\u0648\u06CC\u0646) \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0634\u062F\u0646\u062F.` : "";
      const run = {
        id: runId,
        started_at: startedAt,
        finished_at: (/* @__PURE__ */ new Date()).toISOString(),
        status: "failed",
        ok_count: altOkCount,
        failed_count: store.instruments.length,
        quarantined_count: store.quarantine.length,
        source_reachable: altOkCount > 0,
        error_code: code,
        error_fa: `\u0627\u062A\u0635\u0627\u0644 \u0633\u0631\u0648\u0631 \u0628\u0647 cdn.tsetmc.com \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F (${rawMsg}). \u062D\u062A\u06CC \u0627\u06AF\u0631 \u0645\u0631\u0648\u0631\u06AF\u0631 \u0634\u0645\u0627 \u0628\u0627 \u0627\u06CC\u0646\u062A\u0631\u0646\u062A \u0627\u06CC\u0631\u0627\u0646 \u0645\u062A\u0635\u0644 \u0628\u0627\u0634\u062F\u060C \u0633\u0631\u0648\u0631 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0627\u0628\u0631\u06CC \u062E\u0627\u0631\u062C \u0627\u0632 \u0627\u06CC\u0631\u0627\u0646 \u0642\u0631\u0627\u0631 \u062F\u0627\u0631\u062F. \u0628\u0631\u0627\u06CC \u062F\u0631\u06CC\u0627\u0641\u062A \u0645\u0633\u062A\u0642\u06CC\u0645 \u0628\u0648\u0631\u0633 \u0628\u0627 IP \u0627\u06CC\u0631\u0627\u0646\u060C \u067E\u0631\u0648\u0698\u0647 \u0631\u0627 \u0631\u0648\u06CC \u0633\u06CC\u0633\u062A\u0645 \u062E\u0648\u062F\u062A\u0627\u0646 \u0628\u0627 npm run dev \u0627\u062C\u0631\u0627 \u06A9\u0646\u06CC\u062F.` + altMsg,
        note_fa: altOkCount > 0 ? "\u0642\u06CC\u0645\u062A\u200C\u0647\u0627\u06CC \u062F\u0644\u0627\u0631\u060C \u0637\u0644\u0627\u060C \u0633\u06A9\u0647 \u0648 \u0628\u06CC\u062A\u200C\u06A9\u0648\u06CC\u0646 \u0627\u0632 \u0645\u0646\u0627\u0628\u0639 \u0632\u0646\u062F\u0647 \u062F\u0631\u06CC\u0627\u0641\u062A \u0634\u062F\u0646\u062F." : "\u062F\u0627\u062F\u0647\u0654 \u062C\u0639\u0644\u06CC \u062A\u0648\u0644\u06CC\u062F \u0646\u0634\u062F \u0648 \u0631\u06A9\u0648\u0631\u062F \u062A\u06A9\u0631\u0627\u0631\u06CC \u0627\u0636\u0627\u0641\u0647 \u0646\u06AF\u0631\u062F\u06CC\u062F."
      };
      store.addSyncRun(run);
      res.status(202).json(envelope(run, { freshness: altOkCount > 0 ? "end_of_day" : "stale" }));
    }
  });
  app.get("/api/sync/:id", (req, res) => {
    const run = store.syncRuns.find((r) => r.id === req.params.id);
    if (!run) {
      sendError(res, 404, "SYNC_NOT_FOUND", "\u06AF\u0632\u0627\u0631\u0634 \u0647\u0645\u06AF\u0627\u0645\u200C\u0633\u0627\u0632\u06CC \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
      return;
    }
    res.json(envelope(run));
  });
  app.get("/api/method", (_req, res) => {
    const payload = {
      config: SCORING_CONFIG,
      config_hash: getConfigHash(SCORING_CONFIG),
      self_tests: runSpecSelfTests(),
      quarantine_count: store.quarantine.length,
      latest_run: store.scoreRuns[store.scoreRuns.length - 1] ?? null
    };
    res.json(envelope(payload));
  });
  app.get("/api/quality/quarantine", (_req, res) => {
    res.json(envelope(store.quarantine));
  });
  app.post("/api/portfolio/build", requireBoursinoHeader, (req, res) => {
    const bodySchema = z.object({
      budget_toman: z.number({ message: "\u0645\u0628\u0644\u063A \u0633\u0631\u0645\u0627\u06CC\u0647\u200C\u06AF\u0630\u0627\u0631\u06CC \u0628\u0627\u06CC\u062F \u0639\u062F\u062F \u0628\u0627\u0634\u062F." }).finite("\u0645\u0628\u0644\u063A \u0633\u0631\u0645\u0627\u06CC\u0647\u200C\u06AF\u0630\u0627\u0631\u06CC \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.").positive("\u0645\u0628\u0644\u063A \u0633\u0631\u0645\u0627\u06CC\u0647\u200C\u06AF\u0630\u0627\u0631\u06CC \u0628\u0627\u06CC\u062F \u0628\u0632\u0631\u06AF\u200C\u062A\u0631 \u0627\u0632 \u0635\u0641\u0631 \u0628\u0627\u0634\u062F.").max(1e14, "\u0645\u0628\u0644\u063A \u0648\u0627\u0631\u062F\u0634\u062F\u0647 \u062E\u0627\u0631\u062C \u0627\u0632 \u0645\u062D\u062F\u0648\u062F\u0647 \u0645\u062C\u0627\u0632 \u0627\u0633\u062A.")
    });
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(
        res,
        422,
        "INVALID_BUDGET",
        parsed.error.issues[0]?.message || "\u0645\u0628\u0644\u063A \u0633\u0631\u0645\u0627\u06CC\u0647\u200C\u06AF\u0630\u0627\u0631\u06CC \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A."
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
      decliners
    });
    res.json(envelope(result));
  });
  app.get("/api/backtests", (_req, res) => {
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
          total_sessions: dates.length
        },
        defaults: DEFAULT_BACKTEST_CONFIG
      })
    );
  });
  app.get("/api/backtests/:id", (req, res) => {
    const id = req.params.id;
    if (!/^bt-[a-f0-9-]{4,24}$/i.test(id)) {
      sendError(res, 400, "INVALID_ID", "\u0634\u0646\u0627\u0633\u0647 \u0628\u06A9\u200C\u062A\u0633\u062A \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.");
      return;
    }
    const found = store.getBacktest(id);
    if (!found) {
      sendError(res, 404, "BACKTEST_NOT_FOUND", "\u06AF\u0632\u0627\u0631\u0634 \u0628\u06A9\u200C\u062A\u0633\u062A \u0645\u0648\u0631\u062F \u0646\u0638\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
      return;
    }
    res.json(envelope(found));
  });
  app.post("/api/backtests/run", requireBoursinoHeader, (req, res) => {
    const bodySchema = z.object({
      initial_capital_toman: z.number({ message: "\u0633\u0631\u0645\u0627\u06CC\u0647 \u0627\u0648\u0644\u06CC\u0647 \u0628\u0627\u06CC\u062F \u0639\u062F\u062F \u0628\u0627\u0634\u062F." }).finite("\u0633\u0631\u0645\u0627\u06CC\u0647 \u0627\u0648\u0644\u06CC\u0647 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.").min(5e5, "\u0633\u0631\u0645\u0627\u06CC\u0647 \u0627\u0648\u0644\u06CC\u0647 \u0628\u0631\u0627\u06CC \u0634\u0628\u06CC\u0647\u200C\u0633\u0627\u0632\u06CC \u0628\u0627\u06CC\u062F \u062D\u062F\u0627\u0642\u0644 \u06F5\u06F0\u06F0,\u06F0\u06F0\u06F0 \u062A\u0648\u0645\u0627\u0646 \u0628\u0627\u0634\u062F.").max(1e14, "\u0633\u0631\u0645\u0627\u06CC\u0647 \u0627\u0648\u0644\u06CC\u0647 \u062E\u0627\u0631\u062C \u0627\u0632 \u0645\u062D\u062F\u0648\u062F\u0647 \u0645\u062C\u0627\u0632 \u0627\u0633\u062A."),
      construction_date: z.string({ message: "\u062A\u0627\u0631\u06CC\u062E \u0633\u0627\u062E\u062A \u0633\u0628\u062F \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." }).regex(/^\d{4}-\d{2}-\d{2}$/, "\u0641\u0631\u0645\u062A \u062A\u0627\u0631\u06CC\u062E \u0633\u0627\u062E\u062A \u0633\u0628\u062F \u0628\u0627\u06CC\u062F YYYY-MM-DD \u0628\u0627\u0634\u062F."),
      evaluation_date: z.string({ message: "\u062A\u0627\u0631\u06CC\u062E \u0627\u0631\u0632\u06CC\u0627\u0628\u06CC \u0627\u0644\u0632\u0627\u0645\u06CC \u0627\u0633\u062A." }).regex(/^\d{4}-\d{2}-\d{2}$/, "\u0641\u0631\u0645\u062A \u062A\u0627\u0631\u06CC\u062E \u0627\u0631\u0632\u06CC\u0627\u0628\u06CC \u0628\u0627\u06CC\u062F YYYY-MM-DD \u0628\u0627\u0634\u062F."),
      strategy: z.object({
        buy_fee_rate_pct: z.number().min(0).max(5).optional(),
        sell_fee_rate_pct: z.number().min(0).max(5).optional(),
        max_sector_weight_pct: z.number().min(15).max(100).optional(),
        max_stock_weight_pct: z.number().min(10).max(100).optional(),
        min_order_toman: z.number().min(1e5).max(1e8).optional()
      }).optional()
    });
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(
        res,
        422,
        "INVALID_BACKTEST_PARAMS",
        parsed.error.issues[0]?.message || "\u067E\u0627\u0631\u0627\u0645\u062A\u0631\u0647\u0627\u06CC \u0628\u06A9\u200C\u062A\u0633\u062A \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A."
      );
      return;
    }
    try {
      const result = runBacktest(store.getHistoricalDataProvider(), {
        initialCapitalToman: parsed.data.initial_capital_toman,
        constructionDate: parsed.data.construction_date,
        evaluationDate: parsed.data.evaluation_date,
        strategy: parsed.data.strategy
      });
      store.saveBacktest(result);
      res.status(201).json(envelope(result));
    } catch (e) {
      sendError(
        res,
        422,
        "BACKTEST_FAILED",
        e instanceof Error ? e.message : "\u0627\u062C\u0631\u0627\u06CC \u0634\u0628\u06CC\u0647\u200C\u0633\u0627\u0632\u06CC \u062A\u0627\u0631\u06CC\u062E\u06CC \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F."
      );
    }
  });
  app.delete("/api/backtests/:id", requireBoursinoHeader, (req, res) => {
    const id = req.params.id;
    if (!/^bt-[a-f0-9-]{4,24}$/i.test(id)) {
      sendError(res, 400, "INVALID_ID", "\u0634\u0646\u0627\u0633\u0647 \u0628\u06A9\u200C\u062A\u0633\u062A \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.");
      return;
    }
    const deleted = store.deleteBacktest(id);
    if (!deleted) {
      sendError(res, 404, "BACKTEST_NOT_FOUND", "\u06AF\u0632\u0627\u0631\u0634 \u0628\u06A9\u200C\u062A\u0633\u062A \u0645\u0648\u0631\u062F \u0646\u0638\u0631 \u06CC\u0627\u0641\u062A \u0646\u0634\u062F.");
      return;
    }
    res.json(envelope({ deleted: true, id }));
  });
  app.use((err, _req, res, _next) => {
    console.error("[boursino-server-error]", err.message);
    sendError(res, 500, "INTERNAL_ERROR", "\u062E\u0637\u0627\u06CC \u062F\u0627\u062E\u0644\u06CC \u0633\u0631\u0648\u0631 \u0631\u062E \u062F\u0627\u062F.");
  });
  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path2.resolve(process.cwd(), "dist");
    if (fs2.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get("*", (_req, res) => {
        res.sendFile(path2.join(distPath, "index.html"));
      });
    }
  }
  app.listen(APP_CONFIG.port, "0.0.0.0", () => {
    console.log(
      JSON.stringify({
        event: "boursino_started",
        port: APP_CONFIG.port,
        data_mode: APP_CONFIG.dataMode,
        config_version: SCORING_CONFIG.version,
        config_hash: getConfigHash(SCORING_CONFIG)
      })
    );
    fetchAllLiveAlternativeAssets().then((batch) => {
      for (const item of batch.items) {
        store.replaceSeriesObservations(item.seriesId, item.observations, item.source);
      }
      console.log(
        JSON.stringify({
          event: "boursino_live_assets_synced",
          ok_count: batch.ok_count,
          failed_count: batch.failed_count
        })
      );
    }).catch(() => {
    });
  });
}
startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
