import { expect, test } from 'vitest';

import { generatePlateTerrain } from '../../../src/core/world/plates';
import type { PlateDefinition } from '../../../src/core/world/plateTerrainInternals';
import { generatePlateTerrainFromLayout } from '../../../src/core/world/plateTerrainInternals';

function wrappedDeltaFor(
  width: number,
): (fromX: number, toX: number) => number {
  return (fromX, toX) => {
    const raw = toX - fromX;
    return ((((raw + width / 2) % width) + width) % width) - width / 2;
  };
}

const wrappedDelta = wrappedDeltaFor(64);

function controlledTerrain(
  plates: readonly [PlateDefinition, PlateDefinition, ...PlateDefinition[]],
  size = { width: 64, height: 32 },
  detailForCell: (index: number) => number = () => 0,
) {
  return generatePlateTerrainFromLayout({
    size,
    plates,
    wrappedDelta: wrappedDeltaFor(size.width),
    detailForCell,
  });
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

test('seam-shifted boundary outputs match translated interior probes with fixed detail', () => {
  const seamPlates: readonly [PlateDefinition, PlateDefinition] = [
    { x: 56, y: 16, crust: 'continental', velocity: { x: 1, y: 0 } },
    { x: 8, y: 16, crust: 'continental', velocity: { x: -1, y: 0 } },
  ];
  const interiorPlates: readonly [PlateDefinition, PlateDefinition] = [
    { x: 24, y: 16, crust: 'continental', velocity: { x: 1, y: 0 } },
    { x: 40, y: 16, crust: 'continental', velocity: { x: -1, y: 0 } },
  ];
  const seamTerrain = controlledTerrain(seamPlates);
  const interiorTerrain = controlledTerrain(interiorPlates);

  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 64; x++) {
      const translatedX = (x + 32) % 64;
      expect(seamTerrain.elevation[y * 64 + x]).toBe(
        interiorTerrain.elevation[y * 64 + translatedX],
      );
      expect(seamTerrain.plateId[y * 64 + x]).toBe(
        interiorTerrain.plateId[y * 64 + translatedX],
      );
    }
  }
});

test('produces connected broad collision and rift relief', () => {
  function pair(
    velocityA: { x: number; y: number },
    velocityB: { x: number; y: number },
  ): readonly [PlateDefinition, PlateDefinition] {
    return [
      { x: 16, y: 16, crust: 'continental', velocity: velocityA },
      { x: 48, y: 16, crust: 'continental', velocity: velocityB },
    ];
  }
  const collision = controlledTerrain(pair({ x: -1, y: 0 }, { x: 1, y: 0 }));
  const rift = controlledTerrain(pair({ x: 1, y: 0 }, { x: -1, y: 0 }));
  const transform = controlledTerrain(pair({ x: 0, y: 1 }, { x: 0, y: -1 }));
  const center = 16 * 64 + 32;
  const interior = 16 * 64 + 16;

  expect(
    largestComponent(collision.elevation, 70, true),
  ).toBeGreaterThanOrEqual(30);
  expect(Number(collision.elevation[center])).toBeGreaterThan(
    Number(collision.elevation[interior]),
  );
  expect(Number(rift.elevation[center])).toBeLessThan(
    Number(rift.elevation[interior]),
  );
  expect(largestComponent(rift.elevation, 40, false)).toBeGreaterThanOrEqual(
    30,
  );
  expect(Number(transform.elevation[center])).toBe(
    Number(transform.elevation[interior]),
  );
});

test('divergent oceanic plates raise a connected ridge', () => {
  const terrain = controlledTerrain([
    { x: 16, y: 16, crust: 'oceanic', velocity: { x: 1, y: 0 } },
    { x: 48, y: 16, crust: 'oceanic', velocity: { x: -1, y: 0 } },
  ]);

  expect(Number(terrain.elevation[16 * 64 + 32])).toBeGreaterThan(18);
});

test('near-pole mixed boundary emits a raster normal from overriding plate toward trench', () => {
  const terrain = controlledTerrain(
    [
      { x: 20, y: 0, crust: 'continental', velocity: { x: 1, y: 0 } },
      { x: 44, y: 2, crust: 'oceanic', velocity: { x: -1, y: 0 } },
    ],
    { width: 64, height: 64 },
  );
  const site = terrain.subductionSites.find(
    (candidate) => candidate.x === 32 && candidate.y === 0,
  );

  expect(terrain.plateId[32]).toBe(0);
  expect(terrain.plateId[36]).toBe(1);
  expect(Number(terrain.elevation[32])).toBeGreaterThan(46);
  expect(Number(terrain.elevation[36])).toBeLessThan(18);
  expect(site).toBeDefined();
  expect(
    Math.hypot(site?.oceanwardDx ?? 0, site?.oceanwardDy ?? 0),
  ).toBeCloseTo(1, 5);
  expect(site?.oceanwardDx).toBeCloseTo(24 / Math.hypot(24, 2), 5);
  expect(site?.oceanwardDy).toBeCloseTo(2 / Math.hypot(24, 2), 5);
});

test('near-pole closure uses the same row-scaled metric as plate distance', () => {
  const terrain = controlledTerrain(
    [
      { x: 20, y: 0, crust: 'continental', velocity: { x: 0.05, y: 0 } },
      { x: 44, y: 2, crust: 'oceanic', velocity: { x: -0.05, y: 0 } },
    ],
    { width: 64, height: 64 },
  );
  const boundarySite = terrain.subductionSites.find(
    (candidate) => candidate.x === 32 && candidate.y === 0,
  );

  expect(Number(terrain.elevation[32])).toBe(46);
  expect(boundarySite).toBeUndefined();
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
