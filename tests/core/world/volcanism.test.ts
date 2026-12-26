import { expect, test } from 'vitest';

import { applyVolcanism } from '../../../src/core/world/volcanism';

function wrappedDelta(fromX: number, toX: number): number {
  const width = 32;
  const direct = toX - fromX;
  if (direct > width / 2) {
    return direct - width;
  }
  if (direct < -width / 2) {
    return direct + width;
  }
  return direct;
}

function makeElevation(
  width: number,
  height: number,
  value: number,
): Float32Array {
  return new Float32Array(width * height).fill(value);
}

test('offsets volcanic arc vents away from the oceanward side', () => {
  const size = { width: 32, height: 24 };
  const elevation = makeElevation(size.width, size.height, 24);
  const result = applyVolcanism({
    size,
    seed: 42,
    elevation,
    subductionSites: [
      { x: 8, y: 10, oceanwardDx: 0, oceanwardDy: 1 },
      { x: 12, y: 10, oceanwardDx: 0, oceanwardDy: 1 },
      { x: 16, y: 10, oceanwardDx: 0, oceanwardDy: 1 },
    ],
    wrappedDelta,
    hotspotsEnabled: false,
  });

  expect(result[8 * size.width + 12]).toBeGreaterThan(24);
  expect(result[12 * size.width + 12]).toBe(24);
  expect(elevation[8 * size.width + 12]).toBe(24);
});

test('wraps arc influence across the longitude seam without duplicate writes', () => {
  const size = { width: 32, height: 24 };
  const result = applyVolcanism({
    size,
    seed: 11,
    elevation: makeElevation(size.width, size.height, 24),
    subductionSites: [
      { x: 31, y: 10, oceanwardDx: 0, oceanwardDy: 1 },
      { x: 0, y: 14, oceanwardDx: 0, oceanwardDy: 1 },
      { x: 3, y: 18, oceanwardDx: 0, oceanwardDy: 1 },
    ],
    wrappedDelta,
    hotspotsEnabled: false,
  });

  expect(result[12 * size.width]).toBeGreaterThan(24);
  expect(result[8 * size.width + 31]).toBeGreaterThan(24);
  expect(result[8 * size.width + 15]).toBe(24);
  expect(Math.max(...result)).toBeLessThanOrEqual(100);
});

test('wraps an arc vent offset whose normal crosses the longitude seam', () => {
  const size = { width: 32, height: 24 };
  const result = applyVolcanism({
    size,
    seed: 12,
    elevation: makeElevation(size.width, size.height, 24),
    subductionSites: [{ x: 0, y: 12, oceanwardDx: 1, oceanwardDy: 0 }],
    wrappedDelta,
    hotspotsEnabled: false,
  });

  expect(result[12 * size.width + 30]).toBeGreaterThan(24);
  expect(result[12 * size.width + 1]).toBe(24);
});

test('follows a curved chain from flat subduction samples', () => {
  const size = { width: 32, height: 24 };
  const result = applyVolcanism({
    size,
    seed: 13,
    elevation: makeElevation(size.width, size.height, 24),
    subductionSites: [
      { x: 6, y: 8, oceanwardDx: 0, oceanwardDy: 1 },
      { x: 10, y: 9, oceanwardDx: 0, oceanwardDy: 1 },
      { x: 14, y: 12, oceanwardDx: 0, oceanwardDy: 1 },
      { x: 18, y: 16, oceanwardDx: 0, oceanwardDy: 1 },
    ],
    wrappedDelta,
    hotspotsEnabled: false,
  });

  expect(result[6 * size.width + 6]).toBeGreaterThan(24);
  expect(result[7 * size.width + 10]).toBeGreaterThan(24);
  expect(result[10 * size.width + 14]).toBeGreaterThan(24);
  expect(result[14 * size.width + 18]).toBeGreaterThan(24);
});

