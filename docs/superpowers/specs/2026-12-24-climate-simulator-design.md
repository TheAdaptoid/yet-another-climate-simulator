# Climate Simulator — Design

Date: 2026-12-24 Status: revision 3 — every decision pinned (nothing left to
builder discretion); two new library dependencies proposed, awaiting your
approval; pending human approval before any code is written. Reviewed twice by
GPT-6.2 Sol (builder check + open-decision consult); all review questions
resolved.

## Intent and why

A single-page toy climate simulator that shows believable precipitation
geography emerging from a few simple, transparent rules. Storms sweep
west-to-east across a noise-generated world, gaining moisture over water and
losing it over land and while climbing; rain lands on the cell beneath the
cloud. The point is to watch coastal regions get wet, interiors dry out,
mountain ranges cast rain shadows, and saturated storms dump torrentially — all
from rules simple enough to state in one breath each. The spec was worked out
through a voice-dictated brainstorming session plus two GPT-6.2 Sol reviews;
every decision below is settled, so the builder only builds.

## Guiding principles

1. **Don't reinvent the wheel.** Where a library exists for a general
   capability, use it instead of writing our own: `simplex-noise` for the
   terrain noise field and `seedrandom` for the seeded random stream.
   Hand-written code is reserved for project-specific logic — the four
   simulation rules and their octave composition.
2. **Determinism first.** The same typed seed always reproduces the exact same
   world, including all hidden randomized settings; resizing keeps the
   overlapping region's terrain identical.

## Goals

- Implement the four agreed simulation rules exactly (see "Simulation model"),
  deterministically and unit-testably at cell granularity.
- Interactive UI with a toolbar: map-size select, sea-level slider, dump-rate
  selector, render-mode toggle, seed input field, regenerate button — every
  control's type, bounds, default, and behavior pinned below.
- Snappy at the default 1024×1024 grid: instant paint of the final map, smooth
  playback in real-time mode at ~10 ms per column step.
- Clean against the template toolchain: typecheck, lint (zero warnings), format,
  and tests all pass.

## Non-goals

- No atmospheric physics beyond the stated rules — no temperature, pressure,
  wind variation, evaporation feedback loops, or multi-storm weather systems.
- One deterministic sweep per run. No looping weather over time; Replay re-runs
  the same pass.
- No backend, persistence, or settings saved across reloads.
- Grid sizes beyond 2048×2048 are unsupported.

## Anti-goals (would be a failure even if it technically works)

- Per-cell DOM rendering (~1 million nodes) — the slowness this spec explicitly
  avoids by using a canvas pixel buffer.
- Unseeded randomness: a typed seed must reproduce the exact same world,
  including hidden noise settings.
- Fractional moisture values in the core model. Integer heights (0–100) and
  one-for-one climb costs keep everything integral; fractional dump rates were
  rejected for this reason.
- Hand-written noise or PRNG code where a maintained library covers it —
  explicitly rejected by this revision per the don't-reinvent-the-wheel
  principle (this supersedes the earlier hand-rolled-value-noise sub-decision).

## Constraints and stack

- Stack fixed by the existing template: React 19 + TypeScript 6 + Vite 8 +
  Vitest 5 (with coverage), ESLint flat config with `--max-warnings 0`,
  Prettier. Node engines >=24.15 <25.
- Runtime dependencies: react, react-dom, **simplex-noise@^4.0.3** and
  **seedrandom@^3.0.5** — both proposed per the library-first steer and awaiting
  your approval. simplex-noise is MIT, dependency-free, ~2 KB minified+gzipped,
  ships its own TypeScript declarations; seedrandom is MIT with zero
  dependencies. Dev dependency: **@types/seedrandom@^3.0.8** (DefinitelyTyped)
  supplies seedrandom's type declarations — the reason seedrandom was chosen
  over the README-suggested `alea`, which has no bundled types and no @types
  package. Install:
  `npm i simplex-noise seedrandom && npm i -D @types/seedrandom`.
- Placeholder code in `src/` and `tests/` gets removed when implementation
  starts.
- All core numbers are integers; grids use typed arrays — heights as
  `Uint8Array` (0–100 fits a byte), rainfall as `Int32Array`.

