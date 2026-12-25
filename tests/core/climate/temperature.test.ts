import { expect, test } from 'vitest';

import { computeTemperature } from '../../../src/core/climate/temperature';

function fixture(
  width: number,
  height: number,
  elevations: readonly number[],
): Float32Array {
  return Float32Array.from({ length: width * height }, (_, index) => {
    return elevations[index] ?? 0;
  });
}

function latitudeAtRow(height: number): (row: number) => number {
  return (row) => 90 - (180 * (row + 0.5)) / height;
}

function wrappedNeighbor(width: number, height: number) {
  return (index: number, dx: number, dy: number): number => {
    const x = index % width;
    const y = Math.floor(index / width);
    const nextY = y + dy;
    if (nextY < 0 || nextY >= height) {
      return -1;
    }
    return nextY * width + ((((x + dx) % width) + width) % width);
  };
}

function temperatures(
  width: number,
  height: number,
  elevation: Float32Array,
  seaLevel = 30,
) {
  return computeTemperature({
    size: { width, height },
    elevation,
    seaLevel,
    latitudeAtRow: latitudeAtRow(height),
    neighbor: wrappedNeighbor(width, height),
  }).seasonalC;
}

function mean(seasons: readonly [Float32Array, Float32Array], index: number) {
  return ((seasons[0][index] ?? 0) + (seasons[1][index] ?? 0)) / 2;
}

test('annual mean follows the latitude anchors', () => {
  const seasons = temperatures(
    1,
    10_000,
    fixture(1, 10_000, Array(10_000).fill(30)),
  );

  expect(mean(seasons, 4_999)).toBeCloseTo(30, 1);
  expect(mean(seasons, 2_499)).toBeCloseTo(-5.7, 1);
  expect(mean(seasons, 7_499)).toBeCloseTo(-5.7, 1);
  expect(mean(seasons, 0)).toBeCloseTo(-30, 2);
});

test('higher terrain cools while below-sea-level terrain has no extra cooling', () => {
  const seasons = temperatures(3, 1, fixture(3, 1, [20, 30, 50]));

  expect(mean(seasons, 0)).toBeCloseTo(mean(seasons, 1), 5);
  expect(mean(seasons, 1) - mean(seasons, 2)).toBeCloseTo(7.8, 4);
});

test('season zero stays the northern warm season and reverses south of equator', () => {
  const seasons = temperatures(1, 4, fixture(1, 4, [30, 30, 30, 30]));

  expect(seasons[0][1]).toBeGreaterThan(seasons[1][1] ?? Infinity);
  expect(seasons[0][2]).toBeLessThan(seasons[1][2] ?? -Infinity);
  expect(mean(seasons, 1)).toBeCloseTo(mean(seasons, 2), 5);
});

test('seasonal temperature converges smoothly across the equator', () => {
  const seasons = temperatures(1, 1000, fixture(1, 1000, Array(1000).fill(30)));

  expect(
    Math.abs((seasons[0][499] ?? 0) - (seasons[0][500] ?? 0)),
  ).toBeLessThan(0.1);
  expect(
    Math.abs((seasons[1][499] ?? 0) - (seasons[1][500] ?? 0)),
  ).toBeLessThan(0.1);
});

test('no-water grids use inland range and all-water grids stay finite', () => {
  const allLand = temperatures(8, 2, fixture(8, 2, Array(16).fill(31)));
  const allWater = temperatures(8, 2, fixture(8, 2, Array(16).fill(30)));
  const index = 0;

  const inlandRange = Math.abs(
    (allLand[0][index] ?? 0) - (allLand[1][index] ?? 0),
  );
  const allWaterRange = Math.abs(
    (allWater[0][index] ?? 0) - (allWater[1][index] ?? 0),
  );
  expect(inlandRange).toBeGreaterThan(allWaterRange);
  expect(inlandRange).toBeCloseTo(2 * 24 * Math.sin(Math.PI / 4), 5);
  for (const value of [...allWater[0], ...allWater[1]]) {
    expect(Number.isFinite(value)).toBe(true);
  }
});

