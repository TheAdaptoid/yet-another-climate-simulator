type Size = { readonly width: number; readonly height: number };
type SeasonPair<T> = readonly [T, T];

type Drainage = {
  readonly downstream: Int32Array;
  readonly order: Uint32Array;
  readonly catchment: Uint32Array;
  readonly poolDepth: Float32Array;
  readonly basinId: Int32Array;
  readonly slope: Float32Array;
  readonly terminalKind?: Uint8Array;
};

type WaterBalanceInput = {
  readonly size: Size;
  readonly elevation: Float32Array;
  readonly seaLevel: number;
  readonly seasonalC: SeasonPair<Float32Array>;
  readonly seasonalRain: SeasonPair<Float32Array>;
  readonly passes: number;
  readonly drainage: Drainage;
};

export type WaterBalance = {
  readonly soilWetness: Float32Array;
  readonly wetland: Uint8Array;
  readonly waterMask: Uint8Array;
};

type Basin = {
  readonly id: number;
  readonly cells: number[];
  readonly levels: [number, number];
};

// Demand is a heuristic in model water units per representative season:
// max(0.2, 0.55 + 0.04 * max(0, temperatureC)); it is not physical PET.
const minimumDemand = 0.2;
const baseDemand = 0.55;
const temperatureDemandFactor = 0.04;
// Drainage slope is elevation rise per cardinal cell (world units); scale it
// before applying the storage factor. Capacities are model water units.
const slopeScale = 12;
const slopeStorageFactor = 0.8;
const baseSoilCapacity = 1.5;
const minimumSoilCapacity = 0.25;
// Land wetland requires gentle grade and saturation in at least one season.
// Persistence in both seasons plus mean °C selects peatland or swamp.
const wetlandSlopeLimit = 4;
const saturationThreshold = 0.7;
// poolDepth is a normalized elevation depth and a 1:1 proxy for pond storage.
const lakeDepthThreshold = 0.1;
const levelIterations = 24;
const coldClimateThreshold = 5;
const woodyClimateThreshold = 10;

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function readValue(
  values: ArrayLike<number>,
  index: number,
  fallback = 0,
): number {
  return values[index] ?? fallback;
}

function horizontalNeighbors(index: number, width: number): [number, number] {
  if (width <= 1) {
    return [-1, -1];
  }
  const x = index % width;
  return [
    x > 0 ? index - 1 : index + width - 1,
    x + 1 < width ? index + 1 : index - width + 1,
  ];
}

function getBasins(
  size: Size,
  drainage: Drainage,
  elevation: Float32Array,
  seaLevel: number,
): Basin[] {
  const visited = new Uint8Array(size.width * size.height);
  const basins: Basin[] = [];

  let start = 0;
  while (start < visited.length) {
    const id = readValue(drainage.basinId, start, -1);
    if (
      id >= 0 &&
      visited[start] === 0 &&
      readValue(elevation, start) > seaLevel
    ) {
      const cells: number[] = [];
      const queue = [start];
      visited[start] = 1;
      for (const index of queue) {
        cells.push(index);
        const neighbors = [
          ...horizontalNeighbors(index, size.width),
          index - size.width,
          index + size.width,
        ];
        for (const neighbor of neighbors) {
          if (
            neighbor >= 0 &&
            neighbor < visited.length &&
            visited[neighbor] === 0 &&
            readValue(elevation, neighbor) > seaLevel &&
            readValue(drainage.basinId, neighbor, -1) === id
          ) {
            visited[neighbor] = 1;
            queue.push(neighbor);
          }
        }
      }
      basins.push({ id, cells, levels: [0, 0] });
    }
    start++;
  }
  return basins;
}

function waterAtLevel(
  level: number,
  cells: readonly number[],
  elevation: Float32Array,
  poolDepth: Float32Array,
): number {
  let volume = 0;
  for (const index of cells) {
    const depth = readValue(poolDepth, index);
    volume += clamp(level - readValue(elevation, index), 0, depth);
  }
  return volume;
}

