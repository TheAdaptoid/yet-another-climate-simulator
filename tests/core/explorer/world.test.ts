import { describe, expect, it } from 'vitest';

import type {
  BaseTerrain,
  BiomeFields,
  ClimateFields,
  WaterBalanceFields,
  WorldStages,
} from '../../../src/core/explorer/world';
import {
  climateModelVersion,
  createWorldRunner,
  normalizeWorldSettings,
  worldKey,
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

function makeFields() {
  const count = 64 * 64;
  const base: BaseTerrain = { elevation: new Float32Array(count).fill(25) };
  const relief: BaseTerrain = { elevation: new Float32Array(count).fill(50) };
  const preDrainage: ReturnType<WorldStages['analyzeErosionDrainage']> = {
    downstream: new Int32Array(count).fill(-1),
    order: new Uint32Array(count),
    catchment: new Uint32Array(count).fill(1),
    terminalKind: new Uint8Array(count),
  };
  const finalDrainage: ReturnType<WorldStages['analyzeBasinDrainage']> = {
    downstream: new Int32Array(count).fill(0),
    order: new Uint32Array(count),
    poolDepth: new Float32Array(count),
    slope: new Float32Array(count),
    basinId: new Int32Array(count).fill(-1),
  };
  const temperature: ClimateFields['temperature'] = [
    new Float32Array(count).fill(20),
    new Float32Array(count).fill(10),
  ];
  const rain: ClimateFields['rain'] = [
    new Float32Array(count),
    new Float32Array(count),
  ];
  rain[0].set([1, 2, 40, 0]);
  rain[1].set([2, 3.000000238418579, 60, 0]);
  const climate: ClimateFields = { temperature, rain };
  const waterMask = new Uint8Array(count);
  waterMask.set([0, 0, 2, 1]);
  const water: WaterBalanceFields = {
    waterMask,
    soilWetness: new Float32Array(count),
    wetland: new Uint8Array(count),
  };
  const biomes: BiomeFields = { biomeIds: new Uint8Array(count).fill(7) };
  return { base, relief, preDrainage, finalDrainage, climate, water, biomes };
}

function makeStages(
  log: string[],
  fields: ReturnType<typeof makeFields>,
): WorldStages {
  return {
    buildBase(settingsValue, checkpoint) {
      log.push('base');
      expect(settingsValue.seed).toBe(42);
      checkpoint();
      return fields.base;
    },
    analyzeErosionDrainage(terrain, settingsValue, checkpoint) {
      log.push('pre-drainage');
      expect(terrain).toBe(fields.base);
      expect(settingsValue.seaLevel).toBe(30);
      checkpoint();
      return fields.preDrainage;
    },
    analyzeBasinDrainage(terrain, settingsValue, checkpoint) {
      log.push('final-drainage');
      expect(terrain).toBe(fields.relief);
      expect(settingsValue.seaLevel).toBe(30);
      checkpoint();
      return fields.finalDrainage;
    },
    erode(terrain, drainage, settingsValue, checkpoint) {
      log.push('erosion');
      expect(terrain).toBe(fields.base);
      expect(drainage).toBe(fields.preDrainage);
      expect(settingsValue.passes).toBe(5);
      checkpoint();
      return fields.relief;
    },
    modelClimate(terrain, settingsValue, checkpoint) {
      log.push('climate');
      expect(terrain).toBe(fields.relief);
      expect(settingsValue.dumpRate).toBe(2);
      checkpoint();
      return fields.climate;
    },
    balanceWater(terrain, drainage, climate, settingsValue, checkpoint) {
      log.push('water');
      expect(terrain).toBe(fields.relief);
      expect(drainage).toBe(fields.finalDrainage);
      expect(climate.temperature).toBe(fields.climate.temperature);
      expect(settingsValue.width).toBe(64);
      checkpoint();
      return fields.water;
    },
    classifyBiomes(terrain, climate, water, settingsValue, checkpoint) {
      log.push('biomes');
      expect(terrain).toBe(fields.relief);
      expect(climate.temperature).toBe(fields.climate.temperature);
      expect(water).toBe(fields.water);
      expect(settingsValue.passes).toBe(5);
      checkpoint();
      return fields.biomes;
    },
  };
}

describe('normalizeWorldSettings', () => {
  it('accepts approved production square sizes and preserves settings', () => {
    for (const size of [64, 128, 256, 512, 1024, 2048]) {
      expect(
        normalizeWorldSettings({ ...settings(), width: size, height: size }),
      ).toEqual({ ...settings(), width: size, height: size });
    }
  });

  it('rejects sizes outside the approved square sizes', () => {
    expect(() =>
      normalizeWorldSettings({ ...settings(), width: 100, height: 100 }),
    ).toThrow(RangeError);
    expect(() =>
      normalizeWorldSettings({ ...settings(), height: 128 }),
    ).toThrow(RangeError);
    expect(() =>
      normalizeWorldSettings({ ...settings(), width: 32, height: 32 }),
    ).toThrow(RangeError);
    expect(() =>
      normalizeWorldSettings({ ...settings(), width: 64.5, height: 64.5 }),
    ).toThrow(RangeError);
  });

  it('rejects invalid seed, sea level, dump rate, and pass count', () => {
    expect(() => normalizeWorldSettings({ ...settings(), seed: 0 })).toThrow(
      RangeError,
    );
    expect(() =>
      normalizeWorldSettings({ ...settings(), seed: 4_294_967_296 }),
    ).toThrow(RangeError);
    expect(() => normalizeWorldSettings({ ...settings(), seed: 1.5 })).toThrow(
      RangeError,
    );
    expect(() =>
      normalizeWorldSettings({ ...settings(), seaLevel: -1 }),
    ).toThrow(RangeError);
    expect(() =>
      normalizeWorldSettings({ ...settings(), seaLevel: 101 }),
    ).toThrow(RangeError);
    expect(() =>
      normalizeWorldSettings({ ...settings(), seaLevel: 30.5 }),
    ).toThrow(RangeError);
    expect(() =>
      normalizeWorldSettings({ ...settings(), dumpRate: 0 }),
    ).toThrow(RangeError);
    expect(() =>
      normalizeWorldSettings({ ...settings(), dumpRate: 6 }),
    ).toThrow(RangeError);
    expect(() =>
      normalizeWorldSettings({ ...settings(), dumpRate: 2.5 }),
    ).toThrow(RangeError);
    expect(() => normalizeWorldSettings({ ...settings(), passes: 0 })).toThrow(
      RangeError,
    );
    expect(() => normalizeWorldSettings({ ...settings(), passes: 11 })).toThrow(
      RangeError,
    );
    expect(() =>
      normalizeWorldSettings({ ...settings(), passes: 1.5 }),
    ).toThrow(RangeError);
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
  it('composes stages and returns display-ready temperature and rainfall', () => {
    const log: string[] = [];
    const fields = makeFields();
    const { runWorld } = createWorldRunner(makeStages(log, fields));

    const actual = runWorld(settings(), () => undefined);

    expect(log).toEqual([
      'base',
      'pre-drainage',
      'erosion',
      'climate',
      'final-drainage',
      'water',
      'biomes',
    ]);
    expect(actual.elevation.slice(0, 4)).toEqual(
      new Float32Array([50, 50, 50, 50]),
    );
    expect(actual.temperature.slice(0, 4)).toEqual(
      new Float32Array([15, 15, 15, 15]),
    );
    expect(actual.rainfall.slice(0, 4)).toEqual(
      new Float32Array([3, 5, 100, 0]),
    );
    expect(actual.waterMask.slice(0, 4)).toEqual(new Uint8Array([0, 0, 2, 1]));
    expect(actual.biomeIds.slice(0, 4)).toEqual(new Uint8Array([7, 7, 7, 7]));
    expect(actual.passes).toBe(5);
    expect(actual.width).toBe(64);
    expect(actual.height).toBe(64);
  });

  it('uses the stored Float32 rainfall on visible land for the replay scale', () => {
    const fields = makeFields();
    const actual = createWorldRunner(makeStages([], fields)).runWorld(
      settings(),
      () => undefined,
    );

    // 2 + the next Float32 value above 3 rounds to 5 in a replay snapshot.
    expect(actual.maximumLandRain).toBe(5);
  });

  it('returns zero visible-land rainfall maximum when every cell is water', () => {
    const fields = makeFields();
    fields.water.waterMask.fill(1);
    const actual = createWorldRunner(makeStages([], fields)).runWorld(
      settings(),
      () => undefined,
    );
    expect(actual.maximumLandRain).toBe(0);
  });

  it('rejects seasonal fields that do not align with the final water mask', () => {
    const fields = makeFields();
    const shorterWarmRain: ClimateFields = {
      ...fields.climate,
      rain: [new Float32Array(1), fields.climate.rain[1]],
    };
    const shorterCoolRain: ClimateFields = {
      ...fields.climate,
      rain: [fields.climate.rain[0], new Float32Array(1)],
    };
    const shorterTemperature: ClimateFields = {
      ...fields.climate,
      temperature: [new Float32Array(1), fields.climate.temperature[1]],
    };
    const stages = makeStages([], fields);

    expect(() =>
      createWorldRunner({
        ...stages,
        modelClimate: () => shorterWarmRain,
      }).runWorld(settings(), () => undefined),
    ).toThrow(RangeError);
    expect(() =>
      createWorldRunner({
        ...stages,
        modelClimate: () => shorterCoolRain,
      }).runWorld(settings(), () => undefined),
    ).toThrow(RangeError);
    expect(() =>
      createWorldRunner(
        makeStages([], { ...fields, climate: shorterTemperature }),
      ).runWorld(settings(), () => undefined),
    ).toThrow(RangeError);
  });

  it('checks cancellation between stages and stops before the next collaborator', () => {
    const log: string[] = [];
    const fields = makeFields();
    const { runWorld } = createWorldRunner(makeStages(log, fields));
    let checks = 0;
    function checkpoint(): void {
      checks += 1;
      if (checks === 4) {
        throw new Error('cancelled');
      }
    }

    expect(() => runWorld(settings(), checkpoint)).toThrow('cancelled');
    expect(log).toEqual(['base', 'pre-drainage']);
  });

  it('skips final drainage when generation is cancelled after climate', () => {
    const log: string[] = [];
    const stages = makeStages(log, makeFields());
    let climateReady = false;
    const { runWorld } = createWorldRunner({
      ...stages,
      modelClimate(...args) {
        const climate = stages.modelClimate(...args);
        climateReady = true;
        return climate;
      },
    });

    expect(() =>
      runWorld(settings(), () => {
        if (climateReady) {
          throw new Error('cancelled');
        }
      }),
    ).toThrow('cancelled');
    expect(log).toEqual(['base', 'pre-drainage', 'erosion', 'climate']);
  });
});