test('coast reduces seasonal range compared with inland at the same latitude', () => {
  const width = 16;
  const elevations = fixture(
    width,
    2,
    Array.from({ length: width * 2 }, (_, index) =>
      index % width === 0 ? 30 : 31,
    ),
  );
  const seasons = temperatures(width, 2, elevations);
  const coastalRange = Math.abs((seasons[0][1] ?? 0) - (seasons[1][1] ?? 0));
  const inlandRange = Math.abs(
    (seasons[0][Math.floor(width / 2)] ?? 0) -
      (seasons[1][Math.floor(width / 2)] ?? 0),
  );

  expect(coastalRange).toBeLessThan(inlandRange);
});

test('seam-adjacent coast matches an equivalent interior coast', () => {
  const width = 16;
  const seamHeights = fixture(
    width,
    2,
    Array.from({ length: width * 2 }, (_, index) =>
      index % width === width - 1 ? 30 : 31,
    ),
  );
  const interiorHeights = fixture(
    width,
    2,
    Array.from({ length: width * 2 }, (_, index) =>
      index % width === 7 ? 30 : 31,
    ),
  );
  const seamSeasons = temperatures(width, 2, seamHeights);
  const interiorSeasons = temperatures(width, 2, interiorHeights);
  const seamRange = Math.abs(
    (seamSeasons[0][0] ?? 0) - (seamSeasons[1][0] ?? 0),
  );
  const interiorRange = Math.abs(
    (interiorSeasons[0][8] ?? 0) - (interiorSeasons[1][8] ?? 0),
  );

  expect(seamRange).toBeCloseTo(interiorRange, 5);
});

test('seasonal range uses the bounded distance cap without probing past it', () => {
  const width = 100;
  const height = 1;
  const cap = 28;
  const amplitudeFraction = 0.35 + 0.65 * (1 - Math.exp(-cap / 4));
  const elevation = fixture(
    width,
    height,
    Array.from({ length: width }, (_, x) => (x === 0 ? 30 : 31)),
  );
  let probesAtCapMinusOne = 0;
  const seasons = computeTemperature({
    size: { width, height },
    elevation,
    seaLevel: 30,
    latitudeAtRow: () => 45,
    neighbor: (index, dx, dy) => {
      if (index === cap - 1) {
        probesAtCapMinusOne++;
      }
      return wrappedNeighbor(width, height)(index, dx, dy);
    },
  }).seasonalC;
  const cappedRange = Math.abs((seasons[0][cap] ?? 0) - (seasons[1][cap] ?? 0));

  expect(cappedRange).toBeCloseTo(
    2 * 24 * Math.sin(Math.PI / 4) * amplitudeFraction,
    4,
  );
  expect(probesAtCapMinusOne).toBe(0);
});

test('all-water fields do not scan or enqueue interior water cells', () => {
  const width = 64;
  const height = 64;
  let neighborCalls = 0;

  computeTemperature({
    size: { width, height },
    elevation: fixture(width, height, Array(width * height).fill(30)),
    seaLevel: 30,
    latitudeAtRow: latitudeAtRow(height),
    neighbor: (index, dx, dy) => {
      neighborCalls++;
      return wrappedNeighbor(width, height)(index, dx, dy);
    },
  });

  expect(neighborCalls).toBe(0);
});

test('missing elevation samples default to land in the distance field', () => {
  const width = 3;
  const seasons = computeTemperature({
    size: { width, height: 1 },
    elevation: Float32Array.from([30]),
    seaLevel: 30,
    latitudeAtRow: () => 45,
    neighbor: wrappedNeighbor(width, 1),
  }).seasonalC;
  const waterRange = Math.abs((seasons[0][0] ?? 0) - (seasons[1][0] ?? 0));
  const missingCellRange = Math.abs(
    (seasons[0][1] ?? 0) - (seasons[1][1] ?? 0),
  );

  expect(missingCellRange).toBeGreaterThan(waterRange);
});

test('small degenerate grids return finite seasonal fields', () => {
  for (const [width, height] of [
    [1, 1],
    [1, 3],
    [3, 1],
  ] as const) {
    const seasons = temperatures(
      width,
      height,
      fixture(width, height, Array(width * height).fill(30)),
    );

    expect(seasons[0]).toHaveLength(width * height);
    expect(seasons[1]).toHaveLength(width * height);
    for (const value of [...seasons[0], ...seasons[1]]) {
      expect(Number.isFinite(value)).toBe(true);
    }
  }
});

test('temperature computation does not mutate borrowed elevation', () => {
  const elevation = fixture(2, 1, [30, 40]);
  const original = Array.from(elevation);

  temperatures(2, 1, elevation);

  expect(Array.from(elevation)).toEqual(original);
});
