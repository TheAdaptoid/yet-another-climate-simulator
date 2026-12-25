import { expect, test } from 'vitest';

import { generateHeights } from '../../src/core/terrain';

test('the same seed reproduces byte-identical heights', () => {
  const first = generateHeights(42, 64);
  const second = generateHeights(42, 64);

  expect(Array.from(second)).toEqual(Array.from(first));
});

test('different seeds produce different terrain', () => {
  const a = generateHeights(42, 32);
  const b = generateHeights(43, 32);

  expect(Array.from(b)).not.toEqual(Array.from(a));
});

test('every height stays within the integer range 0-100', () => {
  const heights = generateHeights(7, 64);

  for (const h of heights) {
    expect(h).toBeGreaterThanOrEqual(0);
    expect(h).toBeLessThanOrEqual(100);
  }
});

test('overlapping regions are identical across map sizes', () => {
  const small = generateHeights(42, 64);
  const large = generateHeights(42, 128);

  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      expect(large[y * 128 + x]).toBe(small[y * 64 + x]);
    }
  }
});
