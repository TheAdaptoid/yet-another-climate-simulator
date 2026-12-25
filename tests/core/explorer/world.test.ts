import { describe, expect, it } from 'vitest';

import {
  climateModelVersion,
  createWorldRunner,
  normalizeWorldSettings,
  worldKey,
} from '../../../src/core/explorer/world';
import type {
  BaseTerrain,
  BiomeFields,
  ClimateFields,
  DrainageFields,
  ExplorerWorld,
  WaterBalanceFields,
  WorldStages,
} from '../../../src/core/explorer/world';

function settings() {
  return {
    width: 64,
    height: 64,
    seed: 42,
    seaLevel: 30,
    dumpRate: 2,
    passes: 5,
  } as const;
}

function expectSettingsError(run: () => unknown): void {
  expect(run).toThrow(RangeError);
}

function makeStages(log: string[], output: ExplorerWorld): WorldStages {
  const base: BaseTerrain = {
    elevation: new Float32Array([10, 40]),
    seaMask: new Uint8Array([1, 0]),
  };
  const preDrainage: DrainageFields = { flow: new Float32Array([1, 2]) };
  const relief: BaseTerrain = {
    elevation: new Float32Array([12, 38]),
    seaMask: new Uint8Array([1, 0]),
  };
  const finalDrainage: DrainageFields = { flow: new Float32Array([3, 4]) };
  const climate: ClimateFields = {
    temperature: [
      new Float32Array([20, 15]),
      new Float32Array([10, 5]),
    ],
    rain: [
      new Float32Array([0, 4]),
      new Float32Array([0, 6]),
    ],
    maximumLandRain: 10,
  };
  const water: WaterBalanceFields = {
    waterMask: new Uint8Array([1, 2]),
    soilMoisture: new Float32Array([0, 3]),
  };
  const biomes: BiomeFields = { biomeIds: new Uint8Array([0, 7]) };
  return {
    buildBase(settingsValue, checkpoint) {
      log.push('base');
      expect(settingsValue.seed).toBe(42);
      checkpoint();
      return base;
    },
    analyzeDrainage(terrain, settingsValue, checkpoint) {
      log.push(terrain === base ? 'pre-drainage' : 'final-drainage');
      expect(settingsValue.seaLevel).toBe(30);
      checkpoint();
      return terrain === base ? preDrainage : finalDrainage;
    },
    erode(terrain, drainage, settingsValue, checkpoint) {
      log.push('erosion');
      expect(terrain).toBe(base);
      expect(drainage).toBe(preDrainage);
      expect(settingsValue.passes).toBe(5);
      checkpoint();
      return relief;
    },
    modelClimate(terrain, settingsValue, checkpoint) {
      log.push('climate');
      expect(terrain).toBe(relief);
      expect(settingsValue.dumpRate).toBe(2);
      checkpoint();
      return climate;
    },
    balanceWater(terrain, drainage, climateValue, settingsValue, checkpoint) {
      log.push('water');
      expect(terrain).toBe(relief);
      expect(drainage).toBe(finalDrainage);
      expect(climateValue).toBe(climate);
      expect(settingsValue.width).toBe(64);
      checkpoint();
      return water;
    },
    classifyBiomes(terrain, climateValue, waterValue, checkpoint) {
      log.push('biomes');
      expect(terrain).toBe(relief);
      expect(climateValue).toBe(climate);
      expect(waterValue).toBe(water);
      checkpoint();
      return biomes;
    },
    assemble(terrain, climateValue, waterValue, biomeValue) {
      log.push('assemble');
      expect(terrain).toBe(relief);
      expect(climateValue).toBe(climate);
      expect(waterValue).toBe(water);
      expect(biomeValue).toBe(biomes);
      return output;
    },
  };
}

