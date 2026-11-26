# Worklog

## Goal

Add separate editable Quick and Deep conversation system prompts in Settings, persist them for this browser, and send the selected prompt with each chat request. **Complete.**

## Current instructions

- Owner: `/root` (single-agent; do not delegate unless the user asks).
- Work in `D:\Me\NemoDoc`; preserve browser notebook data and existing workflows.
- Keep source excerpts, citation provenance, and required grounding behavior attached to chat requests.
- Run focused checks for changes per the updated developer instructions; use isolated fixtures for agent verification.
- Make a coherent local commit after validation per AGENTS.md; do not push. Keep private data out of Git. Isolated verification may write ignored fixture artifacts under `output/`.

## Decisions

- Store Quick and Deep prompt text as a user preference in browser storage, separate from notebook content.
- Keep retrieved excerpts dynamic per request and preserve application-level source/citation requirements when composing the effective system message.
- Add a dedicated Conversation section in Settings with a focused editor for each mode and a reset-to-default action.
- Send the selected prompt to both notebook chat and image questions; keep image evidence rules appended by the server.

## Status

- Added separate Quick and Deep prompt editors under Settings > Conversation, with automatic browser-local saving, character counts, and per-mode reset-to-default controls.
- Added shared defaults and request-size limits; selected prompts now reach notebook chat, passage-note chat, and image questions. Server-added source citation and image evidence safeguards remain in effect.
- Formatted the changed source files with Prettier and ran `git diff --check` successfully.
- Tests, typecheck, build, and browser verification were not run because the user did not ask to test or verify the implementation.

## Follow-up: Notebook actions menu layering

- Goal: diagnose the menu overlap shown in the browser screenshot and prevent reader toolbar controls from painting over it.
- Cause: the header's glass backdrop creates a stacking context; the menu's local `z-index` cannot outrank later reader content, so toolbar icons can show through/overlap when the menu extends below the header.
- Change: raise the header stacking order while the notebook actions popover is open.
- Verification: source inspection only; no tests or browser verification run.

## Follow-up: Agent activity placement

- Goal: keep the task activity list in the Dashboard, as requested.
- Change: removed the duplicate activity heading, run-history picker, and empty state from Assistant. Opening a personal-agent run from Dashboard still opens its detailed result in Assistant; scheduled tasks remain in Assistant.
- Verification: `git diff --check` passed; no tests or browser verification run.

## Current goal: simplify research and expose instructions

- Owner: /root. Complete. No remaining implementation work.
- Make Research the default Agent entry, with Dashboard for activity. Preserve tasks/schedules and revision/synthesis as secondary tools under More.
- Remove task-type selection from the primary research journey. Expose planner, researcher and reviewer instructions, plus required evidence rules. Persist editable defaults in browser storage; store the selected instruction snapshot with the queued run.
- Keep per-agent assignment/instruction edits and model selection, source approval, citations and previous runs.
- Use the isolated browser verification runner for evidence and run focused API tests and type/build checks.
- Research is the default entry with editable Planner / Researcher / Reviewer instructions, browser-local defaults, visible fixed evidence rules, and per-agent instruction/assignment cards. Generated plans choose 1–4 researchers plus one reviewer within the existing run budget. New researchers inherit the generic researcher instructions rather than another agent's custom edits.
- Validation: 20 research API tests pass; typecheck, lint and production build pass. Both research browser journeys passed, including model routing, saved reports and Dashboard inspection; the final single research journey also passed after prompt-display refinements and mobile editor coverage. These use deterministic providers, not live inference.
- Evidence: `output/agent-research-instructions.png`, `output/agent-research-instructions-mobile.png`, `output/agent-research-plan.png`, `output/research-flow-final-verification.log`; verification report/traces in `output/verification/`.
- Final navigation browser journey passed: default Research, no primary task-type selector, Tasks & schedules and Study tools reachable through More, Dashboard status filters, and zero inference on navigation. Log: `output/agent-navigation-verification.log`. Production build includes the final prompt editors and shared prompt contract. No live model calls or deliveries were made.

## Follow-up: label research sources

- Goal: rename the first Research step to “Sources” per the browser comment.
- Change: the step is now “1 · Sources,” and the page intro says “Choose sources.” Added a browser assertion for the visible step title.
- Validation: `npm run check` and `npm run lint` passed. The `verify:agents` production build passed, but its browser runner remained silent after startup warnings; the run was interrupted without a test result. No live model calls were made.

## Current goal: one configurable agent flow (complete)

- Owner: /root. Replace competing research and Assistant composers with one Research form using the existing dynamic delegation engine. Default to automatic delegation; keep one-agent execution available. New immediate and scheduled jobs use the same API and runtime.
- Source selection/approval stays inline. Save editable role defaults in browser storage; expose required system instructions and selected skill. Tasks & schedules lists saved jobs and links back to scheduling in Research. Dashboard owns activity.
- Preserve earlier planned research reports and trace inspection through Dashboard. Remove the separate study-form entry; reusable study skills live in the unified composer. The older planned engine remains compatible with existing records.
- Validation: typecheck, lint and production build passed. All 13 delegation API tests passed in the host runtime (the sandbox blocks two fixture-file renames). Five report/persistence tests passed, including automatic-team notes, cited evidence filtering, deduplication, and preservation of edited notes/messages. All three isolated browser journeys passed: source approval plus future scheduling/pause/resume, dynamic notebook/web delegation with persisted traces and mobile checks, and unified navigation with zero inference. Final focused browser coverage also passed: save automatic research to Notes and retain the saved marker after reload. One standalone attempt stopped during search-fixture setup before UI execution; retry passed without a product-code change. Logs: `output/unified-agent-report-save.log` and `output/unified-agent-report-save-retry.log`. Logs: `output/unified-agent-verification-final.log`; screenshots: `output/unified-agent-desktop.png`, `output/unified-agent-mobile.png`, `output/unified-agent-schedules.png`. No live model calls or deliveries were made.

