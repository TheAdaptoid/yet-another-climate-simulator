import type {
  FixtureInvariantMetrics,
  FixtureWorld,
  WorldMetrics,
} from './contracts';

const epsilon = 1e-6;
const translatedOffsets = [-2, -1, 0, 1, 3] as const;

export function summarizeWorld(world: FixtureWorld): WorldMetrics {
  const { width, height } = world;
  const cellCount = width * height;
  let landCount = 0;
  let wetlandCount = 0;
  let waterPixelMismatches = 0;
  let totalDeliveredRain = 0;
  const biomeCounts: number[] = [];

  for (let index = 0; index < cellCount; index += 1) {
    const mask = world.waterMask[index] ?? 0;
    const wetland = world.wetlands[index] ?? 0;
    const biome = world.biomes[index] ?? 0;
    const deliveredRain =
      (world.rain[0][index] ?? 0) + (world.rain[1][index] ?? 0);
    if (mask === 0) {
      landCount += 1;
    }
    if (wetland === 1) {
      wetlandCount += 1;
    }
    if (mask > 0 && !world.waterPixelsMatch) {
      waterPixelMismatches += 1;
    }
    totalDeliveredRain += deliveredRain;
    biomeCounts[biome] = (biomeCounts[biome] ?? 0) + 1;
  }

  return {
    width,
    height,
    landFraction: cellCount === 0 ? 0 : landCount / cellCount,
    waterFraction: cellCount === 0 ? 0 : 1 - landCount / cellCount,
    meanDeliveredRain: cellCount === 0 ? 0 : totalDeliveredRain / cellCount,
    wetlandCount,
    biomeCounts,
    waterPixelMismatches,
  };
}

export function summarizeFixtureInvariants(
  world: FixtureWorld,
): FixtureInvariantMetrics {
  return {
    seamGradientDelta: seamTranslationDelta(world),
    controlledRainShadowRatio: controlledRainShadowRatio(world),
    equalUpwindSupply:
      world.upwindMoistureSupply[0] === world.upwindMoistureSupply[1],
    wetlandWaterMismatches: countWetlandWaterMismatches(world),
  };
}

function seamTranslationDelta(world: FixtureWorld): number {
  const { width, height } = world;
  if (width < 8 || width % 2 !== 0 || height === 0) {
    return Number.POSITIVE_INFINITY;
  }
  const interiorTranslation = width / 2;
  let totalDifference = 0;
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (const offset of translatedOffsets) {
      const seamX = modulo(width - 1 + offset, width);
      const interiorX = modulo(width - 1 + offset - interiorTranslation, width);
      const seamGradient =
        (world.elevation[row + modulo(seamX + 1, width)] ?? 0) -
        (world.elevation[row + seamX] ?? 0);
      const interiorGradient =
        (world.elevation[row + modulo(interiorX + 1, width)] ?? 0) -
        (world.elevation[row + interiorX] ?? 0);
      totalDifference += Math.abs(seamGradient - interiorGradient);
    }
  }
  return totalDifference / (height * translatedOffsets.length);
}

function controlledRainShadowRatio(world: FixtureWorld): number {
  const windward: number[] = [];
  const leeward: number[] = [];
  for (let index = 0; index < world.width * world.height; index += 1) {
    const rain = (world.rain[0][index] ?? 0) + (world.rain[1][index] ?? 0);
    if (world.windwardStrip[index] === 1) {
      windward.push(rain);
    }
    if (world.leewardStrip[index] === 1) {
      leeward.push(rain);
    }
  }
  return median(windward) / Math.max(epsilon, median(leeward));
}

function countWetlandWaterMismatches(world: FixtureWorld): number {
  let mismatches = 0;
  for (let index = 0; index < world.width * world.height; index += 1) {
    if (world.wetlands[index] === 1 && (world.waterMask[index] ?? 0) > 0) {
      mismatches += 1;
    }
  }
  return mismatches;
}

function median(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }
  values.sort((left, right) => left - right);
  const middle = Math.floor(values.length / 2);
  const lower = values[middle - 1] ?? values[middle] ?? 0;
  const upper = values[middle] ?? lower;
  return values.length % 2 === 0 ? (lower + upper) / 2 : upper;
}

function modulo(value: number, modulus: number): number {
  return ((value % modulus) + modulus) % modulus;
}