function basinLevel(
  volume: number,
  cells: readonly number[],
  elevation: Float32Array,
  poolDepth: Float32Array,
): number {
  let lower = Number.POSITIVE_INFINITY;
  let upper = Number.NEGATIVE_INFINITY;
  for (const index of cells) {
    const bed = readValue(elevation, index);
    const spill = bed + readValue(poolDepth, index);
    lower = Math.min(lower, bed);
    upper = Math.max(upper, spill);
  }
  if (volume <= 0 || lower === Number.POSITIVE_INFINITY) {
    return lower;
  }
  for (let iteration = 0; iteration < levelIterations; iteration++) {
    const middle = (lower + upper) / 2;
    if (waterAtLevel(middle, cells, elevation, poolDepth) < volume) {
      lower = middle;
    } else {
      upper = middle;
    }
  }
  return (lower + upper) / 2;
}

function redistributeBasinPond(
  cells: readonly number[],
  pond: Float64Array,
  elevation: Float32Array,
  poolDepth: Float32Array,
): void {
  let volume = 0;
  for (const index of cells) {
    volume += readValue(pond, index);
  }
  const level = basinLevel(volume, cells, elevation, poolDepth);
  let assigned = 0;
  for (const index of cells) {
    const depth = clamp(
      level - readValue(elevation, index),
      0,
      readValue(poolDepth, index),
    );
    pond[index] = depth;
    assigned += depth;
  }
  let difference = volume - assigned;
  for (const index of cells) {
    if (difference === 0) {
      break;
    }
    const current = readValue(pond, index);
    const capacity = readValue(poolDepth, index);
    const adjustment =
      difference > 0
        ? Math.min(difference, capacity - current)
        : -Math.min(-difference, current);
    pond[index] = current + adjustment;
    difference -= adjustment;
  }
}

function classifyWetland(
  seasonSaturation: readonly [Float32Array, Float32Array],
  seasonalC: SeasonPair<Float32Array>,
  slope: Float32Array,
  waterMask: Uint8Array,
  index: number,
): number {
  const first = readValue(seasonSaturation[0], index);
  const second = readValue(seasonSaturation[1], index);
  const persistent =
    first >= saturationThreshold && second >= saturationThreshold;
  const seasonal =
    first >= saturationThreshold || second >= saturationThreshold;
  if (
    waterMask[index] !== 0 ||
    readValue(slope, index) > wetlandSlopeLimit ||
    (!persistent && !seasonal)
  ) {
    return 0;
  }
  const meanTemperature =
    (readValue(seasonalC[0], index) + readValue(seasonalC[1], index)) / 2;
  if (persistent && meanTemperature <= coldClimateThreshold) {
    return 3;
  }
  if (persistent && meanTemperature >= woodyClimateThreshold) {
    return 2;
  }
  return 1;
}

function largestConnectedFootprint(
  cells: readonly number[],
  level: number,
  size: Size,
  elevation: Float32Array,
  poolDepth: Float32Array,
): number[] {
  const candidates = new Set<number>();
  for (const index of cells) {
    if (
      level - readValue(elevation, index) >= lakeDepthThreshold &&
      readValue(poolDepth, index) >= lakeDepthThreshold
    ) {
      candidates.add(index);
    }
  }
  const visited = new Set<number>();
  let largest: number[] = [];
  for (const start of candidates) {
    if (visited.has(start)) {
      continue;
    }
    const component: number[] = [];
    const queue = [start];
    visited.add(start);
    for (const index of queue) {
      component.push(index);
      const neighbors = [
        ...horizontalNeighbors(index, size.width),
        index - size.width,
        index + size.width,
      ];
      for (const neighbor of neighbors) {
        if (
          neighbor >= 0 &&
          neighbor < size.width * size.height &&
          candidates.has(neighbor) &&
          !visited.has(neighbor)
        ) {
          visited.add(neighbor);
          queue.push(neighbor);
        }
      }
    }
    if (component.length > largest.length) {
      largest = component;
    }
  }
  return largest;
}

