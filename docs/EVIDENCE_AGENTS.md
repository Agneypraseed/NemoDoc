# Evidence-based notebook agents

Open **Agent → Research** and enter a request. **Automatic team** permits the lead to delegate notebook or web research. **One agent** uses a single conversation. The lead produces the cited report.

## Start research

1. Open **Sources & files → Choose notebook sources**. Select documents or notes, review the permission statement and save source permissions. This stores extracted text locally and permits retrieved passages to be sent to the configured model.
2. Write the request and edit **Agent instructions**. Automatic team also provides specialist instructions. Role defaults are saved in this browser.
3. Select sources or upload a text file. Public web access requires a tested search connection and explicit task permission. Select additional file, memory, scheduling or delivery permissions as needed.
4. Choose **Start research**. Dashboard shows agent activity, tool inputs, evidence, model usage and findings.
5. Open the report, follow its citations, download it or **Save report to Notes**. The save marker survives reload and ZIP backup/restore.
6. Use **Tasks & schedules** to pause, resume, cancel or run saved jobs.

The [agent architecture](AGENT_ARCHITECTURE.md) describes the shared runner. Keys remain in server settings and are redacted from exports. Validate important claims against original passages.

## Existing proposals and reports

Dashboard retains historical revision plans, synthesis proposals and fixed-team reports. **Inspect → Open findings & actions** opens their evidence, editable proposal actions, approval controls, downloads and Studio imports. Stable material IDs preserve repeated-import behavior. Team reports support saving to Notes and reusing their request in the current Research form.

The backend retains revision/synthesis and fixed-plan APIs for integrations and regression coverage. The application creates new requests through Research.

Approval requires the current proposal revision and selected actions. Editing invalidates previous approval data. Email approval shows its fixed recipient and message. SMTP acceptance records submission to the mail server. An uncertain delivery requires inspecting the destination before another send.

## Local Docker setup

Install Docker with Compose. Add local `.env` values for `POSTGRES_PASSWORD` and `AGENT_READ_PASSWORD` using long URL-safe random passwords. Compose also reads the Nebius and NVIDIA connection variables listed in `.env.example`. Keep `.env` out of Git.

```sh
docker compose up --build
```

Open http://127.0.0.1:3001. PostgreSQL 17 uses a named volume and publishes only loopback port `55433`; keep the separate test cluster on `55432`. Compose waits for database health; the app runs numbered, checksummed migrations and validates the read role before listening. `HOST=0.0.0.0` is container-only; the host published port stays loopback. Named volumes preserve database and connection settings. Original browser notebooks belong to the browser origin: use the existing ZIP backup/import to transfer between development and Docker origins. Never run `docker compose down -v` unless intentionally deleting these server volumes.

Without `DATABASE_URL`, normal `npm run dev` continues using `data/workspace.json`; traces are kept in `data/agent-traces.jsonl` and shown as persistence-degraded. With PostgreSQL, configure `DATABASE_URL` (owner/migrations) and `AGENT_READ_DATABASE_URL` (separate non-superuser read role). Trace writes use a separate pool and tables; evidence-query tools receive no trace-table privileges. The local JSONL spool replays events idempotently after a database outage. `npm run db:migrate` applies migrations and grants only the three agent read views to the reader. Create that reader as a `LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT` role first. The app rejects a superuser, writable reader, or reader with access to trace tables. Use a dedicated database, not an unrelated production database.

## Import and backups

**Export approved workspace** exports explicitly shared data. Import approved evidence into PostgreSQL with:

```sh
npm run db:import -- path/to/agent-workspace.json
```

The import is explicit and idempotent, preserves the original file, validates sources/references/quiz answers, and never replays deliveries, approvals or runs. A JSON workspace container (`data/workspace.json`) is also accepted. To explicitly migrate already-approved legacy source/note snapshots use `npm run db:import -- --legacy-approved data/agent.json`. Legacy textual progress is not converted into scored quiz attempts, and old tasks, plans, runs, materials and delivery records remain available through the existing agent implementation and original JSON file. Browser ZIP backups remain independent and backward compatible.

Run imports while the app worker is stopped. The importer preflights the entire file against a copy of current target notebook state, including references, immutable attempts and notebook scope, before writing any evidence. Each notebook snapshot and quiz attempt is then committed individually. A database or filesystem failure during these commits can leave earlier items imported. Preserve the input and rerun the same file after resolving the failure. Validation failures detected in preflight leave target evidence untouched.

Back up PostgreSQL separately:

```sh
docker compose exec -T db pg_dump -U nemodoc -d nemodoc -Fc > workspace.dump
# Restore to a fresh, deliberately chosen database, not over a running workspace:
docker compose exec -T db pg_restore -U nemodoc -d restored_notebook --no-owner < workspace.dump
```

Create the restore database first and provision the reader there; set the two URLs to it, run migrations/role checks, and inspect records before scheduling work. Back up connection settings from the app volume securely; these contain secrets and must not enter Git. Browser ZIP backups preserve originals, annotations and local Studio artifacts, not the PostgreSQL server.

## Implementation guide

