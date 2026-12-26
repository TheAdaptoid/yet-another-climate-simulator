export type SeasonPair<T> = readonly [T, T];

export type BiomeInputs = {
  readonly seasonalC: SeasonPair<Float32Array>;
  readonly seasonalRain: SeasonPair<Float32Array>;
  readonly passes: number;
  readonly soilWetness: Float32Array;
  readonly wetland: Uint8Array;
  readonly waterMask: Uint8Array;
};

const water = 0;
const ice = 1;
const tundra = 2;
const peatland = 3;
const marsh = 4;
const swamp = 5;
const hotDesert = 6;
const coldDesert = 7;
const steppe = 8;
const temperateGrassland = 9;
const savanna = 10;
const mediterraneanScrub = 11;
const borealForest = 12;
const temperateWoodland = 13;
const temperateDeciduousForest = 14;
const temperateRainforest = 15;
const tropicalSeasonalForest = 16;
const tropicalRainforest = 17;

function valueAt(values: Float32Array | Uint8Array, index: number): number {
  const value = values[index];
  if (value === undefined) {
    throw new RangeError('Biome input fields must match waterMask length');
  }
  return value;
}

/**
 * Classify row-major cells from seasonal climate and hydrology fields.
 * Rainfall is delivered model water per season, normalized by pass pairs.
 */
export function classifyBiomes(input: BiomeInputs): Uint8Array {
  const result = new Uint8Array(input.waterMask.length);

  for (let i = 0; i < result.length; i++) {
    const temperature0 = valueAt(input.seasonalC[0], i);
    const temperature1 = valueAt(input.seasonalC[1], i);
    const rain0 = valueAt(input.seasonalRain[0], i);
    const rain1 = valueAt(input.seasonalRain[1], i);
    const highTemperature = Math.max(temperature0, temperature1);
    const lowTemperature = Math.min(temperature0, temperature1);
    const meanTemperature = (highTemperature + lowTemperature) / 2;
    const dryRain = Math.min(rain0, rain1) / input.passes;
    const wetRain = Math.max(rain0, rain1) / input.passes;
    const soilWetness = valueAt(input.soilWetness, i);
    const wetlandCode = valueAt(input.wetland, i);
    const supply =
      (dryRain + wetRain) / (2 * (0.55 + 0.04 * Math.max(0, meanTemperature)));

    // Stable first-match table (IDs stay independent of rendering colors).
    // After water, ice (T_h < 0), wetlands (3 peat, 1 marsh, 2 swamp), and
    // tundra (T_h < 10): desert is A < .40 && b < .30 (hot if T_m >= 18);
    // savanna is T_l >= 18 && A < .90; tropical rainforest is
    // T_l >= 18 && p_d >= 1.1 && b >= .60; remaining tropical cells are seasonal.
    // Mediterranean is 8 <= T_m < 20, T_h >= 20, warmIsDry, p_w > 2*p_d,
    // .45 <= A < 1.15; then steppe A < .65, grassland A < .90, boreal
    // T_m < 6 && T_l < 4, temperate rainforest p_d >= 1 && b >= .65 &&
    // T_m >= 6, woodland A < 1.15 || b < .45, else temperate deciduous.
    if (valueAt(input.waterMask, i) !== 0) {
      result[i] = water;
    } else if (highTemperature < 0) {
      result[i] = ice;
    } else if (wetlandCode === 3) {
      result[i] = peatland;
    } else if (wetlandCode === 1) {
      result[i] = marsh;
    } else if (wetlandCode === 2) {
      result[i] = swamp;
    } else if (highTemperature < 10) {
      result[i] = tundra;
    } else if (supply < 0.4 && soilWetness < 0.3) {
      result[i] = meanTemperature >= 18 ? hotDesert : coldDesert;
    } else if (lowTemperature >= 18 && supply < 0.9) {
      result[i] = savanna;
    } else if (lowTemperature >= 18 && dryRain >= 1.1 && soilWetness >= 0.6) {
      result[i] = tropicalRainforest;
    } else if (lowTemperature >= 18) {
      result[i] = tropicalSeasonalForest;
    } else {
      const warmIsSeason0 = temperature0 > temperature1;
      const warmIsSeason1 = temperature1 > temperature0;
      const warmIsDry =
        (warmIsSeason0 && rain0 < rain1) || (warmIsSeason1 && rain1 < rain0);

      if (
        meanTemperature >= 8 &&
        meanTemperature < 20 &&
        highTemperature >= 20 &&
        warmIsDry &&
        wetRain > 2 * dryRain &&
        supply >= 0.45 &&
        supply < 1.15
      ) {
        result[i] = mediterraneanScrub;
      } else if (supply < 0.65) {
        result[i] = steppe;
      } else if (supply < 0.9) {
        result[i] = temperateGrassland;
      } else if (meanTemperature < 6 && lowTemperature < 4) {
        result[i] = borealForest;
      } else if (dryRain >= 1 && soilWetness >= 0.65 && meanTemperature >= 6) {
        result[i] = temperateRainforest;
      } else if (supply < 1.15 || soilWetness < 0.45) {
        result[i] = temperateWoodland;
      } else {
        result[i] = temperateDeciduousForest;
      }
    }
  }

  return result;
}