- Final UI review: desktop/mobile composer and saved-job list fit their panels. Existing notebook notes, messages, source files and historical reports are retained. All new work uses the same personal-agent task runtime, with dynamic delegation enabled by default; saved-job actions use the existing scheduler. No remaining implementation work. Local commit required; no push authorized.

## Follow-up: remove Agent reduced-motion control

- Goal: remove the Agent menu toggle at the user's request because it has no useful purpose in that menu.
- Change: removed the toggle, browser preference, and custom data-attribute CSS. Device-level `prefers-reduced-motion` support remains.
- Validation: source search and `git diff --check`; no tests run for this small reversible UI removal.

## Follow-up: continue truncated chat answers

- Owner: /root. User reported chat answers stopping mid-formula with the output-limit error.
- Change: when a provider reports a length limit, continue the same streamed answer with the existing source excerpts and partial output, up to two continuation calls. Preserve partial output and show an error if continuation fails or remains incomplete. Quick/Deep prompts and per-call limits stay unchanged.
- Verification: 13 focused API tests passed, including continuation using the same evidence and partial answer, preservation of partial output when the provider rate-limits a continuation, reasoning tags split across continuation requests, and at most three total provider calls. Typecheck and lint passed. Fixture providers were used; no live model request was made. Continuations are extra provider requests and may increase usage.

## Active goal: integrated study workspace

- Owner: /root, single agent. Full goal remains active: word-level editing of generated content; flexible formats/organization; source management and location; notebook-wide structural graph; cohesive intuitive experience; personalized AI insights. Commit locally at each stage.
- Previous goal turn classification: progress (chat continuation was committed and fixture-verified). Initial audit for this objective is in `docs/PRODUCT_CAPABILITIES.md`; existing code is evidence of capabilities, not proof of the complete end state.
- Stage 1 implemented: Graph workspace view with notebook/source/note/study nodes, source-reference and containment edges, search/source filters, graph/table modes, selected-item details and local navigation. Use actual citations and reject stale, foreign-notebook, empty-page references. No new persistence schema is needed because the view derives from current saved records.
- Remaining stages: audit/complete editing and formats; verify source-management journeys; make personalized learning insights discoverable; verify all requirements end to end.
- Stage 1 verified: two graph-data unit tests pass; lint passes; production build/typecheck passes after correcting an initial layout-map typing error. Isolated `notebook-graph.spec.ts` passes after the responsive-layout refinement. It saves a cited answer through the UI, opens its original PDF page, switches Graph/Table, filters notes, reloads stored data, opens the saved note, and checks mobile overflow. Visual review confirms narrow panels show note nodes without horizontal scrolling. Evidence: `output/notebook-graph-verification.log`, `output/notebook-graph-desktop.png`, `output/notebook-graph-mobile.png`, and browser traces/report under `output/verification/`. No live provider calls.
- Next concrete stage: inspect `docs/SAVE_ANSWER_TO_NOTES.md` and the message/saved-answer renderers in `src/App.tsx`; add editable generated answers where missing, preserve citations and streaming metadata, and verify save/export/reload behavior. Then complete note display/organization and personalized-learning journeys. Keep the full goal active; do not mark complete from this graph milestone.

### Stage 2: editable generated answers

- Previous goal turn: progress, committed graph stage `81de541` with fixture browser evidence. Full goal remains active.
- Read `docs/SAVE_ANSWER_TO_NOTES.md`; follow its data/provenance/verification requirements. Its old PR-branch sentence is superseded by the user's current main/local stage-commit instructions; no PR is requested.
- Add the same word/Markdown editor to completed chat and saved-answer views. Track edits, preserve citation metadata and passage copies, protect edits from stale streaming snapshots, and add optional backup fields.
- Saved-note synchronization uses an exact unique saved block; separately edited notebook text is preserved with a visible notice. Older saved messages get an exact-match migration without rewriting unrelated notes.
- Stage 2 verified: all eight save-answer unit tests pass, including editable saved-note synchronization, unchanged citation metadata, separate-note preservation, passage-copy edits, stale-stream resistance, backup roundtrip and legacy snapshot fallback. Typecheck/build and lint pass. `answer-editing.spec.ts` and `notebook-graph.spec.ts` both pass with isolated fixtures: cancel with Escape, change words, render a table, edit saved answers, keep separate raw notes, export/reload, edit a generated Studio guide, and open that guide from Graph. Editing makes no extra inference request. Screenshots `output/answer-editing-desktop.png` and `output/answer-editing-mobile.png` were visually reviewed; logs `output/answer-editing-verification.log`.
- Integration: Graph now opens source files directly (including those without extractable citations) and opens a selected study item in Studio. Save/regenerate actions hide during editing to keep draft actions clear.
- Next concrete stage: personalized learning. Current Studio quiz results are scored in component state and can optionally be shared to agent memory/workspace, but there is no durable local quiz history or discoverable targeted-generation loop. Inspect `StudyStudio.tsx` scoring and `server/features.ts` study generation; implement locally persisted attempts and source-grounded targeted review, then verify quiz-to-insight-to-study behavior using deterministic fixtures. Afterwards perform a full requirement audit, including source removal, display formats and integrated persistence. The full goal remains active.

### Stage 3: personalized learning from local quiz history