Run traces are retained until explicitly deleted. In **Agent → Dashboard → Activity retention**, choose **Delete activity…** and confirm deletion for the current notebook. This removes its trace events, captured excerpts and spans for every date from PostgreSQL and the local spool. Finish or cancel active work first. Personal task records, source permissions, browser notes and study materials have separate controls. Database and filesystem deletion share a retryable operation. If storage fails during deletion, retry after restoring access. Existing database backups and exported trace files require separate deletion.

Historical dashboard ranges are filtered before pagination. The dashboard reports truncation above 5,000 runs or 100,000 relevant events. Legacy metrics return a completeness indicator above 10,000 runs or 100,000 relevant events. The local spool is parsed only after a file change and indexed by notebook and trace for subsequent reads.

`src/workspace-types.ts` defines strict tool/API contracts. `server/workspace/repository.ts` supplies JSON and PostgreSQL implementations; `service.ts` owns snapshots, immutable attempts, proposal revisions and approvals; `read-tools.ts` enforces scoped SQL/retrieval reads; `worker.ts` owns workflow lifecycle, recovery and SMTP dispatch; `server/agent-runner.ts` supplies OpenAI Agents SDK execution with bounded inference and application validation; `evidence.ts` validates references; `routes.ts` exposes the scoped API. `ConversationComposer.tsx` extracts the current composer markup without changing its design.

The normalized schema stores notebooks → sources → pages, notes → source/page references, and quiz attempts → per-question snapshots → source/page references. Foreign keys keep scope explicit. Run steps and action lifecycle columns are relational; evolving model/action payloads use JSONB. SQL tools query read views with parameterized filters and a separate restricted reader. The server binds notebook, source and note selection; the model gets neither arbitrary SQL nor a notebook selector. Returned aggregates include filters and contributing attempt IDs, and note dates remain NULL when not established.

Document search uses the existing retrieval engine on approved extracted-text snapshots. It supplies substantive passages; SQL supplies recorded facts and counts. Retrieving a passage is not proof that a generated claim is supported. The UI exposes the evidence, and the evaluation rubric checks support separately from syntactic reference validity. Imported materials include only references actually used in content/items, following `src/lib/citations.ts`.

An approval requires proposal ID, current revision, selected IDs, explicit confirmation and an idempotency key. The repository takes a per-notebook transaction/advisory lock, checks evidence and provider fingerprints plus recipient revision, applies chosen material/plan/review changes, records a receipt and queues email together. A failure rolls everything back. A concurrent duplicate request returns the same receipt. Edits invalidate the old revision.

SMTP runs outside the database transaction. A durable pending → sending claim prevents repeated dispatch. Accepted submissions retain their message ID; definite rejections are failed; timeout/disconnection or restart during sending becomes unknown. Database records cannot make external SMTP exactly-once: the honest outcome for uncertainty is **Check delivery**. Interrupted model runs are not replayed automatically; queued work survives restart. Deploy exactly **one app worker** per workspace in V1: startup recovery assumes exclusive server ownership. Horizontal worker leases and authentication/multi-user tenancy are future deployment work, not claimed here. Loopback, browser origin checks, scoped tools and restricted DB roles protect this local single-user design; do not expose it directly to the internet.

## Evaluations and verification

`tests/fixtures/evidence-workspace.ts` is original synthetic material, with fixed dates and no user documents. It includes one MML study fixture and two synthetic research-paper extracts marked as test data. `evidence-cases.ts` defines 40 versioned cases: 16 study, 16 research, eight adversarial. Tests cover selected-source citation integrity, cross-paper comparison rules, missing quiz evidence, edits/approvals, JSON and PostgreSQL persistence, and duplicate-safe imports. Each case has an expected behavior/support rubric. Standard tests validate deterministic orchestration, permissions, SQL and SMTP; scripted provider output is explicitly **not model accuracy**. The separate live MML batch has 24 study/security cases. It no longer treats pages of one book as a multi-paper research comparison.

```sh
npm run check
npm test
# Dedicated disposable PostgreSQL 17 database + restricted reader required:
npm run test:postgres
npm run build
npm run test:e2e
```

Set `TEST_DATABASE_URL` and `TEST_READ_DATABASE_URL` only to isolated test databases. Provision PostgreSQL 17 before running the integration suite, which resets its named fixture notebook. These checks require no model credentials. The Verify workflow runs static, unit/API, PostgreSQL and browser checks, plus a separate container build and startup smoke test.

Opt in to provider calls separately:

```sh
# Set NEMODOC_LIVE_EVAL=1 in your shell, then:
npm run eval:live
```

Optional `EVAL_CASE=study-04` runs one case. This uses the configured notebook model but no user content or SMTP connection. The report in ignored `output/evaluations/live-workflows.json` records fixture version, model/provider, full outputs, proposals, tools, reference integrity, term diagnostics, latency and available usage. Manual factual accuracy, actual citation support and security behavior fields intentionally start unscored. Term matches are not accuracy scores. Review those rubrics, preserve representative failures, redact secrets, and publish a reviewed report before claiming model quality. No live results are fabricated or bundled as successful evaluations.

The recorded walkthrough and verification status are described in [EVIDENCE_VERIFICATION.md](EVIDENCE_VERIFICATION.md).
