# AGENTS.md

## Checks

- Use Node `>=24.15.0 <25`. `.nvmrc` selects Node 24, and `.npmrc` enforces the
  engine range.
- CI runs `npm ci`, `npm run format:check`, `npm run lint`, `npm run typecheck`,
  `npm test`, then `npm run build` from the root.
- For one file, use `npm exec -- vitest run tests/core/explorer/model.test.ts`.
  Add `-t 'sea-level edit'` to select a test by name. `npm test` enables
  coverage: each `src/` TypeScript file must reach 100% branch, function, line,
  and statement coverage. Vitest rejects `.only`.
- For canvas and playback tests, follow `tests/ui/ClimateExplorer.test.tsx`. It
  stubs the 2D context and `ImageData` for jsdom, then drives animation frames
  with explicit timestamps.

## Where changes belong

- `src/main.tsx` mounts `src/ui/explorer/AtlasApp.tsx` in Strict Mode.
  `src/core/explorer/worldWorker.ts` runs the climate pipeline in a web worker.
- `src/core/` uses row-major typed arrays for terrain, climate, and pixels.
  Longitude wraps; latitude does not. Keep stage inputs read-only and transfer
  only owned buffers.
- `src/ui/explorer/rainPlayback.ts` requests one cumulative sweep frame at a
  time. The map uses the final visible-land rainfall maximum for every frame.
- ESLint bans `useEffect` and inline overrides. In `src/`, use named exports.
  Give exported functions explicit types. Use separate type imports and exports.
  See [README.md](README.md#code-conventions) for other style rules.
