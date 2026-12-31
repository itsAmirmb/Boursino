import fs from 'node:fs';
import path from 'node:path';
import type {
  BacktestRunResult,
  BacktestSummaryRecord,
  DailyBar,
  EconomicObservation,
  EconomicSeriesMeta,
  Instrument,
  MarketEvent,
  MarketOverviewRecord,
  QuarantineRecord,
  ScoreResult,
  ScoreRunSummary,
  Snapshot,
  StockScoreHistoryPoint,
  SyncRunState,
} from '../shared/types.ts';
import { APP_CONFIG, getConfigHash, SCORING_CONFIG } from './config.ts';
import type { HistoricalDataProvider } from './backtest.ts';
import { buildFixtureDataset } from './fixtures.ts';
import { scoreUniverse } from './scoring.ts';

interface PersistedOverlay {
  events: MarketEvent[];
  customObservations: EconomicObservation[];
  quarantine: QuarantineRecord[];
  syncRuns: SyncRunState[];
  backtests: BacktestRunResult[];
}

export class BoursinoStore {
  dataMode: 'real' | 'test' = APP_CONFIG.dataMode;
  sessionDate: string;
  fetchedAt: string;
  marketDates: string[];
  readonly instruments: Instrument[];
  readonly barsByIns: Map<string, DailyBar[]>;
  readonly snapshotsByIns: Map<string, Snapshot>;
  overviews: MarketOverviewRecord[];
  readonly seriesMeta: EconomicSeriesMeta[];
  observations: EconomicObservation[];
  events: MarketEvent[];
  quarantine: QuarantineRecord[];
  scoreRuns: ScoreRunSummary[] = [];
  latestScores: ScoreResult[] = [];
  scoreHistoryByIns = new Map<string, StockScoreHistoryPoint[]>();
  syncRuns: SyncRunState[] = [];
  backtests: BacktestRunResult[] = [];
  private overlayPath: string;

