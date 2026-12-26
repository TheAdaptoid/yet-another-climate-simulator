export type Direction = 1 | -1;

export type SeasonPair<T> = readonly [T, T];

export type RowForcing = {
  readonly eastboundWeight: Float32Array;
  readonly evaporationFactor: Float32Array;
  readonly rainoutFactor: Float32Array;
};

export type RainForcing = SeasonPair<RowForcing>;

export type RainTransportInput = {
  readonly size: { readonly width: number; readonly height: number };
  readonly elevation: Float32Array;
  readonly seaLevel: number;
  readonly dumpRate: number;
  readonly passes: number;
  readonly seasonalC: SeasonPair<Float32Array>;
  readonly forcing: RainForcing;
  readonly replay?: boolean;
  readonly checkpoint?: () => void;
};

export type RainPass = {
  readonly pair: number;
  readonly direction: Direction;
  readonly totalSoFar?: Float32Array;
};

export type RainResult = {
  readonly seasonalRain: SeasonPair<Float32Array>;
  readonly maxTotalRain: number;
};

export type LaneDiagnostic = {
  readonly row: number;
  readonly direction: Direction;
  readonly season: number;
  readonly capacity: number;
  readonly minStorage: number;
  readonly maxStorage: number;
  readonly evaporated: number;
  readonly overflow: number;
  readonly delivered: number;
  readonly balanceError: number;
};

export type RainTransport = {
  step(): RainPass | null;
  result(): RainResult;
  diagnostics(): readonly LaneDiagnostic[];
};

type LaneLedger = {
  evaporated: number;
  delivered: number;
  overflow: number;
  storage: number;
  minStorage: number;
  maxStorage: number;
};

type SeasonIndex = 0 | 1;
type SeasonLanes = [LaneLedger, LaneLedger];
type DirectionLanes = [SeasonLanes, SeasonLanes];

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function rowAnchor(
  elevation: Float32Array,
  base: number,
  width: number,
  seaLevel: number,
): number {
  let bestStart = 0;
  let bestLength = 0;

  for (let start = 0; start < width; start++) {
    const previous = (start + width - 1) % width;
    if (
      Number(elevation[base + start]) <= seaLevel ||
      Number(elevation[base + previous]) > seaLevel
    ) {
      continue;
    }

    let length = 0;
    while (Number(elevation[base + ((start + length) % width)]) > seaLevel) {
      length++;
    }

    if (length > bestLength) {
      bestStart = start;
      bestLength = length;
    }
  }

  if (bestLength === 0) {
    return 0;
  }
  return (bestStart + Math.floor((bestLength - 1) / 2)) % width;
}

function makeLane(): LaneLedger {
  return {
    evaporated: 0,
    delivered: 0,
    overflow: 0,
    storage: 0,
    minStorage: 0,
    maxStorage: 0,
  };
}

function makeLanes(height: number): DirectionLanes[] {
  const rows: DirectionLanes[] = [];
  for (let row = 0; row < height; row++) {
    rows.push([
      [makeLane(), makeLane()],
      [makeLane(), makeLane()],
    ]);
  }
  return rows;
}

/**
 * Creates paired cyclic rainfall sweeps. Cloud capacity is
 * max(4, min(32, width / 4)); water input is temperature-scaled evaporation
 * apportioned by direction. Rainout uses the forcing factor and terrain ascent;
 * dumpRate affects land loss only above 60% capacity. Moisture is independent
 * for every row, direction, and season, and never transfers between directions.
 * A step interrupted after starting a row must be replaced by a fresh transport.
 */
