import seedrandom from 'seedrandom';

import type {
  PlateDefinition,
  PlateTerrain,
  WrappedDelta,
} from './plateTerrainInternals';
import { generatePlateTerrainFromLayout } from './plateTerrainInternals';

export type {
  PlateTerrain,
  SubductionSite,
  WrappedDelta,
} from './plateTerrainInternals';

type TerrainInput = {
  readonly size: { readonly width: number; readonly height: number };
  readonly seed: number;
  readonly wrappedDelta: WrappedDelta;
};

const plateCountMin = 12;
const plateCountRange = 13;

function drawPlate(
  random: () => number,
  width: number,
  height: number,
): PlateDefinition {
  const angle = random() * Math.PI * 2;
  const speed = 0.35 + random() * 0.65;
  return {
    x: random() * width,
    y: random() * height,
    crust: random() < 0.38 ? 'continental' : 'oceanic',
    velocity: { x: Math.cos(angle) * speed, y: Math.sin(angle) * speed },
  };
}

export function generatePlateTerrain(input: TerrainInput): PlateTerrain {
  const { width, height } = input.size;
  const coarseRandom = seedrandom(`${String(input.seed)}:plates`);
  const detailRandom = seedrandom(`${String(input.seed)}:detail`);
  const plateCount =
    plateCountMin + Math.floor(coarseRandom() * plateCountRange);
  const plates: [PlateDefinition, PlateDefinition, ...PlateDefinition[]] = [
    drawPlate(coarseRandom, width, height),
    drawPlate(coarseRandom, width, height),
  ];

  for (let id = plates.length; id < plateCount; id++) {
    plates.push(drawPlate(coarseRandom, width, height));
  }

  return generatePlateTerrainFromLayout({
    size: input.size,
    plates,
    wrappedDelta: input.wrappedDelta,
    detailForCell: () => (detailRandom() - 0.5) * 5,
  });
}
