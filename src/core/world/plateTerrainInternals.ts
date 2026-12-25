export type SubductionSite = {
  readonly x: number;
  readonly y: number;
  /** Unit direction in raster-cell coordinates, suitable for neighbor offsets. */
  readonly oceanwardDx: number;
  readonly oceanwardDy: number;
};

export type PlateTerrain = {
  readonly elevation: Float32Array;
  readonly plateId: Uint16Array;
  readonly subductionSites: readonly SubductionSite[];
};

export type WrappedDelta = (fromX: number, toX: number) => number;

export type PlateDefinition = {
  readonly x: number;
  readonly y: number;
  readonly crust: 'continental' | 'oceanic';
  readonly velocity: { readonly x: number; readonly y: number };
};

export type PlateTerrainLayoutInput = {
  readonly size: { readonly width: number; readonly height: number };
  readonly plates: readonly [
    PlateDefinition,
    PlateDefinition,
    ...PlateDefinition[],
  ];
  readonly wrappedDelta: WrappedDelta;
  readonly detailForCell: (index: number) => number;
};

const siteSpacing = 8;
const siteCap = 64;
const boundaryRadiusRatio = 0.025;
const continentalBase = 46;
const oceanicBase = 18;
const collisionUplift = 32;
const divergenceLowering = 18;
const boundarySharpness = 0.035;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function smoothWindow(distance: number, radius: number): number {
  const t = clamp(1 - Math.abs(distance) / radius, 0, 1);
  return t * t * (3 - 2 * t);
}

function rowScaleAt(y: number, height: number): number {
  return Math.max(0.25, Math.sin(((y + 0.5) / Math.max(1, height)) * Math.PI));
}

export function generatePlateTerrainFromLayout(
  input: PlateTerrainLayoutInput,
): PlateTerrain {
  const { width, height } = input.size;
  const area = width * height;
  const elevation = new Float32Array(area);
  const plateId = new Uint16Array(area);
  const siteCandidates: SubductionSite[] = [];
  const radius = Math.max(2, Math.round(width * boundaryRadiusRatio));

  for (let y = 0; y < height; y++) {
    const rowScale = rowScaleAt(y, height);
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      let nearestDistance = Infinity;
      let secondDistance = Infinity;
      let nearestId = 0;
      let nearestPlate = input.plates[0];
      let secondPlate = input.plates[1];
      let id = 0;

      for (const plate of input.plates) {
        const dx = input.wrappedDelta(plate.x, x) * rowScale;
        const dy = y - plate.y;
        const distance = dx * dx + dy * dy;
        if (distance < nearestDistance) {
          secondDistance = nearestDistance;
          secondPlate = nearestPlate;
          nearestDistance = distance;
          nearestId = id;
          nearestPlate = plate;
        } else if (distance < secondDistance) {
          secondDistance = distance;
          secondPlate = plate;
        }
        id++;
      }

      // Plate distance and velocity closure share this row-scaled local metric:
      // a horizontal cell has length rowScale; a vertical cell has length 1.
      const centerDx = input.wrappedDelta(nearestPlate.x, secondPlate.x);
      const centerDy = secondPlate.y - nearestPlate.y;
      const metricNormalX = centerDx * rowScale;
      const metricNormalY = centerDy;
      const metricLength = Math.max(
        Number.EPSILON,
        Math.hypot(metricNormalX, metricNormalY),
      );
      const normalX = metricNormalX / metricLength;
      const normalY = metricNormalY / metricLength;
      const closure =
        (nearestPlate.velocity.x - secondPlate.velocity.x) *
          rowScale *
          normalX +
        (nearestPlate.velocity.y - secondPlate.velocity.y) * normalY;
      const boundaryDistance =
        (Math.sqrt(secondDistance) - Math.sqrt(nearestDistance)) / 2;
      const influence = smoothWindow(boundaryDistance, radius);
      const convergent = closure > boundarySharpness;
      const divergent = closure < -boundarySharpness;
      let elevationDelta = 0;
      let subduction = false;
      if (
        convergent &&
        nearestPlate.crust === 'continental' &&
        secondPlate.crust === 'continental'
      ) {
        elevationDelta = collisionUplift * influence;
      } else if (convergent && nearestPlate.crust !== secondPlate.crust) {
        elevationDelta =
          nearestPlate.crust === 'continental'
            ? collisionUplift * 0.55 * influence
            : -9 * influence;
        subduction =
          nearestPlate.crust === 'continental' &&
          secondPlate.crust === 'oceanic' &&
          boundaryDistance < radius;
      } else if (divergent) {
        const oceanicPair =
          nearestPlate.crust === 'oceanic' && secondPlate.crust === 'oceanic';
        elevationDelta = (oceanicPair ? 7 : -divergenceLowering) * influence;
      }
      const base =
        (nearestPlate.crust === 'continental' ? continentalBase : oceanicBase) +
        input.detailForCell(index);

      plateId[index] = nearestId;
      elevation[index] = clamp(base + elevationDelta, 0, 100);

      if (subduction && x % siteSpacing === 0 && y % siteSpacing === 0) {
        // Convert the metric normal to a unit raster offset for consumers.
        const rasterLength = Math.max(
          Number.EPSILON,
          Math.hypot(centerDx, centerDy),
        );
        siteCandidates.push({
          x,
          y,
          oceanwardDx: centerDx / rasterLength,
          oceanwardDy: centerDy / rasterLength,
        });
      }
    }
  }

  // Keep a bounded, deterministic spatial sample; consumers must not infer
  // adjacency from array order.
  const subductionSites = siteCandidates.filter(
    (_, index) =>
      index % Math.max(1, Math.ceil(siteCandidates.length / siteCap)) === 0,
  );
  return { elevation, plateId, subductionSites };
}
