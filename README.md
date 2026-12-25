# Yet another climate simulator

This app simulates rainfall over a generated terrain map. It is a toy model, not
real climate science. React + Vite + TypeScript, run with npm. Use Node 24 at
least version 24.15 (below 25). If you use nvm, run `nvm install` and `nvm use`.

## Quick start

```sh
npm ci
npm run dev
```

Open the URL Vite prints. The app starts with a random seed at map size 1024.

## Controls

| Control   | Range or choices                           | Default                |
| --------- | ------------------------------------------ | ---------------------- |
| Map size  | Square maps from 64 to 2048 cells per side | 1024                   |
| Sea level | Slider, 0 to 100 meters                    | 30                     |
| Dump rate | Select, 1 to 5                             | 2                      |
| Seed      | Whole number from 1 to 4,294,967,295       | Random draw at startup |

Other controls:

- **Regenerate** draws a new random seed and rebuilds the world.
- **Instant** paints the finished map in one step.
- **Real-time** reveals columns from left to right while a cloud marker tracks
  the storm front. Switching modes restarts playback.
- **Replay** restarts Real-time playback at column 0. It is disabled unless you
  select Real-time mode.

The seed field trims surrounding spaces, accepts digits only, and allows leading
zeros (`042` means `42`). A valid draft applies immediately. An invalid draft
shows an error under the controls and keeps the last valid world on screen. The
raw text stays editable until blur. A valid draft is then canonicalized in the
field.

## Walkthrough

This run reproduces exactly:

1. Set **Map size** to 64.
2. Type `42` into the seed field. The world rebuilds from this seed alone: one
   seeded random stream drives both the noise field and every hidden octave
   setting, so the same seed always gives the same terrain at a given map size.
3. Leave sea level at 30 and dump rate at 2 (both are defaults).
4. In **Instant** mode, the finished map paints once: white water, land shaded
   from red toward blue by received rainfall.
5. Switch to **Real-time**. The map first shows geography with land still dry,
   then reveals columns left to right at a fixed cadence of one column per 10 ms
   (about 640 ms for this 64-cell map). A cloud marker marks the leading column.
6. Press **Replay** to run the sweep again from column 0.

## Reading colors

- Water is pure white.
- Land runs on a ramp from red (dry) to blue (wet). The scale is relative: blue
  marks the most rain any land cell received in this run, not a fixed amount of
  rain. Colors are not comparable between different runs or seeds.
- If no land cell receives rain, all land shows at the dry end.

The legend below the map labels Water, Dry land, and Wet land. The screen reader
gets a text description of the map instead of colors alone.

## What the model does

Terrain: seeded simplex noise in four octaves shapes each cell height from 0 to
100 meters. Cells at or below sea level are water. Higher cells are land.

Each row runs one storm sweep, left to right, starting with empty moisture at
the ocean edge:

- Over water, the cloud gains 1 unit of moisture per cell (evaporation). This
  gain is never multiplied by dump rate.
- Every land column costs rain: a base dry-out of 1 unit plus 1 unit for each
  meter climbed. Descents waive only the climb term; they still pay the base
  dry-out.
- When carried moisture exceeds one quarter of the map width, dump rate
  multiplies the whole loss, climb cost included.
- Delivery is capped at what the cloud carries: a column can receive no more
  than the storm holds, so an emptied cloud delivers nothing on later columns.
  Each land cell records what it received once per sweep.

Worked example on a 64-wide map with dump rate 2 (threshold `width / 4 = 16`). A
storm crossing 5 water cells carries moisture 5. Climbing onto land at 40
meters, above sea level 30, costs `1 + 10 = 11`, but only 5 exist, so delivery
is capped at 5 and the cloud empties. The next flat column still owes its base
dry-out of 1 yet delivers nothing. If the storm had crossed 20 water cells
instead it carries moisture 20, over the threshold: a climb of 5 meters costs
`(1 + 5) * 2 = 12` and delivers `min(20, 12) = 12` units to that cell.

## Limits of this model

- It is a toy. The rules imitate terrain-driven rainfall patterns. They are not
  atmospheric science, and no real-world data feeds the simulation.
- Each run simulates one sweep per row. There is no time evolution between runs
  and no interaction between rows.
- Colors are relative to each run's maximum. Compare maps by shape and pattern,
  not by color across runs.

## Run checks

CI runs these commands from the project root:

```sh
npm ci
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
```

Run `npm run format` to apply Prettier. ESLint fails on warnings, bans inline
disable comments, and forbids `useEffect`. Derive values during render and move
interaction logic into event handlers. Vitest rejects focused tests (`allowOnly`
is off) and requires 100% statement, branch, function, and line coverage for
each source file under `src/`.

Vite writes the production build to `dist/`. Run `npm run preview` to serve that
build locally.

## Code conventions

- Use named exports for app modules. ESLint rejects default exports in `src/`.
  Declare named functions with `function` and use arrows for callbacks. Give
  exported functions explicit return types.
- Use `type` for type declarations and `T[]` or `readonly T[]` for arrays. Keep
  type-only imports and exports in separate declarations.
- Use camelCase for variables and PascalCase for type names. Sort imports and
  grouped exports with `npm run lint -- --fix`.
- Narrow unknown values before using them. Use `as const` for literal types when
  needed. ESLint rejects other assertions and TypeScript bypass comments.
- Use braces for control flow, even for a single statement.
