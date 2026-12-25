# Climate Simulator — Implementation Plan

Date: 2026-12-24 Spec (approved):
`docs/superpowers/specs/2026-12-24-climate-simulator-design.md` (commit
`0077bd8`) Execution context: inline on `main`, no subagents, after user
approval. One commit per task.

## Scope check

Single subsystem (one app), so one plan. No split needed.

## Template constraints — read before writing any code

These are enforced by the repo config; violating them fails CI-style scripts:

- **ESLint** (`eslint . --max-warnings 0`, `noInlineConfig: true` — no
  `eslint-disable` comments allowed):
  - `func-style: declaration` — use `function name() {}`, not arrow-function
    declarations for named functions. Inline callbacks may stay arrows.
  - `simple-import-sort` — imports must be sorted; run `npm run format` after
    edits (prettier does not reorder imports, so sort manually).
  - `eqeqeq`, `object-shorthand`, `one-var: never`, `no-unneeded-ternary`,
    `no-nested-ternary`.
  - `@vitest/eslint-plugin` rules apply to test files; follow testing-library
    conventions (queries by role/label/text, not container queries where a
    better query exists).
- **TypeScript** (`strict`, plus):
  - `verbatimModuleSyntax` → type-only imports must use
    `import type { X } from '...'`.
  - `noUncheckedIndexedAccess` → array indexing yields `T | undefined`; handle
    it (tests included).
  - `erasableSyntaxOnly` → no enums, no parameter properties. Use string-literal
    unions and plain interfaces.
  - `exactOptionalPropertyTypes`, `noUnusedLocals/Parameters`.
- **Prettier** (`npm run format` before committing): single quotes, 80 cols,
  trailing commas, `singleAttributePerLine: true`.
- **Vitest coverage**: `perFile: true` with 100%
  branches/functions/lines/statements over `src/**/*.{ts,tsx}`. Every source
  file must be fully exercised by tests — including UI files. Plan each task
  accordingly; a task is only done when its files are at threshold.
- **Test env**: jsdom (vite.config.ts), setup file `tests/setup.ts` (jest-dom +
  cleanup) stays as-is. `@testing-library/react`, `user-event`, `jest-dom`
  already installed.

## Pinned values (from approved spec — do not re-derive, copy these)

| Thing                                             | Value                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Map sizes (`<select>`)                            | 64, 128, 256, 512, **1024 (default)**, 2048; square map only                                                                                                                                                                                                                                                                                        |
| Sea-level slider                                  | 0–100, step 1, default **30**; water iff `height <= S`; surface `= max(height, S)`                                                                                                                                                                                                                                                                  |
| Dump-rate select                                  | integers 1–5×, default **2×**                                                                                                                                                                                                                                                                                                                       |
| Rain threshold                                    | strictly `m > W / 4` (integer m ⇒ ≥ ⌈W/4⌉+1 when 4∣W: 26 at W=100)                                                                                                                                                                                                                                                                                  |
| Moisture rule 1                                   | +1 per water column, −1 base loss per land column; uncapped; floor 0                                                                                                                                                                                                                                                                                |
| Climb cost (rule 2)                               | `climb = max(0, σ_new − σ_prev)` moisture per meter gained; descents free                                                                                                                                                                                                                                                                           |
| Rule 4 dump                                       | multiplier applies to BOTH loss kinds                                                                                                                                                                                                                                                                                                               |
| Rain conservation (rule 3)                        | `delivered = min(moisture, loss)` — clamped partial delivery; exactly one delivery event per cell per sweep                                                                                                                                                                                                                                         |
| Noise                                             | `simplex-noise@^4.0.3` + `seedrandom@^3.0.5`; 4 octaves; spacing `[96,160) [40,64) [17,27) [7,11)`; amplitude `[1.00,1.20) [0.46,0.60) [0.22,0.30) [0.10,0.16)`; draw order per octave: spacing, amplitude, phaseX, phaseY (phases uniform [0,1)); rotation `(0.8x−0.6y, 0.6x+0.8y)`; heights `Uint8Array`, values = `Math.round(normalized × 100)` |
| Seed field                                        | integer 1–4,294,967,295, digits-only; canonicalize leading zeros before applying (`042` ≡ `42`); trim input; invalid → inline error, keep last valid world; Regenerate draws `crypto.getRandomValues(new Uint32Array(1))[0]`, redraws zero and active seed, fills field even if draft is invalid                                                    |
| Colors                                            | water white `(255,255,255)`; land dry red `(210,59,50)` → wet blue `(36,85,214)`, ramp linear per channel, `t = rain / maxLandRain`; zero-rain fallback = dry red; cloud marker = SVG down-triangle `#20242B` white stroke in gutter above canvas at `((column + 0.5) / W)`                                                                         |
| Modes                                             | Instant (compute once + single full paint) vs Real-time (whole map pre-painted dry, then playback); radio group default **Instant**                                                                                                                                                                                                                 |
| Playback                                          | rAF loop with 10 ms accumulator; reset timestamp on `visibilitychange`; `setInterval` forbidden; dirty-rect `putImageData`; Replay enabled only in Real-time, restores dry state; parameter changes recompute immediately and restart playback in Real-time                                                                                         |
| Canvas CSS                                        | `width: min(100%, 75svh); aspect-ratio: 1 / 1`; backing store W×W device pixels (DPR-independent); `image-rendering: pixelated`                                                                                                                                                                                                                     |
| Toolbar order (wrapping, global `src/styles.css`) | size select · sea-level range + readout · dump-rate select · seed field + Regenerate · Instant/Real-time radios · Replay                                                                                                                                                                                                                            |

