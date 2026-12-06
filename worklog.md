# Worklog

## Repository instruction audit

- Root owns integration, the blinded evaluation, and local commits. Inventory, enforcement, and documentation review were delegated in independent lanes.
- Audit baseline: public NemoDoc `ea1d43b` and public Stageshow `8020574`. The 49-file inventory and line-ranged claim classifications are under `output/instruction-audit/`. Historical worklog entries remain in Git.
- Human runbooks and dated verification evidence have uses outside agent context. Remove obsolete specs and implementation duplicates. Keep GitHub Actions paused until release.
- `0bc69f5` adds Git-index path checks, isolates fixture browser runs from live opt-ins, covers concurrent Notes edits, and fixes restored cancelled answers. The repository lint, TypeScript, 268 unit/API tests, and production build passed.
- The preregistration fixes the task, probe rubric and two-point median threshold. The CLI needed accessible model IDs and read-only patch output. Those changes and deterministic patch-context repair were logged before scoring. The nine patch deliveries are preserved with their command-event transcripts.
- All nine patches passed the four preregistered automated probes. Blinded median totals were A 10, B 10, and C 9. The two-point threshold selects C. Set the exact 73-byte root, cleared the obsolete Stageshow lock, and moved the local vendor copy into the ignored audit archive.
- Added a shared completion predicate and a browser regression so cancelled passages keep Copy and Regenerate while hiding the save action. All 27 deterministic browser cases passed before this follow-up, and all three focused Notes cases passed on the final code.
- The [audit report](docs/INSTRUCTION_AUDIT.md) records scoring, observed reads, limits, and enforcement. The inventory, preregistration, raw patches, blinded review and scorecard remain under ignored `output/instruction-audit/`.

## Architecture simplification

- Baseline `6a74138`. Root owns integration, lint policy, trace read/analytics, backup references and theme tokens. Server owns provider transport, queued-agent trace events, workspace tool dispatch and database writes. UI owns notebook chat streaming, reader panes and trace polling. Domain owns report evidence, trace projection and citation consumers.
- Cut duplicated control flow while retaining supported workflows, existing archives, permissions, cancellation, redaction and privacy boundaries. Measure production lines and TypeScript AST decision nodes across complete touched paths and the full source tree.
- Adopt ESLint with type-aware rules and compiler checks. Baseline existing complexity violations and disallow explicit `any` throughout production code. Keep the GitHub workflow paused.
- The architecture review and AST measurements are under ignored `output/simplicity/`. Across all production TypeScript and CSS, physical lines fell from 47,605 to 47,373, AST decisions from 5,338 to 5,255 and explicit `any` from 30 to 0. The repo-wide reduction falls short of 2×. The shared model trace observer replaces four implementations and the palette removes 53 overridden declarations.
- Separate negative lint probes rejected explicit `any`, a nonexhaustive switch and function complexity above 18. PostgreSQL integration requires isolated database URLs, which were unavailable. The rollback and typed entity write fixtures passed.
- `npm run verify` passed the lint checks, TypeScript, 271 unit and API tests, and the production build. `npm run verify:agents` passed 28 browser tests. A separate appearance and layout run passed three browser tests.
