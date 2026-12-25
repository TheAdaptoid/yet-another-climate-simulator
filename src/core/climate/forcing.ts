export type Size = { readonly width: number; readonly height: number };

export type RowForcing = {
  readonly eastboundWeight: Float32Array;
  readonly evaporationFactor: Float32Array;
  readonly rainoutFactor: Float32Array;
};

export type SeasonPair<T> = readonly [T, T];

type ForcingInput = {
  readonly size: Size;
  readonly latitudeAtRow: (row: number) => number;
};

const windSegments = [
  [
    [0, 0.35],
    [20, 0.25],
  ],
  [
    [20, 0.25],
    [32, 0.5],
  ],
  [
    [32, 0.5],
    [48, 0.75],
  ],
  [
    [48, 0.75],
    [60, 0.6],
  ],
  [
    [60, 0.6],
    [75, 0.3],
  ],
  [
    [75, 0.3],
    [90, 0.3],
  ],
] as const;

const windWeightMin = 0.15;
const windWeightMax = 0.85;
const multiplierMin = 0.25;
const multiplierMax = 2;
const rainBeltCenters = [8, -8] as const;

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function interpolateWindWeight(latitude: number): number {
  const absoluteLatitude = Math.abs(latitude);
  let eastboundWeight = windSegments[0][0][1];

  for (const [lowerKnot, upperKnot] of windSegments) {
    const progress = clamp(
      (absoluteLatitude - lowerKnot[0]) / (upperKnot[0] - lowerKnot[0]),
      0,
      1,
    );
    const smoothProgress = progress * progress * (3 - 2 * progress);
    eastboundWeight += (upperKnot[1] - lowerKnot[1]) * smoothProgress;
  }

  return clamp(eastboundWeight, windWeightMin, windWeightMax);
}

function rainoutAt(latitude: number, center: number): number {
  const convergenceDistance = (latitude - center) / 13;
  const subtropicalDistance = (Math.abs(latitude) - 28) / 9;
  const tropicalConvergence =
    0.65 * Math.exp(-(convergenceDistance * convergenceDistance));
  const subtropicalDrying =
    0.5 * Math.exp(-(subtropicalDistance * subtropicalDistance));

  return clamp(
    1 + tropicalConvergence - subtropicalDrying,
    multiplierMin,
    multiplierMax,
  );
}

function makeSeasonForcing(
  latitudes: Float64Array,
  center: number,
): RowForcing {
  const height = latitudes.length;
  const eastboundWeight = new Float32Array(height);
  const evaporationFactor = new Float32Array(height);
  const rainoutFactor = new Float32Array(height);

  for (const [row, latitude] of latitudes.entries()) {
    eastboundWeight[row] = interpolateWindWeight(latitude);
    evaporationFactor[row] = clamp(
      0.5 + 0.5 * Math.cos((latitude * Math.PI) / 180),
      multiplierMin,
      multiplierMax,
    );
    rainoutFactor[row] = rainoutAt(latitude, center);
  }

  return { eastboundWeight, evaporationFactor, rainoutFactor };
}

/**
 * Builds row-level horizontal wind and seasonal rain-belt multipliers.
 * These are horizontal wind proxies; they do not model meridional advection
 * or a Coriolis solver.
 */
export function computeForcing(input: ForcingInput): SeasonPair<RowForcing> {
  const [warmCenter, coolCenter] = rainBeltCenters;
  const latitudes = new Float64Array(input.size.height);

  for (let row = 0; row < input.size.height; row += 1) {
    latitudes[row] = input.latitudeAtRow(row);
  }

  return [
    makeSeasonForcing(latitudes, warmCenter),
    makeSeasonForcing(latitudes, coolCenter),
  ];
}