Where the plan says "per spec §X", copy the exact snippet from the approved
design doc verbatim — it is the single source of truth for storm scheduling and
octave normalization details not repeated here.

---

## Task 1 — Install approved libraries

Files: `package.json`, `package-lock.json`.

```bash
npm i simplex-noise@^4.0.3 seedrandom@^3.0.5
npm i -D @types/seedrandom@^3.0.8
```

Verify installed versions match (`simplex-noise` 4.0.3, `seedrandom` 3.0.5).
Runtime API check: `createNoise2D(prng)` accepts an injectable PRNG; seedrandom
default export is a callable factory.

Commit: `Add simplex-noise and seedrandom dependencies`.

## Task 2 — Core constants and types (TDD-free data module)

Create `src/core/types.ts`:

```ts
export const MAP_SIZES = [64, 128, 256, 512, 1024, 2048] as const;
export type MapSize = (typeof MAP_SIZES)[number];
export const DEFAULT_MAP_SIZE: MapSize = 1024;
export const SEA_LEVEL_MIN = 0;
export const SEA_LEVEL_MAX = 100;
export const DEFAULT_SEA_LEVEL = 30;
export const DUMP_RATES = [1, 2, 3, 4, 5] as const;
export type DumpRate = (typeof DUMP_RATES)[number];
export const DEFAULT_DUMP_RATE: DumpRate = 2;
export const MIN_SEED = 1;
export const MAX_SEED = 4_294_967_295;

export interface SimParams {
  readonly width: number;
  readonly seaLevel: number;
  readonly dumpRate: DumpRate;
}
```

No test file needed (data only, exercised by later tasks). Run
`npm run typecheck`.

Commit: `Add core constants and sim types`.

## Task 3 — Terrain generation

Create `src/core/terrain.ts`:

```ts
export function generateTerrain(seed: number, width: number): Uint8Array;
```

Implementation (copy the noise snippet from spec §Noise verbatim):

- PRNG: `seedrandom(String(seed))` passed into `createNoise2D(prng)` from
  `simplex-noise`.
- 4 octaves with the pinned spacing/amplitude ranges above; per-octave draw
  order: spacing, amplitude, phaseX, phaseY (each phase uniform [0,1) from the
  PRNG); rotation transform `(0.8x − 0.6y, 0.6x + 0.8y)` applied to sample
  coordinates.
- Normalize by Σ amplitudes; heights stored as `Uint8Array(width × width)`,
  value per cell = `Math.round(normalized × 100)` (range 0–100).
- Sampling is size-independent: cell `(i, j)` value depends only on `(i, j)` and
  the seed — never on `width` — so overlapping regions are identical across map
  sizes (reveal-more-world semantics).

Create `tests/core/terrain.test.ts`:

1. **Determinism**: same seed + width ⇒ byte-identical arrays; two calls equal.
2. **Seed sensitivity**: different seeds ⇒ not identical.
3. **Range**: every value in 0–100 (scan whole array).
4. **Overlap across sizes**: `generateTerrain(42, 64)` and
   `generateTerrain(42, 128)` agree on the shared top-left square: for all
   `i < 64, j < 64`, `a[i * 64 + j] === b[i * 128 + j]`.

Run `npm run typecheck && npm test` (terrain.ts must reach coverage thresholds).

Commit: `Add seeded simplex-noise terrain generation with tests`.

## Task 4 — Sweep simulation (pure rules)

