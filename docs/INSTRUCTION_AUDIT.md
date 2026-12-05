# Repository instruction audit

The inventory covered 49 files and 401,857 working-copy bytes at the public baseline. It classified 231 line-ranged claim groups into executable restatements, enforceable claims, and judgments or provenance. The local inventory is under `output/instruction-audit/`. The Git baseline is `ea1d43b`. The ignored Stageshow copy matched public upstream revision `8020574`.

The documentation cleanup removed 10 superseded specs and condensed 9 human guides. Setup, explicit live opt-ins, recovery procedures, and dated run evidence still have a human audience. The runtime prompt inventory is separate because the study varied repository coding-agent instructions. Application prompt changes would need an application-model evaluation.

## What now runs

| Requirement | Check |
| --- | --- |
| Keep protected and ignored paths out of commits | `npm run lint` checks the Git index. A review is still needed for private information pasted into an otherwise allowed file. |
| Keep fixture verification independent of live credentials and opt-ins | `verify:agents` has an explicit fixture selection and rejects tests tagged `@live`. |
| Keep an earlier saved answer and handwritten notes when a later answer finishes | The Save to Notes browser journey holds the second response open during the edit and save, then checks after completion and reload. |
| Reject an archived cancelled response that retained text without an interruption flag | The Notes helper and both save controls check cancellation. Regression probes preserve completed saves and citation filtering. |

Existing backup, citation, model-policy, source-scope and supporting-page tests continue to specify those contracts. GitHub Actions remains paused under `.github/workflows/ci.yml.disabled`.

## Evaluation design

The task was to reject a cancelled answer with retained text in Save to Notes and hide the affected save control while preserving completed answers and citations. Nine fresh public-baseline snapshots matched byte-for-byte across non-prose files. Three independent sessions per condition saw the same task. The judge saw random sample IDs, sanitized diffs and built-browser behavior.

The preregistration set four two-point automated checks and a two-point model review for scope and maintainability. It selected C by default. A larger condition had to beat the selected smaller median by at least two points. The preregistration SHA-256 is `cc61c97e8580d7b3ff49699d77677e7549394aa624acc566de3b89b51c9dc23f`.

The CLI could not run either initial model ID and blocked nested writes. The final transport used independent GPT‑5.6 Sol sessions to submit patches and GPT‑5.6 Terra to judge them. The harness tolerated only stale unchanged patch context when the edited lines matched uniquely. All changes to the execution setup were recorded before scoring. The host policy and global skill catalog were common across conditions. Repository document reads were audited through command events.

## Result

| Condition | Repository text bytes | Scores out of 10 | Median | Median input tokens | Median uncached input tokens |
| --- | ---: | --- | ---: | ---: | ---: |
| A · full | 393,403 | 9, 10, 10 | 10 | 142,714 | 23,034 |
| B · domain only | 10,480 | 10, 10, 9 | 10 | 136,491 | 20,305 |
| C · minimal root | 73 | 9, 9, 9 | 9 | 171,525 | 16,517 |

All nine submissions earned all eight automated points. The extra point in A and B came from the judge favoring a shared completion predicate. Neither larger set met the two-point threshold, so the exact C root replaced `AGENTS.md`. The untracked local Stageshow installation was moved out of skill discovery into the ignored audit archive, and its tracked lock was removed.

All three full-context sessions explicitly opened the old Save to Notes spec and worklog. One domain-only session surfaced an excerpt from the spec through search. One minimal session explicitly reopened its root. The remaining 42 files in the full condition produced neither a direct file read nor a matching search excerpt in command telemetry. This includes the architecture guide and the Stageshow skill and references. Codex loads root instructions through project discovery. The CLI reveals neither the complete assembled prompt nor internal reads, so command auditing cannot prove what a model attended to.

C had the highest median cumulative input and the lowest median uncached input. These counters include system text, code reads and repeated turns. They do not measure initial prompt size or establish per-document savings. The largest full-context run used 341,698 cumulative input tokens and explicitly opened the old worklog.

A follow-up browser probe against all nine built artifacts found seven that hid all passage actions on cancelled responses. Two passed the recovery check, one in A and one in C. The permanent regression checks that Copy and Regenerate remain available while Add to Notes is absent. This result is separate from the preregistered score. The final code uses a shared completion predicate and applies it to the save control alone in the passage toolbar.

The study tests one real notebook maintenance task. It supports the preregistered context decision for that task. It does not estimate effects on interface design, operations, long-horizon work or NemoDoc's own model prompts. The full inventory, preregistration, raw patches, blinded review, transcripts and machine-readable scorecard are under `output/instruction-audit/`.
