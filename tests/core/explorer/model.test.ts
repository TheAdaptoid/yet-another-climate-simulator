import { expect, test, vi } from 'vitest';

import { createClimateModel } from '../../../src/core/explorer/model';
import { paintLayer } from '../../../src/core/map/layers';
import * as erosion from '../../../src/core/world/erosion';

const settings = {
  width: 64,
  height: 64,
  seed: 42,
  seaLevel: 30,
  dumpRate: 2,
  passes: 5,
};
function checkpoint(): void {
  return;
}

test('the real pipeline produces aligned land and water fields for every painter', () => {
  const { runWorld } = createClimateModel();
  const world = runWorld(
    { ...settings, width: 128, height: 128, seed: 17 },
    checkpoint,
  );
  const scale = {
    seaLevel: settings.seaLevel,
    rainMaxVisibleLand: world.maximumLandRain,
    temperatureMin: -45,
    temperatureMax: 40,
  };
  const ocean = world.waterMask.indexOf(1);
  const lake = world.waterMask.indexOf(2);
  expect(ocean).toBeGreaterThanOrEqual(0);
  expect(lake).toBeGreaterThanOrEqual(0);
  expect(world.waterMask).toContain(0);
  expect(world.temperature.every(Number.isFinite)).toBe(true);
  expect(world.rainfall.every(Number.isFinite)).toBe(true);

  for (const view of [
    'altitude',
    'temperature',
    'rainfall',
    'biomes',
  ] as const) {
    const pixels = paintLayer(view, world, scale);
    expect(pixels).toHaveLength(128 * 128 * 4);
    const blue = Uint8ClampedArray.of(20, 101, 192, 255);
    expect(pixels.slice(ocean * 4, ocean * 4 + 4)).toEqual(blue);
    expect(pixels.slice(lake * 4, lake * 4 + 4)).toEqual(blue);
  }
});

test('real replay emits alternating whole-world snapshots and exactly matches final rain', () => {
  const { runWorld, replayRainfall } = createClimateModel();
  const world = runWorld(settings, checkpoint);
  const replay = replayRainfall(settings, checkpoint);
  let completed = 0;
  let finalRainfall: Float32Array | undefined;
  for (const snapshot of replay) {
    const pair = Math.floor(completed / 2) + 1;
    const direction = completed % 2 === 0 ? 1 : -1;
    expect(snapshot).toMatchObject({ pair, direction });
    expect(snapshot.totalSoFar).toHaveLength(64 * 64);
    completed += 1;
    finalRainfall = snapshot.totalSoFar;
  }
  expect(completed).toBe(10);
  expect(finalRainfall).toEqual(world.rainfall);
});

test('a sea-level edit recomputes downstream fields with the same base', () => {
  const model = createClimateModel();
  model.runWorld(settings, checkpoint);
  const floodedSettings = { ...settings, seaLevel: 100 };
  const flooded = model.runWorld(floodedSettings, checkpoint);
  const fresh = createClimateModel().runWorld(floodedSettings, checkpoint);

  expect(flooded.waterMask.every((value) => value === 1)).toBe(true);
  expect(flooded.maximumLandRain).toBe(0);
  expect(flooded).toEqual(fresh);
});

test('rain settings and replay reuse unmodified relief after the previous result is transferred', () => {
  const erode = vi.spyOn(erosion, 'erodeTerrain');
  try {
    const model = createClimateModel();
    const first = model.runWorld(settings, checkpoint);
    const before = first.elevation.slice();
    if (!(first.elevation.buffer instanceof ArrayBuffer)) {
      throw new Error('Expected a transferable elevation buffer.');
    }
    structuredClone(first.elevation, { transfer: [first.elevation.buffer] });
    expect(first.elevation.byteLength).toBe(0);

    const next = { ...settings, passes: 1, dumpRate: 5 };
    const second = model.runWorld(next, checkpoint);
    expect(model.replayRainfall(next, checkpoint).next().done).toBe(false);
    expect(erode).toHaveBeenCalledOnce();
    expect(second.elevation).toEqual(before);
    expect(second.passes).toBe(1);
  } finally {
    erode.mockRestore();
  }
});

test('cancellation interrupts real replay before it produces a snapshot', () => {
  const { replayRainfall } = createClimateModel();
  const replay = replayRainfall(settings, () => {
    throw new Error('cancelled');
  });
  expect(() => replay.next()).toThrow('cancelled');
});
