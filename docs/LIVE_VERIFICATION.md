# Live provider verification

Use original synthetic material or a file you have explicitly chosen to share with the configured provider. Live tests make billable requests. Browser traces and result excerpts stay in ignored output directories.

## Public research

Set `NEBIUS_API_KEY` in ignored `.env` or the process environment, save and test the public web connection, and install Chromium. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` when using a specific installed browser.

```powershell
$env:NEMODOC_RESEARCH_USE_CASES_LIVE = '1'
try { npm run verify:research:live } finally { Remove-Item Env:NEMODOC_RESEARCH_USE_CASES_LIVE }
```

Add `-- mcp-use-case-live.spec.ts` to run the Hub/arXiv comparison, watch and public HTTPS connector test. The tests print their evidence directories under `output/research-use-case-*`.

## Notebook and study

```powershell
$env:NEMODOC_LIVE = '1'
try { npx playwright test tests/e2e/live.spec.ts } finally { Remove-Item Env:NEMODOC_LIVE }
```

For Mathematics for Machine Learning, see the [live book results](MML_VERIFICATION.md) and [evaluation commands](MML_WORKFLOW_TESTING.md).

On **2026-10-08**, a real Nebius run cited a two-page original learning fixture, generated a quiz, used explicitly approved progress memory and saved a scheduled follow-up result after the browser closed. Qwen embeddings and MiniCPM vision/OCR also ran in that historical setup. Reranking was untested in that sample. The current model and feature settings come from the running app.
