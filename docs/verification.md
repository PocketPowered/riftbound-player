# Release verification

The proposed 1.1.0 update passes 30 source-client/runner tests and the real stdio test against the
bundled plugin. The desktop packager validates the manifest; both release archives build locally.
This is prepared for review, not a published release. Pinned installation URLs still reference 1.0.0
until the new release assets are published.

The source integration completed both deterministic matches through the real Kotlin engine with zero
stale retries. Two actual `gpt-6-luna` low-effort models then completed a synthetic-card game 8–7 in
140.3 seconds: 91 accepted actions, 50 model decisions, 41 forced steps and zero errors. Median model
latency was 2.63 seconds, p95 3.81 seconds. This uses the optional Codex app-server runner, not the
normal desktop chat loop. Cards/identities were invented fixtures; this does not establish full-corpus
correctness or production match speed. The earlier spell-heavy production sample is not comparable.

The older `gpt-5.6-luna` completed only two isolated samples before rate limiting. There is no evidence
from this small comparison that changing models improves latency. Model accounting in the continuous
game reported 2,323,621 input tokens, including 34,048 cached tokens, and 3,282 output tokens. Faster
play does not establish lower billed cost; no dollar estimate is made from subscription usage.

Both source and packaged MCP tests cover image content. The new model game did not request artwork,
and desktop installation dialogs remain unverified. Auth recovery, seat isolation, receipts, group
movement, waiting and forced-step exclusions have regression coverage. Normal host permissions,
continuation, model limits and game deadlines still apply.


After explicit user approval, four saved production positions were sent as isolated seat-redacted
views. All returned capabilities validated. Current Luna's compact/full medians were 4.940/4.661
seconds; compact JSON was 52.4% smaller but did not show a latency advantage. Older Luna completed two
compact samples at a 6.634-second median, then rate-limited; a full-view attempt also rate-limited.
Answers were tactically inconsistent, so legality is not a strategy-quality grade.

A bounded production Diana mirror with two current Luna low-effort players reached 2–2, turn 7,
sequence 101 in five minutes. It produced 71 accepted actions, 73 model decisions, 121 MCP calls,
no malformed model actions and two recovered stale/choice errors. Median model latency was 2.874
seconds, p95 5.149 seconds. Both runners stopped at budget without conceding; the game was unfinished.
Different draws prevent a controlled comparison with the earlier 29-minute trial. Provider accounting
reported 8,296,234 input tokens (553,984 cached) and 4,988 output tokens; lower cost remains unproven.

The initial empty invite lobby revealed a missing-cursor bug, fixed by omitting the optional cursor
until one exists. A second regression covers graceful stopping when inference reaches the time budget,
without hiding provider errors before the deadline. Both fixes are included in the 30 source tests.
The production processes ran before the budget-summary correction and stopped normally during waits.
Private snapshots and credentials are not published in this repository.
