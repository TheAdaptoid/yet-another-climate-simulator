import type { DumpRate } from './types';

export type SweepResult = {
  rain: Int32Array; // rainfall received by each cell, row-major, length W*W
  maxLandRain: number; // maximum rainfall over any land cell (0 if no land got rain)
};

export function simulateSweep(
  heights: Uint8Array,
  width: number,
  seaLevel: number,
  dumpRate: DumpRate,
): SweepResult {
  const rain = new Int32Array(width * width);
  let maxLandRain = 0;
  const threshold = width / 4;

  for (let r = 0; r < width; r++) {
    let moisture = 0; // storms enter empty
    let prevSurface = seaLevel; // altitude reference: approached from the ocean side
    const rowBase = r * width;

    for (let c = 0; c < width; c++) {
      const h = heights[rowBase + c];
      const surface = Math.max(h ?? 0, seaLevel);

      if ((h ?? 0) <= seaLevel) {
        moisture += 1; // rule 1: evaporation over water — never amplified by rule 4
      } else {
        const climb = Math.max(0, surface - prevSurface); // rule 2: meters the cloud must rise
        let loss = 1 + climb; // rules 1+2: land dry-out plus ascent cost (one per meter)
        if (moisture > threshold) {
          loss *= dumpRate; // rule 4: downpour multiplier, both loss kinds at once
        }
        const delivered = Math.min(moisture, loss); // zero floor: the cloud cannot give what it lacks
        moisture -= delivered;
        const cell = rowBase + c;
        rain[cell] = delivered; // rule 3: each cell is visited once per sweep, so delivery replaces its zeroed start
        if (delivered > maxLandRain) {
          maxLandRain = delivered;
        }
      }
      prevSurface = surface; // altitude always tracks the surface; descents are free
    }
  }
  return { rain, maxLandRain };
}
