import { classifyBiomes } from '../climate/biomes';
import { computeForcing } from '../climate/forcing';
import { computeTemperature } from '../climate/temperature';
import type { RainTransport } from '../climate/transport';
import { createRainTransport } from '../climate/transport';
import type { DrainageInput, ErosionDrainage } from '../hydrology/drainage';
import {
  analyzeBasinDrainage,
  analyzeErosionDrainage,
} from '../hydrology/drainage';
import { computeWaterBalance } from '../hydrology/waterBalance';
import { erodeTerrain } from '../world/erosion';
import { latitudeAtRow, neighborIndex, wrappedDeltaX } from '../world/grid';
import { generatePlateTerrain } from '../world/plates';
import { applyVolcanism } from '../world/volcanism';
import type {
  BaseTerrain,
  Checkpoint,
  ExplorerWorld,
  SeasonPair,
  WorldSettings,
} from './world';
import {
  climateModelVersion,
  createWorldRunner,
  normalizeWorldSettings,
} from './world';

type RainfallSnapshot = {
  readonly pair: number;
  readonly direction: 1 | -1;
  readonly totalSoFar: Float32Array;
};

type ClimateModel = {
  readonly runWorld: (
    settings: WorldSettings,
    checkpoint: Checkpoint,
  ) => ExplorerWorld;
  readonly replayRainfall: (
    settings: WorldSettings,
    checkpoint: Checkpoint,
  ) => IterableIterator<RainfallSnapshot>;
};

function neighbors(
  size: WorldSettings,
): (index: number, dx: number, dy: number) => number {
  return (index, dx, dy) => neighborIndex(size, index, dx, dy);
}

function drainageInput(
  terrain: BaseTerrain,
  settings: WorldSettings,
): DrainageInput {
  return {
    size: settings,
    elevation: terrain.elevation,
    seaLevel: settings.seaLevel,
    neighbor: neighbors(settings),
  };
}

function erode(
  terrain: BaseTerrain,
  drainage: ErosionDrainage,
  settings: WorldSettings,
  checkpoint: Checkpoint,
): BaseTerrain {
  return {
    elevation: erodeTerrain({
      size: settings,
      elevation: terrain.elevation,
      seaLevel: settings.seaLevel,
      neighbor: neighbors(settings),
      drainage,
      checkpoint,
    }),
  };
}

function temperatureFor(
  terrain: BaseTerrain,
  settings: WorldSettings,
): SeasonPair<Float32Array> {
  return computeTemperature({
    size: settings,
    elevation: terrain.elevation,
    seaLevel: settings.seaLevel,
    latitudeAtRow: (row) => latitudeAtRow(row, settings.height),
    neighbor: neighbors(settings),
  }).seasonalC;
}

function rainTransportFor(
  terrain: BaseTerrain,
  temperature: SeasonPair<Float32Array>,
  settings: WorldSettings,
  checkpoint: Checkpoint,
  replay: boolean,
): RainTransport {
  return createRainTransport({
    size: settings,
    elevation: terrain.elevation,
    seaLevel: settings.seaLevel,
    dumpRate: settings.dumpRate,
    passes: settings.passes,
    seasonalC: temperature,
    forcing: computeForcing({
      size: settings,
      latitudeAtRow: (row) => latitudeAtRow(row, settings.height),
    }),
    checkpoint,
    replay,
  });
}

export function createClimateModel(): ClimateModel {
  let cachedBase: { key: string; terrain: BaseTerrain } | undefined;

  function buildBase(
    settings: WorldSettings,
    checkpoint: Checkpoint,
  ): BaseTerrain {
    const { seed, width, height } = settings;
    const key = JSON.stringify([climateModelVersion, seed, width, height]);
    if (cachedBase?.key === key) {
      return cachedBase.terrain;
    }
    function wrappedDelta(fromX: number, toX: number): number {
      return wrappedDeltaX(fromX, toX, width);
    }
    const plates = generatePlateTerrain({ size: settings, seed, wrappedDelta });
    checkpoint();
    const terrain = {
      elevation: applyVolcanism({
        size: settings,
        seed,
        elevation: plates.elevation,
        subductionSites: plates.subductionSites,
        wrappedDelta,
      }),
    };
    checkpoint();
    cachedBase = { key, terrain };
    return terrain;
  }

  const { prepareRelief, runWorld } = createWorldRunner({
    buildBase,
    analyzeErosionDrainage(terrain, settings) {
      return analyzeErosionDrainage(drainageInput(terrain, settings));
    },
    analyzeBasinDrainage(terrain, settings) {
      return analyzeBasinDrainage(drainageInput(terrain, settings));
    },
    erode,
    modelClimate(terrain, settings, checkpoint) {
      const temperature = temperatureFor(terrain, settings);
      checkpoint();
      const transport = rainTransportFor(
        terrain,
        temperature,
        settings,
        checkpoint,
        false,
      );
      while (transport.step() !== null) {
        // Only display playback needs per-sweep snapshots.
      }
      return { temperature, rain: transport.result().seasonalRain };
    },
    balanceWater(terrain, drainage, climate, settings) {
      return computeWaterBalance({
        size: settings,
        elevation: terrain.elevation,
        seaLevel: settings.seaLevel,
        seasonalC: climate.temperature,
        seasonalRain: climate.rain,
        passes: settings.passes,
        drainage,
      });
    },
    classifyBiomes(_terrain, climate, water, settings) {
      return {
        biomeIds: classifyBiomes({
          seasonalC: climate.temperature,
          seasonalRain: climate.rain,
          passes: settings.passes,
          ...water,
        }),
      };
    },
  });

  function* replayRainfall(
    settings: WorldSettings,
    checkpoint: Checkpoint,
  ): IterableIterator<RainfallSnapshot> {
    const normalized = normalizeWorldSettings(settings);
    checkpoint();
    const relief = prepareRelief(normalized, checkpoint);
    checkpoint();
    const temperature = temperatureFor(relief, normalized);
    checkpoint();
    const transport = rainTransportFor(
      relief,
      temperature,
      normalized,
      checkpoint,
      true,
    );

    for (
      let pass = transport.step();
      pass?.totalSoFar;
      pass = transport.step()
    ) {
      yield {
        pair: pass.pair,
        direction: pass.direction,
        totalSoFar: pass.totalSoFar,
      };
    }
  }

  return { runWorld, replayRainfall };
}
