# MML workflow acceptance and stress testing

These commands exercise real MML book text without checking the book, user notes, secrets or raw evaluation outputs into Git. Keep the original PDF in ignored `data/mml-book.pdf`. For API/model tests, select only the MML source in Agent, approve its snapshots, then use **Export approved workspace** and save that export in ignored `output/mml-tests/source.json`. The harness replaces notes with clearly labeled synthetic basis/norm notes; it does not use personal study history.

Use dedicated PostgreSQL 17 **UTF8** databases whose names end in `_test`, with a restricted reader role. Give the stress suite, live evaluations and browser test separate databases. They each own a worker and must not consume one another's queues. Never point them at the real app database. The runner refuses non-loopback databases and names without the test suffix.

PowerShell example (replace credentials with your test-only values):

```powershell
$env:MML_SNAPSHOT_PATH='output/mml-tests/source.json'
$env:TEST_DATABASE_URL='postgresql://OWNER:PASSWORD@127.0.0.1:5432/mml_stress_test'
$env:TEST_READ_DATABASE_URL='postgresql://agent_reader:PASSWORD@127.0.0.1:5432/mml_stress_test'
npm run test:mml:stress
```

This uses a **scripted model** with the real HTTP API, 417-page MML snapshots, two clearly synthetic research-paper excerpts, PostgreSQL transactions and local TLS SMTP. It exercises eight notebooks split between both workflows, 16 parent runs, 16 scheduled runs, concurrent full snapshot refreshes, active-run rejection, competing edits, stale approval rejection, 256 duplicate approval requests, different-key conflicts, rejection, revocation and repeat email dispatch. It records latency for measured API operations in ignored `output/evaluations/mml-stress.json`. These measurements describe this local workload, not general capacity or live model accuracy.

For a live MML model run without a disposable PostgreSQL database, use an isolated JSON fixture file. This still calls the configured Nemotron model; it does not use the production workspace:

```powershell
$env:MML_SNAPSHOT_PATH='output/mml-tests/source.json'
$env:MML_BACKEND='json'
$env:NEMODOC_LIVE_EVAL='1'
$env:EVAL_CASE='study-01'
npm run eval:mml
```

The report and temporary JSON workspace stay under ignored `output/evaluations/`. The runner sends only the selected excerpts and synthetic notes/quiz records needed for this case to the saved model connection. Factual accuracy and citation support still require manual review.

For a full live matrix against PostgreSQL, select a separate database and explicitly opt in:

```powershell
$env:TEST_DATABASE_URL='postgresql://OWNER:PASSWORD@127.0.0.1:5432/mml_live_test'
$env:TEST_READ_DATABASE_URL='postgresql://agent_reader:PASSWORD@127.0.0.1:5432/mml_live_test'
$env:NEMODOC_LIVE_EVAL='1'
npm run eval:mml
# Keep another report when comparing revisions:
$env:MML_REPORT_NAME='mml-live-final.json'
# Optional focused rerun (research is exercised separately with a two-paper fixture):
$env:EVAL_CASE='study-01,study-09,security-04'
npm run eval:mml
```

The current MML batch has 24 cases: 16 study runs (eight format/progress combinations repeated twice) and eight adversarial/missing-evidence cases. The separate credential-free evaluation suite has 40 cases: 16 study cases, 16 two-paper research cases, and eight boundary cases. The research paper passages are marked synthetic test fixtures and are not copies of the PLOS PDFs. Each successful run is edited, then approved concurrently eight times; the live MML runner checks one receipt and expected material/review records. No saved SMTP settings are loaded. Fake quiz attempts are explicitly labeled synthetic. Structural passes check completion, requested action kind, reference integrity, SQL/document reads, proposal round trips, approval idempotency and absence of premature actions. **They are not factual accuracy or semantic citation support.** Full model outputs and provider response metadata remain in ignored `output/evaluations/mml-live.json`; inspect claims against the cited excerpts before publishing quality scores.

## Current live browser journeys

Build the frontend and explicitly authorize transmission of chosen source excerpts and model charges. The journeys use isolated JSON storage and the saved Nemotron connection. They retain browser videos, reports and traces under ignored output directories.

```powershell
npm run build
$env:NEMODOC_MML_BOOK='D:\path\to\mml-book.pdf'
$env:NEMODOC_MML_RESEARCH_LIVE='1'
npm run verify:agents -- research-team-live.spec.ts
```

The team journey imports the PDF, approves extracted text through **Sources & files**, enters a question in **Research**, permits **Automatic team**, verifies completed specialists and citations, saves and downloads the report and verifies its save marker after reload.

For **One agent**, set `NEMODOC_MML_WORKFLOWS_LIVE=1` and run `npm run test:e2e -- mml-workflows-live.spec.ts`. Set `NEMODOC_LIVE_SYNTHETIC=1` alongside either opt-in flag to generate a public two-page PCA fixture. This still calls the paid provider. Each journey requires its own explicit opt-in flag.

The old fixed-plan routing, recovery-directory and multi-database browser modes have been retired with the legacy composer. Mathematical claims and source support require manual review.

## Evaluation summaries

Run `node --import tsx scripts/summarize-mml.ts input.json output.md` to validate one result for every current case and summarize recorded structural checks, calls, latency and manual review. The default destination is ignored `output/evaluations/mml-summary.md`. Provider and backend appear only when recorded. Prior results remain in the dated [evaluation archive](MML_EVALUATION_RESULTS.md).

## Historical live research run — 2026-10-22

The live journey passed with the actual 417-page MML PDF and `nvidia/Nemotron-3_5-Lightning` through the saved Nebius connection. Two researchers worked concurrently, then the critical reviewer produced the synthesis. The researchers used five/four model calls and three source-read actions each; the reviewer used three model calls and two source-read actions. All three completed with findings and citations. The trace recorded overlapping researcher spans, subsequent reviewer execution, and 12 research calls (13 including planning). The browser observed both researchers working, opened the recorded findings and trace, navigated a supporting local PDF page, and recovered the completed report after reload. No browser errors were recorded. Evidence remains local under `output/mml-research-live-zKA7eX/`.

The live run exposed two fixed workflow issues: agents could consume every call on retrieval without producing a report, and inference waits were mislabeled as requiring user input. Research now reserves report/repair turns inside the existing call budget and displays inference as active work with its specific waiting stage.

This is execution and persistence evidence, not an accuracy score. Manual inspection still found overbroad whole-book absence claims and inconsistent model-written page/reference descriptions. The UI's citation buttons use the stored source/page mapping; syntactically valid references do not guarantee that every generated claim or quotation is supported. Review the original passages before relying on the research report. The original PDF, excerpts, model output, credentials, screenshots and recordings are not committed.

Run `npm run verify`, `npm run test:postgres` with a disposable database, and `npm run test:e2e` for current engineering checks. Hosted CI and container startup have their own workflow jobs.
