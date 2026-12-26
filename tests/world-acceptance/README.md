# World acceptance fixtures and performance bench

The acceptance adapter has a production-facing diagnostic summary and a separate
fixture-only invariant summary. Bind the actual runner and painter in workstream
15; the synthetic controls here do not establish whole-world plausibility or
impose natural-world biome, rainfall, morphology, or wetland count thresholds.

## Diagnostic summaries and explicit fixture invariants

`WorldMetrics` is descriptive: dimensions, land/water fractions, mean delivered
rain, wetland count, biome counts, and water-pixel mismatch count. It does not
contain seam or rain-shadow gates. `FixtureInvariantMetrics` contains only
controlled checks: translated seam-gradient delta, controlled ridge rain-shadow
ratio plus equal-upwind-supply flag, and wetland/open-water mismatches.
`runAcceptance` uses these hard fixture predicates only.

The seam fixture uses a non-symmetric five-gradient neighborhood with offsets
`[-2,-1,0,1,3]`. On every latitude row, it compares the seam neighborhood to the
corresponding neighborhood translated half a longitude turn into the interior.
The positive fixture is periodic under that translation; the negative fixture
changes the seam-side cell and breaks the gradient correspondence. Same-row
comparisons avoid comparing different latitude scales.

The rain-shadow fixture describes a synthetic ridge at `ridgeColumn`, two
equal-width windward/leeward strips, and equal representative upwind moisture
supply for both seasonal lanes. It compares medians only for those controlled
strips:

`median(windward delivered rain) / max(1e-6, median(leeward delivered rain)) > 1`

The reversed-rain fixture fails this predicate. This ratio is not applied to
natural generated worlds. Separate dry and wet reference fixtures vary the
rainfall scale; tests only verify their diagnostic rain totals are ordered.

`createAllLandDrainageFixture()` is a static test input: all cells are land, the
elevation field forms a non-flat slope toward one explicit low outlet, and the
outlet mask has one marked cell. It tests fixture shape and outlet policy inputs
only. It does not claim that production drainage routes this field correctly; #2
must bind and test the actual drainage output.

## Reproducible browser benchmark

With the real worker/world runner wired, use seed `424242`, size `2048 × 2048`,
sea level `30`, dump rate `2`, and `10` pass pairs. Run one cold sample and at
least three warm samples. Playback animation time is separate from worker
compute. `runBenchmark` preserves every sample's duration and instrumentation.
Provide the metadata explicitly for each run:

| Metadata | Required entry                                     |
| -------- | -------------------------------------------------- |
| CPU      | Model name                                         |
| OS       | Name and version                                   |
| Browser  | Name/version and headless or headed                |
| Revision | Git revision                                       |
| Date     | Local date                                         |
| Settings | Seed, dimensions, sea level, dump rate, pass pairs |

Each sample records worker wall time, main-thread long-task count, trace
artifact path, peak combined client/worker memory, retained replay bytes and
snapshot count, and responsiveness. Use `null` when an observation is
unavailable; do not infer combined memory from JS heap alone.

Target assessment has four explicit states: `pass`, `insufficient` (fewer than
three warm samples), `unavailable` (required observations missing), and
`over-budget`. The review targets are warm worker compute `≤10 s`, combined
incremental peak `≤512 MiB`, zero main-thread world-compute long tasks, and no
more than one prefetched replay snapshot. A measured overage is reported as
`over-budget`, even when fewer than three samples exist. Missing evidence is
never silently treated as a pass.

For rapid-change evidence, issue the large run and then two newer settings
changes while it is active. Workstream 15 must verify latest-request wins,
stale-job cancellation, and responsiveness. That integration workstream owns the
real browser trace and memory capture; this fixture harness does not fabricate
trace or timing evidence.

## Visual evidence

Run:

```sh
npm exec -- vitest run tests/world-acceptance/acceptance.test.ts
```

The test writes `/tmp/opencode/world-acceptance/diagnostics.html` from actual
harness reports. Its plot displays raw fixture mean rain, seam delta, controlled
rain-shadow ratio, biome-count bars, and named pass/fail checks for a positive
fixture and a deliberate seam-defect fixture. Capture that generated HTML with
the cached Firefox browser or the connected browser, saving evidence outside the
repository. State the fixture and revision. This proves only the harness
controls; after #2 binds the actual pipeline, capture live generated-world and
performance diagnostics separately.
