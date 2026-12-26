import type { BasinDrainage, ErosionDrainage } from '../hydrology/drainage';

export const climateModelVersion = 'climate-v1';

export type SeasonPair<T> = readonly [T, T];

export type WorldSettings = {
  readonly width: number;
  readonly height: number;
  readonly seed: number;
  readonly seaLevel: number;
  readonly dumpRate: number;
  readonly passes: number;
};

export type Checkpoint = () => void;

export type BaseTerrain = { readonly elevation: Float32Array };

export type ClimateFields = {
  /** Seasonal mean air temperature in degrees Celsius. */
  readonly temperature: SeasonPair<Float32Array>;
  /** Seasonal delivered rainfall in model water units, not millimetres. */
  readonly rain: SeasonPair<Float32Array>;
};

export type WaterBalanceFields = {
  readonly waterMask: Uint8Array;
  readonly soilWetness: Float32Array;
  readonly wetland: Uint8Array;
};

export type BiomeFields = { readonly biomeIds: Uint8Array };

export type ExplorerWorld = {
  readonly width: number;
  readonly height: number;
  readonly elevation: Float32Array;
  /** Mean of the two representative seasonal temperatures, in degrees Celsius. */
  readonly temperature: Float32Array;
  /** Total delivered rain across both seasons, in model water units. */
  readonly rainfall: Float32Array;
  readonly waterMask: Uint8Array;
  readonly biomeIds: Uint8Array;
  readonly maximumLandRain: number;
  readonly passes: number;
};

export type WorldStages = {
  readonly buildBase: (
    settings: WorldSettings,
    checkpoint: Checkpoint,
  ) => BaseTerrain;
  readonly analyzeErosionDrainage: (
    terrain: BaseTerrain,
    settings: WorldSettings,
    checkpoint: Checkpoint,
  ) => ErosionDrainage;
  readonly analyzeBasinDrainage: (
    terrain: BaseTerrain,
    settings: WorldSettings,
    checkpoint: Checkpoint,
  ) => BasinDrainage;
  readonly erode: (
    terrain: BaseTerrain,
    drainage: ErosionDrainage,
    settings: WorldSettings,
    checkpoint: Checkpoint,
  ) => BaseTerrain;
  readonly modelClimate: (
    terrain: BaseTerrain,
    settings: WorldSettings,
    checkpoint: Checkpoint,
  ) => ClimateFields;
  readonly balanceWater: (
    terrain: BaseTerrain,
    drainage: BasinDrainage,
    climate: ClimateFields,
    settings: WorldSettings,
    checkpoint: Checkpoint,
  ) => WaterBalanceFields;
  readonly classifyBiomes: (
    terrain: BaseTerrain,
    climate: ClimateFields,
    water: WaterBalanceFields,
    settings: WorldSettings,
    checkpoint: Checkpoint,
  ) => BiomeFields;
};

type WorldRunner = {
  readonly prepareRelief: (
    settings: WorldSettings,
    checkpoint: Checkpoint,
  ) => BaseTerrain;
  readonly runWorld: (
    settings: WorldSettings,
    checkpoint: Checkpoint,
  ) => ExplorerWorld;
};

const productionMapSizes = [64, 128, 256, 512, 1024, 2048] as const;

export function normalizeWorldSettings(settings: WorldSettings): WorldSettings {
  if (
    !Number.isInteger(settings.width) ||
    !productionMapSizes.some((size) => size === settings.width) ||
    settings.height !== settings.width
  ) {
    throw new RangeError('World size must be an approved square map size.');
  }
  if (
    !Number.isInteger(settings.seed) ||
    settings.seed < 1 ||
    settings.seed > 4_294_967_295
  ) {
    throw new RangeError('Seed must be an integer from 1 to 4294967295.');
  }
  if (
    !Number.isInteger(settings.seaLevel) ||
    settings.seaLevel < 0 ||
    settings.seaLevel > 100
  ) {
    throw new RangeError('Sea level must be an integer from 0 to 100.');
  }
  if (
    !Number.isInteger(settings.dumpRate) ||
    settings.dumpRate < 1 ||
    settings.dumpRate > 5
  ) {
    throw new RangeError('Dump rate must be an integer from 1 to 5.');
  }
  if (
    !Number.isInteger(settings.passes) ||
    settings.passes < 1 ||
    settings.passes > 10
  ) {
    throw new RangeError('Pass count must be an integer from 1 to 10.');
  }

  return {
    width: settings.width,
    height: settings.height,
    seed: settings.seed,
    seaLevel: settings.seaLevel,
    dumpRate: settings.dumpRate,
    passes: settings.passes,
  };
}

