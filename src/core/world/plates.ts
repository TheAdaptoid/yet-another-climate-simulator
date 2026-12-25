import seedrandom from 'seedrandom';

export type SubductionSite = {
  readonly x: number;
  readonly y: number;
  readonly oceanwardDx: number;
  readonly oceanwardDy: number;
};

export type PlateTerrain = {
  readonly elevation: Float32Array;
  readonly plateId: Uint16Array;
  readonly subductionSites: readonly SubductionSite[];
};

export type WrappedDelta = (fromX: number, toX: number) => number;

type Plate = {
  readonly x: number;
  readonly y: number;
  readonly continental: boolean;
  readonly velocityX: number;
  readonly velocityY: number;
};

type TerrainInput = {
  readonly size: { readonly width: number; readonly height: number };
  readonly seed: number;
  readonly wrappedDelta: WrappedDelta;
};

export type BoundaryEffectInput = {
  readonly crustA: 'continental' | 'oceanic';
  readonly crustB: 'continental' | 'oceanic';
  readonly velocityA: { readonly x: number; readonly y: number };
  readonly velocityB: { readonly x: number; readonly y: number };
  readonly normal: { readonly x: number; readonly y: number };
  readonly distance: number;
  readonly radius: number;
};

export type BoundaryEffect = {
  readonly elevationDelta: number;
  readonly subduction: boolean;
  readonly oceanwardDx: number;
  readonly oceanwardDy: number;
};

const plateCountMin = 12;
const plateCountRange = 13;
const siteSpacing = 8;
const siteCap = 64;
const boundaryRadiusRatio = 0.025;
const continentalBase = 46;
const oceanicBase = 18;
const collisionUplift = 32;
const divergenceLowering = 18;
const boundarySharpness = 0.035;
// Candidate sites are sampled every ~8 cells along the overriding-margin scan,
// then evenly thinned to at most 64. Array order is not a spatial contract.

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function smoothWindow(distance: number, radius: number): number {
  const t = clamp(1 - Math.abs(distance) / radius, 0, 1);
  return t * t * (3 - 2 * t);
}

export function evaluateBoundaryEffect(
  input: BoundaryEffectInput,
): BoundaryEffect {
  const closure =
    (input.velocityA.x - input.velocityB.x) * input.normal.x +
    (input.velocityA.y - input.velocityB.y) * input.normal.y;
  const influence = smoothWindow(input.distance, input.radius);
  const convergent = closure > boundarySharpness;
  const divergent = closure < -boundarySharpness;
  const aContinental = input.crustA === 'continental';
  const bContinental = input.crustB === 'continental';
  let elevationDelta = 0;
  let subduction = false;

  if (convergent && aContinental && bContinental) {
    elevationDelta = collisionUplift * influence;
  } else if (convergent && aContinental !== bContinental) {
    elevationDelta = aContinental
      ? collisionUplift * 0.55 * influence
      : -9 * influence;
    subduction = aContinental && !bContinental && input.distance < input.radius;
  } else if (divergent) {
    const oceanicPair = !aContinental && !bContinental;
    elevationDelta = (oceanicPair ? 7 : -divergenceLowering) * influence;
  }

  return {
    elevationDelta,
    subduction,
    oceanwardDx: input.normal.x,
    oceanwardDy: input.normal.y,
  };
}

function distanceSquared(
  x: number,
  y: number,
  plate: Plate,
  height: number,
  wrappedDelta: WrappedDelta,
): number {
  const dx = wrappedDelta(plate.x, x);
  const dy = y - plate.y;
  const polarScale = Math.max(
    0.25,
    Math.sin(((y + 0.5) / Math.max(1, height)) * Math.PI),
  );
  return dx * dx * polarScale * polarScale + dy * dy;
}