## Approaches considered

1. **Pure TypeScript simulation core + React UI drawing into a single canvas on
   the main thread (chosen).** The rules live as plain functions over typed
   arrays, so every rule is directly unit-testable with hand-built mini grids —
   valuable for correctness on a million-cell map where bugs can't be eyeballed.
   A full 1024² sweep is milliseconds of simple arithmetic; the final map paints
   into a canvas `ImageData` buffer in one shot; playback repaints only newly
   updated column strips. Trade-off: none significant up to 2048².
2. **Web Worker for computation.** Rejected: message plumbing buys nothing when
   the compute finishes in milliseconds and rendering must happen on the main
   thread anyway. Revisit only if sizes grow far past 2048² or playback demands
   it.
3. **DOM grid / WebGL texture rendering.** DOM rejected outright (1M nodes — the
   exact slowness the spec avoids). WebGL rejected as overkill: a canvas pixel
   buffer already paints in milliseconds at target sizes.

**Noise sub-decision (revised per your steer):** use the **simplex-noise**
library rather than hand-rolled value noise. Its v4 API `createNoise2D(random)`
accepts an injected PRNG function, so seeded reproducibility works identically
to a hand-rolled approach; octaves are composed by us using the standard fBm
recipe with our own randomized parameters — project-specific tuning, not
wheel-reinvention. The seeded stream comes from **seedrandom** (see Constraints
for why not `alea`).

## Architecture

```mermaid
flowchart LR
    SEED["Seed: UI field / Regenerate button"] --> PRNG["seedrandom stream<br/>rng = seedrandom(String(seed))"]
    PRNG --> NOISE["simplex-noise<br/>noise2D = createNoise2D(rng)"]
    PRNG --> SETTINGS["Hidden octave settings:<br/>4 x (spacing, amplitude, phaseX, phaseY)"]
    NOISE --> TERRAIN["generateHeights: Uint8Array of integers 0-100"]
    SETTINGS --> TERRAIN
    TERRAIN --> SWEEP["simulateSweep(heights, W, S, R):<br/>rain Int32Array + maxLandRain"]
    CTRL["Toolbar controls:<br/>size / sea level / dump rate / mode"] -->|"any change triggers recompute"| SWEEP
    SWEEP --> RAMP["colors.ts: rain to RGB per land cell<br/>water stays pure white"]
    RAMP --> BUFFER["ImageData buffer, W x W pixels, opaque"]
    PLAYER["Playback loop:<br/>rAF with 10 ms accumulator"] -->|"reveals one column strip per step"| BUFFER
    BUFFER --> CANVAS["canvas element: pixelated backing store,<br/>CSS-scaled square display"]
```

Pinned module layout (placeholders replaced at implementation start):

```
src/
  core/
    terrain.ts      generateHeights(seed, width): Uint8Array   — seedrandom + simplex-noise
    simulate.ts     simulateSweep(heights, width, seaLevel, dumpRate): SweepResult — pure functions
    colors.ts       landColor(rain, maxLandRain): RGB triple; WATER_RGB constant
  ui/
    App.tsx         toolbar controls + mode state; recomputes on parameter change
    MapCanvas.tsx   canvas + ImageData painting + cloud-marker element
    usePlayback.ts  rAF accumulator loop (one column per whole 10 ms)
  main.tsx          imports styles.css, mounts App
```

## Simulation model

### Grid types

```ts
export type DumpRate = 1 | 2 | 3 | 4 | 5;

export interface SweepResult {
  rain: Int32Array; // rainfall received by each cell, row-major, length W*W
  maxLandRain: number; // maximum rainfall over any land cell (0 if no land got rain)
}
```

### World and water line

Heights are integers $h \in \{0, \dots, 100\}$ produced by the seeded noise
field (see "Noise and terrain generation"). The sea-level slider $S$ ranges
0–100 (default 30). A cell is water exactly when

$$h \le S,$$

and land otherwise. The surface under a cloud is $\sigma = \max(h, S)$ — over
ocean that is $S$ itself, so storms fly flat over water and climb only when
reaching land. The cloud's float offset above ground is purely cosmetic in this
top-down view: it cancels out of every climb cost because only surface _changes_
matter, so there is no altitude control in the UI (settled).

