import { expect, test } from 'vitest';

import type {
  RainTransportInput,
  SeasonPair,
} from '../../../src/core/climate/transport';
import { createRainTransport } from '../../../src/core/climate/transport';

type Forcing = RainTransportInput['forcing'];

function inputForRow(
  elevation: number[],
  options: {
    readonly eastboundWeight?: number;
    readonly evaporationFactor?: number;
    readonly rainoutFactor?: number;
    readonly passes?: number;
    readonly dumpRate?: number;
    readonly replay?: boolean;
    readonly temperatures?: readonly [number, number];
  } = {},
): RainTransportInput {
  const width = elevation.length;
  const size = { width, height: 1 };
  function fields(value: number): Float32Array {
    return new Float32Array(width).fill(value);
  }

  const forcing: Forcing = {
    eastboundWeight: [
      fields(options.eastboundWeight ?? 0.5),
      fields(options.eastboundWeight ?? 0.5),
    ],
    evaporationFactor: [
      fields(options.evaporationFactor ?? 1),
      fields(options.evaporationFactor ?? 1),
    ],
    rainoutFactor: [
      fields(options.rainoutFactor ?? 1),
      fields(options.rainoutFactor ?? 1),
    ],
  };
  const seasonalC: SeasonPair<Float32Array> = [
    fields(options.temperatures?.[0] ?? 0),
    fields(options.temperatures?.[1] ?? 0),
  ];
  return {
    size,
    elevation: Float32Array.from(elevation),
    seaLevel: 10,
    dumpRate: options.dumpRate ?? 1,
    passes: options.passes ?? 1,
    seasonalC,
    forcing,
    replay: options.replay ?? false,
  };
}

function consume(
  input: RainTransportInput,
): ReturnType<ReturnType<typeof createRainTransport>['result']> {
  const transport = createRainTransport(input);
  while (transport.step() !== null) {
    // Consume all complete directional steps.
  }
  return transport.result();
}

test('steps are exactly one-based east then west for each configured pair', () => {
  const transport = createRainTransport(
    inputForRow([0, 0, 11, 20], { passes: 3 }),
  );
  const steps = [];
  let step = transport.step();
  while (step !== null) {
    steps.push([step.pair, step.direction]);
    step = transport.step();
  }

  expect(steps).toEqual([
    [1, 1],
    [1, -1],
    [2, 1],
    [2, -1],
    [3, 1],
    [3, -1],
  ]);
  expect(transport.step()).toBeNull();
});

test('single and maximum pass settings execute exactly two steps per pair', () => {
  for (const passes of [1, 10]) {
    const transport = createRainTransport(
      inputForRow([0, 11, 0, 20], { passes }),
    );
    let count = 0;
    while (transport.step() !== null) {
      count++;
    }
    expect(count).toBe(2 * passes);
  }
});

test('all-water and all-land rows stay dry with deterministic anchors', () => {
  for (const elevation of [
    [0, 0, 0, 0],
    [11, 20, 30, 40],
  ]) {
    const first = consume(inputForRow(elevation, { passes: 2 }));
    const second = consume(inputForRow(elevation, { passes: 2 }));
    expect(first.seasonalRain[0]).toEqual(new Float32Array(4));
    expect(first.seasonalRain[1]).toEqual(new Float32Array(4));
    expect(first).toEqual(second);
  }
});

test('equal-length dry crossings choose an anchor deterministically', () => {
  const row = [0, 11, 0, 20, 0, 13, 0, 18];
  const first = consume(inputForRow(row, { passes: 1 }));
  const second = consume(inputForRow(row, { passes: 1 }));
  expect(first).toEqual(second);
});

test('a unique terrain anchor gives equivalent totals after translating a cyclic row', () => {
  const row = [0, 0, 12, 18, 40, 14, 0, 0, 0, 20, 35, 11];
  const shifted = [...row.slice(3), ...row.slice(0, 3)];
  const originalRain = consume(inputForRow(row, { passes: 4 })).seasonalRain[0];
  const shiftedRain = consume(inputForRow(shifted, { passes: 4 }))
    .seasonalRain[0];
  for (let i = 0; i < row.length; i++) {
    expect(shiftedRain[i]).toBeCloseTo(
      originalRain[(i + 3) % row.length] ?? 0,
      5,
    );
  }
});

test('prevailing eastbound weight increases eastbound windward mountain rain', () => {
  const row = [0, 11, 13, 18, 40, 18, 13, 11, 12, 20, 15, 14, 13, 11, 15, 13];
  const balanced = createRainTransport(
    inputForRow(row, { eastboundWeight: 0.5, passes: 1 }),
  );
  const east = createRainTransport(
    inputForRow(row, { eastboundWeight: 0.9, passes: 1 }),
  );
  while (balanced.step() !== null) {
    // Finish the comparison run.
  }
  while (east.step() !== null) {
    // Finish the prevailing-east run.
  }
  const balancedWindward = balanced
    .diagnostics()
    .find((lane) => lane.direction === 1 && lane.season === 0);
  const eastWindward = east
    .diagnostics()
    .find((lane) => lane.direction === 1 && lane.season === 0);
  expect(eastWindward?.delivered).toBeGreaterThan(
    balancedWindward?.delivered ?? 0,
  );
  const eastRain = east.result().seasonalRain[0];
  expect(eastRain[1] ?? 0).toBeGreaterThan(eastRain[2] ?? 0);
});