describe('normalizeWorldSettings', () => {
  it('accepts approved production square sizes and preserves settings', () => {
    for (const size of [64, 128, 256, 512, 1024, 2048]) {
      const normalized = normalizeWorldSettings({
        ...settings(),
        width: size,
        height: size,
      });
      expect(normalized).toEqual({ ...settings(), width: size, height: size });
    }
  });

  it('rejects non-approved or non-square production sizes', () => {
    expectSettingsError(() =>
      normalizeWorldSettings({ ...settings(), width: 100, height: 100 }),
    );
    expectSettingsError(() =>
      normalizeWorldSettings({ ...settings(), height: 128 }),
    );
    expectSettingsError(() =>
      normalizeWorldSettings({ ...settings(), width: 32, height: 32 }),
    );
    expectSettingsError(() =>
      normalizeWorldSettings({ ...settings(), width: 64.5, height: 64.5 }),
    );
  });

  it('rejects invalid seed, sea level, dump rate, and pass count', () => {
    expectSettingsError(() =>
      normalizeWorldSettings({ ...settings(), seed: 0 }),
    );
    expectSettingsError(() =>
      normalizeWorldSettings({ ...settings(), seed: 4_294_967_296 }),
    );
    expectSettingsError(() =>
      normalizeWorldSettings({ ...settings(), seed: 1.5 }),
    );
    expectSettingsError(() =>
      normalizeWorldSettings({ ...settings(), seaLevel: -1 }),
    );
    expectSettingsError(() =>
      normalizeWorldSettings({ ...settings(), seaLevel: 101 }),
    );
    expectSettingsError(() =>
      normalizeWorldSettings({ ...settings(), seaLevel: 30.5 }),
    );
    expectSettingsError(() =>
      normalizeWorldSettings({ ...settings(), dumpRate: 0 }),
    );
    expectSettingsError(() =>
      normalizeWorldSettings({ ...settings(), dumpRate: 6 }),
    );
    expectSettingsError(() =>
      normalizeWorldSettings({ ...settings(), dumpRate: 2.5 }),
    );
    expectSettingsError(() =>
      normalizeWorldSettings({ ...settings(), passes: 0 }),
    );
    expectSettingsError(() =>
      normalizeWorldSettings({ ...settings(), passes: 11 }),
    );
    expectSettingsError(() =>
      normalizeWorldSettings({ ...settings(), passes: 1.5 }),
    );
  });
});

describe('worldKey', () => {
  it('uses version and normalized settings in the published tuple order', () => {
    expect(climateModelVersion).toBe('climate-v1');
    expect(worldKey(settings())).toBe(
      JSON.stringify(['climate-v1', 42, 64, 64, 30, 2, 5]),
    );
  });

  it('changes when any computation setting changes', () => {
    const baseline = worldKey(settings());
    expect(worldKey({ ...settings(), seed: 43 })).not.toBe(baseline);
    expect(worldKey({ ...settings(), width: 128, height: 128 })).not.toBe(
      baseline,
    );
    expect(worldKey({ ...settings(), seaLevel: 31 })).not.toBe(baseline);
    expect(worldKey({ ...settings(), dumpRate: 3 })).not.toBe(baseline);
    expect(worldKey({ ...settings(), passes: 6 })).not.toBe(baseline);
  });
});

describe('createWorldRunner', () => {
  it('composes stages in order and returns the exact renderer-ready fields', () => {
    const log: string[] = [];
    const expected: ExplorerWorld = {
      width: 64,
      height: 64,
      elevation: new Float32Array([12, 38]),
      temperature: [
        new Float32Array([20, 15]),
        new Float32Array([10, 5]),
      ],
      rain: [
        new Float32Array([0, 4]),
        new Float32Array([0, 6]),
      ],
      waterMask: new Uint8Array([1, 2]),
      biomeIds: new Uint8Array([0, 7]),
      maximumLandRain: 10,
      passes: 5,
    };
    const runner = createWorldRunner(makeStages(log, expected));

    const actual = runner(settings(), () => undefined);

    expect(log).toEqual([
      'base',
      'pre-drainage',
      'erosion',
      'final-drainage',
      'climate',
      'water',
      'biomes',
      'assemble',
    ]);
    expect(actual).toBe(expected);
    expect(actual.elevation).toBe(expected.elevation);
    expect(actual.temperature).toBe(expected.temperature);
    expect(actual.rain).toBe(expected.rain);
    expect(actual.waterMask).toBe(expected.waterMask);
    expect(actual.biomeIds).toBe(expected.biomeIds);
    expect(actual.maximumLandRain).toBe(10);
    expect(actual.passes).toBe(5);
  });

  it('checks cancellation between stages and stops before the next collaborator', () => {
    const log: string[] = [];
    const expected: ExplorerWorld = {
      width: 64,
      height: 64,
      elevation: new Float32Array(0),
      temperature: [new Float32Array(0), new Float32Array(0)],
      rain: [new Float32Array(0), new Float32Array(0)],
      waterMask: new Uint8Array(0),
      biomeIds: new Uint8Array(0),
      maximumLandRain: 0,
      passes: 5,
    };
    const runner = createWorldRunner(makeStages(log, expected));
    let checks = 0;
    const checkpoint = () => {
      checks += 1;
      if (checks === 4) {
        throw new Error('cancelled');
      }
    };

    expect(() => runner(settings(), checkpoint)).toThrow('cancelled');
    expect(log).toEqual(['base', 'pre-drainage']);
  });
});