### Storm sweep — one deterministic pass

One storm per row; all rows advance simultaneously left→right ("prevailing wind"
reading, agreed). Each storm enters at column 0 with moisture 0 and its altitude
referenced to sea level — it approaches from the ocean side, so a landfall at
column 0 measures its climb from $S$.

```ts
export function simulateSweep(
  heights: Uint8Array, // integer height per cell, row-major
  width: number, // square grid W x W
  seaLevel: number, // integer 0-100
  dumpRate: DumpRate, // rule-4 multiplier, integer 1-5
): SweepResult {
  const rain = new Int32Array(width * width);
  let maxLandRain = 0;
  const threshold = width / 4;

  for (let r = 0; r < width; r++) {
    let moisture = 0; // storms enter empty
    let prevSurface = seaLevel; // altitude reference: approached from the ocean side
    const rowBase = r * width;

    for (let c = 0; c < width; c++) {
      const h = heights[rowBase + c];
      const surface = Math.max(h, seaLevel);

      if (h <= seaLevel) {
        moisture += 1; // rule 1: evaporation over water — never amplified by rule 4
      } else {
        const climb = Math.max(0, surface - prevSurface); // rule 2: meters the cloud must rise
        let loss = 1 + climb; // rules 1+2: land dry-out plus ascent cost (one per meter)
        if (moisture > threshold) loss *= dumpRate; // rule 4: downpour multiplier, both loss kinds at once
        const delivered = Math.min(moisture, loss); // zero floor: the cloud cannot give what it lacks
        moisture -= delivered;
        rain[rowBase + c] += delivered; // rule 3: ground receives exactly what the cloud loses
        if (delivered > maxLandRain) maxLandRain = delivered;
      }
      prevSurface = surface; // altitude always tracks the surface; descents are free
    }
  }
  return { rain, maxLandRain };
}
```

Per-column processing flow:

```mermaid
flowchart TD
    A["Storm of row r enters column c<br/>prevS = previous column's surface (seaLevel at c = 0)"] --> B{"height of cell <= seaLevel ?"}
    B -- "yes: water" --> C["moisture += 1<br/>Rule 1 evaporation — never amplified by rule 4"]
    B -- "no: land" --> D["climb = max(0, surface - prevS)<br/>loss = 1 + climb<br/>Rules 2 and 1: ascent cost plus dry-out"]
    D --> E{"moisture greater than W / 4 ?"}
    E -- yes --> F["loss multiplied by dumpRate R<br/>Rule 4 downpour (applies to both loss kinds)"]
    E -- no --> G["loss unchanged"]
    F --> H["delivered = min(moisture, loss)<br/>moisture -= delivered; rain += delivered<br/>Rules 3 and zero floor"]
    G --> H
    C --> I["prevS = max(height, seaLevel)<br/>advance to next column"]
    H --> I
```

### Rule details settled in conversation

- **Rule 1** is per column crossed: +1 over water, −1 (as part of `loss`) over
  land; moisture uncapped; floors at zero. On a wide map a storm can charge up
  to hundreds of units over open ocean.
- **Rule 2** costs one moisture per meter of ascent ($\text{climb cost} =
  \max(0, \sigma_{new} - \sigma_{prev})$, one-for-one); descending is free;
  because altitude always tracks $\sigma + \text{offset}$, the offset cancels
  out of every cost — only surface _changes_ matter.
- **Rule 4** triggers strictly above a quarter of map width: loss events
  multiply by $R$ while $m > W/4$, where $m$ is the integer moisture and $W/4$
  the exact fraction. With integer moisture this means triggering at $m \ge
  \lceil W/4 \rceil + 1$ when $4 \mid W$: **26** on your agreed 100-wide
  example, **257** on the default 1024 map ($W=65$ gives threshold 16.25,
  triggering at 17). The multiplier applies to **both** kinds of loss —
  equivalently, multiply their sum by $R$. Rule 4 amplifies losses only; ocean
  gains stay +1.
- The rate is re-evaluated per loss event from the cloud's current pre-event
  moisture, so a storm naturally drops back to normal rates once drained below
  the line — the agreed "until it falls back to 25%" behavior emerges
  automatically, with no hysteresis state.
