# Boursino MVP implementation specification

Dec 31, 2026 · @games1914

This spec tells a coding agent (Claude Code, OpenCode or similar) how to build Boursino: a Persian, RTL web app that shows Tehran market data and ranks stocks with an explainable, rule-based score. Put it in the repository as `docs/SPEC.md` and start the agent with the prompt below.

## 1. Operating rules for the coding agent

**Kickoff prompt:**

```text
Read docs/SPEC.md sections 1 and 2, then PROJECT_STATUS.md if it exists.
Work on the first unfinished phase in section 11 only. Write tests first for
parsing, validation and scoring. Run the phase gate, show its output, update
PROJECT_STATUS.md, commit, and stop.
```

**Rules:**

1. Never invent an MCP tool, parameter or response field. Check `tools/list` output or the pinned source.
2. Never show generated or fixture data as market data. A failed fetch shows an error or the last stored value with its date.
3. A task is done only when its test or gate command has run and passed. Report anything unverified as unverified.
4. Read only the files the task needs. Edit in place; do not rewrite working files.
5. One phase per session. Keep reports to: done, blocked, next.
6. Inspect an existing repository before scaffolding, and build on what works.
7. Ask the owner only when the answer changes architecture, cost or legality. Otherwise decide and log it.

**Context files, created in phase 0 and kept short:**

| File | Holds | Update when |
| --- | --- | --- |
| `PROJECT_STATUS.md` | Current phase, done, blockers, next step (≤ 60 lines) | End of every session |
| `IMPLEMENTATION_PLAN.md` | Section 11 as checkboxes | A task finishes or changes |
| `ARCHITECTURE.md` | Section 4, as actually built | Structure changes |
| `DECISIONS.md` | Date, decision, reason, one entry each | A choice departs from or extends this spec |
| `CLAUDE.md` or `AGENTS.md` | The rules above and the run/test commands | Commands change |

**Extension:** also read sections 3.1, 4.1 and 7.1 before any phase that touches data, the market calendar, the database, the API or the pages.

## 2. Data source: what was checked

The source can support the whole MVP, but **its live data needs a network path through Iran**. TSETMC and Codal often reject foreign and VPN addresses. Run the backend on a machine in Iran, or set `IRAN_BOURSE_PROXY` to a proxy there. Settle this before writing code.

