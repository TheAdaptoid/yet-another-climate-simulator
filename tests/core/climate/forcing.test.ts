import { describe, expect, it } from 'vitest';

import { computeForcing } from '../../../src/core/climate/forcing';

const windKnots: readonly [number, number][] = [
  [0, 0.35],
  [20, 0.25],
  [32, 0.5],
  [48, 0.75],
  [60, 0.6],
  [75, 0.3],
  [90, 0.3],
];

function inputForLatitudes(latitudes: readonly number[]) {
  return {
    size: { width: 1, height: latitudes.length },
    latitudeAtRow(row: number) {
      return latitudes[row] ?? 0;
    },
  };
}

function valueAt(
  values: Float32Array,
  latitudes: readonly number[],
  latitude: number,
): number {
  const index = latitudes.findIndex((value) => value === latitude);
  const result = values[index];

  if (result === undefined) {
    throw new Error(`Missing latitude ${String(latitude)}`);
  }

  return result;
}

function expectedRainout(latitude: number, center: number): number {
  const convergenceDistance = (latitude - center) / 13;
  const subtropicalDistance = (Math.abs(latitude) - 28) / 9;
  const value =
    1 +
    0.65 * Math.exp(-(convergenceDistance * convergenceDistance)) -
    0.5 * Math.exp(-(subtropicalDistance * subtropicalDistance));

  return Math.max(0.25, Math.min(2, value));
}