- When required loss exceeds available moisture, delivery is clamped:
  $\text{delivered} = \min(m, \text{loss})$ — the ground gets what the cloud
  actually has and the cloud empties (agreed proposal).

**Worked check (island):** storm crosses ocean columns gaining +1 each; enters a
coastal column of height $h > S$ → loses $(h - S) + 1$; climbs inland terrain
meter-by-meter losing one per meter gained; exits back to water and recharges.
Ridge crossing: the windward side drains the storm through climb costs, leeward
columns receive little or nothing — the rain shadow.

**Output.** `rain[r][c]` = total rainfall received by each cell over the pass
(each cell receives exactly one delivery event per sweep). This is what the heat
map shows.

## Noise and terrain generation

```mermaid
flowchart LR
    S["seed: integer 1 - 4294967295"] --> R["rng = seedrandom(String(seed))<br/>one shared stream for everything below"]
    R --> N["noise2D = createNoise2D(rng)<br/>simplex-noise v4, output in [-1, 1]"]
    R --> O["Hidden settings drawn per octave,<br/>coarse to fine: spacing, amplitude, phaseX, phaseY"]
    N --> F["fBm composition over rotated lattice coordinates"]
    O --> F
    F --> H["height = round(100 * n), integer 0-100<br/>Uint8Array, anchored at origin (resizing reveals more world)"]
```

**Seeded stream.** The seed is a decimal integer in $[1, 4294967295]$. One
`seedrandom(String(seed))` instance feeds `createNoise2D(rng)` first and then
the hidden-setting draws — deterministic because consumption order is fixed in
code. These per-octave settings are the **only** randomized hidden settings
(matching "settings randomized behind the scenes"): four octaves × {spacing,
amplitude, phaseX, phaseY}.

**Octave table** (half-open ranges; coarse to fine), adapted from the GPT-6.2
Sol consult for simplex sampling — spacing is now a wavelength in cells rather
than a value-noise lattice interval:

| Octave | Spacing (cells per feature) |         Raw amplitude weight |
| ------ | --------------------------: | ---------------------------: |
| 1      |        `[96, 160)` integers | `[1.00, 1.20)` uniform float |
| 2      |         `[40, 64)` integers | `[0.46, 0.60)` uniform float |
| 3      |         `[17, 27)` integers | `[0.22, 0.30)` uniform float |
| 4      |          `[7, 11)` integers | `[0.10, 0.16)` uniform float |