Create `src/core/simulate.ts`:

```ts
export interface SweepResult {
  readonly rain: Int32Array; // length = width × width, cells delivered per sweep
}

export function simulateSweep(
  terrain: Uint8Array,
  params: SimParams,
): SweepResult;
```

Implement exactly per spec §Simulation and the pinned rules above:

- Storms sweep columns left→right (storm schedule/spawn cadence: copy from spec
  verbatim).
- Moisture starts at 0 (sea-level reference); +1 over water column
  (`height <= seaLevel`), −1 base loss over land column.
- Climb cost `max(0, σ_new − σ_prev)` added to loss when surface rises; descents
  free.
- Threshold strictly `m > width / 4`; dump multiplier (dumpRate) applies to both
  loss kinds.
- Delivery: `delivered = min(moisture, loss)` into the rain cell beneath the
  cloud; exactly one delivery event per cell per sweep; moisture floored at 0.

Create `tests/core/simulate.test.ts` with hand-built tiny worlds (e.g., width 8
or 16, explicit height arrays):

1. Water column gain: storm over pure-water row accumulates +1/column, no rain
   until threshold crossed.
2. Land base loss and climb cost: heights rising by k meters cost k extra
   moisture; verify clamped partial delivery when `moisture < loss`
   (`delivered = moisture`, remainder not stored).
3. Threshold boundary: at `m = width/4` exactly, no dump; at `m = width/4 + 1`,
   dump fires (use width divisible by 4 to keep integers exact).
4. Dump-rate multiplier scales both loss kinds identically.
5. Conservation invariant: total delivered ≤ total moisture consumed; each cell
   receives at most one delivery per sweep.

Commit: `Add pure sweep simulation with rule tests`.

## Task 5 — Paint module (colors → RGBA bytes)

Create `src/core/paint.ts`:

```ts
export interface PaintInput {
  readonly terrain: Uint8Array;
  readonly rain: Int32Array;
  readonly seaLevel: number;
}

/** Fills an RGBA buffer (4 bytes/cell), water white, land ramp dry-red→wet-blue. */
export function paintCells(input: PaintInput): Uint8ClampedArray;
```

- Water cells (`height <= seaLevel`): `(255, 255, 255, 255)`.
- Land cells: `t = rain / maxLandRain`; per-channel linear interpolation from
  `(210, 59, 50)` to `(36, 85, 214)`; alpha always 255.
- `maxLandRain === 0` ⇒ every land cell stays dry red (zero-rain fallback).

Create `tests/core/paint.test.ts`:

1. Water pixel exact `(255,255,255,255)`.
2. Dry land (`rain = 0`, some maxLandRain > 0 elsewhere… actually when
   maxLandRain is 0 → dry red; and t=0 case → dry red exactly).
3. Fully wet land (`t = 1`) exact `(36,85,214,255)`.
4. Midpoint `t = 0.5` ⇒ each channel equals rounded midpoint of the two
   endpoints (assert per-channel linear math).
5. Zero-rain fallback: all-land world with no rain ⇒ every land pixel dry red.

Commit: `Add paint color ramp module with tests`.

## Task 6 — Playback hook

Create `src/ui/usePlayback.ts`:

```ts
export type PlaybackMode = 'instant' | 'realtime';

export interface PlaybackHandle {
  readonly playing: boolean;
  play(): void;
  pause(): void; // if spec requires; otherwise omit — follow doc
}

export function usePlayback(
  totalColumns: number,
  onColumnDone: (column: number) => void,
): PlaybackHandle;
```

Pinned behavior (copy state-machine details from spec §Playback diagram):

- rAF loop with a **10 ms accumulator**: only advance one column when
  accumulated elapsed ≥ 10 ms.
- On `visibilitychange` (tab hidden→visible), reset the timestamp so no burst of
  catch-up columns fires.
- No `setInterval`.
- Parameter changes restart playback (handled by caller re-invoking play; hook
  exposes play/pause/reset per doc).

Create `tests/ui/usePlayback.test.ts` with fake timers: stub
`window.requestAnimationFrame` to capture callbacks; drive frames manually via
`vi.advanceTimersByTime(10)` + invoking the captured callback; assert column
cadence (one column per ≥10 ms), dispatch `visibilitychange` event and assert
timestamp reset (no catch-up columns). Cover every branch of the hook.

Commit: `Add rAF playback hook with accumulator tests`.

## Task 7 — MapCanvas component

Create `src/ui/MapCanvas.tsx`:

