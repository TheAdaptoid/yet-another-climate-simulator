import { expect, test } from 'vitest';

import {
  evaluateBoundaryEffect,
  generatePlateTerrain,
} from '../../../src/core/world/plates';

function wrappedDelta(fromX: number, toX: number): number {
  const width = 64;
  const raw = toX - fromX;
  return ((((raw + width / 2) % width) + width) % width) - width / 2;
}

function largestComponent(
  values: Float32Array,
  threshold: number,
  high: boolean,
): number {
  const visited = new Uint8Array(values.length);
  let largest = 0;
  for (let index = 0; index < values.length; index++) {
    if (
      visited[index] ||
      (high
        ? Number(values[index]) <= threshold
        : Number(values[index]) >= threshold)
    ) {
      continue;
    }
    const stack = [index];
    visited[index] = 1;
    let size = 0;
    while (stack.length > 0) {
      const current = Number(stack.pop());
      size++;
      const x = current % 64;
      const y = Math.floor(current / 64);
      const neighbors = [
        x > 0 ? current - 1 : y * 64 + 63,
        x < 63 ? current + 1 : y * 64,
        y > 0 ? current - 64 : -1,
        y < 31 ? current + 64 : -1,
      ];
      for (const neighbor of neighbors) {
        if (
          neighbor >= 0 &&
          !visited[neighbor] &&
          (high
            ? Number(values[neighbor]) > threshold
            : Number(values[neighbor]) < threshold)
        ) {
          visited[neighbor] = 1;
          stack.push(neighbor);
        }
      }
    }
    largest = Math.max(largest, size);
  }
  return largest;
}

test('the same seed reproduces plate IDs and elevation', () => {
  const input = { size: { width: 64, height: 32 }, seed: 17, wrappedDelta };

  const first = generatePlateTerrain(input);
  const second = generatePlateTerrain(input);

  expect(Array.from(first.plateId)).toEqual(Array.from(second.plateId));
  expect(Array.from(first.elevation)).toEqual(Array.from(second.elevation));
  expect(first.subductionSites).toEqual(second.subductionSites);
});

test('returns finite bounded fields for a rectangular grid and varied seeds', () => {
  for (const seed of [17, 29, 43]) {
    const terrain = generatePlateTerrain({
      size: { width: 64, height: 32 },
      seed,
      wrappedDelta,
    });

    expect(terrain.elevation).toHaveLength(64 * 32);
    expect(terrain.plateId).toHaveLength(64 * 32);
    expect(
      terrain.elevation.every(
        (value) => Number.isFinite(value) && value >= 0 && value <= 100,
      ),
    ).toBe(true);
  }

  const landFractions = [17, 29, 43].map((seed) => {
    const { elevation } = generatePlateTerrain({
      size: { width: 64, height: 32 },
      seed,
      wrappedDelta,
    });
    return elevation.filter((value) => value > 30).length / elevation.length;
  });

  expect(new Set(landFractions).size).toBeGreaterThan(1);
});

test('a one-column grid remains finite and correctly sized', () => {
  const terrain = generatePlateTerrain({
    size: { width: 1, height: 4 },
    seed: 9,
    wrappedDelta: () => 0,
  });

  expect(terrain.elevation).toHaveLength(4);
  expect(terrain.plateId).toHaveLength(4);
  expect(terrain.elevation.every(Number.isFinite)).toBe(true);
});

test('uses the wrapped delta for cells across the longitude seam', () => {
  let seamCalls = 0;
  const terrain = generatePlateTerrain({
    size: { width: 64, height: 32 },
    seed: 29,
    wrappedDelta: (fromX, toX) => {
      if (Math.abs(toX - fromX) > 32) {
        seamCalls++;
      }
      return wrappedDelta(fromX, toX);
    },
  });

  expect(seamCalls).toBeGreaterThan(0);
  expect(terrain.elevation.every(Number.isFinite)).toBe(true);
});

test('produces connected broad collision and rift relief', () => {
  const { elevation } = generatePlateTerrain({
    size: { width: 64, height: 32 },
    seed: 17,
    wrappedDelta,
  });

  expect(largestComponent(elevation, 55, true)).toBeGreaterThanOrEqual(30);
  expect(largestComponent(elevation, 8, false)).toBeGreaterThanOrEqual(30);
});

test('analytic boundary fixture distinguishes collision, rift, transform, and subduction side', () => {
  const normal = { x: 1, y: 0 };
  const collision = evaluateBoundaryEffect({
    crustA: 'continental',
    crustB: 'continental',
    velocityA: { x: 1, y: 0 },
    velocityB: { x: -1, y: 0 },
    normal,
    distance: 0,
    radius: 4,
  });
  const rift = evaluateBoundaryEffect({
    crustA: 'continental',
    crustB: 'continental',
    velocityA: { x: -1, y: 0 },
    velocityB: { x: 1, y: 0 },
    normal,
    distance: 0,
    radius: 4,
  });
  const oceanRidge = evaluateBoundaryEffect({
    crustA: 'oceanic',
    crustB: 'oceanic',
    velocityA: { x: -1, y: 0 },
    velocityB: { x: 1, y: 0 },
    normal,
    distance: 0,
    radius: 4,
  });
  const transform = evaluateBoundaryEffect({
    crustA: 'continental',
    crustB: 'continental',
    velocityA: { x: 0, y: 1 },
    velocityB: { x: 0, y: -1 },
    normal,
    distance: 0,
    radius: 4,
  });
  const overridingMargin = evaluateBoundaryEffect({
    crustA: 'continental',
    crustB: 'oceanic',
    velocityA: { x: 1, y: 0 },
    velocityB: { x: -1, y: 0 },
    normal,
    distance: 1,
    radius: 4,
  });
  const trenchMargin = evaluateBoundaryEffect({
    crustA: 'oceanic',
    crustB: 'continental',
    velocityA: { x: 1, y: 0 },
    velocityB: { x: -1, y: 0 },
    normal,
    distance: 1,
    radius: 4,
  });

  expect(collision.elevationDelta).toBe(32);
  expect(rift.elevationDelta).toBe(-18);
  expect(oceanRidge.elevationDelta).toBe(7);
  expect(transform.elevationDelta).toBe(0);
  expect(overridingMargin.elevationDelta).toBeGreaterThan(0);
  expect(overridingMargin.subduction).toBe(true);
  expect(overridingMargin.oceanwardDx).toBe(1);
  expect(overridingMargin.oceanwardDy).toBe(0);
  expect(trenchMargin.elevationDelta).toBeLessThan(0);
  expect(trenchMargin.subduction).toBe(false);
});

test('sampled subduction sites use unit trench-pointing normals and bounded count', () => {
  const terrain = generatePlateTerrain({
    size: { width: 64, height: 32 },
    seed: 17,
    wrappedDelta,
  });

  expect(terrain.subductionSites.length).toBeLessThanOrEqual(64);
  expect(terrain.subductionSites.length).toBeGreaterThan(0);
  for (const site of terrain.subductionSites) {
    expect(site.x).toBeGreaterThanOrEqual(0);
    expect(site.x).toBeLessThan(64);
    expect(site.y).toBeGreaterThanOrEqual(0);
    expect(site.y).toBeLessThan(32);
    expect(Math.hypot(site.oceanwardDx, site.oceanwardDy)).toBeCloseTo(1, 5);
    expect(terrain.elevation[site.y * 64 + site.x]).toBeGreaterThan(40);
  }
});