  constructor() {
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

  private loadOverlay(): void {
    try {
      const baseDir = path.resolve(process.cwd(), 'data');
      if (!this.overlayPath.startsWith(baseDir + path.sep)) {
        return;
      }
      if (!fs.existsSync(this.overlayPath)) return;
      const raw = JSON.parse(fs.readFileSync(this.overlayPath, 'utf-8')) as Partial<PersistedOverlay>;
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
      // Ignore corrupt overlay file; keep clean fixture base
    }
  }

  private saveOverlay(): void {
    try {
      const baseDir = path.resolve(process.cwd(), 'data');
      if (!this.overlayPath.startsWith(baseDir + path.sep)) return;
      if (!fs.existsSync(baseDir)) {
        fs.mkdirSync(baseDir, { recursive: true });
      }
      const overlay: PersistedOverlay = {
        events: this.events,
        customObservations: this.observations.filter((o) => !o.source.startsWith('fixture:')).slice(-3000),
        quarantine: this.quarantine,
        syncRuns: this.syncRuns.slice(-20),
        backtests: this.backtests.slice(0, 25),
      };
      fs.writeFileSync(this.overlayPath, JSON.stringify(overlay, null, 2), 'utf-8');
    } catch {
      // Non-fatal if read-only container
    }
  }

  private appendObservationIfNew(obs: EconomicObservation): boolean {
    const exists = this.observations.some(
      (o) =>
        o.series_id === obs.series_id &&
        o.observed_date === obs.observed_date &&
        o.published_at === obs.published_at &&
        o.value === obs.value &&
        o.source === obs.source,
    );
    if (exists) return false;
    this.observations.push(obs);
    return true;
  }

  public addImportedObservations(newObs: EconomicObservation[]): { added: number; skippedDuplicates: number } {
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

  public replaceSeriesObservations(
    seriesId: string,
    newObs: EconomicObservation[],
    sourceLabel: string,
  ): void {
    if (newObs.length === 0) return;
    // Remove old fixture or prior live-fetched rows for this series while preserving manual CSV imports
    this.observations = this.observations.filter((o) => {
      if (o.series_id !== seriesId) return true;
      const isAuto = o.source.startsWith('fixture:') || o.source.endsWith('(live)');
      return !isAuto;
    });
    this.observations.push(...newObs);
    const meta = this.seriesMeta.find((m) => m.id === seriesId);
    if (meta) {
      meta.source = sourceLabel;
      meta.freshness = 'end_of_day';
    }
    this.refreshSeriesMetaFromObservations();
    this.saveOverlay();
  }

  public refreshSeriesMetaFromObservations(): void {
    for (const meta of this.seriesMeta) {
      const rows = this.observations
        .filter((o) => o.series_id === meta.id)
        .sort((a, b) => {
          if (a.observed_date !== b.observed_date) return b.observed_date.localeCompare(a.observed_date);
          return b.published_at.localeCompare(a.published_at);
        });
      if (rows.length > 0) {
        meta.latest_observed_date = rows[0].observed_date;
        meta.latest_published_at = rows[0].published_at;
        meta.latest_value = rows[0].value;
        meta.freshness = 'end_of_day';
      }
      const dateCounts = new Map<string, number>();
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

  public addEvent(evt: MarketEvent): void {
    this.events.unshift(evt);
    this.saveOverlay();
  }

  public addSyncRun(run: SyncRunState): void {
    const idx = this.syncRuns.findIndex((r) => r.id === run.id);
    if (idx >= 0) this.syncRuns[idx] = run;
    else this.syncRuns.push(run);
    this.saveOverlay();
  }

  public getHistoricalDataProvider(): HistoricalDataProvider {
    return {
      getInstruments: () => this.instruments,
      getBars: (insCode: string) => this.barsByIns.get(insCode) || [],
      getMarketDates: () => this.marketDates,
      getDataMode: () => this.dataMode,
      getObservations: () => this.observations,
      getSeriesMeta: () => this.seriesMeta,
    };
  }

  public saveBacktest(run: BacktestRunResult): void {
    this.backtests.unshift(run);
    if (this.backtests.length > 25) {
      this.backtests = this.backtests.slice(0, 25);
    }
    this.saveOverlay();
  }

  public listBacktests(): BacktestSummaryRecord[] {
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
      data_mode: b.data_mode,
    }));
  }

  public getBacktest(id: string): BacktestRunResult | undefined {
    return this.backtests.find((b) => b.id === id);
  }

  public deleteBacktest(id: string): boolean {
    const idx = this.backtests.findIndex((b) => b.id === id);
    if (idx === -1) return false;
    this.backtests.splice(idx, 1);
    this.saveOverlay();
    return true;
  }

  public applyLiveInstrumentBars(
    insCode: string,
    acceptedBars: DailyBar[],
    quarantined: QuarantineRecord[],
  ): void {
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
        fetched_at: new Date().toISOString(),
      });
    }
    for (const b of acceptedBars) {
      if (!this.marketDates.includes(b.date)) {
        this.marketDates.push(b.date);
      }
    }
    this.marketDates.sort();
  }

  public applyLiveOverviews(overviews: MarketOverviewRecord[]): void {
    if (overviews.length === 0) return;
    this.overviews = overviews;
    const bourse = overviews.find((o) => o.market === 'bourse') || overviews[0];
    this.sessionDate = bourse.session_date;
    this.fetchedAt = new Date().toISOString();
    this.dataMode = 'real';
    this.recomputeHistoricalAndCurrentScores();
    this.saveOverlay();
  }

  public recomputeHistoricalAndCurrentScores(): void {
    const configHash = getConfigHash(SCORING_CONFIG);
    this.scoreRuns = [];
    this.scoreHistoryByIns.clear();

    // Compute 6 evenly-spaced past runs ending on sessionDate (P1 stored score history!)
    const offsets = [100, 80, 60, 40, 20, 0];
    for (const offset of offsets) {
      const endIdx = this.marketDates.length - offset;
      if (endIdx < 130) continue;
      const runDates = this.marketDates.slice(0, endIdx);
      const runDate = runDates[runDates.length - 1];

      const subBars = new Map<string, DailyBar[]>();
      const subSnaps = new Map<string, Snapshot>();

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
          trades: lastBar.trades,
        });
      }

      const scored = scoreUniverse(
        this.instruments,
        subBars,
        subSnaps,
        runDate,
        runDates,
        SCORING_CONFIG,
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
        scored_count: scoredCount,
      });

      for (const s of scored) {
        if (s.score !== null && s.rank !== null && s.risk_score !== null && s.confidence_score !== null) {
          const hist = this.scoreHistoryByIns.get(s.ins_code) || [];
          hist.push({
            session_date: runDate,
            score: s.score,
            rank: s.rank,
            risk_score: s.risk_score,
            confidence_score: s.confidence_score,
          });
          this.scoreHistoryByIns.set(s.ins_code, hist);
        }
      }

      if (offset === 0) {
        this.latestScores = scored;
      }
    }

    // Ensure latestScores is always populated even if date array is short
    if (this.latestScores.length === 0) {
      this.latestScores = scoreUniverse(
        this.instruments,
        this.barsByIns,
        this.snapshotsByIns,
        this.sessionDate,
        this.marketDates,
        SCORING_CONFIG,
      );
    }
    this.refreshSeriesMetaFromObservations();
  }
}

export const store = new BoursinoStore();
