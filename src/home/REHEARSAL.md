# NemoDoc product preview

Reference: stageshow `dark-hero`, filmed in `output/stageshow-gold.png`.
Kept the hierarchy of dark surfaces and one warm accent. Used NemoDoc's
existing interactive product components, source text, controls and brand.
The reference's deployment content, browser chrome and automatic loop do not
belong to this notebook and were not copied. The generated visual concept
guided the forest, copper, paper and serif treatment; existing product copy
and functionality take precedence over invented content in the concept.

User-driven states: highlight a passage; inspect an answer and open its cited
page; reveal a flashcard answer; advance the four-step agent example. The
agent illustration never starts inference or delivery. Animation has a pause
control and respects system reduced motion.

Captured: all four feature modes at 1440 and 390px; all agent steps at 320,
390 and 1440px; workspace light/dark and mobile; library light/dark. Evidence
is retained under `output/stageshow-*.png`. Existing browser journeys also
retain traces and video under `output/verification`.

Review: an independent visual pass identified distant mobile controls/results,
excess space beneath the desktop note and tiny activity labels. Moved the
compact feature panel before the document, centered desktop panel content,
and increased activity labels to 10–11px with wrapping. Removed decorative
window dots, a redundant status dot and a generic sparkle. Reused the real
brand component. Confirmed no horizontal overflow at 320/390/768/1440px and
no overflowing agent labels at any of the four steps, including sampled
transitional frames. Reduced-motion marker animation resolves to `none`.

Limitations: the kit film gate requires `.ss-stage` instrumentation and cannot
audit this existing real React preview. Its reference still was captured;
the reference itself reported an asymmetric badge and navigation inset.
Actual application verification uses isolated Playwright journeys, screenshots
and measured layout checks. No claim of a passing kit gate, a frame-by-frame
motion audit, or live provider verification is made.