export function computeWaterBalance(input: WaterBalanceInput): WaterBalance {
  const {
    size,
    elevation,
    seaLevel,
    seasonalC,
    seasonalRain,
    passes,
    drainage,
  } = input;
  const count = size.width * size.height;
  const soil = new Float64Array(count);
  const pond = new Float64Array(count);
  const incoming = new Float64Array(count);
  const seasonSaturation: [Float32Array, Float32Array] = [
    new Float32Array(count),
    new Float32Array(count),
  ];
  const basins = getBasins(size, drainage, elevation, seaLevel);
  const waterMask = new Uint8Array(count);

  for (let index = 0; index < count; index++) {
    if (readValue(elevation, index) <= seaLevel) {
      waterMask[index] = 1;
    }
  }

  for (const seasonIndex of [0, 1] as const) {
    for (const index of drainage.order) {
      if (index >= count || waterMask[index] === 1) {
        continue;
      }
      const temperature = readValue(seasonalC[seasonIndex], index);
      const demand = Math.max(
        minimumDemand,
        baseDemand + temperatureDemandFactor * Math.max(0, temperature),
      );
      const slope = clamp(readValue(drainage.slope, index) / slopeScale, 0, 1);
      const soilCapacity = Math.max(
        minimumSoilCapacity,
        baseSoilCapacity * (1 - slopeStorageFactor * slope),
      );
      const poolCapacity =
        readValue(drainage.basinId, index, -1) >= 0
          ? Math.max(0, readValue(drainage.poolDepth, index))
          : 0;
      const supply =
        readValue(seasonalRain[seasonIndex], index) / passes +
        readValue(incoming, index) +
        readValue(soil, index) +
        readValue(pond, index);
      const evaporation = Math.min(supply, demand);
      const remaining = Math.max(0, supply - evaporation);
      const nextSoil = Math.min(soilCapacity, remaining);
      const nextPond = Math.min(
        poolCapacity,
        Math.max(0, remaining - nextSoil),
      );
      const outflow = Math.max(0, remaining - nextSoil - nextPond);
      soil[index] = nextSoil;
      pond[index] = nextPond;
      incoming[index] = 0;
      const downstream = readValue(drainage.downstream, index, -1);
      if (downstream >= 0 && downstream < count) {
        incoming[downstream] = readValue(incoming, downstream) + outflow;
      }
      seasonSaturation[seasonIndex][index] = nextSoil / soilCapacity;
    }
    for (const basin of basins) {
      redistributeBasinPond(basin.cells, pond, elevation, drainage.poolDepth);
      basin.levels[seasonIndex] = basinLevel(
        basin.cells.reduce((total, index) => total + readValue(pond, index), 0),
        basin.cells,
        elevation,
        drainage.poolDepth,
      );
    }
  }

  for (const basin of basins) {
    const firstLevel = basin.levels[0];
    const secondLevel = basin.levels[1];
    const firstFootprint = new Set(
      largestConnectedFootprint(
        basin.cells,
        firstLevel,
        size,
        elevation,
        drainage.poolDepth,
      ),
    );
    const secondFootprint = largestConnectedFootprint(
      basin.cells,
      secondLevel,
      size,
      elevation,
      drainage.poolDepth,
    );
    for (const index of secondFootprint) {
      if (firstFootprint.has(index)) {
        waterMask[index] = 2;
      }
    }
  }

  const soilWetness = new Float32Array(count);
  const wetland = new Uint8Array(count);
  for (let index = 0; index < count; index++) {
    const first = readValue(seasonSaturation[0], index);
    const second = readValue(seasonSaturation[1], index);
    soilWetness[index] = clamp((first + second) / 2, 0, 1);
    wetland[index] = classifyWetland(
      seasonSaturation,
      seasonalC,
      drainage.slope,
      waterMask,
      index,
    );
  }
  return { soilWetness, wetland, waterMask };
}