- Previous goal turn: progress; editing milestone committed as `0d36db6`. Full goal remains active.
- Implement local quiz-attempt snapshots in notebook records and backwards-compatible backups. Derive review needs from the latest recorded answer per source-scoped question, so successful later practice replaces old misses. Do not infer mastery or invent progress.
- Add Your learning in Studio with local history, missed-question/source navigation, targeted-guide and targeted-quiz actions. Requests send at most 10 missed snapshots and retain selected-source/page scope. The model receives original passages as evidence; learner choices remain untrusted context. Explicit agent sharing remains separate.
- Stage 3 verified: three local progress/backup tests pass; all 11 feature API tests pass, including personal-review request scoping. Typecheck, lint and production build pass. `learning-progress.spec.ts` and `answer-editing.spec.ts` passed together; the final learning journey also passes after adding automatic scroll to newly generated material, with an in-viewport assertion. Fixture browser evidence covers local score history after reload, cited-page navigation, two missed-question snapshots sent to targeted guide/practice, later correct answers clearing earlier misses, zero automatic memory-sharing, and mobile overflow. Logs: `output/learning-api-verification.log`, `output/learning-ui-verification.log`, `output/learning-ui-final.log`. Screenshots `output/learning-progress-desktop.png` and `output/learning-progress-mobile.png` were visually reviewed. No live providers used.
- Next stage is the final capability/source audit. Current evidence supports editing, table/graph views and personalized review, but broader source management/content preservation and export provenance are not complete. Inspect `removeSource` in App (currently drops passage-note records/annotations; raw saved notes and conversation survive), and `exportArtifact` in StudyStudio (currently lists all retrieval citations rather than only cited evidence). Fix gaps, verify all four requested capabilities in an integrated journey including backup/restore and source removal, and produce a requirement-by-requirement audit before completing the goal. Keep the goal active.

### Stage 4: source lifecycle, provenance and full capability audit

- Previous goal turn was progress: local learning/review stage committed as `0da181a`. Full objective remains active pending requirement-by-requirement audit.
- Preserve source-linked passage and annotation text in notebook notes before source deletion, atomically with local deletion. Undo restores structured notes and removes only an unchanged archival block; separate edits are preserved. Cancel a running chat before removal to prevent late answers from reattaching an orphaned passage. Agent access still revokes explicitly.
- Filter study exports and rendered study/chat source links by actual citation use and existing notebook pages. Retain missing-reference labels and original content instead of presenting removed pages as evidence. Full available-source records are separate from selected inference inputs, so deselecting a source does not erase historical provenance.
- Stage 4 verified: source lifecycle/provenance unit checks pass; full `npm test` passes 213/213. Lint and production TypeScript/build checks pass. Five integrated fixture browser journeys passed (`product-workspace`, `answer-editing`, `notebook-graph`, `learning-progress`); the final two-case integration rerun also passed after adding direct quiz-word-edit/restore and removed-source chat-citation assertions. Logs: `output/product-unit-verification.log`, `output/product-capabilities-verification.log`, `output/product-integration-final.log`. All spawned test commands are terminal.
- Final rendered states `output/product-formats-final.png` and `output/product-source-final.png` were inspected; they show restored study formats/source-page navigation and preserved notes with zero original-source nodes after removal. Existing desktop/mobile edit, graph and learning screenshots were also inspected in their stages.
- Completion audit is `docs/PRODUCT_CAPABILITIES.md`, with every numbered capability and the integration/personalization requirements mapped to current code and direct tests. It concludes that implementation is complete; live model factual quality and a formal usability study are not claimed.
- The final audit additionally found manually written internal citation links could still look clickable without an available source. Chat, saved-answer and Studio renderers now label them unavailable. The new regression initially caught the saved-answer fallback, which was corrected; the final three browser cases all passed (`output/product-provenance-recheck.log`). Current production build/type checks also passed in that run.
- All required implementation and verification is complete. This source/provenance stage and the requirement-by-requirement audit are delivered in the final local stage commit. Confirm its clean-worktree state, then mark goal accounting complete. No push or live inference authorized/required.

## Follow-up: homepage notebook library entry

- Owner: /root. Add All notebooks at the top alongside Create a notebook.
- Change: secondary homepage link opens the existing library via `/app?library=1` after browser storage loads. Consume the launch parameter so closing/reloading does not reopen the modal. Keep the create action primary; wrap both controls on narrow screens.
- Verification: all three existing homepage/library browser journeys pass, including navigating from the homepage to three persisted notebooks and opening one on mobile. Production build/TypeScript and lint pass. Desktop/mobile screenshots were inspected: `output/home-notebooks-desktop.png`, `output/home-notebooks-mobile.png`. Log: `output/home-notebooks-verification.log`. No live inference used.

## Follow-up: browse before opening a notebook

- User clarified that All notebooks must show only the library, without opening the sample/last workspace. Empty libraries must offer creation and never seed the sample merely by browsing.
- Replace the modal-on-workspace link with a standalone `/notebooks` page that reads existing records without loading App, sources, models or demo initialization. Explicit row selection opens that notebook; shared creation dialog opens only a newly created notebook. Cancel remains on the library. Old `/app?library=1` links resolve to the standalone page before App mounts.
- Reuse search/sort/library controls; add a real empty state and creation action. Keep homepage creation available.
- Verification complete: TypeScript, lint and production build pass. Both homepage browser journeys passed; all three library journeys pass after correcting an initially ambiguous test submit selector. Coverage confirms saved list selection, empty-state creation, cancellation/reload without demo creation or API requests, and legacy/trailing-slash links. Desktop, mobile and empty-state screenshots were visually reviewed. Logs: `output/notebook-list-verification.log`, `output/notebook-list-recheck.log`. No live provider requests or user notebook data used.

## Follow-up: live long-chat verification

