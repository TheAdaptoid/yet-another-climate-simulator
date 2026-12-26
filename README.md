# Yet another climate simulator

Explore a generated world through four maps: Biomes, Altitude, Temperature, and
Rainfall. The simulator uses a simplified climate model and no real-world data.
Use Node `>=24.15.0 <25`. If you use nvm, run `nvm install` and `nvm use`.

## Quick start

```sh
npm ci
npm run dev
```

Open the URL Vite prints. The app generates a world in a web worker and opens
the Biomes map.

## Controls

| Control    | Range or choices                           | Default                |
| ---------- | ------------------------------------------ | ---------------------- |
| Map size   | Square maps from 64 to 2048 cells per side | 1024                   |
| Sea level  | 0 to 100 normalized world elevation units  | 30                     |
| Dump rate  | 1× to 5×                                   | 2×                     |
| Pass pairs | 1 to 10                                    | 5                      |
| Seed       | Whole number from 1 to 4,294,967,295       | Random draw at startup |

**New seed** generates another world. A valid seed applies immediately.
Surrounding spaces and leading zeros do not change its value. An invalid seed
shows an error and leaves the last valid world visible.

## Walkthrough

1. Set **Map size** to 128 and **Seed** to `17`.
2. Use sea level 30, dump rate 2×, and five pass pairs.
3. Switch among **Biomes**, **Altitude**, **Temperature**, and **Rainfall**.
4. In **Rainfall**, select **Play sweeps**. Each pair shows one west-to-east
   sweep followed by one east-to-west sweep. If reduced motion is enabled, use
   **Next sweep** to advance manually.
5. Change **Pass pairs** to one. When the new world is ready, select
   **Rainfall** to see the two-sweep result.

## Reading the maps

- **Biomes** shows the land categories present in the current world, including
  wetlands. Open ocean and inland lakes use the same blue in all four views.
- **Altitude** shades land from sea level to 100 in grayscale. Elevations are
  normalized world units.
- **Temperature** shows the mean of the two modeled seasons in °C. The legend
  identifies the fixed color range and clipping.
- **Rainfall** shows cumulative precipitation in model water units. The scale
  runs from zero to the final maximum over visible land. It stays fixed during
  playback. Compare runs using the legend values and number of pass pairs.

## What the model does

The `climate-v1` model starts with seeded tectonic plates and volcanism.
Drainage guides erosion, then the model routes water again on the final terrain.
The two seasons vary in temperature by latitude, elevation, and distance from
the sea.

Rain sweeps carry moisture along each row. They gain moisture over water and
deliver it over land, with steeper climbs increasing delivery. Dump rate
increases delivery when the cloud carries enough moisture. Soil moisture,
temperature, precipitation, and drainage determine wetlands and biomes.

The map spans pole to pole. Its east and west edges meet, but its north and
south edges do not. Each sweep processes both seasons without carrying moisture
between rows. Lakes form after rainfall and do not feed back into the same run.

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
