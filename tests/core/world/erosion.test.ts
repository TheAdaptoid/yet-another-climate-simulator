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
  terminalKind?: number[],
): ErosionInput {
  const width = elevation.length;
  return {
    size: { width, height: 1 },
    elevation: Float32Array.from(elevation),
    drainage: {
      order: Uint32Array.from(order),
      downstream: Int32Array.from(downstream),
      catchment: Uint32Array.from(catchment),
      terminalKind: Uint8Array.from(
        terminalKind ??
          downstream.map((value, index) => {
            if (value !== -1) {
              return 0;
            }
            return (elevation[index] ?? 0) <= 30 ? 1 : 2;
          }),
      ),
    },
    neighbor: (index, dx, dy) => {
      if (dy !== 0) {
        return -1;
      }
      return (index + dx + width) % width;
    },
    seaLevel: 30,
    checkpoint: () => undefined,
  };
}

function mass(values: Float32Array): number {
  return values.reduce((total, value) => total + value, 0);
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

test('conserves one-pass Float32 relief through deposit and terminal export', () => {
  const input = makeInput(
    [90, 80, 70, 60, 40, 20, 10, 10],
    [8, 7, 6, 5, 4, 3, 2, 1],
    [1, 2, 3, 4, 5, 6, 7, -1],
    [0, 1, 2, 3, 4, 5, 6, 7],
    [0, 0, 0, 0, 0, 0, 0, 1],
  );
  const beforeMass = mass(input.elevation);
  const result = erodeTerrainWithDiagnostics({ ...input, iterations: 1 });
  const representedReliefLoss = beforeMass - mass(result.elevation);

  expect(result.cut).toBeGreaterThan(0);
  expect(result.deposit).toBeGreaterThan(0);
  expect(result.underwaterDeposit).toBeGreaterThan(0);
  expect(result.terminalExport).toBeGreaterThan(0);
  expect(result.residual).toBe(0);
  expect(
    Math.abs(representedReliefLoss - result.terminalExport - result.residual),
  ).toBeLessThanOrEqual(result.quantizationBound);
  expect(result.quantizationBound).toBeLessThan(0.001);
});

test('sums tributary loads before deciding at their shared downstream cell', () => {
  const input = makeInput(
    [70, 70, 50, 100],
    [4, 4, 1, 1],
    [2, 2, 3, -1],
    [0, 1, 2, 3],
  );
  const result = erodeTerrainWithDiagnostics({ ...input, iterations: 1 });

  expect(result.cut).toBeGreaterThan(0);
  expect(result.deposit).toBeGreaterThan(0);
  expect(result.terminalExport).toBeGreaterThan(0);
  expect(result.elevation[2]).toBeGreaterThan(50);
});

function seamFixture(start: number): ErosionInput {
  const width = 8;
  const channel = Array.from(
    { length: 4 },
    (_, step) => (start + step) % width,
  );
  const elevation = new Array<number>(width).fill(45);
  const catchment = new Array<number>(width).fill(0);
  const downstream = new Array<number>(width).fill(-1);
  const terminalKind = new Array<number>(width).fill(2);

  const first = channel[0] ?? 0;
  const second = channel[1] ?? 0;
  const third = channel[2] ?? 0;
  const fourth = channel[3] ?? 0;
  elevation[first] = 75;
  elevation[second] = 60;
  elevation[third] = 45;
  elevation[fourth] = 20;
  catchment[first] = 4;
  catchment[second] = 5;
  catchment[third] = 6;
  catchment[fourth] = 6;
  terminalKind[fourth] = 1;
  for (let step = 0; step < channel.length - 1; step++) {
    const source = channel[step] ?? 0;
    downstream[source] = channel[step + 1] ?? -1;
    terminalKind[source] = 0;
  }
  const order = [
    ...Array.from({ length: width }, (_, index) => index).filter(
      (index) => !channel.includes(index),
    ),
    ...channel,
  ];

  return makeInput(elevation, catchment, downstream, order, terminalKind);
}

test('seam-crossing and rotated interior channels erode equivariantly', () => {
  const seam = erodeTerrain(seamFixture(6));
  const interior = erodeTerrain(seamFixture(2));

  for (let index = 0; index < seam.length; index++) {
    expect(interior[(index + 4) % seam.length]).toBe(seam[index]);
  }
  expect(seam[1]).toBeGreaterThan(20);
});

test('does not stripe a flat plateau', () => {
  const input = makeInput(
    [40, 40, 40, 40, 40, 40],
    [0, 0, 0, 0, 0, 0],
    [1, 2, 3, 4, 5, -1],
    [0, 1, 2, 3, 4, 5],
    [0, 0, 0, 0, 0, 2],
  );

  expect(Array.from(erodeTerrain(input))).toEqual([40, 40, 40, 40, 40, 40]);
});

test('exports sediment that exceeds the per-cell deposition cap', () => {
  const input = makeInput(
    [90, 80, 60, 40],
    [4, 3, 2, 1],
    [1, 2, 3, -1],
    [0, 1, 2, 3],
    [0, 0, 0, 2],
  );
  const beforeMass = mass(input.elevation);
  const result = erodeTerrainWithDiagnostics({ ...input, iterations: 1 });

  expect(result.cut).toBeGreaterThan(0);
  expect(result.deposit).toBe(1);
  expect(result.terminalExport).toBeGreaterThan(0);
  expect(
    Math.abs(
      beforeMass -
        mass(result.elevation) -
        result.terminalExport -
        result.residual,
    ),
  ).toBeLessThanOrEqual(result.quantizationBound);
});

test('zero budget leaves relief unchanged and cancellation preserves input', () => {
  const input = makeInput(
    [50, 40, 30],
    [3, 2, 1],
    [1, 2, -1],
    [0, 1, 2],
    [0, 0, 1],
  );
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

test('rejects invalid graph permutations, receivers, and terminal kinds', () => {
  const input = makeInput([50, 40, 30], [3, 2, 1], [1, 2, -1], [0, 1, 2]);
  const shortElevation = { ...input, elevation: Float32Array.of(50, 40) };
  const shortOrder = {
    ...input,
    drainage: { ...input.drainage, order: Uint32Array.of(0, 1) },
  };
  const shortDownstream = {
    ...input,
    drainage: { ...input.drainage, downstream: Int32Array.of(1, 2) },
  };
  const shortCatchment = {
    ...input,
    drainage: { ...input.drainage, catchment: Uint32Array.of(3, 2) },
  };
  const shortTerminalKind = {
    ...input,
    drainage: { ...input.drainage, terminalKind: Uint8Array.of(0, 0) },
  };
  const duplicate = {
    ...input,
    drainage: { ...input.drainage, order: Uint32Array.of(0, 1, 1) },
  };
  const outOfBoundsOrder = {
    ...input,
    drainage: { ...input.drainage, order: Uint32Array.of(0, 1, 3) },
  };
  const backwards = {
    ...input,
    drainage: {
      ...input.drainage,
      downstream: Int32Array.of(1, -1, 1),
      terminalKind: Uint8Array.of(0, 2, 0),
    },
  };
  const invalidReceiver = {
    ...input,
    drainage: { ...input.drainage, downstream: Int32Array.of(-2, 2, -1) },
  };
  const outOfBoundsReceiver = {
    ...input,
    drainage: { ...input.drainage, downstream: Int32Array.of(3, 2, -1) },
  };
  const terminalKindMismatch = {
    ...input,
    drainage: { ...input.drainage, terminalKind: Uint8Array.of(1, 0, 2) },
  };
  const invalidKind = {
    ...input,
    drainage: { ...input.drainage, terminalKind: Uint8Array.of(0, 0, 3) },
  };

  expect(() => erodeTerrain(shortElevation)).toThrow(
    'Drainage fields must match the grid size',
  );
  expect(() => erodeTerrain(shortOrder)).toThrow(
    'Drainage fields must match the grid size',
  );
  expect(() => erodeTerrain(shortDownstream)).toThrow(
    'Drainage fields must match the grid size',
  );
  expect(() => erodeTerrain(shortCatchment)).toThrow(
    'Drainage fields must match the grid size',
  );
  expect(() => erodeTerrain(shortTerminalKind)).toThrow(
    'Drainage fields must match the grid size',
  );
  expect(() => erodeTerrain(duplicate)).toThrow('order must be a permutation');
  expect(() => erodeTerrain(outOfBoundsOrder)).toThrow(
    'order must be a permutation',
  );
  expect(() => erodeTerrain(backwards)).toThrow(
    'downstream receiver must be later',
  );
  expect(() => erodeTerrain(invalidReceiver)).toThrow(
    'receiver must be -1 or a cell index',
  );
  expect(() => erodeTerrain(outOfBoundsReceiver)).toThrow(
    'receiver must be -1 or a cell index',
  );
  expect(() => erodeTerrain(terminalKindMismatch)).toThrow(
    'terminal kind must be 0, 1, or 2',
  );
  expect(() => erodeTerrain(invalidKind)).toThrow(
    'terminal kind must be 0, 1, or 2',
  );
});