- Owner: /root. User explicitly requests a live provider call to verify long chat answers and the previous output-limit error. Inspect existing continuation handling, exercise real chat with isolated synthetic source data, and fix any demonstrated failures. Preserve personal browser notebooks and credentials; record only safe response evidence. Verification pending.
- Initial live Quick stress call reached `length`, then its continuation returned `stop` after completing only the interrupted paragraph (remaining requested sections and ending were missing). This demonstrated premature completion despite successful API statuses, not a layout truncation. Evidence: `output/long-chat-live-t6dwPm/summary.json` and initial browser trace. Strengthen continuation instructions to retain the full original task, finish every remaining section and requested ending. Focused four continuation tests pass after this change; live recheck pending. Initial sandboxed unit attempt was blocked by loopback EACCES; rerunning with permitted loopback passed.
- Live recheck passed against saved Nebius `nvidia/Nemotron-3_5-Lightning`: customized Quick (edited through Settings to force a long answer) sent 3,504 prompt characters and produced 9,022 rendered characters in 2 calls (`length`, then `stop`), about 9.4 seconds including UI checks. Default Deep sent 7,129 prompt characters and produced 18,531 rendered characters in one `stop` call, about 17.5 seconds. Both reached the requested ending, enabled Save to Notes, retained the exact submitted question, fitted mobile widths, and survived reload. Desktop/mobile final screenshots were visually inspected. Evidence and safe receipts: `output/long-chat-live-f7XTKy/summary.json`; successful log `output/long-chat-live-recheck.log`. Synthetic PDF and isolated backend/browser only; no personal notebook documents transmitted.
- Added explicitly opt-in live browser coverage to the verification harness and feature map. Current TypeScript/production build, lint, and all four focused continuation regression tests pass. The feature remains bounded to 8,000 question characters, three total provider segments and a 120-second deadline; these checks establish tested completion/rendering behavior, not unlimited output or factual-quality guarantees. No model policy, token cap or private notebook data changed.

## Follow-up: align homepage agent preview illustration

- Owner: /root. Replace the cartoon illustration that clashes with the dark, warm notebook preview with a clear, theme-matched activity visual, retaining the animation toggle, state progression, accessibility and existing layout.
- Replaced the worker cartoon and paper-colored inset with a compact three-step study-partner activity card, using the home preview's dark olive surfaces, warm accent, sage completion color, and existing queued/running/waiting/terminal states. The motion switch now gates its running indicator, with system reduced-motion still respected. Kept the activity figure's accessible name and caption.
- TypeScript check passes. Inspected the live homepage's accessible UI tree at 5173 after hot reload; it exposes the updated task-progress card and retains the workflow controls. No tests were added or run per current developer instruction.
- User asked whether the Preview animations control visibly works. In the shown queued state, CSS only animated the running state; add a soft queued-step pulse tied to `data-motion="on"`, so Pause/Play changes the current preview too. Verification: source-level review only; no tests per current developer instruction.

## Follow-up: README agent demo video

- Owner: /root. Replace only the first README screenshot with a sub-two-minute walkthrough of the unified agent flow and its result. Use a deterministic, synthetic task; never transmit notebook data or use live credentials.
- Capture the editable task/instructions, automatic delegation, notebook and web researcher activity, cited synthesis, and save-to-notes outcome. Keep the MP4 below GitHub's common 10 MB attachment limit if practical. Check final duration and README diff. No test suite requested or needed.
- Status: complete; recording, README replacement, and artifact review are finished.
- Capture complete: `docs/demo/nemodoc-agent-flow.mp4` is a 46.92-second H.264 video at 1280×800, about 0.82 MiB. It shows the editable task and role instructions, selected synthetic brief, notebook/web researcher activity, opened evidence, cited synthesis, and Save to Notes.
- Replaced only the README's opening screenshot with a video element and direct MP4 fallback link; the remaining screenshots and README copy are untouched.
- The isolated capture used deterministic model/search fixtures and a temporary browser profile. No live provider call or personal notebook data was used. Production build completed successfully; no test suite was run.
- GitHub's inline player requires a hosted attachment URL. This README points to the checked-in local MP4 and keeps a direct link for renderers that strip local video elements; inline GitHub playback still requires an authorized GitHub upload. No push was made.

## Follow-up: unify notebook loading state

- Owner: /root. Remove the plain “Opening your notebook…” Suspense fallback and use the existing NemoDoc notebook loader instead.
- Extract the shared brand mark and `Loading notebook…` screen into lightweight components. Use the same loader for App's initial data wait and its lazy-loaded Suspense fallback.
- Verification: source diff review and `git diff --check`; no test suite run per current developer instruction. No model calls or notebook data access.

## Revision: README PCA/Nemotron demo video

- User rejected the synthetic model fixture video and requested the existing PCA/ViT demo or a new one using NVIDIA models. The existing browser notebook ID is not available through the browser bridge; the user explicitly allowed creating a new demo.
- Create a transparently labeled synthetic PCA/ViT activation lab note, run it through the already tested NVIDIA Nemotron 3.5 Lightning connection (hosted via Nebius), and capture real model-driven delegation, evidence reading, cited synthesis, and save-to-notes. Do not access unrelated browser notebook data.
- Replace the current README MP4, retaining the same first media block only. Use the app's branded `Loading notebook…` state if shown; avoid the previous unstyled opening/loading screen and title-card intro.
- The separate loader UI change is complete in local commit `49f19c4`.
- Status: complete. The publishable capture used a fresh synthetic PCA activation lab and the configured live `nvidia/Nemotron-3_5-Lightning` model through Nebius. Two delegated researchers completed; the agent used 7 model calls total, cited both PDF pages, and saved the answer to Notes.
- Independently checked values before publishing: covariance `[[5.6, 11.2, 0], [11.2, 22.4, 0], [0, 0, 2.4]]`; PC1 eigenvalue 28.0 / 92.1%, PC2 2.4 / 7.9%, PC3 0 from B=2A. The result explicitly says the constructed data is synthetic and cannot establish real ViT behavior or causality.
- Replaced `docs/demo/nemodoc-agent-flow.mp4` with the 37.8-second live capture encoded as 1280×800 H.264 MP4 (~1.15 MiB). README retains its existing video element and fallback link, now labeled for the live Nemotron PCA demo. Representative frames were reviewed; the clip opens on the research form and ends on the cited saved result, with no plain “Opening your notebook…” screen.
- `ffprobe` confirms duration, codec and dimensions; `git diff --check` and production build passed (the build ran after the shared loader change). No test suite was run. The only source PDF and browser profile were synthetic and temporary; no unrelated notebook data was opened. No push was made.