test('capped storage cancels overflow and conserves each lane mass', () => {
  const input = inputForRow([0, 0, 0, 0, 0, 11, 14, 40, 40, 40], {
    passes: 3,
    dumpRate: 5,
    evaporationFactor: 8,
    temperatures: [40, -40],
  });
  const transport = createRainTransport(input);
  while (transport.step() !== null) {
    // The production diagnostics expose lane balance for this assertion.
  }
  const result = transport.result();
  expect(result.seasonalRain[0].every((value) => value >= 0)).toBe(true);
  expect(result.seasonalRain[1].every((value) => value >= 0)).toBe(true);
  const openWaterRain = Array.from(input.elevation, (elevation, index) =>
    elevation <= input.seaLevel
      ? [result.seasonalRain[0][index], result.seasonalRain[1][index]]
      : [],
  ).flat();
  expect(openWaterRain.every((value) => value === 0)).toBe(true);
  expect(result.maxTotalRain).toBe(
    Math.max(
      ...result.seasonalRain[0].map(
        (value, i) => value + (result.seasonalRain[1][i] ?? 0),
      ),
    ),
  );
  expect(
    transport
      .diagnostics()
      .some((lane) => lane.capacity === 4 && lane.maxStorage === 4),
  ).toBe(true);
  expect(transport.diagnostics().some((lane) => lane.overflow > 0)).toBe(true);
  for (const lane of transport.diagnostics()) {
    expect(Math.abs(lane.balanceError)).toBeLessThan(1e-4);
    expect(lane.minStorage).toBeGreaterThanOrEqual(0);
    expect(lane.maxStorage).toBeLessThanOrEqual(lane.capacity);
  }
});

test('seasonal moisture lanes remain independent', () => {
  const transport = createRainTransport(
    inputForRow([0, 11, 13, 18], { temperatures: [40, -40], passes: 1 }),
  );
  while (transport.step() !== null) {
    // Complete both seasonal lanes in both directions.
  }
  const result = transport.result();
  expect(result.seasonalRain[0]).not.toEqual(result.seasonalRain[1]);
});

test('dump rate raises land delivery without changing water input', () => {
  const row = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 11, 11];
  const low = createRainTransport(inputForRow(row, { dumpRate: 1, passes: 2 }));
  const high = createRainTransport(
    inputForRow(row, { dumpRate: 5, passes: 2 }),
  );
  while (low.step() !== null) {
    // Complete the low-dump run.
  }
  while (high.step() !== null) {
    // Complete the high-dump run.
  }
  const lowEast = low
    .diagnostics()
    .find((lane) => lane.direction === 1 && lane.season === 0);
  const highEast = high
    .diagnostics()
    .find((lane) => lane.direction === 1 && lane.season === 0);
  expect(lowEast?.evaporated).toBeGreaterThan(0);
  expect(highEast?.evaporated).toBe(lowEast?.evaporated);
  expect(highEast?.delivered).toBeGreaterThan(lowEast?.delivered ?? 0);
});

test('replay snapshots are owned cumulative totals and do not change later', () => {
  const transport = createRainTransport(
    inputForRow([0, 0, 0, 0, 0, 11, 14, 40, 40, 40], {
      passes: 2,
      replay: true,
    }),
  );
  const first = transport.step();
  expect(first?.totalSoFar).toBeInstanceOf(Float32Array);
  const snapshot = first?.totalSoFar?.slice();
  transport.step();
  transport.step();
  expect(first?.totalSoFar).toEqual(snapshot);
  expect(first?.totalSoFar).not.toBe(transport.step()?.totalSoFar);
});

test('replay disabled omits snapshots and returns identical final fields', () => {
  const row = [0, 0, 0, 0, 0, 11, 14, 40, 40, 40];
  const regular = createRainTransport(inputForRow(row, { passes: 4 }));
  const replay = createRainTransport(
    inputForRow(row, { passes: 4, replay: true }),
  );
  let frame = regular.step();
  while (frame !== null) {
    expect(frame.totalSoFar).toBeUndefined();
    frame = regular.step();
  }
  while (replay.step() !== null) {
    // Replay snapshots are checked by the ownership test.
  }
  expect(regular.result()).toEqual(replay.result());
});

test('cancellation checkpoint is called before each directional step', () => {
  let checks = 0;
  const transport = createRainTransport({
    ...inputForRow([0, 0, 11, 20], { passes: 2 }),
    checkpoint: () => {
      checks++;
    },
  });
  transport.step();
  transport.step();
  expect(checks).toBe(2);
});

test('result is unavailable until all directional steps complete', () => {
  const transport = createRainTransport(inputForRow([0, 11, 20, 15]));
  expect(() => transport.result()).toThrow('only available after all steps');
});

test('a thrown checkpoint cancels the next step without advancing it', () => {
  const error = new Error('cancelled');
  const transport = createRainTransport({
    ...inputForRow([0, 11, 20, 15]),
    checkpoint: () => {
      throw error;
    },
  });
  expect(() => transport.step()).toThrow(error);
  expect(() => transport.step()).toThrow(error);
});
