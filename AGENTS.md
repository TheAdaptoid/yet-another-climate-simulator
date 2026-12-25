# AGENTS.md

## Checks

- Use Node `>=24.15.0 <25`. `.nvmrc` selects Node 24, and `.npmrc` enforces the
  engine range.
- CI runs `npm ci`, `npm run format:check`, `npm run lint`, `npm run typecheck`,
  `npm test`, then `npm run build` from the root.
- For one file, use `npm exec -- vitest run tests/core/simulate.test.ts`. Add
  `-t 'quarter-of-width'` to select a test by name. `npm test` enables coverage:
  each `src/` TypeScript file must reach 100% branch, function, line, and
  statement coverage. Vitest rejects `.only`.
- For canvas and playback tests, follow `tests/ui/MapCanvas.test.tsx`. It stubs
  the 2D context and `ImageData` for jsdom, then drives animation frames with
  explicit timestamps.

## Where changes belong

- `index.html` loads `src/main.tsx`, which mounts `src/ui/App.tsx` in Strict
  Mode. `App` memoizes terrain by seed and size.
- `src/core/` uses row-major typed arrays for terrain, rainfall, and pixels.
  `terrain.ts` uses one seeded stream for simplex noise and octave settings.
  Changing the draw order changes the terrain for existing seeds.
- `MapCanvas` computes the full sweep before playback. `startPlayback` in
  `src/ui/usePlayback.ts` only schedules column reveals. Canvas ref cleanup
  stops playback, and Replay remounts the canvas via its key.
- ESLint bans `useEffect` and inline overrides. In `src/`, use named exports.
  Give exported functions explicit types. Use separate type imports and exports.
  See [README.md](README.md#code-conventions) for other style rules.
