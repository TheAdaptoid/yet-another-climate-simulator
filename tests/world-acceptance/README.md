# World acceptance fixtures and performance bench

This harness owns controlled, deterministic acceptance checks. It does not
establish that a generated world is plausible: the real pipeline and painters
must be bound by workstream 15 in its separately owned integration test.

## Hard fixture gates

`runAcceptance(adapter, settings)` injects a runner, summary adapter, and
water-pixel painter check. It reports four independent results: seam gradient
continuity, controlled matched-strip rain shadow, wetland placement, and
water-pixel agreement. The fixtures compare equivalent rows and use
`median(windward) / max(1e-6, median(leeward)) > 1`. Synthetic fixtures include
sea/open water and an inland lake mask. The positive case and deliberate seam
and water-color failures are separate controls; one failure does not mask the
other checks.

Seeded fixture regressions check array shape, finite elevation in `[0,100]`,
nonnegative seasonal delivered-rain values, valid mask values `{0,1,2}`, and
byte-range categorical IDs. These are data-integrity checks only. Biome counts,
land/water fractions, and natural-world morphology are descriptive, never
universal pass thresholds. There is no whole-world acceptance claim before
workstream 15 binds the actual pipeline and painters.

## Reproducible browser benchmark

Use a build/revision with the real worker and world runner wired. Set a fixed
seed and run the square `2048 × 2048` world with sea level `30`, dump rate `2`,
and `10` pass pairs. Do one cold run, then at least three warm runs. Measure
worker wall time separately from rainfall playback animation. Record:

| Metadata          | Required entry                                                    |
| ----------------- | ----------------------------------------------------------------- |
| Revision and date | Git revision, local date                                          |
| Host              | CPU model, OS/version, available memory                           |
| Browser           | Name/version, headless or headed                                  |
| World settings    | Seed, width/height, sea level, dump rate, pairs                   |
| Timings           | Cold and each warm worker wall-time in ms                         |
| Responsiveness    | Long-task count during compute; input/UI responsive yes/no        |
| Trace             | Trace artifact path, or `unavailable` with reason                 |
| Memory            | Peak incremental client+worker bytes or `unavailable` with reason |
| Replay retention  | Snapshot count and retained bytes, including prefetched           |

Run one additional rapid-change sequence while the largest run is active: start
the fixed large world, submit two newer settings changes, and verify the latest
request wins, stale work is cancelled/rejected, controls remain responsive, and
no more than one replay snapshot is retained. Record traces or browser
task-manager evidence. Do not infer per-worker peak memory from JS heap alone;
write `unavailable` if the browser cannot measure combined memory.

Review targets (not automatic acceptance gates until the reference desktop is
named and real pipeline is connected): warm compute `≤10 s`, combined
incremental peak `≤512 MiB`, zero main-thread world-compute long tasks, and at
most one prefetched replay snapshot. Report raw measurements and obtain explicit
budget sign-off for any exceeded or unmeasurable target.

## Visual evidence

Run `npm exec -- vitest run tests/world-acceptance/acceptance.test.ts`. The
diagnostic test writes `/tmp/opencode/world-acceptance/diagnostics.html`,
generated from real harness reports for a passing fixture and a deliberate
seam-defect fixture. Capture it with the cached headless browser (use a unique
profile path):

```sh
/home/marion/.cache/ms-playwright/firefox-1532/firefox/firefox \
  --headless --no-remote \
  --profile /tmp/opencode/world-acceptance/firefox-profile \
  --screenshot /tmp/opencode/world-acceptance/diagnostics.png \
  file:///tmp/opencode/world-acceptance/diagnostics.html
```

Attach the image or a recording in the implementation PR. State that this is
controlled fixture evidence, not live whole-world proof. Once app integration is
available, capture its actual generated worlds and the performance run,
including seed/settings/browser/revision and the route or command used.