export function worldKey(settings: WorldSettings): string {
  const normalized = normalizeWorldSettings(settings);
  return JSON.stringify([
    climateModelVersion,
    normalized.seed,
    normalized.width,
    normalized.height,
    normalized.seaLevel,
    normalized.dumpRate,
    normalized.passes,
  ]);
}

function assembleDisplayClimate(
  climate: ClimateFields,
  waterMask: Uint8Array,
): Pick<ExplorerWorld, 'temperature' | 'rainfall' | 'maximumLandRain'> {
  const count = waterMask.length;
  const [warmTemperature, coolTemperature] = climate.temperature;
  const [warmRain, coolRain] = climate.rain;
  if (
    [warmTemperature, coolTemperature, warmRain, coolRain].some(
      (field) => field.length !== count,
    )
  ) {
    throw new RangeError(
      'Seasonal climate fields must match the water mask size.',
    );
  }

  const temperature = new Float32Array(count);
  const rainfall = new Float32Array(count);
  let maximumLandRain = 0;
  for (let index = 0; index < count; index += 1) {
    temperature[index] =
      (Number(warmTemperature[index]) + Number(coolTemperature[index])) / 2;
    // Match the Float32 sum stored in cumulative replay snapshots.
    const total = Math.fround(
      Number(warmRain[index]) + Number(coolRain[index]),
    );
    rainfall[index] = total;
    if (waterMask[index] === 0) {
      maximumLandRain = Math.max(maximumLandRain, total);
    }
  }
  return { temperature, rainfall, maximumLandRain };
}

export function createWorldRunner(stages: WorldStages): WorldRunner {
  let cachedRelief: { key: string; terrain: BaseTerrain } | undefined;

  function prepareRelief(
    settings: WorldSettings,
    checkpoint: Checkpoint,
  ): BaseTerrain {
    const { seed, width, height, seaLevel } = settings;
    const key = JSON.stringify([
      climateModelVersion,
      seed,
      width,
      height,
      seaLevel,
    ]);
    if (cachedRelief?.key === key) {
      return cachedRelief.terrain;
    }

    cachedRelief = undefined;
    const base = stages.buildBase(settings, checkpoint);
    checkpoint();
    const preErosionDrainage = stages.analyzeErosionDrainage(
      base,
      settings,
      checkpoint,
    );
    checkpoint();
    const relief = stages.erode(base, preErosionDrainage, settings, checkpoint);
    checkpoint();
    cachedRelief = { key, terrain: relief };
    return relief;
  }

  function runWorld(
    settings: WorldSettings,
    checkpoint: Checkpoint,
  ): ExplorerWorld {
    const normalized = normalizeWorldSettings(settings);
    checkpoint();
    const relief = prepareRelief(normalized, checkpoint);
    const climate = stages.modelClimate(relief, normalized, checkpoint);
    checkpoint();
    // Only water balance needs final drainage; keep it out of climate's working set.
    const finalDrainage = stages.analyzeBasinDrainage(
      relief,
      normalized,
      checkpoint,
    );
    checkpoint();
    const water = stages.balanceWater(
      relief,
      finalDrainage,
      climate,
      normalized,
      checkpoint,
    );
    checkpoint();
    const biomes = stages.classifyBiomes(
      relief,
      climate,
      water,
      normalized,
      checkpoint,
    );
    checkpoint();
    return {
      width: normalized.width,
      height: normalized.height,
      // The worker transfers the result; keep the cached terrain attached.
      elevation: relief.elevation.slice(),
      ...assembleDisplayClimate(climate, water.waterMask),
      waterMask: water.waterMask,
      biomeIds: biomes.biomeIds,
      passes: normalized.passes,
    };
  }

  return { prepareRelief, runWorld };
}
