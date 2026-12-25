import { expect, test } from 'vitest';

import {
  landColor,
  paintDryBuffer,
  paintRevealedBuffer,
  waterRgb,
} from '../../src/core/colors';

test('the ramp endpoints are the pinned dry-red and wet-blue', () => {
  expect(landColor(0, 10)).toEqual([210, 59, 50]); // t = 0 → dry end
  expect(landColor(10, 10)).toEqual([36, 85, 214]); // t = 1 → wet end
});

test('the midpoint interpolates each channel linearly', () => {
  // c(t) = round(dry + t * (wet - dry)) at t = 0.5 gives exact halves here.
  expect(landColor(5, 10)).toEqual([123, 72, 132]);
});

test('zero maxLandRain falls back to dry red for every land cell', () => {
  expect(landColor(7, 0)).toEqual([210, 59, 50]); // rain value is irrelevant when scale is 0
});

test('water pixels are exactly pure white with full alpha', () => {
  const heights = new Uint8Array([0, 40, 0, 40]); // sea level 10: cells 0 and 2 are water
  const rain = new Int32Array(4);

  const pixels = paintRevealedBuffer(heights, rain, 10, 5);

  expect(pixels.length).toBe(16); // four bytes per cell
  for (const i of [0, 2]) {
    expect(Array.from(pixels.slice(i * 4, i * 4 + 4))).toEqual([
      255, 255, 255, 255,
    ]);
  }
});

test('dry buffer paints every land cell dry red regardless of future rain', () => {
  const heights = new Uint8Array([0, 60, 30]); // sea level 10: only cell 0 is water
  const pixels = paintDryBuffer(heights, 10);

  expect(Array.from(pixels.slice(4, 8))).toEqual([210, 59, 50, 255]);
  expect(Array.from(pixels.slice(8, 12))).toEqual([210, 59, 50, 255]);
  expect(Array.from(pixels.slice(0, 4))).toEqual(
    Array.from(waterRgb)
      .map((c) => c)
      .concat(255),
  );
});

test('revealed buffer ramps land by rain over the run scale', () => {
  const heights = new Uint8Array([0, 12, 24]); // sea level 10: cells 1 and 2 are land
  const rain = new Int32Array([0, 0, 5]);

  const pixels = paintRevealedBuffer(heights, rain, 10, 10);

  expect(Array.from(pixels.slice(4, 8))).toEqual([210, 59, 50, 255]); // t = 0
  expect(Array.from(pixels.slice(8, 12))).toEqual([123, 72, 132, 255]); // t = 0.5
});

test('an all-land world with no rain renders every pixel dry red', () => {
  const heights = new Uint8Array([60, 90, 45]);
  const rain = new Int32Array(3); // nothing delivered anywhere

  const pixels = paintRevealedBuffer(heights, rain, 10, 0); // zero-rain fallback scale

  for (let i = 0; i < 3; i++) {
    expect(Array.from(pixels.slice(i * 4, i * 4 + 4))).toEqual([
      210, 59, 50, 255,
    ]);
  }
});

test('a rain array shorter than the map paints its missing cells dry red', () => {
  const heights = new Uint8Array([12, 24]); // sea level 10: both cells are land
  const rain = new Int32Array([5]); // only cell 0 has a recorded delivery

  const pixels = paintRevealedBuffer(heights, rain, 10, 5);

  expect(Array.from(pixels.slice(0, 4))).toEqual([36, 85, 214, 255]); // t = 1 → wet end (rain[0] = 5 over scale 5)
  expect(Array.from(pixels.slice(4, 8))).toEqual([210, 59, 50, 255]); // missing rain reads as zero
});
