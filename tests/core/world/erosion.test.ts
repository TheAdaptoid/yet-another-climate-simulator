import { expect, test } from 'vitest';

import type { ErosionInput } from '../../../src/core/world/erosion';
import {
  erodeTerrain,
  erodeTerrainWithDiagnostics,
} from '../../../src/core/world/erosion';

function makeInput(
  elevation: number[],
  catchment: number[],
  downstream: number[],
  order: number[],
): ErosionInput {
  const width = elevation.length;
  return {
    size: { width, height: 1 },
    elevation: Float32Array.from(elevation),
    drainage: {
      catchment: Uint32Array.from(catchment),
      downstream: Int32Array.from(downstream),
      upstreamFirst: Uint32Array.from(order),
      water: Uint8Array.from(elevation.map((value) => (value <= 30 ? 1 : 0))),
      terminal: Uint8Array.from(
        downstream.map((value) => (value === -1 ? 1 : 0)),
      ),
    },
    neighbor: (index, dx, dy) => {
      const x = index % width;
      const nextX = x + dx;
      return dy === 0 && nextX >= 0 && nextX < width ? nextX : -1;
    },
    seaLevel: 30,
    checkpoint: () => undefined,
  };
}

test('erodes a steep high-flow channel more than its flatter neighbor', () => {
  const input = makeInput(
    [80, 78, 76, 70, 55, 50, 50, 50],
    [8, 7, 6, 5, 4, 3, 2, 1],
    [1, 2, 3, 4, 5, 6, 7, -1],
    [0, 1, 2, 3, 4, 5, 6, 7],
  );
  const before = input.elevation.slice();

  const output = erodeTerrain(input);

  expect(output).not.toBe(input.elevation);
  expect(input.elevation).toEqual(before);
  expect((before.at(0) ?? 0) - (output.at(0) ?? 0)).toBeGreaterThan(
    (before.at(6) ?? 0) - (output.at(6) ?? 0),
  );
  expect(output.at(7)).toBeGreaterThan(50);
});

test('accounts for cuts, deposits, terminal export and underwater fill', () => {
  const input = makeInput(
    [90, 80, 70, 60, 40, 20, 10, 10],
    [8, 7, 6, 5, 4, 3, 2, 1],
    [1, 2, 3, 4, 5, 6, 7, -1],
    [0, 1, 2, 3, 4, 5, 6, 7],
  );
  const result = erodeTerrainWithDiagnostics({ ...input, seaLevel: 30 });

  expect(result.cut).toBeGreaterThan(0);
  expect(result.deposit).toBeGreaterThan(0);
  expect(result.underwaterDeposit).toBeGreaterThan(0);
  expect(result.terminalExport).toBeGreaterThanOrEqual(0);
  expect(
    Math.abs(
      result.cut - result.deposit - result.terminalExport - result.residual,
    ),
  ).toBeLessThanOrEqual(1e-5);
  expect(result.residual).toBeLessThanOrEqual(1e-5);
});

test('sums tributary loads before deciding at their shared downstream cell', () => {
  const input = makeInput(
    [70, 70, 50, 100],
    [4, 4, 1, 1],
    [2, 2, 3, -1],
    [0, 1, 2, 3],
  );
  const result = erodeTerrainWithDiagnostics({
    ...input,
    iterations: 1,
    elevation: Float32Array.from([70, 70, 50, 100]),
  });

  expect(result.cut).toBeGreaterThan(0);
  expect(result.deposit).toBeGreaterThan(0);
  expect(result.terminalExport).toBeGreaterThan(0);
  expect(result.elevation[2]).toBeGreaterThan(50);
});

test('routes a seam-crossing channel deterministically', () => {
  const input = makeInput(
    [60, 40, 40, 40, 40, 40, 40, 20],
    [8, 4, 4, 4, 4, 4, 4, 2],
    [7, 2, 3, 4, 5, 6, 7, -1],
    [0, 1, 2, 3, 4, 5, 6, 7],
  );
  const seamInput: ErosionInput = {
    ...input,
    neighbor: (index, dx, dy) => {
      if (dy !== 0) {
        return -1;
      }
      return (index + dx + 8) % 8;
    },
  };
  const first = erodeTerrain(seamInput);
  const second = erodeTerrain(seamInput);

  expect(second).toEqual(first);
  expect(first.at(7)).toBeGreaterThan(20);
});

test('does not stripe a flat plateau', () => {
  const input = makeInput(
    [40, 40, 40, 40, 40, 40],
    [0, 0, 0, 0, 0, 0],
    [1, 2, 3, 4, 5, -1],
    [0, 1, 2, 3, 4, 5],
  );

  expect(Array.from(erodeTerrain(input))).toEqual([40, 40, 40, 40, 40, 40]);
});

test('does not discard sediment when a full-height cell cannot accept fill', () => {
  const input = makeInput([100, 100, 100], [3, 2, 1], [1, 2, -1], [0, 1, 2]);
  const result = erodeTerrainWithDiagnostics(input);

  expect(Array.from(result.elevation)).toEqual([100, 100, 100]);
  expect(result.deposit).toBe(0);
  expect(result.terminalExport).toBe(result.cut);
  expect(result.residual).toBe(0);
});

test('zero budget leaves relief unchanged and cancellation preserves input', () => {
  const input = makeInput([50, 40, 30], [3, 2, 1], [1, 2, -1], [0, 1, 2]);
  const original = input.elevation.slice();
  const zeroBudget = erodeTerrainWithDiagnostics({ ...input, iterations: 0 });

  expect(zeroBudget.elevation).toEqual(original);
  expect(zeroBudget.cut).toBe(0);
  const cancelledInput: ErosionInput = {
    ...input,
    checkpoint: () => {
      throw new Error('cancelled');
    },
  };

  expect(() => erodeTerrain(cancelledInput)).toThrow('cancelled');
  expect(input.elevation).toEqual(original);
});

test('rejects malformed drainage field sizes and invalid graph indices', () => {
  const input = makeInput([50, 40, 30], [3, 2, 1], [1, 2, -1], [0, 1, 2]);
  const shortWater = {
    ...input,
    drainage: { ...input.drainage, water: new Uint8Array(2) },
  };
  const outOfBoundsOrder = {
    ...input,
    drainage: { ...input.drainage, upstreamFirst: Uint32Array.of(3) },
  };
  const outOfBoundsDownstream = {
    ...input,
    drainage: { ...input.drainage, downstream: Int32Array.of(99, 2, -1) },
  };

  expect(() => erodeTerrain(shortWater)).toThrow(
    'Erosion fields must match the grid size',
  );
  expect(() => erodeTerrain(outOfBoundsOrder)).toThrow(
    'Drainage order index 3 is outside the grid',
  );
  expect(() => erodeTerrain(outOfBoundsDownstream)).toThrow(
    'Drainage field has no value at index 99',
  );
});
