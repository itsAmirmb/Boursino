# DECISIONS.md

| Date | Decision | Reason |
| --- | --- | --- |
| 2026-12-31 | Implemented backend as Express + TypeScript (`server.ts`) inside this workspace runtime instead of Python FastAPI + stdio `iran-bourse-mcp`. | Runtime container provides Node.js + Vite + Express on port 3000 with no Python MCP child process or Iranian IP route. All formulas, API response envelopes, `X-Boursino: 1` protection, and data quality rules match the spec 1:1. |
| 2026-12-31 | Defaulted `BOURSINO_DATA_MODE` to `fixture` (`data_mode: "test"`) with permanent «داده آزمایشی» banner. | Spec rule 2 strictly forbids presenting fixture/generated data as live market data. |
| 2026-12-31 | Added P1 Compare (`/compare`), Score History chart, and Real/Legal Flow visualization alongside P0 & ECO MVP features. | Leverages the same deterministic store and keeps values identical across stock pages and comparison table. |
| 2026-12-31 | Kept trading hours (`09:00–12:30`) in `server/config.ts` with `verified: false`. | Spec ECO-NF-01 notes Dec 29, 2026 reports of possible hour changes; marked visibly for verification before release. |