export function generatePlateTerrain(input: TerrainInput): PlateTerrain {
  const { width, height } = input.size;
  const area = width * height;
  const coarseRandom = seedrandom(`${String(input.seed)}:plates`);
  const detailRandom = seedrandom(`${String(input.seed)}:detail`);
  const plateCount =
    plateCountMin + Math.floor(coarseRandom() * plateCountRange);
  const plates: Plate[] = [];

  for (let id = 0; id < plateCount; id++) {
    const angle = coarseRandom() * Math.PI * 2;
    const speed = 0.35 + coarseRandom() * 0.65;
    plates.push({
      x: coarseRandom() * width,
      y: coarseRandom() * height,
      continental: coarseRandom() < 0.38,
      velocityX: Math.cos(angle) * speed,
      velocityY: Math.sin(angle) * speed,
    });
  }

  const elevation = new Float32Array(area);
  const plateId = new Uint16Array(area);
  const nearestVelocityX = new Float32Array(area);
  const nearestVelocityY = new Float32Array(area);
  const secondVelocityX = new Float32Array(area);
  const secondVelocityY = new Float32Array(area);
  const nearestContinental = new Uint8Array(area);
  const secondContinental = new Uint8Array(area);
  const boundaryDistance = new Float32Array(area);
  const boundaryNormalX = new Float32Array(area);
  const boundaryNormalY = new Float32Array(area);
  const radius = Math.max(2, Math.round(width * boundaryRadiusRatio));
  const siteCandidates: SubductionSite[] = [];
  const emptyPlate: Plate = {
    x: 0,
    y: 0,
    continental: false,
    velocityX: 0,
    velocityY: 0,
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      let nearest = Infinity;
      let second = Infinity;
      let nearestId = 0;
      let nearestPlate = emptyPlate;
      let secondPlate = emptyPlate;

      let id = 0;
      for (const plate of plates) {
        const distance = distanceSquared(
          x,
          y,
          plate,
          height,
          input.wrappedDelta,
        );
        if (distance < nearest) {
          second = nearest;
          secondPlate = nearestPlate;
          nearest = distance;
          nearestId = id;
          nearestPlate = plate;
        } else if (distance < second) {
          second = distance;
          secondPlate = plate;
        }
        id++;
      }

      plateId[index] = nearestId;
      const a = nearestPlate;
      const b = secondPlate;
      nearestVelocityX[index] = a.velocityX;
      nearestVelocityY[index] = a.velocityY;
      secondVelocityX[index] = b.velocityX;
      secondVelocityY[index] = b.velocityY;
      nearestContinental[index] = a.continental ? 1 : 0;
      secondContinental[index] = b.continental ? 1 : 0;
      const centerDx = input.wrappedDelta(a.x, b.x);
      const centerDy = b.y - a.y;
      const length = Math.max(Number.EPSILON, Math.hypot(centerDx, centerDy));
      boundaryNormalX[index] = centerDx / length;
      boundaryNormalY[index] = centerDy / length;
      const nearDifference = Math.sqrt(second) - Math.sqrt(nearest);
      boundaryDistance[index] = nearDifference / 2;

      const detail = (detailRandom() - 0.5) * 5;
      elevation[index] =
        (a.continental ? continentalBase : oceanicBase) + detail;
    }
  }

  const subductionStride = siteSpacing;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      const nx = Number(boundaryNormalX[index]);
      const ny = Number(boundaryNormalY[index]);
      const aContinental = nearestContinental[index] === 1;
      const bContinental = secondContinental[index] === 1;
      const effect = evaluateBoundaryEffect({
        crustA: aContinental ? 'continental' : 'oceanic',
        crustB: bContinental ? 'continental' : 'oceanic',
        velocityA: {
          x: Number(nearestVelocityX[index]),
          y: Number(nearestVelocityY[index]),
        },
        velocityB: {
          x: Number(secondVelocityX[index]),
          y: Number(secondVelocityY[index]),
        },
        normal: { x: nx, y: ny },
        distance: Number(boundaryDistance[index]),
        radius,
      });
      let cellElevation = Number(elevation[index]);

      cellElevation += effect.elevationDelta;
      if (
        effect.subduction &&
        x % subductionStride === 0 &&
        y % subductionStride === 0
      ) {
        siteCandidates.push({
          x,
          y,
          oceanwardDx: effect.oceanwardDx,
          oceanwardDy: effect.oceanwardDy,
        });
      }
      elevation[index] = cellElevation;
    }
  }

  for (let index = 0; index < area; index++) {
    elevation[index] = clamp(Number(elevation[index]), 0, 100);
  }

  const subductionSites = siteCandidates.filter(
    (_, index) =>
      index % Math.max(1, Math.ceil(siteCandidates.length / siteCap)) === 0,
  );
  return { elevation, plateId, subductionSites };
}