```tsx
interface MapCanvasProps {
  readonly width: number; // W×W backing store, device pixels (DPR-independent)
  readonly paint: Uint8ClampedArray; // full RGBA buffer to blit
  readonly stormColumns: readonly number[]; // columns currently carrying cloud markers
}

export function MapCanvas({
  width,
  paint,
  stormColumns,
}: MapCanvasProps): ReactElement;
```

- `<canvas>` backing store `width`×`width`; CSS class for
  `width: min(100%, 75svh); aspect-ratio: 1 / 1; image-rendering: pixelated`.
- Paint via
  `ctx.putImageData(new ImageData(paint, width, width), dirtyRectX, dirtyRectY)`
  — in playback only the changed columns' rects are put (dirty-rect); full paint
  once otherwise.
- Cloud markers: SVG layer above the canvas (gutter), down-triangle `#20242B`
  with white stroke positioned at `((column + 0.5) / width)` fraction across the
  gutter width.

Create `tests/ui/MapCanvas.test.tsx`: jsdom has no real canvas — stub
`HTMLCanvasElement.prototype.getContext` in the test to return
`{ putImageData: vi.fn() }`; render, assert backing-store attributes
(`width`/`height` = W), assert `putImageData` called with an ImageData of size
W×W and correct dirty rect for playback updates; assert SVG marker count and
x-position fraction for given storm columns. Cover all branches (instant full
paint vs playback dirty rect).

Commit: `Add MapCanvas component with pixelated canvas and cloud markers`.

## Task 8 — App wiring + toolbar

Replace placeholder UI:

- Delete `src/App.tsx` (placeholder); create `src/ui/App.tsx`; update
  `src/main.tsx` import to `./ui/App` (keep `import './styles.css'` first,
  sorted).
- Toolbar in wrapping layout per pinned order; each control labeled accessibly
  (testing-library queries by role/label):
  - size `<select>` (MAP_SIZES), sea-level range + readout, dump-rate
    `<select>`, seed text field + Regenerate button, Instant/Real-time radio
    group (default Instant), Replay button (**disabled unless mode is
    realtime**).
- State flow: terrain computed from `(seed, width)` via `generateTerrain`;
  simulation per spec (Instant = compute once + single full paint; Real-time =
  pre-paint whole map dry, then playback columns progressively); parameter
  changes recompute immediately and restart playback in Real-time.
- Seed field validation: digits-only, trim, canonicalize leading zeros (`042` →
  `42`), range 1–MAX_SEED; invalid draft → inline error message, **last valid
  world kept**; Regenerate draws
  `crypto.getRandomValues(new Uint32Array(1))[0]`, sets both the active seed and
  field text (zero redrawn), even when current draft is invalid.

Create `tests/ui/App.test.tsx` (testing-library + user-event; stub canvas
getContext as in Task 7):

1. Default render: Instant mode, size 1024 selected, sea level 30, dump rate 2,
   Replay disabled.
2. Seed canonicalization: typing `042` applies seed 42 (assert via deterministic
   terrain or exposed readout); invalid (`0`, `abc`, > MAX_SEED) shows inline
   error and world unchanged.
3. Regenerate fills field with a new random integer within range; active seed
   updates.
4. Mode switch to Real-time enables Replay; parameter change restarts playback
   (assert repaint call counts via canvas stub).
5. Replay restores dry state (paint back to pre-playback buffer).

Extend `src/styles.css` with toolbar/canvas/gutter classes (wrapping flex
toolbar, canvas sizing per pinned CSS, marker gutter styling). Keep zero-warning
lint clean; no inline disables.

Commit: `Wire App UI with toolbar, seed validation and playback modes`.

## Task 9 — Cleanup and full verification

- Delete placeholder tests: `tests/main.test.ts`, `tests/App.test.tsx` (replaced
  by `tests/ui/*`).
- Run, in order, all green:
  ```bash
  npm run format
  npm run lint        # --max-warnings 0
  npm run typecheck   # tsc --noEmit
  npm test            # vitest run --coverage — every src file at 100% per-file thresholds
  npm run build       # vite build succeeds
  ```
- Fix any lint/format/type/coverage gaps **without** eslint-disable comments
  (restructure code or add missing tests until thresholds pass).

Commit: `Remove placeholder code and verify full test suite`.

## Definition of done

- All tasks committed on `main`; working tree clean.
- `npm run lint && npm run typecheck && npm test && npm build` all exit 0;
  coverage 100% per file across `src/`.
- Manual smoke (optional, user-facing): `npm run dev` — toolbar interactions,
  both modes, Replay gating, seed validation error path.