test('creates reproducible internally seeded hotspot relief across the seam', () => {
  const size = { width: 32, height: 24 };
  const input = {
    size,
    seed: 8675309,
    elevation: makeElevation(size.width, size.height, 20),
    subductionSites: [],
    wrappedDelta,
  };
  const first = applyVolcanism(input);
  const second = applyVolcanism(input);

  expect(Array.from(second)).toEqual(Array.from(first));
  expect(
    first.some((value, index) => index % size.width === 0 && value > 20),
  ).toBe(true);
  expect(
    first.some(
      (value, index) => index % size.width === size.width - 1 && value > 20,
    ),
  ).toBe(true);
  // The pinned first trail is horizontal at row 9: vent 0 is x=30, and
  // vent 8 is x=10 after wrapping. Compare those same-trail endpoints.
  const oldestTrackCell = 9 * size.width + 30;
  const youngestTrackCell = 9 * size.width + 10;
  expect(first[oldestTrackCell]).toBeCloseTo(20 + 16 * Math.exp(-8 / 2.5), 5);
  expect(first[youngestTrackCell]).toBe(36);
});

test('returns an owned unchanged copy when both source types are disabled', () => {
  const size = { width: 8, height: 5 };
  const elevation = makeElevation(size.width, size.height, 10);
  const result = applyVolcanism({
    size,
    seed: 1,
    elevation,
    subductionSites: [],
    wrappedDelta,
    hotspotsEnabled: false,
  });

  expect(result).not.toBe(elevation);
  expect(Array.from(result)).toEqual(Array.from(elevation));
});

test('does not double-deposit wrapped cells when a kernel spans the whole width', () => {
  const size = { width: 1, height: 5 };
  const result = applyVolcanism({
    size,
    seed: 1,
    elevation: makeElevation(size.width, size.height, 24),
    subductionSites: [{ x: 0, y: 2, oceanwardDx: 0, oceanwardDy: 1 }],
    wrappedDelta: () => 0,
    hotspotsEnabled: false,
  });

  expect(result[1]).toBe(36);
});

test('thins nearby flat boundary samples by wrapped spatial distance', () => {
  const size = { width: 32, height: 24 };
  const result = applyVolcanism({
    size,
    seed: 8,
    elevation: makeElevation(size.width, size.height, 24),
    subductionSites: [
      { x: 12, y: 9.6, oceanwardDx: 0, oceanwardDy: 1 },
      { x: 12.1, y: 9.6, oceanwardDx: 0, oceanwardDy: 1 },
    ],
    wrappedDelta,
    hotspotsEnabled: false,
  });

  expect(result[8 * size.width + 12]).toBe(36);
});

test('preserves nearby hairpin limbs with different normals across a seam shift', () => {
  const size = { width: 32, height: 24 };
  const elevation = makeElevation(size.width, size.height, 24);
  const firstSite = { x: 31, y: 12, oceanwardDx: 0, oceanwardDy: 1 };
  const secondSite = { x: 0.5, y: 12, oceanwardDx: 0, oceanwardDy: -1 };
  const sites = [firstSite, secondSite];
  const original = applyVolcanism({
    size,
    seed: 14,
    elevation,
    subductionSites: sites,
    wrappedDelta,
    hotspotsEnabled: false,
  });
  const shifted = applyVolcanism({
    size,
    seed: 14,
    elevation,
    subductionSites: [
      { ...firstSite, x: 2 },
      { ...secondSite, x: 3.5 },
    ],
    wrappedDelta,
    hotspotsEnabled: false,
  });

  expect(original[10 * size.width + 31]).toBeGreaterThan(24);
  expect(original[14 * size.width + 1]).toBeGreaterThan(24);
  for (let y = 0; y < size.height; y += 1) {
    for (let x = 0; x < size.width; x += 1) {
      expect(shifted[y * size.width + ((x + 3) % size.width)]).toBe(
        original[y * size.width + x],
      );
    }
  }
});

