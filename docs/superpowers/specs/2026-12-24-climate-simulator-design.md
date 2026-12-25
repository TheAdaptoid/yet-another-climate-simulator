# Climate Simulator — Design

Date: 2026-12-24
Status: builder review complete (GPT-6.2 Sol); pending human approval.

## Intent and why

A single-page toy climate simulator that shows believable precipitation geography emerging from a few simple, transparent rules. Storms sweep west-to-east across a noise-generated world, gaining moisture over water and losing it over land and while climbing; rain lands on the cell beneath the cloud. The point is to watch coastal regions get wet, interiors dry out, mountain ranges cast rain shadows, and saturated storms dump torrentially — all from rules simple enough to state in one breath each. The spec was worked out through a voice-dictated brainstorming session; the rules below are the agreed final form.

## Goals

- Implement the four agreed simulation rules exactly (see "Simulation model"), deterministically and unit-testably at cell granularity.
- Interactive UI with: sea-level slider, map-size control, excess-dump-rate selector, render-mode toggle, seed input field, regenerate button.
- Snappy at the default 1024×1024 grid: instant paint of the final map, smooth playback in real-time mode at ~10 ms per column step.
- Clean against the template toolchain: typecheck, lint (zero warnings), format, and tests all pass.

## Non-goals

- No atmospheric physics beyond the stated rules — no temperature, pressure, wind variation, evaporation feedback loops, or multi-storm weather systems.
- One deterministic sweep per run. No looping weather over time; Replay re-runs the same pass.
- No backend, persistence, or settings saved across reloads.
- Grid sizes beyond 2048×2048 are unsupported.

## Anti-goals (would be a failure even if it technically works)

- Per-cell DOM rendering (~1 million nodes) — the slowness this spec explicitly avoids by using a canvas pixel buffer.
- Unseeded randomness: a typed seed must reproduce the exact same world, including hidden noise settings.
- Fractional moisture values in the core model. The proportion choices (integer heights 0–100, one-for-one climb cost) keep everything integral; fractional dump rates were rejected for this reason.

## Constraints

- Stack fixed by the existing template: React 19 + TypeScript 6 + Vite 8 + Vitest 5 (with coverage), ESLint flat config with `--max-warnings 0`, Prettier. Node engines >=24.15 <25.
- Zero runtime dependencies beyond react/react-dom — noise generation is hand-rolled.
- Placeholder code in `src/` and `tests/` gets removed when implementation starts.
- All core numbers are integers: heights 0–100, moisture ≥ 0, rainfall ≥ 0.

## Approaches considered

1. **Pure TypeScript simulation core + React UI drawing into a single canvas on the main thread (chosen).** The rules live as plain functions over typed arrays, so every rule is directly unit-testable with hand-built mini grids — valuable for correctness on a million-cell map where bugs can't be eyeballed. A full 1024² sweep is milliseconds of simple arithmetic; the final map paints into a canvas `ImageData` buffer in one shot; playback repaints only newly updated strips. Trade-off: none significant up to 2048².
2. **Web Worker for computation.** Rejected: message plumbing buys nothing when the compute finishes in milliseconds and rendering must happen on the main thread anyway. Revisit only if sizes grow far past 2048² or playback demands it.
3. **DOM grid / WebGL texture rendering.** DOM rejected outright (1M nodes — the exact slowness the spec avoids). WebGL rejected as overkill: a canvas pixel buffer already paints in milliseconds at target sizes.

Sub-decision — noise: hand-rolled seeded value noise with a few octaves instead of pulling a `simplex-noise` library. Zero dependencies, and hidden internal settings can be drawn deterministically from the same seeded stream that produces terrain, which the reproducibility requirement demands.

## Simulation model (the agreed rules)

**World.** Square grid W×W (default 1024). Each cell has an integer height in 0–100: `height = round(noise × 100)` where noise ∈ [0,1] from the seeded generator.

**Water line.** Sea-level slider S ranges 0–100 (default ~30 — my proposal, matching the fraction of the original 300-of-1000). A cell is water iff `height ≤ S`; above it, land. The surface under a cloud is `surface = max(height, S)` — over ocean that is S itself, so storms fly flat over water and climb only when reaching land (agreed: clouds track the ground at a fixed height; the float offset is cosmetic in this top-down view).

