import type { FixtureAcceptanceAdapter, FixtureWorld } from './contracts';
import { summarizeFixtureInvariants, summarizeWorld } from './metrics';

export type FixtureOptions = {
  readonly seamDefect?: boolean;
  readonly waterPixelMismatch?: boolean;
  readonly wetlandOnWater?: boolean;
  readonly rainShadowDefect?: boolean;
  readonly climate?: 'dry' | 'wet';
  readonly width?: number;
  readonly height?: number;
  readonly seed?: number;
};

export function createFixtureWorld(options: FixtureOptions = {}): FixtureWorld {
  const width = options.width ?? 8;
  const height = options.height ?? 4;
  const count = width * height;
  const elevation = new Float32Array(count);
  const rainNorth = new Float32Array(count);
  const rainSouth = new Float32Array(count);
  const waterMask = new Uint8Array(count);
  const drainageOutlets = new Uint8Array(count);
  const wetlands = new Uint8Array(count);
  const biomes = new Uint8Array(count);
  const windwardStrip = new Uint8Array(count);
  const leewardStrip = new Uint8Array(count);
  const period = width / 2;
  const ridgeColumn = period - 1;
  const stripWidth = Math.max(2, Math.floor((width - 2) / 3));
  const dryFactor = options.climate === 'dry' ? 0.15 : 1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      const variation = ((options.seed ?? 42) + x * 7 + y * 11) % 5;
      const localX = x % period;
      elevation[index] =
        1 + ((localX * 7) % 11) + (localX === ridgeColumn ? 24 : 0) + y * 0.25;
      const windward = x >= 1 && x <= stripWidth;
      const leeward = x >= width - 1 - stripWidth && x < width - 1;
      windwardStrip[index] = windward ? 1 : 0;
      leewardStrip[index] = leeward ? 1 : 0;
      if (windward || leeward) {
        const windwardRain = options.rainShadowDefect ? 2 : 10;
        const leewardRain = options.rainShadowDefect ? 10 : 2;
        const base = windward ? windwardRain : leewardRain;
        rainNorth[index] = (base + variation) * dryFactor;
      } else {
        rainNorth[index] = 0;
      }
      rainSouth[index] = rainNorth[index] ?? 0;
      if (x === 0 || x === width - 1) {
        waterMask[index] = 1;
      } else if (y === height - 1 && x === 3) {
        waterMask[index] = 2;
      } else {
        waterMask[index] = 0;
      }
      if (options.wetlandOnWater) {
        wetlands[index] = y === 1 && x === 0 ? 1 : 0;
      } else {
        wetlands[index] = y === 2 && x === 3 ? 1 : 0;
      }
      biomes[index] = x < 3 ? 1 : 2;
    }
  }
  if (options.seamDefect) {
    elevation[0] = 12;
  }
  drainageOutlets[(height - 1) * width + Math.floor(width / 2)] = 1;
  return {
    width,
    height,
    elevation,
    rain: [rainNorth, rainSouth],
    waterMask,
    drainageOutlets,
    ridgeColumn,
    upwindMoistureSupply: [30 * dryFactor, 30 * dryFactor],
    windwardStrip,
    leewardStrip,
    wetlands,
    biomes,
    waterPixelsMatch: !options.waterPixelMismatch,
  };
}

export function createAllLandDrainageFixture(): FixtureWorld {
  const world = createFixtureWorld({ width: 8, height: 8 });
  const elevation = new Float32Array(world.width * world.height);
  const drainageOutlets = new Uint8Array(elevation.length);
  for (let y = 0; y < world.height; y += 1) {
    for (let x = 0; x < world.width; x += 1) {
      const distanceToOutlet = Math.abs(x - 0) + Math.abs(y - 4);
      elevation[y * world.width + x] = 2 + distanceToOutlet * 3;
    }
  }
  elevation[4 * world.width] = 0;
  drainageOutlets[4 * world.width] = 1;
  return {
    ...world,
    elevation,
    waterMask: new Uint8Array(elevation.length),
    drainageOutlets,
    wetlands: new Uint8Array(elevation.length),
  };
}

export function fixtureAdapter(
  suppliedWorld: FixtureWorld = createFixtureWorld(),
): FixtureAcceptanceAdapter<FixtureWorld> {
  return {
    run: () => suppliedWorld,
    summarize: summarizeWorld,
    summarizeFixtureInvariants,
    checkWaterPixels: (world) => world.waterPixelsMatch,
  };
}