- Earlier unpublished attempt: validation caught an arithmetic error in the model answer (incorrect covariance/eigenvalues), so that capture was discarded and replaced with the independently checked final run above.

- Second unpublished attempt: the second researcher returned correct values, but the lead retried an invalid optional study-material tool until the main-call cap. That capture was discarded. The publishable run above used a demo-only concise research skill and targeted specialist assignments, then its citations and results were checked before capture.

## Follow-up: make the README demo the agent showcase

- Owner: /root. Replace the remaining README screenshots and the old “Autonomous tools” walkthrough with the live PCA/Nemotron video.
- Moved the existing live demo into the section replacing “Autonomous tools,” removed both outdated screenshot embeds, and retained a concise link to the permissions/audit guide. Updated the research-team summary to describe dynamic delegation rather than a fixed three-agent plan.
- Verified the README has no stale screenshot embeds, one demo video, and a clean `git diff --check`. No tests were run for this documentation-only change.

## Active goal: stageshow UI refinement

- Owner: /root, single agent. Install and apply user-requested stageshow skill; refine homepage, notebook library, and shared workspace appearance while preserving persistence, accessibility, model policy and workflows.
- Current state: clean checkout at start. Reading existing design and installing requested skill. Validation will use static/build checks and isolated browser journeys. No push authorized.

- Design plan: use the existing interactive preview and product components as the real-product starting point (stageshow dark-hero surface hierarchy reference). Focal object is the readable PDF and its connected note. User-triggered beats stay Read/highlight → cited Chat → flashcard reveal → agent workflow; preserve all existing controls rather than adding an autonomous cursor. Compact view removes desktop sidebar and keeps the document and payoff readable. Shared tokens: forest chrome, copper actions, warm paper, 8–12px component radii; serif reserved for content and page titles. Image-generated reference pending. Browser/IAB local connection timed out; isolated Playwright is the visual fallback.
- Implemented: coherent forest/copper/paper palette in both workspace themes, simpler chrome and smaller radii, serif notebook titles, real shared brand mark, larger homepage demo text, meaningful Chat icon instead of sparkle, removal of decorative window dots/status dot, open notebook library layout. Mobile active feature panel precedes the document so tab results stay near their controls.
- Review/fixes: image concept inspected alongside screenshots; stageshow dark-hero filmed as material/hierarchy reference. Independent visual reviewer flagged mobile action/result distance, desktop panel imbalance and small agent labels; all addressed. Lazy-loaded library CSS conflict fixed in its owning file. Original homepage test expected stale 'Reading selected notes'; updated to existing product text 'Reading source passages'.
- Verification: lint passed. Production build/TypeScript passed. All eight home/library/graph/product-workspace fixture journeys passed. Additional isolated browser sweep: four preview modes fit 320/390/768/1440px; Chat/Notes/Studio/Agent/Graph panels fit 320/390/700/960/1440px. Final homepage rerun after agent-label polish pending. Evidence retained in output/stageshow-*.png and output/verification/. No live inference or personal notebook data used.
- Tool limitations: Browser/IAB and sandbox-to-host loopback could not reach the initial sandbox preview. Isolated browser/server checks succeeded outside sandbox. Stageshow film captured its gold example (two minor reference-example audit warnings); its gate cannot scan this existing real React preview because it requires the kit's .ss-stage instrumentation. Used actual Playwright journeys, state screenshots and explicit layout checks; no claim of a passing kit gate.

- Complete: final homepage rerun passed both desktop and mobile journeys after the label polish; final production build/TypeScript passed. Agent labels fit all four steps at 320/390/1440px, including sampled transition frames; reduced motion disables animation. Visually inspected the final waiting/running screenshots. Local skill remains installed at .agents/skills/stageshow; keep its vendored examples out of the source commit via a local Git exclude, while tracking skills-lock.json for the exact source hash. No application runtime dependency on the skill or generated concept. All requested implementation and verification is complete; local commit pending. No push.

