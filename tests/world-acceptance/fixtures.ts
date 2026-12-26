import type { AcceptanceAdapter, FixtureWorld } from './contracts';
import { summarizeWorld } from './metrics';

export type FixtureOptions = {
  readonly seamDefect?: boolean;
  readonly waterPixelMismatch?: boolean;
  readonly wetlandOnWater?: boolean;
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
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      const variation = ((options.seed ?? 42) + x * 7 + y * 11) % 5;
      elevation[index] = x === 0 || x === width - 1 ? 0 : 1;
      if (x >= 1 && x <= Math.max(2, Math.floor(width / 3))) {
        rainNorth[index] = 10 + variation;
      } else if (x >= Math.floor((2 * width) / 3) && x < width - 1) {
        rainNorth[index] = 2 + variation;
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
    wetlands,
    biomes,
    waterPixelsMatch: !options.waterPixelMismatch,
  };
}

export function fixtureAdapter(
  suppliedWorld: FixtureWorld = createFixtureWorld(),
): AcceptanceAdapter<FixtureWorld> {
  return {
    run: () => suppliedWorld,
    summarize: summarizeWorld,
    checkWaterPixels: (world) => world.waterPixelsMatch,
  };
}
