export type ErosionSize = { readonly width: number; readonly height: number };

export type ErosionDrainage = {
  readonly upstreamFirst: Uint32Array;
  readonly downstream: Int32Array;
  readonly catchment: Uint32Array;
  readonly water: Uint8Array;
  readonly terminal: Uint8Array;
};

export type ErosionInput = {
  readonly size: ErosionSize;
  readonly elevation: Float32Array;
  readonly drainage: ErosionDrainage;
  readonly neighbor: (index: number, dx: number, dy: number) => number;
  readonly seaLevel: number;
  readonly checkpoint: () => void;
  readonly iterations?: number;
};

export type ErosionDiagnostics = {
  readonly elevation: Float32Array;
  readonly cut: number;
  readonly deposit: number;
  readonly terminalExport: number;
  readonly residual: number;
  readonly underwaterDeposit: number;
};

const erosionCoefficient = 0.5;
const maxChangePerIteration = 1;
const defaultIterations = 3;

function readField(values: ArrayLike<number>, index: number): number {
  const value = values[index];
  if (value === undefined) {
    throw new RangeError(
      `Drainage field has no value at index ${String(index)}`,
    );
  }
  return value;
}

export function erodeTerrain(input: ErosionInput): Float32Array {
  return erodeTerrainWithDiagnostics(input).elevation;
}

export function erodeTerrainWithDiagnostics(
  input: ErosionInput,
): ErosionDiagnostics {
  const cells = input.size.width * input.size.height;
  const elevation = input.elevation.slice();
  const iterations = input.iterations ?? defaultIterations;
  let totalCut = 0;
  let totalDeposit = 0;
  let terminalExport = 0;
  let underwaterDeposit = 0;

  if (
    input.elevation.length !== cells ||
    input.drainage.catchment.length !== cells ||
    input.drainage.downstream.length !== cells ||
    input.drainage.water.length !== cells ||
    input.drainage.terminal.length !== cells
  ) {
    throw new RangeError('Erosion fields must match the grid size');
  }

  for (let iteration = 0; iteration < iterations; iteration++) {
    input.checkpoint();
    const snapshot = elevation.slice();
    const delta = new Float64Array(cells);
    const incoming = new Float64Array(cells);

    for (const index of input.drainage.upstreamFirst) {
      input.checkpoint();
      if (index >= cells) {
        throw new RangeError(
          `Drainage order index ${String(index)} is outside the grid`,
        );
      }
      const downstream = readField(input.drainage.downstream, index);
      const grade =
        downstream < 0
          ? 0
          : Math.max(
              0,
              readField(snapshot, index) - readField(snapshot, downstream),
            );
      const area = readField(input.drainage.catchment, index) / cells;
      const capacity = erosionCoefficient * Math.sqrt(area) * grade;
      const load = readField(incoming, index);
      let cut = 0;
      let deposit = 0;

      if (load < capacity) {
        cut = Math.min(
          capacity - load,
          maxChangePerIteration,
          readField(snapshot, index),
        );
        delta[index] = readField(delta, index) - cut;
        totalCut += cut;
      } else if (load > capacity) {
        deposit = Math.min(
          load - capacity,
          maxChangePerIteration,
          100 - readField(snapshot, index),
        );
        delta[index] = readField(delta, index) + deposit;
        totalDeposit += deposit;
        if (
          readField(input.drainage.water, index) > 0 ||
          readField(snapshot, index) <= input.seaLevel
        ) {
          underwaterDeposit += deposit;
        }
      }

      const outgoing = load + cut - deposit;
      if (downstream < 0 || readField(input.drainage.terminal, index) > 0) {
        terminalExport += outgoing;
      } else {
        incoming[downstream] = readField(incoming, downstream) + outgoing;
      }
    }

    for (let index = 0; index < cells; index++) {
      elevation[index] = readField(snapshot, index) + readField(delta, index);
    }
  }

  const residual = totalCut - totalDeposit - terminalExport;
  return {
    elevation,
    cut: totalCut,
    deposit: totalDeposit,
    terminalExport,
    residual,
    underwaterDeposit,
  };
}