**Storms.** One storm per row; all rows advance simultaneously left→right in a single deterministic pass ("prevailing wind" reading, agreed). The cloud enters at the left edge with moisture 0 and altitude referenced to sea level (my call: it approaches from the ocean side, so the first column's climb is measured from S).

Per-column processing when the storm of row r enters column c (c = 0..W−1), where `prevS` is the previous column's surface (`S` for c=0):

```
s       = max(height[r][c], S)
isWater = height[r][c] <= S

if isWater:
    moisture += 1                    # rule 1: evaporation; never amplified by rule 4
else:
    climb = max(0, s - prevS)        # rule 2: meters the cloud must rise (descents free)
    loss  = 1 + climb                # rule 1 dry-out + rule 2 cost (one moisture per meter climbed)
    if moisture > W / 4:             # rule 4: strictly greater than a quarter of map width
        loss *= R                     # excess dump rate; integer 1–5, default 2
    delivered = min(moisture, loss)   # floor at zero: the cloud cannot give what it lacks
    moisture -= delivered
    rain[r][c] += delivered           # rule 3: ground receives exactly what the cloud loses

prevS = s                            # altitude always tracks the surface; descents cost nothing
```

**Rule details settled in conversation:**

- Rule 1 is per column crossed: +1 over water, −1 over land, moisture uncapped.
- Rule 2 costs one moisture per meter of ascent; descending is free; because altitude always tracks `surface + offset`, the offset cancels out of every cost — only surface *changes* matter.
- Rule 4's threshold is a quarter of map width: on a 100-wide map it triggers at moisture ≥ 26 (the agreed example); on the default 1024 map, at ≥ 257. For widths not divisible by 4, compare against the exact fraction `W/4`. The multiplier applies to **both** kinds of loss (land dry-out and climbing) — equivalently, multiply their sum by R. Rule 4 amplifies losses only; ocean gains stay +1.
- Rate is re-evaluated per loss event from the cloud's current pre-event moisture, so a storm naturally drops back to normal rates once drained below the line — no hysteresis state needed. The agreed "until it falls back to 25%" behavior emerges automatically.
- When required loss exceeds available moisture, delivery is clamped: the ground gets what the cloud actually has and the cloud empties (agreed proposal).

**Worked check (island):** storm crosses ocean columns gaining +1 each; enters a coastal column of height h above S → loses `(h − S) + 1`; climbs inland terrain meter-by-meter losing one per meter gained; exits back to water and recharges. Ridge crossing: windward side drains the storm through climb costs, leeward columns receive little or nothing — rain shadow.

**Output.** `rain[r][c]` = total rainfall received by each cell over the pass. This is what the heat map shows.

## UI and rendering

**Controls:**

- Sea-level slider: 0–100, default ~30.
- Map-size control: square grid, default 1024, capped at 2048 (my call: one control sets both dimensions; minimum bound left to builder — suggest ≥ 64).
- Excess-dump-rate selector: integer 1–5, default 2 (agreed range; integer-only is my call).
- Render-mode toggle: Instant / Real-time.
- Seed input field + Regenerate button: typing a seed rebuilds that exact world; pressing Regenerate picks a fresh random seed and fills the field so the current world is visible/shareable (agreed).

**Rendering.** Single `<canvas>` with its backing store at W×H device pixels, CSS-scaled to fit the container (`image-rendering: pixelated`). Water cells render plain white (agreed). Land cells render on a red→blue ramp by accumulated rainfall normalized against the current run's maximum land rainfall: dry = red, wet = blue (agreed). Normalization is computed in the same pass as the simulation — milliseconds, not a separate costly step. Edge case with zero rain anywhere: uniform fallback tone (builder picks; e.g., dry end or neutral gray).

**Modes share one computed result** — identical numbers either way:

- **Instant:** compute the full sweep, paint the whole map once.
- **Real-time:** playback of the identical computation. The full geography is painted before playback begins — ocean white, land at the dry end of the ramp — so viewers see coastlines and ranges ahead of the storm (my call, resolving reviewer question 2). Each ~10 ms tick advances one column: rainfall colors update live on that strip with a cosmetic cloud-marker at the current column; it ends sitting on the finished map. Replay restores the pre-playback dry state and restarts from the left. Parameter changes recompute immediately and, in real-time mode, restart playback (my call).
- Interval mechanics (setInterval vs rAF accumulator) are the builder's choice; correctness is unaffected either way.

## Noise generation

A seeded PRNG chain derived from the user's seed drives both the terrain noise field **and** the hidden internal settings (octave scales, amplitudes, etc.). All such settings are randomized behind the scenes but reproducible per seed: same seed ⇒ identical map (agreed proposal — this is what makes the seed field meaningful). Value noise with a few octaves, normalized to [0,1], rounded × 100.

**Size-and-seed semantics (my call, resolving reviewer question 1):** noise is sampled in normalized coordinates across the map extent, so the same seed yields the same geographic composition at any size — the size control changes resolution/detail of that world view, not how much world it covers. The alternative (fixed per-cell scale, where bigger maps reveal more terrain) was rejected because geography's shape would then shift with size and reproducibility would become confusingly size-dependent.

## Decisions ledger

**Theirs (as decided in conversation):** uncapped moisture; integer heights 0–100; one-moisture-per-meter climbing; default 1024×1024 configurable map size; rule-4 threshold = quarter of width with the multiplier applying to both loss types; dump rate configurable 1–5×, default 2×; Instant + Real-time modes with ~10 ms steps; regenerate button plus seed field with hidden randomized settings; white water and blue-wet→red-dry normalized land heat map.

**Mine (proposed during conversation — checkable):** seed-derived determinism for hidden noise params; surface clamped to sea level over water so storms fly flat over oceans; descents free with always-tracking altitude (offset cosmetic); storm starts at moisture 0 arriving from a sea-level reference; loss clamped to available moisture with partial delivery; integer-only dump rates; square map via one control capped at 2048; Replay button and restart-on-change behavior; hand-rolled noise instead of a library; normalized noise sampling so the same seed gives the same geographic composition at any size (reviewer question 1); full terrain visible before real-time playback with rainfall painting progressively over it (reviewer question 2).

## Left to the builder

- Exact octave parameters and hidden-setting distributions for the noise generator.
- UI layout and styling within template conventions (control placement, canvas sizing behavior).
- Canvas CSS scaling details and device-pixel handling.
- Playback timing mechanism (setInterval vs rAF accumulator).
- Color-ramp interpolation between red and blue; fallback tone when max rainfall is 0.
- Height rounding choice (`round` vs `floor`).
- Minimum map-size bound (suggest ≥ 64).
- Whether the seed field accepts any positive integer or needs constraints.

## Testing expectations

Unit tests per rule on tiny hand-built grids: ocean recharge (+1 per water column); land dry-out; climb cost proportional to meters with free descents; threshold strictness at exactly W/4 vs above it; multiplier applied to both loss kinds and rain conserved to the ground beneath; zero-floor clamping with partial delivery; determinism (same seed ⇒ same heights, different seed ⇒ different). Integration: a full sweep on a small grid matches a hand-computed rainfall matrix. Performance is verified manually at default size rather than by strict timing assertions.