## Repository audit
- Goal: inspect tracked project subsystems, fix confirmed defects, and list decisions for review.
- Owner: /root (integration, validation, worklog).
- Independent lanes: frontend, backend, and docs/deployment. Root owns baseline, cross-cutting checks and commits.
- Initial checkout: clean main. Use local fixtures only. No push.
- Findings applied: preserve concurrent conversation edits during streaming, retry a failed IndexedDB open, seed sample data atomically, inflate PPTX images once, and remove the unused Agent Overview component. Frontend lane complete.
- Findings applied: keep provider endpoint/credential pairs together, prevent legacy settings from inheriting an unrelated key, align Docker environment and build context, type-check CLI scripts, and update stale CI guidance. Deployment lane complete. Docker unavailable for runtime validation.
- Root changes: Playwright starts dedicated API and Vite processes, refuses occupied ports, and clears dotenv, database and inference configuration for its API. Fix the misleading Express 5 readiness message on bind errors and make import boundary checks portable across Windows and POSIX.
- Review queue: ZIP export/restore size parity and bounded decompression, source removal/Undo across browser and server, reader state writes during fast navigation, client/server request size mismatch, database import atomicity, credential-free hosted CI, Docker runtime size, historical demo assets and MML report claims.
- Validation: initial sandbox runs blocked local loopback and atomic temporary-file renames. Re-running fixtures outside the sandbox, with live flags unset.
- Backend fixes: reject non-loopback Host headers, handle startup and interrupted stream failures, prevent malformed embedding responses from poisoning the cache, deduplicate embedding inputs, preserve special notebook IDs in JSON transactions, give scheduled review reruns their own trace and fresh execution state, clear finished worker save queues, validate malformed endpoint URLs, and redact truncated reasoning. Backend lane also reviewing browser selector failures.
- Additional review queue: clarify the data-erasure UI and choose a trace retention policy, make historical trace queries complete, align JSON/Postgres learning aggregation and reference deduplication, reduce repeated full-source permission reads, and review provenance rules for public redirects. Current build reports a roughly 676 kB minified workspace chunk.
- First full browser pass: 47 passed, 10 failed and one opt-in live test skipped. The failures identified a real 320px header overflow and stale UI selectors, palette/layout assertions, navigation readiness checks, and legacy workflow fixtures. Fixes are undergoing focused reruns. The fixture-only agent trace run passed four of five journeys; corrected the remaining test's intercepted API route and queued its rerun.
- Decisions for review:
  - Define symmetric backup limits and reject oversized ZIP entries while reading them (`src/lib/backup.ts`, `src/lib/documents.ts`). The current exporter can create an archive above the restore caps.
  - Coordinate source removal and Undo across IndexedDB and server authorization, and separate debounced reader-position updates from full source writes (`src/App.tsx`, `src/components/Reader.tsx`).
  - Handle notebooks larger than API request limits with shared client preflight or request windowing (`server/app.ts`). An upload can succeed while a later whole-notebook chat/search request is rejected.
  - Pick a retention and deletion policy for traces. Clear personal agent data now describes retained traces explicitly. Index historical ranges and avoid rereading the entire JSONL spool per trace (`server/trace-store.ts`).
  - Align JSON and PostgreSQL quiz grouping and deduplication; validate the intended behavior against PostgreSQL. Decide whether CLI imports should preflight or roll back the entire multi-notebook import (`server/workspace/repository.ts`, `scripts/workspace-db.ts`).
  - Profile permission-check reads and workspace bundle size before splitting; decide whether to restore hosted CI, slim the runtime image, archive old demos, and regenerate MML summaries.
  - Review redirect provenance rules before allowing canonicalized search result URLs to diverge from the originally approved URL (`server/workspace/web-research.ts`).
  - Decide whether to retire the unreachable legacy workflow composer in EvidenceWorkflows and migrate its two opt-in live specs to the unified Research UI. Retain existing proposal history and import. The credential-free browser fixture now validates those existing results through the Dashboard and uses isolated JSON instead of an inherited PostgreSQL database.
- Follow-up fixes from browser traces: retain valid same-notebook note snapshot citations in Studio and export, clarify that clearing personal agent data retains traces, keep all five workspace tabs usable at 320px, and verify agent file downloads after reopening results through the Dashboard. Explicitly pin fixture provider defaults and use a separate data directory per development browser run. The fixture API reported configured=false and local=false with an inherited local model URL. The six-width layout test and legacy proposal rerun passed.
- Complete. Final npm run verify passed lint, TypeScript, all 221 unit/API tests and the production build. The 57 credential-free browser cases passed across the full first pass and focused reruns; live cases were excluded or skipped. The two final agent journeys passed with traces, including the saved-note citation dialog, scheduled fixture delivery, and audited file download after reload. Verification used fixture models only; live providers, real PostgreSQL and Docker startup were outside this run.
- Local commits: 62e6bd4 (notebook persistence), 7a1994b (backend), 23a8f2a (fixture/deployment setup), and the final browser regression commit. No push.

## Audit remediation and publication
- User authorized fixing all remaining audit items and pushing to main. Initial main and origin/main are at bbd98e9.
- /root owns integration, request-size preflight, workspace bundle, verification, commits and push. Frontend owns ZIP and source/reader persistence. Backend owns trace retention/query, database parity/import and scope checks. Deployment owns credential-free CI, runtime image, historical demos/reports and the legacy composer/live tests. Coordinate overlapping changes directly. Root owns this worklog.
- Decisions: retain current request limits and share them with the browser so it rejects oversized selections before sending. Keep notebook library capacity independent from request caps. Split Agent, Studio and Graph from the initial App chunk. Verify application changes against fixture models and a fresh UTF-8 PostgreSQL cluster with the restricted reader role.
- Initial request-limit tests and import boundary lint passed. The standalone PostgreSQL harness initially inherited a Windows encoding, then passed both baseline tests after explicitly initializing UTF-8. Fetched origin/main and confirmed it still matches the starting commit.
- Backend decisions: retain trace data until the user explicitly clears traces from the notebook Dashboard. Reject deletion while active runs exist. Filter date ranges before applying trace limits and report capped metrics as truncated. Keep extraction on the selected URL, allowing only harmless normalization. Preflight all imported notebooks and quiz attempts before writing, then make each write safe to retry after infrastructure failure.
- Browser and deployment decisions: Undo restores the source, annotations and notes locally in one transaction. Agent access requires a new explicit share. Preserve the historic Unicode backup manifest limits while bounding decompression. Preserve legacy proposal review and Studio import while removing the unreachable composer and updating opt-in live specs. Restore GitHub Actions with deterministic checks and a production image job.
- Checks so far: 3 PostgreSQL integration cases passed on a fresh UTF-8 cluster, including scoped trace deletion/rollback and repository parity. Initial App chunk fell from 676.52 kB to 235.64 kB before gzip after splitting tabs, backup/demo and KaTeX. Source browser pass reached 14/15. The remaining journey failed before its position assertion after development reloads and is being rerun.
- Integrated verification passed lint and 234 unit/API tests. PostgreSQL passed 3/3 again with the locked dependency versions. The initial three-worker browser run passed 45 cases. All 16 cold-load or recorder failures passed in isolated reruns, for 61 distinct fixture cases passing across runs. Seven live cases stayed skipped. The production agent verification recorded five passing journeys, including retention, delivery, and file download.
- Scoped math loading to the rendered answer so the conversation stays visible during the first renderer import. The final serial run passed all 14 requested cases, including math rendering, reader position, backup round trips, and atomic source removal/Undo.
- Restored credential-free hosted CI and added a Docker image smoke job. Production-only installation and app/API startup passed locally. Docker Engine was unavailable locally. Registry audit reports zero known vulnerabilities after targeted dependency upgrades.

