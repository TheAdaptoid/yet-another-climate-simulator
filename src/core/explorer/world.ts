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

export type BaseTerrain = {
  readonly elevation: Float32Array;
  readonly seaMask: Uint8Array;
};

export type DrainageFields = {
  readonly flow: Float32Array;
};

export type ClimateFields = {
  readonly temperature: SeasonPair<Float32Array>;
  readonly rain: SeasonPair<Float32Array>;
  readonly maximumLandRain: number;
};

export type FinalRainfall = ClimateFields['rain'];

export type WaterBalanceFields = {
  readonly waterMask: Uint8Array;
  readonly soilMoisture: Float32Array;
};

export type BiomeFields = {
  readonly biomeIds: Uint8Array;
};

export type ExplorerWorld = {
  readonly width: number;
  readonly height: number;
  readonly elevation: Float32Array;
  readonly temperature: SeasonPair<Float32Array>;
  readonly rain: FinalRainfall;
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
  readonly analyzeDrainage: (
    terrain: BaseTerrain,
    settings: WorldSettings,
    checkpoint: Checkpoint,
  ) => DrainageFields;
  readonly erode: (
    terrain: BaseTerrain,
    drainage: DrainageFields,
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
    drainage: DrainageFields,
    climate: ClimateFields,
    settings: WorldSettings,
    checkpoint: Checkpoint,
  ) => WaterBalanceFields;
  readonly classifyBiomes: (
    terrain: BaseTerrain,
    climate: ClimateFields,
    water: WaterBalanceFields,
    checkpoint: Checkpoint,
  ) => BiomeFields;
  readonly assemble: (
    terrain: BaseTerrain,
    climate: ClimateFields,
    water: WaterBalanceFields,
    biomes: BiomeFields,
    settings: WorldSettings,
  ) => ExplorerWorld;
};

const productionMapSizes = [64, 128, 256, 512, 1024, 2048] as const;

export function normalizeWorldSettings(
  settings: WorldSettings,
): WorldSettings {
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

export function createWorldRunner(
  stages: WorldStages,
): (settings: WorldSettings, checkpoint: Checkpoint) => ExplorerWorld {
  return (settings, checkpoint) => {
    const normalized = normalizeWorldSettings(settings);
    checkpoint();
    const base = stages.buildBase(normalized, checkpoint);
    checkpoint();
    const preErosionDrainage = stages.analyzeDrainage(
      base,
      normalized,
      checkpoint,
    );
    checkpoint();
    const relief = stages.erode(
      base,
      preErosionDrainage,
      normalized,
      checkpoint,
    );
    checkpoint();
    const finalDrainage = stages.analyzeDrainage(
      relief,
      normalized,
      checkpoint,
    );
    checkpoint();
    const climate = stages.modelClimate(relief, normalized, checkpoint);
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
      checkpoint,
    );
    checkpoint();
    return stages.assemble(relief, climate, water, biomes, normalized);
  };
}