export function createRainTransport(input: RainTransportInput): RainTransport {
  const { width, height } = input.size;
  const { elevation, seaLevel, dumpRate } = input;
  const cellCount = width * height;
  const capacity = Math.max(4, Math.min(32, width / 4));
  const dumpThreshold = capacity * 0.6;
  const rain0 = new Float32Array(cellCount);
  const rain1 = new Float32Array(cellCount);
  const seasonalRain: SeasonPair<Float32Array> = [rain0, rain1];
  const lanes = makeLanes(height);
  const anchors = Array.from({ length: height }, (_, row) =>
    rowAnchor(input.elevation, row * width, width, input.seaLevel),
  );
  let completed = 0;
  let finished = false;
  let aborted = false;

  function runLane(
    row: number,
    direction: Direction,
    season: SeasonIndex,
    ledger: LaneLedger,
  ): void {
    const base = row * width;
    const rain = seasonalRain[season];
    const temperature = input.seasonalC[season];
    const rowForcing = input.forcing[season];
    const eastWeight = Number(rowForcing.eastboundWeight[row]);
    const directionWeight = direction === 1 ? eastWeight : 1 - eastWeight;
    const evaporationWeight =
      directionWeight * Number(rowForcing.evaporationFactor[row]);
    const rainoutFactor = Number(rowForcing.rainoutFactor[row]);

    let column = Number(anchors[row]);
    const previousColumn = (column - direction + width) % width;
    let previousSurface = Math.max(
      Number(elevation[base + previousColumn]),
      seaLevel,
    );
    let { evaporated, delivered, overflow, storage, minStorage, maxStorage } =
      ledger;

    for (let offset = 0; offset < width; offset++) {
      const index = base + column;
      const height = Number(elevation[index]);

      if (height <= seaLevel) {
        const temperatureScale = clamp(
          1 + Number(temperature[index]) / 40,
          0.2,
          1.8,
        );
        const evaporation = evaporationWeight * temperatureScale;
        const available = storage + evaporation;
        const excess = Math.max(0, available - capacity);
        evaporated += evaporation;
        overflow += excess;
        storage = available - excess;
        previousSurface = seaLevel;
      } else {
        const climb = Math.max(0, height - previousSurface);
        let desired = rainoutFactor * (0.5 + 0.8 * climb);
        if (storage > dumpThreshold) {
          desired *= dumpRate;
        }
        const deposited = Math.min(storage, desired);
        storage -= deposited;
        delivered += deposited;
        rain[index] = Number(rain[index]) + deposited;
        previousSurface = height;
      }

      minStorage = Math.min(minStorage, storage);
      maxStorage = Math.max(maxStorage, storage);
      column += direction;
      if (column === width) {
        column = 0;
      } else if (column < 0) {
        column = width - 1;
      }
    }
    ledger.evaporated = evaporated;
    ledger.delivered = delivered;
    ledger.overflow = overflow;
    ledger.storage = storage;
    ledger.minStorage = minStorage;
    ledger.maxStorage = maxStorage;
  }

  function step(): RainPass | null {
    if (aborted) {
      throw new Error('Rain transport was aborted and cannot be resumed.');
    }
    if (finished) {
      return null;
    }
    input.checkpoint?.();
    const pair = Math.floor(completed / 2) + 1;
    const direction: Direction = completed % 2 === 0 ? 1 : -1;
    let mutated = false;
    try {
      for (const [row, rowLanes] of lanes.entries()) {
        // One check bounds work to this row's two seasonal traversals.
        input.checkpoint?.();
        mutated = true;
        const directionLanes = rowLanes[direction === 1 ? 0 : 1];
        for (const season of [0, 1] as const) {
          runLane(row, direction, season, directionLanes[season]);
        }
      }
      completed++;
      finished = completed === input.passes * 2;

      if (input.replay) {
        const totalSoFar = new Float32Array(cellCount);
        for (let row = 0; row < height; row++) {
          input.checkpoint?.();
          const base = row * width;
          for (let column = 0; column < width; column++) {
            const index = base + column;
            totalSoFar[index] = Number(rain0[index]) + Number(rain1[index]);
          }
        }
        return { pair, direction, totalSoFar };
      }
      return { pair, direction };
    } catch (error) {
      if (mutated) {
        aborted = true;
      }
      throw error;
    }
  }

  function result(): RainResult {
    if (aborted) {
      throw new Error('Rain transport was aborted and cannot be resumed.');
    }
    if (!finished) {
      throw new Error(
        'Rain transport result is only available after all steps.',
      );
    }
    let maxTotalRain = 0;
    for (let row = 0; row < height; row++) {
      input.checkpoint?.();
      const base = row * width;
      for (let column = 0; column < width; column++) {
        const index = base + column;
        maxTotalRain = Math.max(
          maxTotalRain,
          Number(rain0[index]) + Number(rain1[index]),
        );
      }
    }
    return { seasonalRain, maxTotalRain };
  }

  function diagnostics(): readonly LaneDiagnostic[] {
    return lanes.flatMap((rowLanes, row) =>
      rowLanes.flatMap((directionLanes, directionIndex) =>
        directionLanes.map((ledger, season) => ({
          row,
          direction: directionIndex === 0 ? 1 : -1,
          season,
          capacity,
          minStorage: ledger.minStorage,
          maxStorage: ledger.maxStorage,
          evaporated: ledger.evaporated,
          overflow: ledger.overflow,
          delivered: ledger.delivered,
          balanceError:
            ledger.storage -
            (ledger.evaporated - ledger.delivered - ledger.overflow),
        })),
      ),
    );
  }

  return { step, result, diagnostics };
}
