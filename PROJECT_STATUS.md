# PROJECT_STATUS.md

**Current state:** Full-stack Boursino MVP implemented on Node/Express + React 19 + TypeScript + TradingView Lightweight Charts v5 (test/fixture mode).

## Done
- Pure deterministic scoring engine (`server/scoring.ts`) matching weights (25/30/10/15/20), eligibility rules, tie-averaged percentiles, missing-factor rescaling (`Σw < 70`), contribution reconciliation (`Σ = S − 50`), separate Risk and Confidence scores, and Persian explanation templates.
- Backwards price adjustment (`server/adjust.ts`) preserving raw volumes; SMA20, SMA50, RSI14 on traded sessions only.
- Data validation & quarantine (`server/quality.ts`) for OHLC invariants, non-negative volume/value/trades, duplicate detection, and `<50%` snapshot / `tse-gateway` protection.
- Economic context engine (`server/analytics.ts`): open vs official USD gap, real & USD return basis (`(1+r)/(1+π)−1`, `(1+r)/(1+fx)−1`), strict CPI non-extrapolation, >10 calendar-day closure gap exclusion, rolling 60-session Spearman correlation (`min n = 40`), point-in-time revision selection, and line-numbered CSV validation.
- Persian RTL web app with `/` (Overview), `/stocks` (Search & URL-persisted filters), `/stocks/:ins` (Chart, adjusted/raw, nominal/real/USD, score breakdown, flags, score history, money flow), `/economy` (FX, cross-market vs gold, Spearman correlations, CSV import, source-verified events), `/compare` (2–4 symbols), and `/method` (formula, live self-tests, quarantine log).
- All 13 automated unit tests passing (`npm test`).

## Blockers / Unverified
- **Live TSETMC access:** `iran-bourse-mcp` (Python) and an Iranian IP / `IRAN_BOURSE_PROXY` are not available inside this container. Data is strictly served in `data_mode: "test"` with the permanent «داده آزمایشی» banner.
- **Trading hours (ECO-NF-01):** Kept configurable in `server/config.ts` (`09:00–12:30`, `verified: false`) pending confirmation against an official exchange notice.

## Next Steps
- Deploy or run locally with an Iranian network route / `IRAN_BOURSE_PROXY` and connect the `iran-bourse-mcp` stdio adapter.
- Verify 5 live symbols against `tsetmc.com` and run P1 walk-forward backtest before modifying default weights.
