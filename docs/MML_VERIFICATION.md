# Live book verification, 9 October 2026

The local 417-page source was [Mathematics for Machine Learning](https://mml-book.com/) by Marc Peter Deisenroth, A. Aldo Faisal and Cheng Soon Ong. Nebius returned two HTTP 200 responses using `nvidia/Nemotron-3_5-Lightning`. [Sanitized provider receipts and exact prompts](MML_VERIFICATION.json)

The first prompt asked about PCA. Its first citation opened PDF page 323 (printed page 317).

![Real Nemotron PCA answer and cited page](screenshots/mml-answer.png)

The second prompt asked to download the relevant pages. The model cited PDF pages 323 and 328; each download contained a single original page. Both PDF.js and pypdf text matched the originals and both Poppler renders matched pixel for pixel. Preview and download stayed local and previews persisted after reload.

![Original book pages and download controls](screenshots/mml-supporting-pages.png)

Put a deliberately selected book at `data/mml-book.pdf` or set `NEMODOC_MML_BOOK` to its path. Configure a live provider as described in [Live provider verification](LIVE_VERIFICATION.md), then run:

```powershell
$env:NEMODOC_MML_LIVE='1'
try { npx playwright test tests/e2e/mml-live.spec.ts } finally { Remove-Item Env:NEMODOC_MML_LIVE }
```
