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
