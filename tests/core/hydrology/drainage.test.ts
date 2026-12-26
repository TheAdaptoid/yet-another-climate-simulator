import { describe, expect, test } from 'vitest';

import {
  analyzeBasinDrainage,
  analyzeDrainage,
  analyzeErosionDrainage,
} from '../../../src/core/hydrology/drainage';

type Grid = {
  readonly width: number;
  readonly height: number;
  readonly elevation: Float32Array;
  readonly seaLevel: number;
  readonly neighbor: (index: number, dx: number, dy: number) => number;
};

function makeGrid(
  width: number,
  height: number,
  elevations: readonly number[],
  seaLevel: number,
  wrapX = false,
): Grid {
  return {
    width,
    height,
    elevation: new Float32Array(elevations),
    seaLevel,
    neighbor: (index, dx, dy) => {
      const x = index % width;
      const y = Math.floor(index / width);
      const nextY = y + dy;
      if (nextY < 0 || nextY >= height) {
        return -1;
      }
      let nextX = x + dx;
      if (nextX < 0 || nextX >= width) {
        if (!wrapX) {
          return -1;
        }
        nextX = (nextX + width) % width;
      }
      return nextY * width + nextX;
    },
  };
}

function analyze(grid: Grid) {
  return analyzeDrainage({
    size: { width: grid.width, height: grid.height },
    elevation: grid.elevation,
    seaLevel: grid.seaLevel,
    neighbor: grid.neighbor,
  });
}

function expectGraphInvariants(grid: Grid): void {
  const drainage = analyze(grid);
  const position = new Uint32Array(drainage.order.length);
  const orderSeen = new Uint8Array(drainage.order.length);
  for (let p = 0; p < drainage.order.length; p++) {
    const cell = drainage.order[p] ?? 0;
    expect(cell).toBeDefined();
    expect(orderSeen[cell]).toBe(0);
    orderSeen[cell] = 1;
    position[cell] = p;
  }
  expect(orderSeen).toEqual(new Uint8Array(drainage.order.length).fill(1));
  for (let i = 0; i < drainage.downstream.length; i++) {
    const next = drainage.downstream[i] ?? -1;
    if (next >= 0) {
      expect(next).toBeLessThan(drainage.downstream.length);
      expect(position[i] ?? 0).toBeLessThan(position[next] ?? 0);
      expect(
        [
          grid.neighbor(i, 0, -1),
          grid.neighbor(i, -1, 0),
          grid.neighbor(i, 1, 0),
          grid.neighbor(i, 0, 1),
        ].includes(next),
      ).toBe(true);
    }
  }
  const landCount = Array.from(grid.elevation).filter(
    (value) => value > grid.seaLevel,
  ).length;
  const terminalTotal = Array.from(drainage.downstream).reduce(
    (sum, next, index) =>
      next < 0 ? sum + (drainage.catchment[index] ?? 0) : sum,
    0,
  );
  expect(terminalTotal).toBe(landCount);
}

