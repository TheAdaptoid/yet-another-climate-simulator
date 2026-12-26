import { expect, test } from 'vitest';

import { createClimateModel } from '../../src/core/explorer/model';
import type {
  ExplorerWorld,
  WorldSettings,
} from '../../src/core/explorer/world';
import { analyzeDrainage } from '../../src/core/hydrology/drainage';
import { paintLayer } from '../../src/core/map/layers';
import { neighborIndex } from '../../src/core/world/grid';
import type { WorldMetrics } from './contracts';
import { runDiagnostics } from './harness';

const settings = {
  width: 64,
  height: 64,
  seed: 17,
  seaLevel: 30,
  dumpRate: 2,
  passes: 5,
};
const layers = ['altitude', 'temperature', 'rainfall', 'biomes'] as const;

function checkpoint(): void {
  return;
}

function runSample(value: WorldSettings) {
  const world = createClimateModel().runWorld(value, checkpoint);
  const scale = {
    seaLevel: value.seaLevel,
    rainMaxVisibleLand: world.maximumLandRain,
    temperatureMin: -45,
    temperatureMax: 40,
  };
  let waterPixelMismatches = 0;
  for (const layer of layers) {
    const pixels = paintLayer(layer, world, scale);
    for (const [index, mask] of world.waterMask.entries()) {
      const offset = index * 4;
      const blue =
        pixels[offset] === 20 &&
        pixels[offset + 1] === 101 &&
        pixels[offset + 2] === 192 &&
        pixels[offset + 3] === 255;
      if (blue !== mask > 0) {
        waterPixelMismatches++;
      }
    }
  }
  return { world, waterPixelMismatches };
}

function summarize(sample: ReturnType<typeof runSample>): WorldMetrics {
  const { world, waterPixelMismatches } = sample;
  const biomeCounts = Array<number>(18).fill(0);
  let land = 0;
  let rain = 0;
  for (const [index, id] of world.biomeIds.entries()) {
    biomeCounts[id] = Number(biomeCounts[id]) + 1;
    land += world.waterMask[index] === 0 ? 1 : 0;
    rain += Number(world.rainfall[index]);
  }
  const count = world.width * world.height;
  return {
    width: world.width,
    height: world.height,
    landFraction: land / count,
    waterFraction: (count - land) / count,
    meanDeliveredRain: rain / count,
    wetlandCount:
      Number(biomeCounts[3]) + Number(biomeCounts[4]) + Number(biomeCounts[5]),
    biomeCounts,
    waterPixelMismatches,
  };
}

test.each([1, 17, 29])(
  'seed %i has reproducible real output and one water color',
  async (seed) => {
    const options = { ...settings, seed };
    const report = await runDiagnostics(
      {
        run: runSample,
        summarize,
        checkWaterPixels: (sample) => sample.waterPixelMismatches === 0,
      },
      options,
    );
    expect(report.waterPixelsMatch).toBe(true);
    expect(report.metrics.meanDeliveredRain).toBeGreaterThanOrEqual(0);
    expect(
      report.metrics.biomeCounts.reduce((sum, count) => sum + count, 0),
    ).toBe(64 * 64);
    expect(report.world.world).toEqual(
      createClimateModel().runWorld(options, checkpoint),
    );
  },
);

test.each([1, 5, 10])(
  '%i real pass pairs deliver an exact final rainfall frame',
  (passes) => {
    const { runWorld, replayRainfall } = createClimateModel();
    const options = { ...settings, passes };
    const world = runWorld(options, checkpoint);
    const frames = replayRainfall(options, checkpoint);
    let last: ExplorerWorld['rainfall'] | undefined;
    for (let i = 0; i < passes * 2; i++) {
      const frame = frames.next();
      expect(frame.value).toMatchObject({
        pair: Math.floor(i / 2) + 1,
        direction: i % 2 === 0 ? 1 : -1,
      });
      if (!frame.done) {
        last = frame.value.totalSoFar;
      }
    }
    expect(frames.next().done).toBe(true);
    expect(last).toEqual(world.rainfall);
  },
);

test.each([
  { seaLevel: 0, expectedMask: 0 },
  { seaLevel: 100, expectedMask: 1 },
])(
  'seed 1 at sea level $seaLevel generates and paints a dry extreme',
  ({ seaLevel, expectedMask }) => {
    const { world, waterPixelMismatches } = runSample({
      ...settings,
      seed: 1,
      seaLevel,
    });
    expect(world.waterMask.every((value) => value === expectedMask)).toBe(true);
    expect(world.rainfall.every((value) => value === 0)).toBe(true);
    expect(world.maximumLandRain).toBe(0);
    expect(waterPixelMismatches).toBe(0);
  },
);

test('a real all-land basin routes every cell to its lowest outlet', () => {
  const size = { width: 4, height: 3 };
  const elevation = Float32Array.of(9, 8, 9, 10, 8, 2, 8, 11, 9, 8, 9, 10);
  const drainage = analyzeDrainage({
    size,
    elevation,
    seaLevel: 0,
    neighbor: (index, dx, dy) => neighborIndex(size, index, dx, dy),
  });
  expect(drainage.terminalKind.indexOf(1)).toBe(-1);
  expect(drainage.terminalKind.indexOf(2)).toBe(5);
  expect(drainage.catchment[5]).toBe(12);
});
