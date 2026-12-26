export type ErosionSize = { readonly width: number; readonly height: number };

export type ErosionDrainage = {
  readonly order: Uint32Array;
  readonly downstream: Int32Array;
  readonly catchment: Uint32Array;
  readonly terminalKind: Uint8Array;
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
  readonly quantizationBound: number;
};

const erosionCoefficient = 0.5;
const maxChangePerIteration = 1;
const defaultIterations = 3;
const maxFloat32HalfUlp = 100 / 2 ** 24;

function validateDrainage(input: ErosionInput, cells: number): void {
  const { order, downstream, catchment, terminalKind } = input.drainage;
  if (
    input.elevation.length !== cells ||
    order.length !== cells ||
    downstream.length !== cells ||
    catchment.length !== cells ||
    terminalKind.length !== cells
  ) {
    throw new RangeError('Drainage fields must match the grid size');
  }

  const position = new Uint32Array(cells);
  position.fill(cells);
  for (let offset = 0; offset < order.length; offset++) {
    const index = Number(order[offset]);
    if (index >= cells || position[index] !== cells) {
      throw new RangeError('Drainage order must be a permutation of all cells');
    }
    position[index] = offset;
  }

  for (let index = 0; index < cells; index++) {
    const receiver = Number(downstream[index]);
    const kind = Number(terminalKind[index]);
    const isTerminalKind = kind > 0;
    if (receiver < -1 || receiver >= cells) {
      throw new RangeError('Drainage receiver must be -1 or a cell index');
    }
    if (kind > 2 || (receiver === -1) !== isTerminalKind) {
      throw new RangeError(
        'Drainage terminal kind must be 0, 1, or 2 and match its receiver',
      );
    }
    if (
      receiver >= 0 &&
      Number(position[index]) >= Number(position[receiver])
    ) {
      throw new RangeError(
        'Drainage downstream receiver must be later in order',
      );
    }
  }
}

export function erodeTerrain(input: ErosionInput): Float32Array {
  return erodeTerrainWithDiagnostics(input).elevation;
}

export function erodeTerrainWithDiagnostics(
  input: ErosionInput,
): ErosionDiagnostics {
  const cells = input.size.width * input.size.height;
  validateDrainage(input, cells);

  const elevation = input.elevation.slice();
  const iterations = input.iterations ?? defaultIterations;
  let totalCut = 0;
  let totalDeposit = 0;
  let terminalExport = 0;
  let residual = 0;
  let underwaterDeposit = 0;

  for (let iteration = 0; iteration < iterations; iteration++) {
    input.checkpoint();
    const snapshot = elevation.slice();
    const delta = new Float64Array(cells);
    const incoming = new Float64Array(cells);

    for (const index of input.drainage.order) {
      input.checkpoint();
      const downstream = Number(input.drainage.downstream[index]);
      const grade =
        downstream < 0
          ? 0
          : Math.max(0, Number(snapshot[index]) - Number(snapshot[downstream]));
      const area = Number(input.drainage.catchment[index]) / cells;
      const capacity = erosionCoefficient * Math.sqrt(area) * grade;
      const load = Number(incoming[index]);
      incoming[index] = 0;
      let cut = 0;
      let deposit = 0;

      if (load < capacity) {
        cut = Math.min(
          capacity - load,
          maxChangePerIteration,
          Number(snapshot[index]),
        );
        delta[index] = Number(delta[index]) - cut;
        totalCut += cut;
      } else if (load > capacity) {
        deposit = Math.min(
          load - capacity,
          maxChangePerIteration,
          100 - Number(snapshot[index]),
        );
        delta[index] = Number(delta[index]) + deposit;
        totalDeposit += deposit;
        if (
          input.drainage.terminalKind[index] === 1 ||
          Number(snapshot[index]) <= input.seaLevel
        ) {
          underwaterDeposit += deposit;
        }
      }

      const outgoing = load + cut - deposit;
      if (downstream < 0) {
        terminalExport += outgoing;
      } else {
        incoming[downstream] = Number(incoming[downstream]) + outgoing;
      }
    }

    for (let index = 0; index < cells; index++) {
      residual += Number(incoming[index]);
      elevation[index] = Number(snapshot[index]) + Number(delta[index]);
    }
  }

  return {
    elevation,
    cut: totalCut,
    deposit: totalDeposit,
    terminalExport,
    residual,
    underwaterDeposit,
    quantizationBound: cells * iterations * maxFloat32HalfUlp,
  };
}
