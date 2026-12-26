import type { FixtureWorld, WorldMetrics } from './contracts';

const epsilon = 1e-6;

export function summarizeWorld(world: FixtureWorld): WorldMetrics {
  const { width, height } = world;
  const cellCount = width * height;
  let landCount = 0;
  let wetlandCount = 0;
  let wetlandWaterMismatches = 0;
  let waterPixelMismatches = 0;
  let seamGradientDelta = 0;
  const windward: number[] = [];
  const leeward: number[] = [];
  const biomeCounts: number[] = [];

  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      const index = row + x;
      const mask = world.waterMask[index] ?? 0;
      if (mask === 0) {
        landCount += 1;
      }
      if (world.wetlands[index] === 1) {
        wetlandCount += 1;
        if (mask > 0) {
          wetlandWaterMismatches += 1;
        }
      }
      const biome = world.biomes[index] ?? 0;
      biomeCounts[biome] = (biomeCounts[biome] ?? 0) + 1;
      if (mask > 0 && !world.waterPixelsMatch) {
        waterPixelMismatches += 1;
      }
      if (x === 0 && width > 2) {
        const seamGradient = Math.abs(
          (world.elevation[row] ?? 0) - (world.elevation[row + width - 1] ?? 0),
        );
        const interiorGradient = Math.abs(
          (world.elevation[row + 1] ?? 0) - (world.elevation[row + 2] ?? 0),
        );
        seamGradientDelta += Math.abs(seamGradient - interiorGradient);
      }
      if (x >= 1 && x < Math.max(2, Math.floor(width / 3))) {
        windward.push(
          (world.rain[0][index] ?? 0) + (world.rain[1][index] ?? 0),
        );
      } else if (x >= Math.floor((2 * width) / 3) && x < width - 1) {
        leeward.push((world.rain[0][index] ?? 0) + (world.rain[1][index] ?? 0));
      }
    }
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
  const windwardMedian = median(windward);
  const leewardMedian = median(leeward);
  return {
    width,
    height,
    seamGradientDelta: width < 3 ? 0 : seamGradientDelta / height,
    landFraction: cellCount === 0 ? 0 : landCount / cellCount,
    waterFraction: cellCount === 0 ? 0 : 1 - landCount / cellCount,
    rainShadowRatio: windwardMedian / Math.max(epsilon, leewardMedian),
    wetlandCount,
    wetlandWaterMismatches,
    biomeCounts,
    waterPixelMismatches,
  };
}