describe('analyzeDrainage', () => {
  test('consumer projections match full analysis across terrain fixtures', () => {
    const allWater = makeGrid(3, 2, [20, 20, 20, 20, 20, 20], 20);
    const allLand = makeGrid(3, 2, [8, 8, 8, 8, 8, 8], 0);
    const mixed = makeGrid(
      5,
      3,
      [0, 80, 80, 80, 0, 35, 80, 80, 80, 35, 31, 80, 80, 80, 31],
      30,
      true,
    );
    const disconnected = makeGrid(4, 2, [0, 40, 35, 40, 40, 40, 38, 39], 20);
    const disconnectedGrid = {
      ...disconnected,
      neighbor: (index: number, dx: number, dy: number): number => {
        const next = disconnected.neighbor(index, dx, dy);
        return next < 0 || index % 4 < 2 === next % 4 < 2 ? next : -1;
      },
    };

    for (const grid of [mixed, allLand, allWater, disconnectedGrid]) {
      const input = {
        size: { width: grid.width, height: grid.height },
        elevation: grid.elevation,
        seaLevel: grid.seaLevel,
        neighbor: grid.neighbor,
      };
      const full = analyzeDrainage(input);
      const erosion = analyzeErosionDrainage(input);
      const basin = analyzeBasinDrainage(input);

      const {
        downstream,
        order,
        catchment,
        terminalKind,
        slope,
        poolDepth,
        basinId,
      } = full;
      expect(erosion).toStrictEqual({
        downstream,
        order,
        catchment,
        terminalKind,
      });
      expect(basin).toStrictEqual({
        downstream,
        order,
        slope,
        poolDepth,
        basinId,
      });
    }

    // The two flooded ends only touch through the longitude seam.
    const wrapped = analyze(mixed);
    expect(Array.from(wrapped.poolDepth.slice(10))).toEqual([4, 0, 0, 0, 4]);
    expect(Array.from(wrapped.basinId.slice(10))).toEqual([0, -1, -1, -1, 0]);
  });

  test('preserves the full analysis field order', () => {
    expect(Object.keys(analyze(makeGrid(1, 1, [20], 20)))).toEqual([
      'downstream',
      'order',
      'catchment',
      'poolDepth',
      'basinId',
      'slope',
      'terminalKind',
    ]);
  });

  test('returns correctly sized arrays and water terminals for all-water grids', () => {
    const grid = makeGrid(7, 5, new Array<number>(35).fill(20), 20);
    const drainage = analyze(grid);

    expect(drainage.downstream).toHaveLength(35);
    expect(drainage.order).toHaveLength(35);
    expect(drainage.catchment).toHaveLength(35);
    expect(drainage.poolDepth).toHaveLength(35);
    expect(drainage.basinId).toHaveLength(35);
    expect(drainage.slope).toHaveLength(35);
    expect(drainage.downstream).toEqual(new Int32Array(35).fill(-1));
    expect(drainage.terminalKind).toEqual(new Uint8Array(35).fill(1));
    expectGraphInvariants(grid);
  });

  test('uses a finite stable internal terminal for all-land flats', () => {
    const grid = makeGrid(7, 5, new Array<number>(35).fill(8), 0);
    const drainage = analyze(grid);
    const repeated = analyze(grid);

    expect(drainage.downstream.filter((next) => next < 0)).toHaveLength(1);
    expect(drainage.downstream[0]).toBe(-1);
    expect(drainage.terminalKind[0]).toBe(2);
    expect(drainage.poolDepth[0]).toBe(0);
    expect(drainage.downstream).toEqual(repeated.downstream);
    expect(drainage.order).toEqual(repeated.order);
    expectGraphInvariants(grid);
  });

  test('keeps distinct water and internal component outlets with finite fill', () => {
    const grid = makeGrid(4, 2, [0, 40, 35, 40, 40, 40, 38, 39], 20);
    function neighbor(index: number, dx: number, dy: number): number {
      const next = grid.neighbor(index, dx, dy);
      if (next < 0 || index % 4 < 2 === next % 4 < 2) {
        return next;
      }
      return -1;
    }
    const disconnectedGrid = { ...grid, neighbor };
    const drainage = analyze(disconnectedGrid);

    expect(drainage.terminalKind[0]).toBe(1);
    expect(drainage.terminalKind[2]).toBe(2);
    expect(drainage.downstream[0]).toBe(-1);
    expect(drainage.downstream[2]).toBe(-1);
    expect(drainage.poolDepth[2]).toBe(0);
    expectGraphInvariants(disconnectedGrid);
  });

  test('rejects a neighbor index outside the supplied elevation field', () => {
    expect(() =>
      analyzeDrainage({
        size: { width: 1, height: 1 },
        elevation: new Float32Array([1]),
        seaLevel: 0,
        neighbor: () => 1,
      }),
    ).toThrow(RangeError);
  });

  test('routes a 7 by 5 channel across the wrapped seam into water', () => {
    const elevations = new Array<number>(35).fill(60);
    elevations[2 * 7 + 0] = 20;
    elevations[2 * 7 + 6] = 45;
    elevations[2 * 7 + 5] = 50;
    const grid = makeGrid(7, 5, elevations, 30, true);
    const drainage = analyze(grid);

    expect(drainage.downstream[2 * 7 + 6]).toBe(2 * 7 + 0);
    expect(drainage.downstream[2 * 7 + 5]).toBe(2 * 7 + 6);
    expect(drainage.downstream[2 * 7 + 0]).toBe(-1);
    expectGraphInvariants(grid);
  });

  test('identifies a known bowl fill without changing elevations', () => {
    const elevations = new Array<number>(35).fill(50);
    elevations[1] = 0;
    elevations[2] = 30;
    elevations[3] = 30;
    elevations[2 * 7 + 2] = 20;
    elevations[2 * 7 + 3] = 10;
    elevations[2 * 7 + 4] = 20;
    elevations[1 * 7 + 3] = 30;
    elevations[3 * 7 + 3] = 30;
    const grid = makeGrid(7, 5, elevations, 0, false);
    const original = grid.elevation.slice();
    const drainage = analyze(grid);

    expect(drainage.poolDepth[2 * 7 + 3]).toBe(20);
    expect(drainage.poolDepth[2 * 7 + 2]).toBe(10);
    expect(drainage.basinId[2 * 7 + 3]).toBeGreaterThanOrEqual(0);
    expect(drainage.basinId[2 * 7 + 2]).toBe(drainage.basinId[2 * 7 + 3]);
    expect(drainage.poolDepth[0]).toBe(0);
    expect(drainage.basinId[0]).toBe(-1);
    expect(grid.elevation).toEqual(original);
    expectGraphInvariants(grid);
  });

  test('measures maximum absolute cardinal slope and excludes pole exits', () => {
    const grid = makeGrid(
      7,
      5,
      [
        40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 10, 20,
        30, 40, 50, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40,
      ],
      0,
    );
    const drainage = analyze(grid);

    expect(drainage.slope[2 * 7 + 3]).toBe(20);
    expectGraphInvariants(grid);
  });

  test('keeps disconnected equal-spill bowls as separate stable basins', () => {
    const elevations = new Array<number>(35).fill(50);
    elevations[0] = 0;
    for (const x of [1, 5]) {
      elevations[1 * 7 + x] = 10;
      elevations[2 * 7 + x] = 5;
      elevations[3 * 7 + x] = 10;
      elevations[2 * 7 + x - 1] = 10;
      elevations[2 * 7 + x + 1] = 10;
    }
    for (let x = 1; x < 7; x++) {
      elevations[x] = 20;
    }
    const grid = makeGrid(7, 5, elevations, 0);
    const drainage = analyze(grid);
    const repeated = analyze(grid);
    const firstBasin = drainage.basinId[2 * 7 + 1] ?? -1;
    const secondBasin = drainage.basinId[2 * 7 + 5] ?? -1;

    expect(firstBasin).toBeGreaterThanOrEqual(0);
    expect(secondBasin).toBeGreaterThanOrEqual(0);
    expect(firstBasin).not.toBe(secondBasin);
    expect(drainage.basinId).toEqual(repeated.basinId);
    expectGraphInvariants(grid);
  });

  test('groups a connected coequal-spill footprint across separate water outlets', () => {
    const grid = makeGrid(
      5,
      3,
      [0, 80, 80, 80, 0, 35, 80, 80, 80, 35, 31, 31, 31, 31, 31],
      30,
      true,
    );
    const drainage = analyze(grid);

    expect(Array.from(drainage.poolDepth.slice(10, 15))).toEqual([
      4, 4, 4, 4, 4,
    ]);
    expect(Array.from(drainage.basinId.slice(10, 15))).toEqual([0, 0, 0, 0, 0]);
    expect(drainage.downstream).toEqual(
      new Int32Array([-1, 0, 1, 4, -1, 0, 5, 12, 9, 4, 5, 10, 11, 12, 9]),
    );
    expect(drainage.order).toEqual(
      new Uint32Array([2, 13, 7, 12, 11, 14, 8, 10, 6, 9, 3, 5, 1, 4, 0]),
    );
    expect(drainage.catchment).toEqual(
      new Uint32Array([9, 2, 1, 1, 4, 7, 1, 1, 1, 3, 5, 4, 3, 1, 1]),
    );
    expect(drainage.slope).toEqual(
      new Float32Array([
        80, 80, 0, 80, 80, 45, 49, 49, 49, 45, 4, 49, 49, 49, 4,
      ]),
    );
    expect(drainage.terminalKind).toEqual(
      new Uint8Array([1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
    );
    expectGraphInvariants(grid);
  });

  test('keeps varied wrapped-field graph properties deterministic', () => {
    const elevations = Array.from(
      { length: 35 },
      (_, index) => (index * 37 + Math.floor(index / 3) * 11) % 101,
    );
    const grid = makeGrid(7, 5, elevations, 30, true);
    const first = analyze(grid);
    const second = analyze(grid);

    expect(first.downstream).toEqual(second.downstream);
    expect(first.order).toEqual(second.order);
    expect(first.catchment).toEqual(second.catchment);
    expect(first.poolDepth).toEqual(second.poolDepth);
    expect(first.basinId).toEqual(second.basinId);
    expect(first.slope).toEqual(second.slope);
    expectGraphInvariants(grid);
  });
});