describe('computeForcing', () => {
  it('returns bounded finite row-sized arrays for five-degree samples', () => {
    const latitudes = Array.from({ length: 37 }, (_, row) => 90 - row * 5);
    const result = computeForcing(inputForLatitudes(latitudes));

    for (const season of result) {
      expect(season.eastboundWeight).toHaveLength(37);
      expect(season.evaporationFactor).toHaveLength(37);
      expect(season.rainoutFactor).toHaveLength(37);

      for (const value of season.eastboundWeight) {
        expect(Number.isFinite(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0.15);
        expect(value).toBeLessThanOrEqual(0.85);
      }

      for (const value of season.evaporationFactor) {
        expect(Number.isFinite(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0.25);
        expect(value).toBeLessThanOrEqual(2);
      }

      for (const value of season.rainoutFactor) {
        expect(Number.isFinite(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0.25);
        expect(value).toBeLessThanOrEqual(2);
      }
    }
  });

  it('matches the pinned eastbound wind weights at every profile knot', () => {
    const latitudes = windKnots.map(([latitude]) => latitude);
    const [warm, cool] = computeForcing(inputForLatitudes(latitudes));

    for (const [latitude, expected] of windKnots) {
      expect(valueAt(warm.eastboundWeight, latitudes, latitude)).toBeCloseTo(
        expected,
        6,
      );
      expect(valueAt(cool.eastboundWeight, latitudes, latitude)).toBeCloseTo(
        expected,
        6,
      );
    }
  });

  it('keeps both horizontal wind directions active and mirrors wind by hemisphere', () => {
    const latitudes = Array.from({ length: 37 }, (_, row) => -90 + row * 5);
    const [warm, cool] = computeForcing(inputForLatitudes(latitudes));

    for (let index = 0; index < latitudes.length; index += 1) {
      const eastbound = warm.eastboundWeight[index] ?? 0;
      const oppositeHemisphere = warm.eastboundWeight[36 - index] ?? 0;

      expect(eastbound).toBeGreaterThan(0);
      expect(eastbound).toBeLessThan(1);
      expect(oppositeHemisphere).toBeCloseTo(eastbound, 6);
      expect(cool.eastboundWeight[index]).toBe(eastbound);
      expect(1 - eastbound).toBeGreaterThan(0);
    }
  });

  it('mirrors rainout by hemisphere and reverses seasons', () => {
    const latitudes = Array.from({ length: 37 }, (_, row) => -90 + row * 5);
    const [warm, cool] = computeForcing(inputForLatitudes(latitudes));

    for (let index = 0; index < latitudes.length; index += 1) {
      const mirroredIndex = 36 - index;
      expect(warm.rainoutFactor[index]).toBeCloseTo(
        cool.rainoutFactor[mirroredIndex] ?? 0,
        6,
      );
    }
  });

  it('uses cosine evaporation with equal pole-to-pole symmetry', () => {
    const latitudes = [-90, -30, 0, 30, 90];
    const [warm, cool] = computeForcing(inputForLatitudes(latitudes));

    for (let index = 0; index < latitudes.length; index += 1) {
      const latitude = latitudes[index] ?? 0;
      const expected = 0.5 + 0.5 * Math.cos((latitude * Math.PI) / 180);

      expect(warm.evaporationFactor[index]).toBeCloseTo(expected, 6);
      expect(cool.evaporationFactor[index]).toBeCloseTo(expected, 6);
      expect(warm.evaporationFactor[index]).toBeCloseTo(
        warm.evaporationFactor[latitudes.length - 1 - index] ?? 0,
        6,
      );
    }
  });

  it('uses the specified rainout equation and clamps at its declared bounds', () => {
    const latitudes = [-90, -28, -8, 0, 8, 28, 90];
    const [warm, cool] = computeForcing(inputForLatitudes(latitudes));

    for (let index = 0; index < latitudes.length; index += 1) {
      const latitude = latitudes[index] ?? 0;
      expect(warm.rainoutFactor[index]).toBeCloseTo(
        expectedRainout(latitude, 8),
        6,
      );
      expect(cool.rainoutFactor[index]).toBeCloseTo(
        expectedRainout(latitude, -8),
        6,
      );
    }
  });

  it('shifts the convergence belt north and south with the season', () => {
    const latitudes = Array.from({ length: 37 }, (_, row) => -90 + row * 5);
    const [warm, cool] = computeForcing(inputForLatitudes(latitudes));

    expect(valueAt(warm.rainoutFactor, latitudes, 10)).toBeGreaterThan(
      valueAt(cool.rainoutFactor, latitudes, 10),
    );
    expect(valueAt(cool.rainoutFactor, latitudes, -10)).toBeGreaterThan(
      valueAt(warm.rainoutFactor, latitudes, -10),
    );
    expect(valueAt(warm.rainoutFactor, latitudes, 10)).toBeGreaterThan(
      valueAt(warm.rainoutFactor, latitudes, 0),
    );
    expect(valueAt(cool.rainoutFactor, latitudes, -10)).toBeGreaterThan(
      valueAt(cool.rainoutFactor, latitudes, 0),
    );
  });

  it('dries the subtropics relative to the convergence belt', () => {
    const latitudes = Array.from({ length: 37 }, (_, row) => -90 + row * 5);
    const [warm, cool] = computeForcing(inputForLatitudes(latitudes));

    expect(valueAt(warm.rainoutFactor, latitudes, 30)).toBeLessThan(
      valueAt(warm.rainoutFactor, latitudes, 10),
    );
    expect(valueAt(cool.rainoutFactor, latitudes, -30)).toBeLessThan(
      valueAt(cool.rainoutFactor, latitudes, -10),
    );
  });

  it('has smooth-step continuity at endpoints and every interior wind knot', () => {
    const epsilon = 0.01;

    for (const [latitude] of windKnots) {
      const latitudes = [latitude - epsilon, latitude, latitude + epsilon];
      const [warm] = computeForcing(inputForLatitudes(latitudes));
      const below = warm.eastboundWeight[0] ?? 0;
      const at = warm.eastboundWeight[1] ?? 0;
      const above = warm.eastboundWeight[2] ?? 0;

      expect(Math.abs(at - below), `left of ${String(latitude)}°`).toBeLessThan(
        0.00001,
      );
      expect(
        Math.abs(above - at),
        `right of ${String(latitude)}°`,
      ).toBeLessThan(0.00001);
    }
  });

  it('keeps callback row order in a nonmonotone latitude fixture', () => {
    const latitudes = [48, -8, 0, 32, 75, 20];
    const expectedEastbound = [0.75, 0.3148, 0.35, 0.5, 0.3, 0.25];
    const [warm, cool] = computeForcing(inputForLatitudes(latitudes));

    for (let row = 0; row < latitudes.length; row += 1) {
      const latitude = latitudes[row] ?? 0;

      expect(warm.eastboundWeight[row]).toBeCloseTo(
        expectedEastbound[row] ?? 0,
        4,
      );
      expect(warm.evaporationFactor[row]).toBeCloseTo(
        0.5 + 0.5 * Math.cos((latitude * Math.PI) / 180),
        6,
      );
      expect(warm.rainoutFactor[row]).toBeCloseTo(
        expectedRainout(latitude, 8),
        6,
      );
      expect(cool.rainoutFactor[row]).toBeCloseTo(
        expectedRainout(latitude, -8),
        6,
      );
    }
  });

  it('returns a finite symmetric profile for a one-row equatorial grid', () => {
    const [warm, cool] = computeForcing(inputForLatitudes([0]));

    expect(warm.eastboundWeight).toHaveLength(1);
    expect(warm.evaporationFactor).toHaveLength(1);
    expect(warm.rainoutFactor).toHaveLength(1);
    expect(cool.eastboundWeight).toHaveLength(1);
    expect(cool.evaporationFactor).toHaveLength(1);
    expect(cool.rainoutFactor).toHaveLength(1);
    expect(warm.eastboundWeight[0]).toBeCloseTo(0.35, 6);
    expect(warm.evaporationFactor[0]).toBeCloseTo(1, 6);
    expect(warm.rainoutFactor[0]).toBeCloseTo(cool.rainoutFactor[0] ?? 0, 6);
  });

  it('samples the latitude callback once for each row', () => {
    const latitudes = [12, -34, 56];
    const sampledRows: number[] = [];
    const input = {
      size: { width: 1, height: latitudes.length },
      latitudeAtRow(row: number) {
        sampledRows.push(row);
        return latitudes[row] ?? 0;
      },
    };

    computeForcing(input);

    expect(sampledRows).toEqual([0, 1, 2]);
  });
});
