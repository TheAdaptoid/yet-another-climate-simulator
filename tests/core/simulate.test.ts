import { expect, test } from 'vitest';

import { simulateSweep } from '../../src/core/simulate';

function flatRow(width: number, fill: number): Uint8Array {
  const heights = new Uint8Array(width);
  heights.fill(fill);
  return heights;
}

/** Water columns first, then one land column of the given height. */
function waterThenLand(
  width: number,
  waterColumns: number,
  landHeight: number,
): Uint8Array {
  const heights = flatRow(width, 0);
  if (waterColumns < width) {
    heights[waterColumns] = landHeight;
  }
  return heights;
}

test('a storm over pure water delivers no rain', () => {
  const result = simulateSweep(flatRow(8, 0), 8, 5, 1);

  expect(result.maxLandRain).toBe(0);
  for (const cell of result.rain) {
    expect(cell).toBe(0);
  }
});

test('land dry-out charges one base moisture plus the climb', () => {
  // Sea level 10, ten water columns charge 10 moisture; a 12-high column then
  // costs climb 2 + dry-out 1 = 3 at dump rate 1.
  const result = simulateSweep(waterThenLand(16, 10, 12), 16, 10, 1);

  expect(result.rain[10]).toBe(3);
});

test('climb cost is one moisture per meter gained', () => {
  const gentle = simulateSweep(waterThenLand(16, 10, 12), 16, 10, 1);
  const steep = simulateSweep(waterThenLand(16, 10, 15), 16, 10, 1);

  expect(gentle.rain[10]).toBe(3);
  expect(steep.rain[10]).toBe(6);
});

test('descents cost nothing extra', () => {
  const heights = waterThenLand(32, 10, 13);
  heights[11] = 11; // surface drops from 13 to 11 — a free descent
  const result = simulateSweep(heights, 32, 10, 1);

  expect(result.rain[10]).toBe(4);
  expect(result.rain[11]).toBe(1);
});

test('the quarter-of-width threshold is strict', () => {
  // W = 32 makes the threshold exactly 8. Eight water columns leave moisture 8,
  // which is NOT above the line, so a rate of 5 must amplify nothing.
  const atLine = simulateSweep(waterThenLand(32, 8, 11), 32, 10, 5);
  expect(atLine.rain[8]).toBe(2);

  // One more water column puts moisture at 9 — above the line — so the loss is
  // multiplied and delivery is limited by the moisture actually available.
  const above = simulateSweep(waterThenLand(32, 9, 11), 32, 10, 5);
  expect(above.rain[9]).toBe(9);
});

test('the dump multiplier applies to the whole loss', () => {
  const normal = simulateSweep(waterThenLand(64, 21, 11), 64, 10, 1);
  const dumped = simulateSweep(waterThenLand(64, 21, 11), 64, 10, 5);

  expect(normal.rain[21]).toBe(2);
  expect(dumped.rain[21]).toBe(10);
});

test('delivery is clamped to the moisture the cloud has', () => {
  // One water column charges 1; a 20-high column wants climb 10 + dry-out 1.
  const result = simulateSweep(waterThenLand(8, 1, 20), 8, 10, 5);

  expect(result.rain[1]).toBe(1);
});

test('rain totals never exceed moisture gathered and water stays dry', () => {
  const width = 32;
  const seaLevel = 10;
  const heights = new Uint8Array(width * width);
  let waterCells = 0;

  for (let r = 0; r < width; r++) {
    for (let c = 0; c < width; c++) {
      const h = (r * 7 + c * 3) % 40; // mixed terrain, deterministic
      heights[r * width + c] = h;
      if (h <= seaLevel) {
        waterCells++;
      }
    }
  }

  const result = simulateSweep(heights, width, seaLevel, 2);

  let delivered = 0;
  for (const cell of result.rain) {
    delivered += cell;
  }
  expect(delivered).toBeLessThanOrEqual(waterCells * width);

  // Collect water indices first so every assertion stays unconditional.
  const waterIndices: number[] = [];
  for (let i = 0; i < heights.length; i++) {
    if ((heights[i] ?? 0) <= seaLevel) {
      waterIndices.push(i);
    }
  }
  expect(waterIndices.length).toBeGreaterThan(0); // terrain must contain water
  for (const i of waterIndices) {
    expect(result.rain[i]).toBe(0);
  }
});