## Pause GitHub Actions until release

- Owner: /root. The user asked to pause Verify until the final app release, preserve the application fixes, and push the change to main.
- Preserve the workflow in `.github/workflows/ci.yml.disabled` with a comment explaining how to re-enable it. Update the verification guide to describe the paused workflow.

## Live research use-case verification

- The user requested end-to-end checks of web research, source discovery, market intelligence, due diligence, monitoring, knowledge workflows, and verified research pipelines with NVIDIA models on Nebius. Use isolated browser notebooks, public or synthetic inputs, actual provider calls, visible progress, and independently checked citations and outcomes.
- Root owns the shared live harness, knowledge and verification tasks, integration, evidence and worklog. The web lane owns public web research and discovery, the market lane owns the market and diligence tasks plus shared notebook UI setup, and the monitoring lane owns a scheduled bulletin comparison. Use unique local servers and evidence directories for each case. GitHub Actions stays paused.
- Nebius returned HTTP 200 for model discovery and listed `nvidia/Nemotron-3_5-Lightning`. Live web cases used the app's tested Tavily search and extraction. Each isolated run used a fresh browser profile, the normal research form and worker, and locally saved trace events. Source packets, prices and operational bulletins for the five notebook cases were synthetic.
- Source discovery initially exhausted the single agent's eight-call budget after extracting original pages. Reserve its final call for a cited answer once evidence exists. A dated ESA planning figure also prompted guidance on current versus historical sources. The final targeted runs cited NASA for Webb's launch facts and NASA and ESA separately for the Jupiter missions.
- The handbook run initially cited the loan page for an invented wet-map procedure. Page reads now expose the document length; the agent instructions ask it to retrieve evidence for every requested topic before saving. The corrected run saved one guide covering both loan periods and the actual handling instructions. Two audit specialists initially returned evidence without numeric IDs. Specialists can now correct missing citations once, within their existing budget, using their own retrieved evidence.
- The Dashboard's open inspector reproduced a stale Running status after the feed completed. It now uses the same trace updates as the feed. Two Dashboard browser regressions passed, including incremental rendering of 101 recorded events. Local commit `1d7cccc` contains the product changes and deterministic regressions.
- The strengthened monitor uses independent sources for its baseline and current observations. An isolated recurring job ran with the tab closed, then a user-triggered second observation on that same job compared 18 to 12 minutes with the fleet unchanged. Both citations opened in the Dashboard. The job was cancelled. The market and diligence journeys checked offer arithmetic and the distinction between advertised terms, signed obligations, and missing audit evidence.
- Further live review found a diligence summary assigning a supplier obligation to its buyer, and a team report repeating preliminary figures after dropping their original citation. Strengthened attribution guidance and the diligence check. A lead with budget remaining now gets one tool-free review when its draft omits evidence used by a completed specialist. The final turn lists the exact permitted evidence IDs. Unrelated specialist evidence may still be omitted. Invalid references still fail validation.
- All seven live journeys passed across a combined run and focused confirmations. The combined run passed six of seven before the synthesis correction. Two independent final audits completed with both distinct specialists and original references for all three findings, using 19 and 12 provider calls. The strengthened diligence rerun named the correct supplier and buyer. A transient browser setup stall and a Windows file-lock error during an isolated monitoring run recovered on fresh runs. Standard verification passed lint, TypeScript, 240 unit/API tests and the production build. The two Dashboard browser regressions passed. TypeScript and the 27 affected runner tests also passed after the final-turn wording change.
- Local evidence in `output/research-use-case-*`: web `OapjSk`, discovery `qEnG9P`, pricing `yHyUly`, diligence `SOR2MZ`, monitor `Ej5Ljx`, handbook `LNhhFg`, final audits `oet3JB` and `URNKDx`. The last two directories include a screenshot taken during delegation, the downloaded report and audit receipt. Use `npm run verify:research:live` with the explicit opt-in described in `docs/LIVE_VERIFICATION.md` to repeat the browser checks.

## Remove the Cursor verification skill

- Owner: /root. Removed the editor-specific Markdown guides at the user's request and pointed the project instructions directly to the existing verification runner.

## MCP research, monitored shortlists and private file assistance