Checked on 2026-12-31 by reading [msmahdinejad/iran-bourse-mcp](https://github.com/msmahdinejad/iran-bourse-mcp) at commit `c1c68ec7a79c556f5d59225c3364f1eccf1a6baf` (release 0.6.0, MIT licence). **Its code and tests were not run, and no live exchange call was made.** Field names below come from source and must be confirmed in phase 0.

- Python 3.10+, built on the official MCP SDK (1.x and 2.x). Transports: stdio (default), SSE, streamable HTTP. The HTTP server has no authentication.
- 47 read-only tools. No API key. Upstream endpoints are unofficial and can change without notice.
- Prices and values are in rial. Sessions are Saturday to Wednesday, 09:00 to 12:30 Tehran time.
- The server already retries, caches, limits itself to 6 concurrent requests and cools down for 60 s after HTTP 429.

**Tools the MVP uses:**

| Tool and arguments | Use | Fields relied on |
| --- | --- | --- |
| `market_status()` | Session state, holidays | `day_status`, `is_trading_day`, `next_session` |
| `market_overview(market)` | Dashboard, session date | `as_of`, `index`, `equal_weight_index`, `value`, `volume`, `market_state` |
| `market_watch(security_type="stock", only_traded=false, detail="full", limit=700)` | Universe and daily snapshot | `ins_code`, `symbol`, `name`, `industry`, `last`, `close`, `yesterday`, `open`, `high`, `low`, `volume`, `value`, `trades`, `pe`, `eps`, `market_cap`, price limits, queue flags; also `total_instruments`, `matched`, `returned`, `source` |
| `price_history(symbol, limit, adjusted=false)` | History backfill and gap repair. `symbol` accepts `ins_code` | `rows[]`: `date`, `jdate`, `open`, `high`, `low`, `close`, `last`, `volume`, `value`, `trades`, `change_pct` |
| `search_symbol(query)` | Fallback when local search finds nothing | `results[]`: `symbol`, `name`, `ins_code`, `market`, `board` |
| `symbol_overview(symbol)` | Detail page extras, on demand | identity and quote; optional sections may be listed as missing |

**Useful later:** `real_legal_flow`, `index_history`, `trading_status`, `fundamentals`, `monthly_activity`, `supervisor_messages`.

**Limits that shape the design:**

- `market_watch` has no date field. Take the session date from `market_overview.as_of`.
- Live tables reset before the open. A snapshot with almost no trades must not overwrite stored data.
- `market_snapshot` returns at most 300 rows, so it cannot fill history for the whole market.
- If the main feed fails, `market_watch` falls back to a 582-share gateway feed (`source = "tse-gateway"`). Treat that as partial data.
- Adjusted prices are inferred by the server from reference-price gaps, not published by the exchange.
- The holiday table covers Jalali 1405. Year 1406 starts in March 2027 with only fixed holidays known.
- Codal can answer with a captcha after bursts of requests, so keep Codal out of the bulk sync.

**Extension (3.1, ECO-NF-01):** session hours may have changed in late December 2026. Verify them before relying on the hours above or on the server’s calendar.

## 3. Product, scope and priorities

**MVP objective:** one user on one computer can open the app, see the market, find a stock, view its adjusted price history, and see its score, rank, risk, data confidence and the reasons, all from real, dated data.

**Universe:** ordinary shares (`security_type="stock"`) on the Tehran and Fara markets. Funds, options, bonds, rights, base-market, commodity and energy instruments are out.

| Priority | Feature | Input → output | User benefit | Done when |
| --- | --- | --- | --- | --- |
| P0 | Data sync | MCP tools → local database | Fast, repeatable analysis | Re-running adds no duplicate rows; a failed run keeps old data |
| P0 | Market overview | Overview + snapshot → indices, value, breadth, top movers | Reads conditions at a glance | Numbers match the tool output and show the session date |
| P0 | Search and stock page | Persian text → symbol, quote | Finds any share | `فولاد` is found whether typed with Persian or Arabic ي/ك |
| P0 | History chart | Stored bars → candles, volume, SMA 20/50, ranges | Sees the trend | 3M, 6M, 1Y work; adjusted/raw toggle |
| P0 | Scoring and ranking | Adjusted bars + P/E → score, rank | Compares stocks on stated criteria | Same inputs and config give identical results |
| P0 | Explanation, risk, confidence | Factor values → reasons and flags | Knows why, and how far to trust it | Factor contributions sum to the score minus 50 |
| P0 | Basic filters | Industry, risk, confidence, liquidity → list | Narrows candidates | Filters combine and persist in the URL |
| P1 | Side-by-side compare (2 to 4) | Symbols → factor table | Chooses between candidates | Values equal those on stock pages |
| P1 | Analysis history | Score runs → score over time | Sees what changed | Chart drawn from stored runs only |
| P1 | Backtest of price factors | Stored bars → rank correlation, quintile returns | Evidence for or against the weights | Report states period, costs and biases |
| P1 | Real/legal money flow | `real_legal_flow` → chart | Sees who is buying | On the stock page, dated |
| P2 | Virtual portfolio | Trades → profit and loss | Practises without money | Handles capital adjustments |
| P2 | Codal fundamentals, alerts, multi-user accounts, hosted deployment |  |  | Specified later |
| P2 | Machine learning |  |  | Only if it beats the rule score in walk-forward tests |

**Out of scope:** order placement, broker login, price forecasts, buy or sell commands, intraday tick streaming, LLM-written analysis.

### 3.1 Economic context requirements

These requirements extend the MVP baseline and replace none of it. Economic factors explain market conditions and risk; **none changes the stock score.** The evidence and factor IDs (F01–F21) are in the Economic factors tab.

| ID | The system shall… | Accepted when |
| --- | --- | --- |
| ECO-FR-01 | Store every economic series with unit, source, `observed_date`, `published_at` and `fetched_at`; keep revisions | A revised CPI value leaves the earlier one queryable |
| ECO-FR-02 | Show open-market and official dollar rates, the gap, and 20- and 60-session change and volatility | Gap = `open / official - 1`; both rates show their own date and source |
| ECO-FR-03 | Show returns as nominal, real and in dollars | `real = (1+r)/(1+π) - 1`, `usd = (1+r)/(1+fx) - 1`. With r = 50%: π = 40% gives 7.14%; fx = 20% gives 25% |
| ECO-FR-04 | Never extrapolate CPI | A real return ends at the last published month and says so |
| ECO-FR-05 | Show breadth, value traded, equal against total index, top-10 value share, retail net flow and industry relative strength | Figures recompute from stored rows; estimated flow is labelled |
| ECO-FR-06 | Flag closures, suspensions and hour or limit changes, and exclude returns spanning more than 10 calendar days from correlations and volatility | A stock whose window spans the 2026 closure shows the flag and lower confidence; its score is unchanged |
| ECO-FR-07 | Show domestic gold reference instruments and compare 20-, 60- and 250-session returns of shares, gold and dollar | Reference instruments never appear in rankings |
| ECO-FR-08 | Show rolling 60-session Spearman correlation of daily changes between an industry index and the dollar and gold | Needs at least 40 paired sessions, else “not enough data”; shows n and “not causal” |
| ECO-FR-09 | Keep an event register: date, type, affected industries, one-line Persian summary, source link, entered by | An event without a source cannot be saved |
| ECO-FR-10 | Degrade per series when a provider fails | Other pages work; the series shows stale with its last date; no value is filled in |
| ECO-FR-11 | Import CPI and other published statistics from CSV with validation | A bad row rejects the file with its line number; re-import adds no duplicates |
| ECO-FR-12 | Phase 2: show treasury yields, domestic commodity prices, company export share and fund flows | Each figure carries formula, unit and date; unmapped companies show “unknown” |
| ECO-NF-01 | Keep session hours, closure periods, windows and thresholds in configuration | Changing hours needs no code change; the current hours are verified against an exchange notice before release |
| ECO-NF-02 | Align series on Tehran session dates using only values published by that date | A test proves a later publication never changes an earlier result |
| ECO-NF-03 | Protect imports and event edits and keep provider keys server-side | They need `X-Boursino: 1`, stay on localhost, and keys never reach the browser or logs |

Series are converted to percentage or log changes before comparison; levels are never correlated. Lead-lag results (0–5 sessions) are Advanced and never shown as signals.

## 4. Stack, architecture and repository layout

One FastAPI process, one SQLite file and one MCP child process: no Docker, queue or cache server.

| Layer | Choice | Why |
| --- | --- | --- |
| Backend | Python 3.12, uv, FastAPI, Pydantic v2 | Same language as the MCP server; typed API |
| Data | pandas, NumPy | Enough for under a thousand symbols on a CPU |
| Database | SQLite in WAL mode, SQLAlchemy 2, Alembic | One local user, one writer, nothing to install. Move to PostgreSQL when hosting for many users |
| MCP | Official `mcp` SDK, pinned `>=1.2,<2` | One stable client API |
| Frontend | React, TypeScript, Vite | No search-engine or server-rendering need, so no Next.js |
| UI | Tailwind CSS, shadcn/ui, TanStack Query and Table, React Router | Accessible parts that can be restyled |
| Charts | TradingView Lightweight Charts v5 | Small, made for financial series. Apache 2.0 with a TradingView attribution requirement: keep the logo or credit |
| Font | Vazirmatn, self-hosted | Readable Persian, works without a CDN |
| Tests | pytest, Vitest, Playwright | One per layer |
| ML | None | No validated target or evaluation yet |

Lock every version with `uv.lock` and `package-lock.json`.

![Diagram: Only the MCP adapter talks to the data server (Boursino components and data path)](images/chart-f27d3e3b2cef9c15.png)

+ React web app · Persian, RTL, charts
+ FastAPI routes · REST, validation
+ Services · sync, quality checks, scoring
+ SQLite · bars, snapshots, score runs
+ MCP adapter (highlighted) · typed results, errors
+ iran-bourse-mcp · stdio child process
+ TSETMC · needs Iranian IP
+ Pages read from SQLite; the exchange is called only by sync and on-demand refresh.
+ React web app ↔ FastAPI routes
+ FastAPI routes → Services
+ Services → MCP adapter
+ MCP adapter → iran-bourse-mcp
+ iran-bourse-mcp → TSETMC
+ Services ↔ SQLite

```text
boursino/
  backend/
    pyproject.toml  uv.lock  alembic/
    app/
      main.py  config.py  logging.py
      api/        market.py  instruments.py  rankings.py  sync.py  schemas.py
      mcp/        client.py  adapter.py  models.py  errors.py
      services/   sync.py  quality.py  adjust.py  calendar.py
      scoring/    factors.py  engine.py  explain.py  config.yaml
      db/         models.py  repo.py  session.py
      cli.py      (probe, sync, score)
    tests/        unit/  integration/  fixtures/
  frontend/
    src/          pages/  components/  api/  lib/format.ts  i18n/fa.ts
    e2e/
  docs/SPEC.md
  .env.example  .gitignore  README.md  PROJECT_STATUS.md
  IMPLEMENTATION_PLAN.md  ARCHITECTURE.md  DECISIONS.md
```

**Boundaries:** routes call services; services call `repo` and `mcp/adapter`; only `app/mcp` imports the MCP SDK. `scoring` is pure (data in, result out, no I/O).

### 4.1 Economic data components

| Area | Addition |
| --- | --- |
| Adapters | `app/macro/providers/`: `exchange` (existing MCP), `fx` (replaceable), `csv_import`; one `SeriesProvider.fetch(series, since)` interface |
| Database | `series`, `observations` (keyed by series, date, `published_at`), `events`, `company_exposure` (Phase 2) |
| Services | `macro_sync`, run after the market sync and independent of it |
| Analytics | `app/analytics/`: pure functions for real returns, alignment, correlation |
| API | `GET /api/economy/series`, `GET /api/economy/series/{id}?from&to`, `GET /api/market/context`, `GET`/`POST /api/events`, `POST /api/economy/import` |
| Frontend | Context strip on `/`; new `/economy` page; return-basis switch and event list on the stock page |

The response `meta` of section 6 applies to every new endpoint, with `source` naming the actual provider. Monthly series use their publication date for freshness. No new server, queue or model is needed. Portfolio analysis (P2) reuses ECO-FR-03.

## 5. MCP integration and data quality

**Install, pinned to the reviewed commit** (from `backend/`):

```powershell
uv add "mcp>=1.2,<2" "iran-bourse-mcp @ git+https://github.com/msmahdinejad/iran-bourse-mcp@c1c68ec7a79c556f5d59225c3364f1eccf1a6baf"
uv run iran-bourse-mcp doctor
```

**Client contract (`app/mcp/client.py`):**

- Start the server over stdio with `StdioServerParameters`. Pass `IRAN_BOURSE_PROXY` and `IRAN_BOURSE_TIMEOUT=20` in its `env` explicitly: the SDK does not forward the whole parent environment.
- One long-lived session, opened and closed by the same asyncio task. Others send requests to that task through a queue. Start it in the FastAPI lifespan.
- On connect: `initialize`, then `list_tools`. Fail startup of the data layer if a required tool or argument is missing.
- A tool error arrives as `isError=true` with text. Otherwise parse the JSON text content and validate it with a Pydantic model per tool (ignore extra fields, require the used ones).
- Call timeout 90 s. Restart the process once on a broken pipe or timeout. Do not add HTTP-style retries on top of the server’s own.
- At most 3 calls in flight; during backfill, 1 call with a 1 s pause.
- Log tool name, duration and outcome. No payloads at INFO.

**Adapter interface** (the rest of the app sees only this):

```python
class MarketData(Protocol):
    async def status(self) -> MarketStatus: ...
    async def overview(self, market: str) -> Overview: ...
    async def universe(self) -> UniverseSnapshot: ...
    async def history(self, ins_code: str, limit: int) -> list[Bar]: ...
    async def search(self, query: str) -> list[InstrumentRef]: ...
```

**Errors:** map to `SourceUnreachable` (403 or cannot reach), `RateLimited` (429: stop the sync, wait 120 s, resume), `SymbolNotFound`, `NotAvailable`, `BadPayload`.

**Sync (`services/sync.py`):**

1. Read status and overview. Fix the session date from `overview.as_of`.
2. Read the universe. If `matched > returned`, call again per market (`bourse`, `fara`) and merge; fail if still truncated.
3. Backfill: for each symbol without history, `history(ins_code, 400)`. Commit per symbol so a stopped run resumes. Expect a long first run and several hundred MB from the source; measure both in phase 1.
4. Daily: after the close, append today’s bar from the snapshot. If a symbol missed a session or has a reference-price gap, refetch its history.
5. Score the universe and save one score run.

**Validation, applied before writing:**

| Check | On failure |
| --- | --- |
| `low <= open, close, last <= high`, all prices > 0, on traded days | Quarantine the row with a reason |
| `volume`, `value`, `trades` not negative | Quarantine |
| `trades = 0` | Keep, mark non-traded, exclude from indicators |
| Date not in the future, unique per symbol | Upsert on (`ins_code`, `date`) |
| Snapshot has under 50% of the last traded count, after 10:00 on a trading day or after the close | Reject the snapshot, keep the previous one |
| `source = "tse-gateway"` | Show a partial-data banner; do not produce a score run |

**Adjustment (`services/adjust.py`):** store raw bars. Derive the reference price as `yesterday = close / (1 + change_pct/100)`. Walk backwards; where `yesterday / previous_close` differs from 1 by more than 0.1%, multiply all earlier prices by that ratio. Volumes stay raw. Test it against `price_history(adjusted=true)` on a symbol with a known capital increase.

**Fallback source:** none in the MVP. When the source is down, serve stored data marked stale.

## 6. Database and API

| Table | Key | Main columns |
| --- | --- | --- |
| `instruments` | `ins_code` | `symbol`, `symbol_norm`, `name`, `name_norm`, `industry`, `market`, `updated_at` |
| `daily_bars` | `ins_code`, `date` | `jdate`, `open`, `high`, `low`, `close`, `last`, `volume`, `value`, `trades`, `change_pct`, `fetched_at`, `run_id` |
| `snapshots` | `ins_code` | `session_date`, quote fields, `pe`, `eps`, `market_cap`, queue and limit flags, `fetched_at` |
| `market_overviews` | `market`, `session_date` | index values, value, volume, state, `fetched_at` |
| `sync_runs` | `id` | `started_at`, `finished_at`, `status`, `ok_count`, `failed_count`, `error` |
| `quarantine` | `id` | `run_id`, `ins_code`, `date`, `reason`, `raw_json` |
| `score_runs` | `id` | `session_date`, `created_at`, `config_version`, `config_hash`, `universe_size`, `scored_count` |
| `scores` | `run_id`, `ins_code` | `score`, `rank`, `risk`, `confidence`, `factors_json`, `flags_json`, `not_scored_reason` |

Index `daily_bars(ins_code, date)` and `scores(run_id, rank)`. Ids are strings (`ins_code` exceeds JavaScript’s safe integer). Money is integer rial.

Test data lives in a separate database file selected by `BOURSINO_DATA_MODE=fixture`. In that mode every response says `data_mode: "test"` and the UI shows a permanent banner.

**API** (prefix `/api`):

| Method and path | Parameters | Returns |
| --- | --- | --- |
| `GET /health` |  | app, database, MCP and source status, last successful sync |
| `GET /market/overview` |  | both markets’ indices, value, breadth, top 5 gainers, losers, most traded |
| `GET /instruments` | `q` (1–30 chars), `limit` ≤ 20 | matches |
| `GET /instruments/{ins}` |  | identity and latest quote |
| `GET /instruments/{ins}/history` | `range=3m\|6m\|1y`, `adjusted` | bars and SMA 20/50 |
| `GET /instruments/{ins}/analysis` |  | score, rank of N, factors, risk, confidence, flags, method version |
| `POST /instruments/{ins}/refresh` |  | refetches that symbol, recomputes the run, returns analysis |
| `GET /rankings` | `industry`, `risk`, `min_confidence`, `min_value`, `sort`, `page`, `size` ≤ 100 | ranked rows |
| `POST /sync` |  | `202` with run id; `409` if one is running |
| `GET /sync/{id}` |  | progress and errors |

Every success has this shape:

```json
{"data": {}, "meta": {"source": "tsetmc via iran-bourse-mcp", "session_date": "2026-12-30",
  "fetched_at": "2026-12-30T13:05:00+03:30", "freshness": "end_of_day", "data_mode": "real"}}
```

`freshness` is `intraday`, `end_of_day`, `stale` or `unavailable`. Nothing is labelled real-time. Errors are `{"error": {"code": "SOURCE_UNREACHABLE", "message_fa": "…"}}` with 400, 404, 409, 422, 502 or 503. Generate the frontend types from the OpenAPI schema.

**Extension (4.1):** adds economic series and event tables and `/api/economy`, `/api/market/context` and `/api/events` endpoints.

## 7. Scoring engine

The score ranks a stock against other eligible stocks on the same date. It is **not a forecast**, and the weights are an untested starting point until the P1 backtest.

**Eligibility.** All must hold, otherwise return `not_scored_reason`:

- at least 120 traded sessions of history;
- traded in at least one of the last 5 market sessions;
- median daily value over the last 20 traded sessions of at least 10 billion rial (configurable).

**Factors**, from adjusted closes unless stated. `n` counts traded sessions.

| Factor | Weight | Raw value | Better when |
| --- | --- | --- | --- |
| Trend | 25 | mean of `close/SMA50 - 1` and `SMA20/SMA50 - 1` | higher |
| Momentum | 30 | mean of the percentiles of the 60-session return ending 5 sessions ago and the 20-session return | higher |
| Industry strength | 10 | 60-session return minus the industry median (industry needs ≥ 5 eligible stocks) | higher |
| Money direction | 15 | `sum(sign(daily return) × value) / sum(value)` over 20 sessions | higher |
| Valuation | 20 | P/E divided by industry median P/E; negative EPS gets percentile 0; missing EPS is missing | lower |

**Normalisation.** Percentile = `100 × (rank - 1) / (n - 1)`, average rank for ties, inverted when lower is better. Momentum’s two percentiles are averaged and used directly.

**Score.**

```latex
S = 50 + \frac{\sum_i w_i (p_i - 50)}{\sum_i w_i}
```

The sum covers available factors. If their weight is under 70, do not score. Each factor’s contribution is `w × (p - 50) / Σw`: positive ones are the pros, negative ones the cons, sorted by size. Rank by `S`, ties by median value.

**Test vector.** Percentiles trend 80, momentum 60, industry 50, money 40, valuation 70 give contributions +7.5, +3, 0, −1.5, +4 and a score of **63**. With valuation missing, the score is **61.25**.

**Risk (0–100, higher is riskier, never part of the score):** 40% percentile of 60-session daily return volatility, 35% percentile of 120-session maximum drawdown depth, 25% inverse percentile of median value. Low < 34, medium 34 to < 67, high ≥ 67.

**Flags:** buy or sell queue (the price may not be executable), RSI14 above 75 or below 25, thin trading, adjustment inside the factor window, stale data. Queue flags come from the server’s estimate, so call them probable.

**Confidence (0–100, never part of the score):** 40% history length (`min(sessions/250, 1)`), 40% share of the last 60 market sessions traded, 20% share of factor weight available. High ≥ 80, medium 60 to < 80, low < 60.

**Explanations** are fixed Persian templates filled with the raw value, percentile and contribution. Example: «روند: قیمت ۶٪ بالاتر از میانگین ۵۰ روزه؛ بهتر از ۸۰٪ سهم‌ها؛ اثر ۷٫۵+».

**Reproducibility:** weights and thresholds live in `scoring/config.yaml`; each run stores its version and hash.

**P1 backtest:** walk forward monthly, score with data up to day *t* only, measure Spearman correlation with the next 20-session return and top-minus-bottom quintile spread, after costs. Exclude valuation (no P/E history). State survivorship bias (today’s universe) and that price-limit queues make some trades impossible. Change weights only on out-of-sample evidence.

**Extension (⁠**3.1): ECO-FR-06 adds closure flags to risk and confidence.

### 7.1 Economic factors and the score

Weights, factors and test vectors above are unchanged. A factor may be proposed for the score only with all of these, recorded in `DECISIONS.md`:

- an economic reason and a stated expected sign;
- walk-forward test on at least 36 monthly periods, using only data published at the time;
- mean rank correlation improved by at least 0.02, positive in at least 55% of periods, and still so without the closure months;
- stated limits and a new config version.

These thresholds are proposed defaults for the owner to confirm. Daily price limits, queues and the short post-closure history may make the test inconclusive; the factor then stays out.

## 8. Frontend and UX

Four pages cover the whole journey.

| Route | Content, top to bottom |
| --- | --- |
| `/` | Data date and sync status; total and equal-weight index; value traded; advancers and decliners; top movers; highest scores with risk beside each |
| `/stocks` | Search, filters, ranking table: symbol, close, change, score, rank, risk, confidence |
| `/stocks/:ins` | Header quote and freshness; chart; score, rank of N; pros and cons; risk and flags; confidence; refresh button |
| `/method` | Formula, weights, eligibility, limits of the data, disclaimer |

**Design system:**

- `<html lang="fa" dir="rtl">`; CSS logical properties (`ms-`, `pe-`) only. Chart containers and number cells use `dir="ltr"`.
- One formatter module: Persian digits, thousands separators, Jalali dates via `Intl` with `fa-IR-u-ca-persian`. Search accepts Persian, Arabic and Latin digits.
- Prices in rial; traded value in billion toman. The unit is always written.
- Neutral surfaces, one accent colour, tokens for light and dark. Gains and losses carry a sign and arrow, not colour alone. Contrast at least 4.5:1.
- Desktop first at 1280 px; at 390 px tables become cards and nothing scrolls sideways.
- Show score, risk and confidence as three separate values. No gauges, confetti or buy/sell badges.

**States, required on every data view:**

| State | What the user sees |
| --- | --- |
| Loading | Skeleton in the final layout |
| No data yet | «هنوز داده‌ای دریافت نشده» and a sync button |
| Source unreachable | Stored data, its date, a warning and retry |
| Stale | Amber badge with the session date |
| Not scored | The specific reason |
| Test mode | Permanent banner «داده آزمایشی» |

**Fixed footer text:** «بورسینو ابزار تحلیلی است و توصیهٔ خرید یا فروش نیست. امتیازها تضمینی برای بازده آینده نیستند.»

**Extension (4.1):** adds a context strip, an `/economy` page, a nominal/real/dollar switch and an event list.

## 9. Errors, security and testing

**Errors and logging:** one exception handler maps domain errors to the API error shape; stack traces go to the log only. JSON logs with request id and sync run id. A symbol that fails during sync is recorded and skipped; more than 10% failures marks the run failed and creates no score run.

**Security:**

- Bind to `127.0.0.1`. The MVP has no login, so do not expose it to a network.
- `POST` requests require the header `X-Boursino: 1`; CORS allows only the dev origin. This stops other web pages from triggering syncs.
- Settings come from `.env` (`IRAN_BOURSE_PROXY`, `BOURSINO_DB`, `BOURSINO_DATA_MODE`, `LOG_LEVEL`). Commit `.env.example` only. Never log the proxy URL with credentials.
- Validate every parameter with Pydantic; use bound SQL parameters; render exchange text as text, never HTML.

**Tests** (write them before the code for adjustment, validation and scoring):

| Level | Covers |
| --- | --- |
| Unit | Adjustment, indicators against hand-computed values, percentiles and ties, the two score test vectors, eligibility, missing factors, Persian normalisation, formatting |
| MCP contract | A fake MCP server over stdio: success, tool error, timeout, crash and restart, malformed JSON, missing field |
| Sync integration | Temporary database: resume after a stop, no duplicates, truncated universe, pre-open snapshot, gateway fallback |
| API | Each endpoint: success, not found, invalid input, stale data |
| Frontend | Vitest for formatters and states; one Playwright journey: overview → search → chart → score → reasons, desktop and 390 px, in fixture mode |
| Live (manual, needs Iran route) | `doctor`; schemas match the models; 5 symbols’ last bar equals tsetmc.com |

Record fixtures from real tool output in phase 1 and label them with capture date. The data server’s repository also holds recorded exchange responses under `tests/fixtures/recorded`, useful for development without access. Both are test data.

**Data correctness check before release:** pick 5 symbols, including one with a recent capital increase and one halted; compare close, volume and date with tsetmc.com and record the result in `PROJECT_STATUS.md`.

## 10. Install and run (Windows 11)

These are the target commands. The agent must make them work and copy the verified versions into `README.md`.

Prerequisites: Git, [uv](https://docs.astral.sh/uv/), Node.js LTS.

```powershell
git clone <your-repo> boursino; cd boursino
Copy-Item .env.example .env        # set IRAN_BOURSE_PROXY if outside Iran

cd backend
uv sync
uv run iran-bourse-mcp doctor      # TSETMC must be reachable
uv run alembic upgrade head
uv run python -m app.cli probe     # one call per required tool
uv run python -m app.cli sync      # first run backfills history

cd ..\frontend
npm ci
npm run build
cd ..\backend
uv run uvicorn app.main:app --host 127.0.0.1 --port 8080
```

Open `http://127.0.0.1:8080`; FastAPI serves the built frontend. For development run `uvicorn --reload` and `npm run dev` with a proxy to `/api`. Tests: `uv run pytest`, `npm test`, `npx playwright test`.

Daily update: press sync in the app or run `python -m app.cli sync` after about 13:00 Tehran time.

| Symptom | Action |
| --- | --- |
| 403 or cannot reach | Check the proxy or location; run `doctor` |
| 429 | Wait two minutes, run sync again; it resumes |
| MCP process does not start under `--reload` | Retry without `--reload` |
| Persian text reversed in the terminal | Display issue only; check the JSON or browser |
| Empty live list before 09:00 Tehran | Expected; the app keeps the last session |

## 11. Phased roadmap

Each phase ends at its gate. Do not start the next until the gate passes.

1. **Phase 0, assess.** Inspect any existing code; check Git, uv, Node; create the context files; install the pinned server; run `doctor` and `list_tools`.
   - Gate: tool list saved, required tools present, network result recorded. If TSETMC is unreachable, say so and get a route before phase 2’s live gate.
2. **Phase 1, prove the data.** Call each tool in section 2 once, plus `price_history` for 5 symbols. Save the outputs as dated fixtures. Time 20 backfill calls and estimate the full run.
   - Gate: every relied-on field confirmed or this spec corrected in `DECISIONS.md`.
3. **Phase 2, foundation and integration.** Scaffold, config, logging, migrations, MCP client and adapter, validation, adjustment, sync CLI.
   - Gate: contract and sync tests pass; a live sync stores the universe and history.
4. **Phase 3, first vertical slice.** API and pages for search, stock detail and chart.
   - Gate: a real symbol goes from search to chart with correct date and source.
5. **Phase 4, scoring.** Factors, risk, confidence, explanations, score runs, rankings, filters, overview page.
   - Gate: test vectors pass; two runs on the same data are identical; contributions reconcile.
6. **Phase 5, UX.** All states, responsive layout, RTL review, accessibility, `/method`.
   - Gate: screenshots at 1280 and 390 px reviewed for each page and state.
7. **Phase 6, validate.** Full test run, live checks, data correctness check, fix defects.
   - Gate: all tests pass and results are recorded.
8. **Phase 7, deliver.** Clean clone, follow `README.md` exactly, report limitations and P1 next steps.
   - Gate: section 12 is fully checked.

**If the budget runs short,** cut in this order: dark theme, mobile card polish, `/rankings` filters, overview movers. Never cut validation, freshness labels, tests or explanations. Phases 0 to 3 alone are a usable data viewer.

**Extension (11.1):** build the economic MVP stage after Phase 4 and before Phase 5, gated on the acceptance checks in 3.1.

### 11.1 Economic feature stages

| Stage | Contents | Factors |
| --- | --- | --- |
| MVP | ECO-FR-01 to 07, 10, 11; ECO-NF-01 to 03 | F01–F08 |
| Phase 2 | ECO-FR-08, 09, 12 | F09–F16 |
| Future | Sensitivities, regimes, lead-lag, what-if scenarios | F17–F21 |

The MVP stage comes after the baseline roadmap’s Phase 4, so the core journey ships first. If the dollar or CPI source is unavailable, the matching views show “unavailable” and the baseline acceptance criteria still apply.

## 12. Acceptance criteria, Definition of Done and risks

**Acceptance criteria:**

- [ ] A clean Windows 11 clone runs using only `README.md`.
- [ ] A live sync covers at least 95% of the universe returned by `market_watch`; every miss is listed.
- [ ] A second sync on the same day adds no duplicate rows.
- [ ] With the source blocked, pages show stored data marked stale, and no invented values.
- [ ] 5 sampled symbols match tsetmc.com on close, volume and date.
- [ ] Stored-data API reads answer within 1 s on the development machine.
- [ ] Scoring the universe takes under 30 s.
- [ ] Every scored stock shows score, rank of N, factors, risk, confidence, date and method version.
- [ ] Every unscored stock shows a reason.
- [ ] The Playwright journey passes at both widths.

**Definition of Done:** all boxes above ticked with evidence in `PROJECT_STATUS.md`; all tests pass; the app starts and the frontend, backend and MCP server communicate; test data is visibly separate; known limitations are written down. Anything blocked by the network or source is reported as not done, with the exact error.

**Risks:**

| Risk | Effect | Response |
| --- | --- | --- |
| No route to TSETMC | No real data; MVP cannot be accepted | Iran machine or proxy, confirmed in phase 0 |
| Unofficial endpoints change | Sync breaks | Pinned commit, schema checks, stored data; upgrade deliberately |
| Rate limiting or slow backfill | Long first run | One call at a time, resumable |
| Inferred adjustments are wrong | False trend and momentum | Cross-check, adjustment flag, raw toggle |
| Unvalidated weights | Users over-trust the ranking | Visible method and confidence; P1 backtest |
| Public release of rankings may need a licence | Legal exposure | Get legal advice before anyone else uses it; not checked here |
| Exchange data reuse terms | Limits on redistribution | Check before hosting publicly |

**Decisions for the owner** (defaults apply until answered):

- [ ] Where will the backend run? Default: your Windows machine with an in-Iran route.
- [ ] Personal use or public product? Default: personal, localhost only.
- [ ] Include the Fara base market or funds? Default: no.

**Extension:** releases that include economic features must also pass the matching checks in 3.1.

### 12.1 Traceability of economic requirements

Acceptance criteria are in 3.1.

| Requirement | Factors | Reason | Source | Feature |
| --- | --- | --- | --- | --- |
| ECO-FR-01 | All | Audit and no look-ahead | All providers | Data layer |
| ECO-FR-02 | F01, F02 | Two-rate economy | FX provider, IME rate | Overview, economy page |
| ECO-FR-03, 04 | F03, F01 | Nominal gains mislead | CPI import, FX | Stock page, history, portfolio |
| ECO-FR-05 | F04, F05, F08 | Market health | MCP | Overview, sectors |
| ECO-FR-06 | F06 | Disrupted series | MCP, events | Risk, confidence |
| ECO-FR-07 | F07, F01 | Rival assets | MCP, FX | Cross-market view |
| ECO-FR-08 | F01, F07, F08 | Sector exposure | Stored series | Sector analysis |
| ECO-FR-09 | F14, F15 | Discrete shocks | Manual with links | Stock page, overview |
| ECO-FR-10, 11 | All | Unreliable and manual sources | Providers, CSV | All economic views |
| ECO-FR-12 | F09–F11, F16 | Deeper company and rate context | MCP | Stock and economy pages |
| ECO-NF-01 | F06 | Rules change | Exchange notices | Sync, calendar |
| ECO-NF-02 | All | Valid history | Stored series | Analytics, backtest |
| ECO-NF-03 | All | Safe input and keys | Configuration | API |

# Economic factor research

Iran is in a regime of very high inflation, a wide exchange-rate gap and war disruption, so **nominal price trends alone will mislead**. The additions therefore put real and dollar returns, market disruption and dated context first. They do not change the stock score.

## Current conditions (as of 31 December 2026)

| Condition | What was found | Why it matters to the product | Evidence |
| --- | --- | --- | --- |
| Inflation | 94.9% year on year, attributed to the Statistical Center of Iran; the month was not stated | A nominal gain can be a real loss | [Iran International, 29 Dec](https://www.iranintl.com/en/202612296287) |
| Exchange rates | Official 2,076,584 and open market 2,999,000 rial per dollar, a 44% gap | Two dollar prices drive revenues and costs differently | [AlanChand, 31 Dec](https://alanchand.com/en/iran-official-exchange-rate) |
| Market closure | 80 days shut; reopened 19 May 2026 under curbs, with 42 major firms still suspended | Gaps in every price series; windows that span them are distorted | [Iran International, May](https://www.iranintl.com/en/202605198001) |
| Geopolitics | Iran is demanding an end to sanctions and a US naval blockade before talks | Export, import and event risk | [Iran International](https://www.iranintl.com/en/202612285828), headline only |
| Energy supply | Winter gas shortage with factory shutdowns reported | Output risk for gas- and power-intensive firms | [Iran International](https://www.iranintl.com/en/202612070975), headline only |
| Trading hours | A 29 December report headline says hours were extended | **May make the spec’s 09:00–12:30 session outdated** | [Tejarat News](https://tejaratnews.com/%D9%BE%D8%A7%DB%8C%D8%A7%D9%86-%D8%A8%D9%88%D8%B1%D8%B3-%D8%A7%D9%85%D8%B1%D9%88%D8%B2-%D8%B3%D9%87%D8%B4%D9%86%D8%A8%D9%87-8-%D8%AF%DB%8C-1405-%D8%AC%D9%87%D8%B4-408-%D9%87%D8%B2%D8%A7), headline only, page not opened |

“Headline only” means the article body was not read. Confirm those points before relying on them.

## How these reach listed companies

These are economic hypotheses to test, not measured results.

- **Currency:** a weaker rial tends to raise rial revenue of exporters (petrochemicals, metals, mining) and raise costs of import-dependent firms (pharma, autos, food). Price controls and forced currency sale at the official rate can cancel the gain.
- **Inflation and rates:** inflation lifts nominal sales and inventory values; higher yields on safe assets pull money from shares and raise financing costs, hitting leveraged firms.
- **Asset competition:** gold, currency and fixed-income funds compete with shares for household money.
- **State decisions:** feed-gas and fuel prices, mining royalties, export duties and administered selling prices can move a whole industry’s margin.
- **Physical disruption:** war damage, blockade, gas and power cuts and suspensions hit volume, whatever prices do.

## Factor prioritization matrix

Core means high value and obtainable now. Important needs more data work. Advanced needs history or sources not yet in hand. Sources for each ID are in the next table. “Effect” is the hypothesis to test.

| ID and factor | Group | Meaning | Expected effect | Most exposed | Priority and reason |
| --- | --- | --- | --- | --- | --- |
| F01 Open-market USD/IRR: change, volatility | Currency | Depreciation expectations | Mixed; up for exporters | Exporters, importers | Core: main price anchor |
| F02 Official rate and gap to open market | Currency | Rate firms may actually receive | Wider gap can squeeze exporters | Exporters, subsidised importers | Core: changes the meaning of F01 |
| F03 CPI inflation | Monetary | Purchasing power | Nominal up, real unclear | All | Core: needed for real returns |
| F04 Market-wide retail net flow | Market | Money entering or leaving | Short-term pressure | All, small caps most | Core: available from the exchange |
| F05 Breadth, value traded, equal against total index, concentration | Market | Health of a move | Narrow rallies are fragile | All | Core: computed from existing data |
| F06 Closures, suspensions, limit and hour changes | Market | Tradability | Higher risk, gaps | All | Core: data is wrong without it |
| F07 Domestic gold (exchange funds, coin certificates) | Gold | Rival asset and hedge | Competes for money | Market-wide | Core: exchange-traded, no new provider |
| F08 Industry indices, relative strength | Market | Sector rotation | Describes, not predicts | By industry | Core: daily history exists |
| F09 Treasury-bill yield | Monetary | Safe nominal return | Higher yield, lower valuations | Leveraged firms, high P/E | Important: yield must be computed |
| F10 Domestic commodity trades and auction premium | Commodity | Realised selling prices and demand | Up lifts producer margins | Steel, copper, petrochemicals, cement | Important: needs symbol mapping |
| F11 Monthly sales and export share | Company | Real revenue and currency exposure | Firm-specific | All manufacturers | Important: Codal parsing, captcha limits |
| F12 Brent oil, global metals | Global | Export price reference | Up helps exporters, if exports flow | Refiners, petrochemicals, metals | Important: blockade weakens the link |
| F13 Global gold and domestic premium | Gold | Local demand for hedges | Premium signals stress | Market-wide | Important: needs a verified source |
| F14 Gas and power restrictions | Policy | Lost output | Down | Steel, cement, petrochemicals | Important: events, no clean series |
| F15 Policy, budget, sanctions and war events | Policy | Discrete shocks | Either way | Named industries | Important: curated by hand |
| F16 Fixed-income fund returns and assets | Flows | Where household money goes | Inflows compete with shares | Market-wide | Important: check history depth |
| F17 Money supply growth | Monetary | Slow inflation driver | Lagged, uncertain | All | Advanced: monthly, published late |
| F18 Producer price inflation | Monetary | Input costs | Margin pressure | Manufacturers | Advanced: overlaps F03 and F10 |
| F19 Budget deficit and bond issuance | Fiscal | Future inflation and yields | Uncertain | Banks, all | Advanced: irregular data |
| F20 Inflation expectations proxy (from F09, F01) | Monetary | Forward view | Uncertain | All | Advanced: a model, not data |
| F21 Rolling sensitivities and market regimes | Analysis | Changing relationships | Context only | By industry | Advanced: needs long stored history |

## Excluded

| Factor | Reason |
| --- | --- |
| Euro, dirham and other currencies | Move largely with the dollar rate here; duplicate F01 |
| Crypto prices | No established channel to listed earnings |
| Global equity indices | Limited capital mobility weakens the link |
| News and social sentiment | No reliable, licensed Persian source; hard to validate |
| Housing prices | Late and irregular; little use at this stage |
| GDP and unemployment | Too slow and lagged for a daily tool |

## Data sources and feasibility

The existing MCP server covers most Core factors. **The new external needs for the MVP are open-market dollar history and CPI.** “Source read” means seen in the server’s code, not run.

| Factors | Source and access | Status | Frequency and history | Concerns |
| --- | --- | --- | --- | --- |
| F04 | MCP `screen_stocks` flow columns (all symbols); `real_legal_flow` (per symbol) | Source read; column names to confirm | Daily | Today’s values are estimated |
| F05, F08 | MCP `market_overview`, `indices`, `index_history`, stored bars | Source read | Daily; index history since 2008 | Closure gaps |
| F06 | MCP `trading_status`, `supervisor_messages`, `market_status`, plus manual events | Source read | As events happen | Built-in calendar and hours can lag changes |
| F07 | MCP `market_watch`, `price_history` for gold funds and coin certificates | Feed source read; history for these to confirm | Daily | Fund price can differ from asset value |
| F02 | MCP `commodity_market(view="summary")` returns the dollar rate IME displays; [AlanChand](https://alanchand.com/en/iran-official-exchange-rate) shows Central Bank rates | Source read; which rate IME shows must be confirmed | IME gives only the newest two days: store daily | Several official rates |
| F01 | [AlanChand](https://alanchand.com/en/iran-official-exchange-rate): daily history under CC BY 4.0 with credit and link; live rates need its Price API | Page checked; file format, depth, API price and terms unverified | Daily | Private provider, unofficial market |
| F01, F07 alternative | [TGJU](https://www.tgju.org/form/api): web service by order | Terms and price unverified; the page requires written consent to copy content | Unknown | Do not scrape |
| F03, F17, F18, F19 | Statistical Center of Iran and Central Bank publications; manual CSV import | No API verified | Monthly or irregular | Publication delay, revisions, access from abroad |
| F09 | MCP `market_watch` bond rows and `price_history`; yield computed from price and maturity | Feed source read; maturity field to confirm | Daily | Thin trading |
| F10 | MCP `commodity_market`, `energy_market` | Source read | Trading days, by date range | Sub-market excluded; product-to-company mapping |
| F11 | MCP `monthly_activity`, `financial_statements` | Source read | Monthly and quarterly | Codal captcha and templates |
| F12 | [World Bank Pink Sheet](https://www.worldbank.org/commodities) monthly files | Availability seen in search; licence unverified | Monthly | Too slow for daily use |
| F13 | No source selected | Unverified |  | Needed before F13 is built |
| F14, F15 | Curated event register with a link per event | Manual | Irregular | Curator bias, omissions |
| F16 | MCP `fund_ranking` | Source read; returns current figures | Daily if stored | History only from the day storage starts |

**Source conflicts:** one primary source per series. A second source is stored separately and never merged into the same series. A gap of more than 3% between two dollar sources on a day raises a warning.

**Licensing:** confirm each provider’s terms before showing its data to anyone else.

## Change report

The specification tab was only added to: new subsections 3.1, 4.1, 7.1, 11.1 and 12.1, and short notes at the end of sections 1, 2, 6, 7, 8, 11 and 12. No existing requirement, weight or formula was edited or removed. No application code exists yet to inspect; the baseline is the specification and the data server’s source.

| Point of tension with the baseline | How the additions handle it |
| --- | --- |
| Session hours of 09:00–12:30 may have changed | ECO-NF-01 makes hours configurable and requires checking them; the baseline text stays |
| Return windows can span the 80-day closure | ECO-FR-06 flags them in risk and confidence; the score formula stays |
| Universe is ordinary shares only | Gold funds and treasury bills are stored as reference series and never scored |
| No fallback source in the MVP | Still true for exchange data; the dollar and CPI providers are separate, optional adapters |
| Price forecasts are out of scope | Scenario tools are Advanced and limited to stated what-if arithmetic |

## Limits of this research

- No empirical study’s findings were read, so no factor’s effect on Tehran stocks is established here. The one paper tried was blocked by a bot check.
- Several Iranian news pages could not be opened. Budget 1406 details, current deposit rates and treasury yields are therefore not reported.
- No data source was called or downloaded from.
- Conditions are changing quickly. Re-check the table of current conditions before building.

## Sources

- [Iran’s inflation, 29 December 2026](https://www.iranintl.com/en/202612296287)
- [Exchange rates and reuse terms, AlanChand](https://alanchand.com/en/iran-official-exchange-rate)
- [Exchange reopening, May 2026](https://www.iranintl.com/en/202605198001)
- [TGJU web service form](https://www.tgju.org/form/api)
- [iran-bourse-mcp](https://github.com/msmahdinejad/iran-bourse-mcp)