Phases are uniform in $[0, 1)$ in noise coordinates (the consult's "lattice
units" phases adapted — simplex has no integer lattice). World-cell coordinates
are rotated by the consult's transform $(u, v) = (0.8x - 0.6y,\; 0.6x + 0.8y)$
so terrain features don't align to the screen axes. Per octave $k$, sample $s_k
= \text{noise2D}(u/\text{spacing}_k + p_x,\; v/\text{spacing}_k + p_y) \in [-1,
1]$, remap $\tilde{s}_k = (s_k + 1)/2 \in [0, 1]$, then normalize and square
(consult recommendation — biases the distribution so sea level 30 sits sensibly
mid-range; the slider covers aesthetic tuning):

$$n(x,y) = \left(\frac{\sum_{k=1}^{4} a_k\,\tilde{s}_k}{\sum_{k=1}^{4} a_k}\right)^{2} \in [0, 1]$$

Height rounding is pinned to `Math.round` (consult recommendation): $h =
\operatorname{round}(100\,n)$ — matches the settled world rule and avoids
floor's downward bias at the shoreline. No setting or coordinate depends on map
width: the lattice is anchored at the origin, so resizing reveals more world
with overlapping terrain identical (settled semantics preserved).

```ts
import { createNoise2D } from 'simplex-noise';
import seedrandom from 'seedrandom';

interface OctaveSetting {
  spacing: number; // wavelength in cells
  amplitude: number; // relative weight
  phaseX: number; // uniform [0, 1) in noise coordinates
  phaseY: number;
}

const OCTAVE_RANGES = [
  { spacing: [96, 160] as const, amplitude: [1.0, 1.2] as const },
  { spacing: [40, 64] as const, amplitude: [0.46, 0.6] as const },
  { spacing: [17, 27] as const, amplitude: [0.22, 0.3] as const },
  { spacing: [7, 11] as const, amplitude: [0.1, 0.16] as const },
];

export function generateHeights(seed: number, width: number): Uint8Array {
  // One seeded stream drives the noise field AND every hidden setting,
  // so a typed seed always reproduces the exact same world.
  const rng = seedrandom(String(seed));
  const noise2D = createNoise2D(rng);

  // Draw order per octave is fixed: spacing, amplitude, phaseX, phaseY — coarse to fine.
  const settings: OctaveSetting[] = OCTAVE_RANGES.map(
    ({ spacing, amplitude }) => ({
      spacing: Math.floor(rng() * (spacing[1] - spacing[0])) + spacing[0],
      amplitude: rng() * (amplitude[1] - amplitude[0]) + amplitude[0],
      phaseX: rng(),
      phaseY: rng(),
    }),
  );

  const heights = new Uint8Array(width * width);
  for (let y = 0; y < width; y++) {
    for (let x = 0; x < width; x++) {
      // Rotate the lattice so features don't align to screen axes.
      const u = 0.8 * x - 0.6 * y;
      const v = 0.6 * x + 0.8 * y;

      let weighted = 0;
      let totalAmplitude = 0;
      for (const s of settings) {
        const n = noise2D(u / s.spacing + s.phaseX, v / s.spacing + s.phaseY); // [-1, 1]
        weighted += s.amplitude * ((n + 1) / 2); // remap to [0, 1]
        totalAmplitude += s.amplitude;
      }
      const shaped = (weighted / totalAmplitude) ** 2;
      heights[y * width + x] = Math.round(shaped * 100); // integer height 0-100
    }
  }
  return heights;
}
```

## UI specification

Layout pinned (GPT-6.2 Sol consult): a wrapping toolbar above a centered square
canvas, styled in the existing global `src/styles.css` (already imported by
`main.tsx`) with native controls and visible labels; the toolbar wraps on narrow
screens and leaves the map the full available width. Canvas CSS:
`width: min(100%, 75svh); aspect-ratio: 1 / 1`, centered.

Toolbar order, pinned left to right: **map-size select · sea-level slider +
readout · dump-rate select · seed field + Regenerate · Instant/Real-time radio
group · Replay button.**

| Control   | Type and values (pinned)                                                                                                                                     | Behavior                                                                                                                                               |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Map size  | `<select>` with options labeled `64 × 64`, `128 × 128`, `256 × 256`, `512 × 512`, `1024 × 1024` (default), `2048 × 2048`; each step doubles the visible span | Applies immediately: terrain regenerated on the fixed lattice anchored at origin (reveals more world, overlapping terrain identical); sweep recomputed |
| Sea level | `<input type="range">`, min 0, max 100, step 1, default **30**, numeric readout beside it                                                                    | Applies immediately; full recompute each change                                                                                                        |
| Dump rate | `<select>` with options `1×` … `5×` mapping to integer values, default `2×`                                                                                  | Applies immediately                                                                                                                                    |
| Mode      | Radio group labeled Instant / Real-time, default **Instant**                                                                                                 | Switching recomputes and repaints per the mode rules below                                                                                             |
| Replay    | Button, enabled only in Real-time mode (including during playback)                                                                                           | Restores the dry pre-playback state and restarts from column 0                                                                                         |

**Seed field rules** (consult recommendations, pinned): labeled text input with
`inputMode="numeric"`. Reading trims surrounding whitespace; valid input is
decimal digits only — leading zeros allowed — representing an integer in $[1,
4294967295]$. Valid changes apply immediately; the parsed integer is
canonicalized before use, so `042` and `42` yield the same world. Invalid text
stays editable with an inline error message below the field while the last valid
world is retained (no recompute). On blur, valid text is canonicalized in the
field. **Regenerate**: draw a `Uint32` via
`crypto.getRandomValues(new Uint32Array(1))[0]`, redraw zero and the currently
active seed; fill the field with its decimal form and apply it even if the draft
was invalid. The app boots with a freshly drawn random seed using the same draw
path.

## Rendering and modes

**Both modes share one computed result** — `simulateSweep` runs fully before any
painting, so numbers are identical either way and `maxLandRain` is known upfront
(playback colors use the run's final normalization scale).

### Canvas mechanics (pinned)

- Backing store is $W \times W$ device pixels — one pixel per cell, independent
  of `devicePixelRatio`; CSS scales the display; `image-rendering: pixelated`.
- One opaque `ImageData` buffer. Instant mode paints the whole map once with a
  single `putImageData(buffer, 0, 0)`. Real-time updates only newly due columns
  each tick using the dirty-rect form `putImageData(buffer, 0, 0, x, y, w, h)`.
- Water cells are always pure white `(255, 255, 255)` (agreed).
- Land heat ramp: with $t = \text{rain} / \max_{\text{land}}\text{rain}$ (and $t
  = 0$ when the max is 0), each sRGB channel interpolates linearly from dry
  `(210, 59, 50)` to wet `(36, 85, 214)`, rounded per channel — red is dry, blue
  is wet (agreed direction):

$$c(t) = \operatorname{round}\!\big(c_{\text{dry}} + t\,(c_{\text{wet}} - c_{\text{dry}})\big)$$

- Zero-rain fallback: when `maxLandRain === 0`, all land renders the same dry
  red in both modes (pinned; settles the earlier builder choice).

```ts
export const WATER_RGB = [255, 255, 255] as const; // water: pure white
const DRY_RGB = [210, 59, 50]; // red — dry end of ramp
const WET_RGB = [36, 85, 214]; // blue — wet end of ramp

export function landColor(
  rain: number,
  maxLandRain: number,
): [number, number, number] {
  const t = maxLandRain === 0 ? 0 : rain / maxLandRain; // zero-rain fallback: dry red
  return DRY_RGB.map((dry, i) => Math.round(dry + t * (WET_RGB[i] - dry))) as [
    number,
    number,
    number,
  ];
}
```

### Mode state flow (pinned)

```mermaid
stateDiagram-v2
    [*] --> Instant : default mode; full sweep computed, whole map painted once
    Instant --> RealTimeDry : toggle to Real-time — recompute, paint whole map dry first
    RealTimeDry --> Playing : playback begins automatically at column 0
    Playing --> Playing : every whole 10 ms — reveal next column strip, move cloud marker
    Playing --> Finished : last column reached; marker stays on final column
    Finished --> Playing : Replay pressed — restore dry state, restart from left
```

- **Instant:** compute the full sweep, paint the whole map once; the cloud
  marker is hidden.
- **Real-time:** the full geography paints first — water white, land at $t = 0$
  (dry red) — so coastlines and ranges are visible ahead of the storm (settled).
  Playback then begins automatically from column 0: each tick advances one
  column, rainfall colors update live on that strip, and the cloud marker tracks
  the current column. It ends sitting on the finished map with the marker on the
  final column; Replay restores the dry pre-playback state and restarts.
- **Parameter changes** recompute immediately in either mode: Instant repaints
  the finished map; Real-time restores the dry state and restarts playback from
  the left (my call, kept).

### Playback timing (pinned — consult recommendation)

`requestAnimationFrame` with a 10 ms accumulator: simulation steps stay
independent of display refresh, and the canvas updates once per frame. rAF
naturally pauses in background tabs; a `visibilitychange` handler resets the
timestamp on return so hidden time never causes a catch-up burst. (`setInterval`
rejected: its throttling behavior varies by context and would need extra
guarding for no benefit here.)

```ts
const STEP_MS = 10; // pinned: one column per whole accumulated 10 ms

function startPlayback(
  width: number,
  onStep: (firstDueCol: number, lastDueCol: number) => void,
): () => void {
  let revealed = -1; // no columns revealed yet
  let accumulatorMs = 0; // sub-step remainder is retained across frames
  let lastTs: number | null = null;

  const onVisibility = (): void => {
    if (!document.hidden) lastTs = null; // reset clock after hidden — no catch-up burst
  };
  document.addEventListener('visibilitychange', onVisibility);

  function frame(ts: number): void {
    if (lastTs === null) lastTs = ts; // first frame, or return from hidden
    accumulatorMs += ts - lastTs;
    lastTs = ts;

    let due = revealed;
    while (accumulatorMs >= STEP_MS && due < width - 1) {
      due++;
      accumulatorMs -= STEP_MS; // keep the remainder
    }
    if (due > revealed) {
      onStep(revealed + 1, due); // paint all newly due columns together this frame
      revealed = due;
    }
    if (revealed < width - 1) requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
  return () => document.removeEventListener('visibilitychange', onVisibility);
}
```

### Cloud marker (pinned — consult recommendation)

A down-pointing triangle SVG in a gutter strip directly above the canvas,
spanning the map's displayed width:
`<svg viewBox="0 0 12 8" width="12" height="8"><polygon points="1,1 11,1 6,7" fill="#20242B" stroke="#FFFFFF"/></svg>`.
Positioned at `left: ((column + 0.5) / W × 100)%` of the displayed map width
with `translateX(-50%)`, so its tip marks the storm's shared front across all
rows without covering any rainfall or water pixels. Hidden before the first step
and in Instant mode; it stays on the final column after playback ends. One
pointer, no sprite stack — altitude is cosmetic in this top-down view.

## Testing expectations

Unit tests per rule on tiny hand-built grids: ocean recharge (+1 per water
column); land dry-out; climb cost proportional to meters with free descents;
threshold strictness at exactly $W/4$ versus above it (including non-divisible
widths); multiplier applied to both loss kinds and rain conserved to the ground
beneath; zero-floor clamping with partial delivery.

Determinism: `generateHeights(seed)` called twice yields identical heights; a
different seed yields different terrain; the same seed at two map sizes yields
identical heights in the overlapping region (fixed-lattice anchoring).

Integration: a full sweep on a small grid matches a hand-computed rainfall
matrix. Performance is verified manually at default size rather than by strict
timing assertions.

## Decisions ledger

**Theirs (decided in conversation):** uncapped moisture; integer heights 0–100;
one-moisture-per-meter climbing with free descents; default 1024×1024
configurable map size where resizing reveals more land area rather than
resolution of one composition; rule-4 threshold = quarter of width, strictly
greater, multiplier applying to both loss kinds; dump rate configurable 1–5×,
default 2×; Instant + Real-time modes with ~10 ms steps; regenerate button plus
seed field with hidden randomized settings; white water and blue-wet→red-dry
normalized land heat map; **library-first principle — use `simplex-noise`
instead of hand-rolled noise** (this session's steer, overriding the consult's
hand-rolled recommendation).

**From GPT-6.2 Sol consult (adopted):** octave ranges table with per-octave draw
order; rotated lattice coordinates; normalized-and-squared noise shaping;
`Math.round` height rounding; map-size select with doubling options 64–2048,
default 1024×1024, applied immediately; seed-field validity rules (integer
1–4294967295, digits-only with leading zeros, trim, blur canonicalization,
inline error keeping last valid world) and regenerate behavior
(`crypto.getRandomValues`, redraw zero and active seed, fills field even on
invalid draft); wrapping-toolbar layout and control order; canvas CSS
`min(100%, 75svh)` with 1/1 aspect ratio in global `styles.css`; backing store
$W \times W$ independent of DPR with `image-rendering: pixelated` and opaque
ImageData dirty-rect painting; ramp endpoints dry `(210, 59, 50)` → wet
`(36, 85, 214)` with zero-rain fallback at dry red in both modes;
rAF-with-accumulator playback with visibility reset; cloud-marker triangle spec
(SVG, `#20242B` fill, white stroke, tip at column center fraction). Adaptations:
lattice-unit phases became $[0, 1)$ noise-coordinate offsets because simplex has
no integer lattice; the consult's per-octave "salt" draws dropped as unnecessary
with the library.

**Mine (proposed during conversation — checkable):** `seedrandom` chosen over
the README-suggested `alea` for TypeScript type support under the template's
strict-TS policy; seed-derived determinism for hidden noise settings; surface
clamped to sea level over water so storms fly flat over oceans; storm starts at
moisture 0 from a sea-level reference; loss clamped to available moisture with
partial delivery; integer-only dump rates; square map via one control capped at
2048; Replay button and restart-on-change behavior; full terrain visible before
real-time playback with rainfall painting progressively over it.