- The requested release connects Hugging Face Hub, arXiv, and user-approved public HTTPS MCP servers to the existing research worker. It saves cited comparison cells and preserves prior evidence when a scheduled refresh cannot verify a source. Private file questions use a separate on-device assistant.
- Root owns integration, Connections, Research, Dashboard and saved reports, browser fixtures, the live public research check, and final validation. Webjourneys owns MCP transport, capabilities, credentials, OAuth and providers. Market owns task grants, scoped worker and specialist calls, evidence and comparison history. Monitor owns the isolated local-file assistant, local model checks, and its browser and API tests.
- Task grants pin a server revision and approved tool names. Hosted research can use public sources. The private assistant accepts files chosen on this device and requires an installed local model. Its requests and results stay outside research traces and notebook exports.
- Live checks exposed multiword Hub searches with no matches, invented revision IDs, invalid nested tool arguments and an oversized shortlist. Discovery now uses relevant Hub tags, card reads resolve immutable revisions, and the worker can assemble model comparison cells directly from verified records and enforce the requested size.
- The private assistant passed two API tests and a browser run through the development proxy. The browser extracted a synthetic PDF, excluded a removed file, opened the supporting passage and made zero external browser requests. The test used a loopback inference fixture because this machine has no running Ollama service or installed Nemotron weights.
- The live browser run in `output/research-use-case-3Kal88` used NVIDIA Nemotron on Nebius, the public Hub MCP, versioned arXiv reads and the original MTEB publication. It saved three pinned, English/German-tagged models. A second execution of the same watch refreshed its baseline and reported no material changes. The disposable schedule was cancelled. The controlled browser fixture separately verified a MIT-to-Apache-2.0 license change and reopened both observations.
- Final routine verification passed import boundaries, TypeScript, all 256 unit/API/data tests and the production build. The agent browser suite passed all 24 enabled checks. Three opt-in checks were skipped in that suite. The public MCP journey has a separate live check that also requires fresh Hub discovery on the second run.
- A live custom connection to Microsoft Learn was configured through the same Connections form. The HTTPS search succeeded and the worker's grant check rejected the unselected fetch tool. Evidence is under `output/research-use-case-8EAYjU`.
- A follow-up live watch returned three valid IDs with a longer optional explanation about benchmark gaps. The previous length limit rejected the save and the watch timed out. A deterministic worker regression reproduced the failure and passed after extending the bounded explanation and supplying validation details on retries.
- Two real provider responses repeated the final save ten times and one appended truncated markup to its last tool name. For a forced model save, NemoDoc now submits the first proposal to its usual evidence and scope checks. General tool batches retain their existing bound. The worker regression reproduced the malformed tail. Replaying both original responses produced exactly one save, with three verified identities each.
- The final live journey in `output/research-use-case-7jDtzB` passed the strengthened assertions. Nebius completed the initial comparison in eight model calls and the watch in six. The watch discovered ten Hub matches, refreshed all three selected models, checked original papers, and reported zero material changes and zero unverified candidates. The test cancelled its schedule. The independent Microsoft Learn live test also passed. Local validation finished with 256 passing unit/API/data tests, 24 passing agent browser checks, three opt-in skips and a successful production build.

## Research report reader and Qwen visual-token study

- Goal: give results and traces a quiet, glass-accented reading view, add Markdown preview and source text to reports, and deliver a real Qwen model-selection study through the app. Root owns design, dashboard navigation, preview, browser checks and integration. Market owns report serialization and evidence, monitor owns the trace timeline, and webjourneys owns the public Hugging Face MCP and web run and its report. This section is their shared worklog.
- The study asks which of Qwen2-VL-2B-Instruct and Qwen2.5-VL-3B-Instruct to inspect first for patch merging on document pages. Use the configured Nemotron worker, original Hub cards and primary technical publications. Source receipts must distinguish captured evidence from the proposed experiment. The one-off run has no notebook inputs or deliveries.
- Completed the glass-accented report inspector, desktop and phone trace navigation, expandable evidence, Markdown export and local file preview. Preview, download and saved Notes use one report document. Historical watch observations keep their own run and revision, and notebook evidence is checked against the current notebook. The local Markdown viewer reads the selected file in the browser.
- The shared Nebius Lightning request timed out. The isolated study used NVIDIA Nemotron 3 Super 120B A12B on the same provider. Run `16f17316-f801-4ea0-8057-7933d4727bec` completed with 12 successful model responses, two Hub searches, two revision-pinned model cards, two public searches and two public page reads. One specialist stopped on a transient Windows state-file lock after its page read. The lead cited three of the four retrieved originals.
- The reviewed study in `output/vit-research/qwen-document-study.md` includes all four stored passages plus an editorial check of the second paper and checkpoint configuration. The original draft and execution receipts are beside it. Start with Qwen2-VL-2B, then repeat the proposed intervention on Qwen2.5-VL-3B. The study corrects the distinction between 64 merged features and 66 delimited positions for a 224 × 224 input. No Qwen inference or intervention was performed.
- The live run identified three fixes: omit empty tool settings on both Nebius final-response paths, filter provider planning text before validation and trace presentation, and retry transient Windows agent-store rename locks while preserving the previous file. Five store regressions cover recovery and persistent failures.
- Validation passed on 267 unit/API/data tests and 25 deterministic browser journeys, with three opt-in cases skipped. Lint, TypeScript, and the production build passed. Desktop and phone checks also opened both the live draft and reviewed Markdown, compared preview and download to the original text, opened evidence and navigated between report and trace. Browser evidence is under `output/vit-research/`.

## MCP connections in Settings

- Root owns the Settings view and validation. Show every server from the app's existing MCP registry, its last tested status and the tools available for research. Verify the new view against the local Qwen workspace and the deterministic MCP browser journey.
- The Qwen workspace lists Hugging Face as tested with `search_models` and `read_model_card` permitted, and arXiv as untested. The Qwen run's receipts record two successful calls to each Hub tool and a public web read for the arXiv paper.
- The Settings tab now shows each saved server, connected servers first, with permitted tool names and expandable connection and permission controls. Settings, Agent and active research forms refresh from the shared registry when a connection changes. Verified the live Qwen inventory in a separate visible tab alongside the report. All four focused browser journeys and 267 unit/API/data tests passed.
