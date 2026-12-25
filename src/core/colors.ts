type Rgb = readonly [number, number, number];

export const waterRgb: Rgb = [255, 255, 255]; // water: pure white
export const dryRgb: Rgb = [210, 59, 50]; // red — dry end of ramp
export const wetRgb: Rgb = [36, 85, 214]; // blue — wet end of ramp

export function landColor(
  rain: number,
  maxLandRain: number,
): [number, number, number] {
  const t = maxLandRain === 0 ? 0 : rain / maxLandRain; // zero-rain fallback: dry red
  const [dryR, dryG, dryB] = dryRgb;
  const [wetR, wetG, wetB] = wetRgb;
  return [
    Math.round(dryR + t * (wetR - dryR)),
    Math.round(dryG + t * (wetG - dryG)),
    Math.round(dryB + t * (wetB - dryB)),
  ];
}

/** Dry frame: water pure white, every land cell at the ramp's dry end. */
export function paintDryBuffer(
  heights: Uint8Array,
  seaLevel: number,
): Uint8ClampedArray<ArrayBuffer> {
  const pixels = new Uint8ClampedArray(heights.length * 4); // RGBA, row-major
  for (const [i, h] of heights.entries()) {
    if (h <= seaLevel) {
      pixels.set(waterPixels(), i * 4);
    } else {
      pixels.set([...dryRgb, 255], i * 4);
    }
  }
  return pixels;
}

/** Revealed frame: water pure white, land ramped by rain over the run's scale. */
export function paintRevealedBuffer(
  heights: Uint8Array,
  rain: Int32Array,
  seaLevel: number,
  maxLandRain: number,
): Uint8ClampedArray<ArrayBuffer> {
  const pixels = new Uint8ClampedArray(heights.length * 4); // RGBA, row-major
  for (const [i, h] of heights.entries()) {
    if (h <= seaLevel) {
      pixels.set(waterPixels(), i * 4);
    } else {
      // A rain array shorter than the map paints its missing cells as zero delivery.
      pixels.set([...landColor(rain[i] ?? 0, maxLandRain), 255], i * 4);
    }
  }
  return pixels;
}

function waterPixels(): [number, number, number, number] {
  const [wR, wG, wB] = waterRgb;
  return [wR, wG, wB, 255];
}