test('produces the same arc field regardless of flat site input order', () => {
  const size = { width: 32, height: 24 };
  const sites = [
    { x: 8, y: 10, oceanwardDx: 0, oceanwardDy: 1 },
    { x: 12, y: 10, oceanwardDx: 0, oceanwardDy: 1 },
    { x: 16, y: 10, oceanwardDx: 0, oceanwardDy: 1 },
  ];
  const elevation = makeElevation(size.width, size.height, 24);
  const first = applyVolcanism({
    size,
    seed: 2,
    elevation,
    subductionSites: sites,
    wrappedDelta,
    hotspotsEnabled: false,
  });
  const second = applyVolcanism({
    size,
    seed: 2,
    elevation,
    subductionSites: [...sites].reverse(),
    wrappedDelta,
    hotspotsEnabled: false,
  });

  expect(Array.from(second)).toEqual(Array.from(first));
});

test('leaves every borrowed elevation and boundary site unchanged', () => {
  const size = { width: 32, height: 24 };
  const elevation = makeElevation(size.width, size.height, 24);
  const elevationBefore = Array.from(elevation);
  const sites = Object.freeze([
    Object.freeze({ x: 8, y: 10, oceanwardDx: 0, oceanwardDy: 1 }),
    Object.freeze({ x: 12, y: 10, oceanwardDx: 0, oceanwardDy: 1 }),
    Object.freeze({ x: 16, y: 10, oceanwardDx: 0, oceanwardDy: 1 }),
  ]);

  applyVolcanism({
    size,
    seed: 21,
    elevation,
    subductionSites: sites,
    wrappedDelta,
    hotspotsEnabled: false,
  });

  expect(Array.from(elevation)).toEqual(elevationBefore);
  expect(sites).toEqual([
    { x: 8, y: 10, oceanwardDx: 0, oceanwardDy: 1 },
    { x: 12, y: 10, oceanwardDx: 0, oceanwardDy: 1 },
    { x: 16, y: 10, oceanwardDx: 0, oceanwardDy: 1 },
  ]);
});

test('uses the same geology independently of the sea-level interpretation', () => {
  const size = { width: 32, height: 24 };
  function makeSingleArc(baseElevation: number): Float32Array {
    return applyVolcanism({
      size,
      seed: 3,
      elevation: makeElevation(size.width, size.height, baseElevation),
      subductionSites: [{ x: 12, y: 9.6, oceanwardDx: 0, oceanwardDy: 1 }],
      wrappedDelta,
      hotspotsEnabled: false,
    });
  }
  const shallow = makeSingleArc(24);
  const deep = makeSingleArc(10);

  expect(shallow[8 * size.width + 12]).toBe(36);
  expect(shallow[8 * size.width + 13]).toBe(24);
  expect(shallow[8 * size.width + 12]).toBeGreaterThan(30);
  expect(deep[8 * size.width + 12]).toBe(22);
  expect(deep[8 * size.width + 12]).toBeLessThan(30);
});

test('changes internally generated hotspot relief when the seed changes', () => {
  const size = { width: 32, height: 24 };
  const input = {
    size,
    elevation: makeElevation(size.width, size.height, 20),
    subductionSites: [],
    wrappedDelta,
    hotspotsEnabled: true,
  };
  const first = applyVolcanism({ ...input, seed: 6 });
  const second = applyVolcanism({ ...input, seed: 7 });

  expect(Array.from(second)).not.toEqual(Array.from(first));
});

test('bounds relief and leaves sea-level interpretation to the caller', () => {
  const size = { width: 32, height: 24 };
  const result = applyVolcanism({
    size,
    seed: 42,
    elevation: makeElevation(size.width, size.height, 98),
    subductionSites: [
      { x: 12, y: 10, oceanwardDx: 0, oceanwardDy: 1 },
      { x: 14, y: 10, oceanwardDx: 0, oceanwardDy: 1 },
      { x: 16, y: 10, oceanwardDx: 0, oceanwardDy: 1 },
    ],
    wrappedDelta,
    hotspotsEnabled: false,
  });

  expect(Math.max(...result)).toBe(100);
});
