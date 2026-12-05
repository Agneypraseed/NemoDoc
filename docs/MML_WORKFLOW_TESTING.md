# Mathematics for Machine Learning evaluation

Select the original book in Agent, approve its snapshot, and **Export approved workspace** to ignored `output/mml-tests/source.json`. Set `MML_SNAPSHOT_PATH` to that file. The harness supplies synthetic notes rather than using personal study history.

## Stress test with a scripted provider

Use a dedicated loopback PostgreSQL UTF8 database whose name ends in `_test`. Set `TEST_DATABASE_URL` to the migration/owner role and `TEST_READ_DATABASE_URL` to the restricted reader. Give parallel verification processes separate databases.

```powershell
npm run test:mml:stress
```

The report is written under `output/evaluations/`. See the [stress test](../tests/mml-stress.integration.ts) for workload and limits.

## Opt in to live evaluation

```powershell
$env:MML_BACKEND='json'
$env:NEMODOC_LIVE_EVAL='1'
$env:EVAL_CASE='study-01'
try { npm run eval:mml } finally { Remove-Item Env:NEMODOC_LIVE_EVAL }
```

Use a separate disposable PostgreSQL database for the full matrix. Set `MML_REPORT_NAME` to preserve an earlier report. Summarize structural checks, call counts and review notes with:

```sh
node --import tsx scripts/summarize-mml.ts input.json output.md
```

For browser verification, build the frontend and set `NEMODOC_MML_BOOK` to the approved local PDF. Set `NEMODOC_MML_RESEARCH_LIVE=1` for `npm run test:e2e -- research-team-live.spec.ts`, or `NEMODOC_MML_WORKFLOWS_LIVE=1` for `npm run test:e2e -- mml-workflows-live.spec.ts`. Adding `NEMODOC_LIVE_SYNTHETIC=1` selects a public synthetic PCA fixture. Live calls incur provider charges and share selected source text. [Recorded measurements and manual content review](MML_EVALUATION_RESULTS.md)

The **2026-10-22** browser run used the actual 417-page book. Two researchers completed in parallel, then a reviewer produced the synthesis, using 13 model calls including planning. Manual review found overbroad whole-book absence claims and imprecise model-written page descriptions despite valid stored page mappings.
