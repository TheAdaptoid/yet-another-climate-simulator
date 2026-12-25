type Size = { readonly width: number; readonly height: number };

type SeasonPair<T> = readonly [T, T];
type Neighbor = (index: number, dx: number, dy: number) => number;

type TemperatureInput = {
  readonly size: Size;
  readonly elevation: Float32Array;
  readonly seaLevel: number;
  readonly latitudeAtRow: (row: number) => number;
  readonly neighbor: Neighbor;
};

type TemperatureResult = { readonly seasonalC: SeasonPair<Float32Array> };

const calibration = {
  // Simulator calibration values, not measured global climate coefficients.
  referenceMeanC: 30,
  polarDropC: 60,
  latitudeExponent: 1.5,
  effectiveKmPerElevationUnit: 0.06,
  lapseRateCPerKm: 6.5,
  seasonalCoefficientC: 24,
  minimumSeasonalFraction: 0.35,
  coastalSeasonalFraction: 0.65,
  negligibleExponential: 0.001,
} as const;

function readCell(
  field: Float32Array | Int32Array,
  index: number,
  fallback: number,
): number {
  const value = field[index];
  return value ?? fallback;
}

function distanceLimit(width: number): number {
  const scale = Math.max(1, 0.04 * width);
  return Math.ceil(-scale * Math.log(calibration.negligibleExponential));
}

function waterDistances(input: TemperatureInput, limit: number): Int32Array {
  const { width, height } = input.size;
  const length = width * height;
  const distances = new Int32Array(length);
  distances.fill(limit);
  const queue: number[] = [];
  // Missing fixture samples default to land; production boundaries validate lengths.
  const missingElevation = input.seaLevel + 1;

  for (let index = 0; index < length; index++) {
    if (readCell(input.elevation, index, missingElevation) <= input.seaLevel) {
      distances[index] = 0;
      const neighbors = [
        input.neighbor(index, -1, 0),
        input.neighbor(index, 1, 0),
        input.neighbor(index, 0, -1),
        input.neighbor(index, 0, 1),
      ];
      for (const next of neighbors) {
        if (
          next >= 0 &&
          next < length &&
          readCell(input.elevation, next, missingElevation) > input.seaLevel
        ) {
          queue.push(index);
          break;
        }
      }
    }
  }

  for (const index of queue) {
    const nextDistance = readCell(distances, index, limit) + 1;
    if (nextDistance >= limit) {
      continue;
    }

    const neighbors = [
      input.neighbor(index, -1, 0),
      input.neighbor(index, 1, 0),
      input.neighbor(index, 0, -1),
      input.neighbor(index, 0, 1),
    ];
    for (const next of neighbors) {
      if (
        next >= 0 &&
        next < width * height &&
        nextDistance < readCell(distances, next, limit)
      ) {
        distances[next] = nextDistance;
        queue.push(next);
      }
    }
  }
  return distances;
}

export function computeTemperature(input: TemperatureInput): TemperatureResult {
  const { width, height } = input.size;
  const length = width * height;
  const firstSeason = new Float32Array(width * height);
  const secondSeason = new Float32Array(width * height);
  const scale = Math.max(1, 0.04 * width);
  const limit = distanceLimit(width);
  let hasWater = false;
  let hasLand = false;
  for (let index = 0; index < length; index++) {
    const value = readCell(input.elevation, index, input.seaLevel + 1);
    if (value <= input.seaLevel) {
      hasWater = true;
    } else {
      hasLand = true;
    }
  }

  const distances =
    hasWater && hasLand ? waterDistances(input, limit) : undefined;
  for (let y = 0; y < height; y++) {
    const latitudeRadians = (input.latitudeAtRow(y) * Math.PI) / 180;
    const absoluteLatitude = Math.abs(Math.sin(latitudeRadians));
    const latitudeMean =
      calibration.referenceMeanC -
      calibration.polarDropC * absoluteLatitude ** calibration.latitudeExponent;
    const seasonalLatitude =
      calibration.seasonalCoefficientC * Math.sin(latitudeRadians);

    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      const effectiveKm =
        Math.max(
          0,
          readCell(input.elevation, index, input.seaLevel + 1) - input.seaLevel,
        ) * calibration.effectiveKmPerElevationUnit;
      const meanC = latitudeMean - calibration.lapseRateCPerKm * effectiveKm;
      const distance = distances ? readCell(distances, index, limit) : 0;
      let inlandFraction: number;
      if (!hasWater) {
        inlandFraction = 1;
      } else if (!hasLand) {
        inlandFraction = calibration.minimumSeasonalFraction;
      } else {
        inlandFraction =
          calibration.minimumSeasonalFraction +
          calibration.coastalSeasonalFraction *
            (1 - Math.exp(-distance / scale));
      }
      const seasonalTerm = seasonalLatitude * inlandFraction;

      firstSeason[index] = meanC + seasonalTerm;
      secondSeason[index] = meanC - seasonalTerm;
    }
  }

  return { seasonalC: [firstSeason, secondSeason] };
}
