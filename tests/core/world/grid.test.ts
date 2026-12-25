import { writeFileSync } from 'node:fs';

import { expect, test } from 'vitest';

import type { Size } from '../../../src/core/world/grid';
import {
  latitudeAtRow,
  neighborIndex,
  periodicCoordinates,
  wrapColumn,
  wrappedDeltaX,
} from '../../../src/core/world/grid';

const size: Size = { width: 4, height: 3 };

test('latitudeAtRow samples the centers of north, middle, and south rows', () => {
  expect(latitudeAtRow(0, 3)).toBe(60);
  expect(latitudeAtRow(1, 3)).toBe(0);
  expect(latitudeAtRow(2, 3)).toBe(-60);
});

test('wrapColumn handles negative multi-wrap moves and a single-column grid', () => {
  expect(wrapColumn(-9, 4)).toBe(3);
  expect(wrapColumn(13, 4)).toBe(1);
  expect(wrapColumn(-101, 1)).toBe(0);
});

test('neighborIndex connects both sides of the seam without duplicating columns', () => {
  expect(neighborIndex(size, 0, -1, 0)).toBe(3);
  expect(neighborIndex(size, 3, 1, 0)).toBe(0);
  expect(neighborIndex(size, 0, -9, 0)).toBe(3);
  expect(neighborIndex({ width: 1, height: 2 }, 0, -1, 0)).toBe(0);
  expect(neighborIndex({ width: 1, height: 2 }, 1, 1, 0)).toBe(1);
});

test('neighborIndex rejects poleward moves instead of wrapping latitude', () => {
  expect(neighborIndex(size, 0, 0, -1)).toBe(-1);
  expect(neighborIndex(size, 8, 0, 1)).toBe(-1);
});

test('wrappedDeltaX chooses the negative signed displacement at a half-turn', () => {
  expect(wrappedDeltaX(7, 0, 8)).toBe(1);
  expect(wrappedDeltaX(0, 7, 8)).toBe(-1);
  expect(wrappedDeltaX(0, 4, 8)).toBe(-4);
});

test('periodicCoordinates embeds a cell center with latitude in radians', () => {
  const [cosLongitude, sinLongitude, latitude] = periodicCoordinates(
    0,
    0,
    size,
  );

  expect(cosLongitude).toBeCloseTo(-Math.SQRT1_2);
  expect(sinLongitude).toBeCloseTo(-Math.SQRT1_2);
  expect(latitude).toBeCloseTo(Math.PI / 3);
});

test('periodicCoordinates repeats all coordinates after one full width', () => {
  const sample = periodicCoordinates(0.25, 1.5, size);
  const repeated = periodicCoordinates(4.25, 1.5, size);

  expect(repeated[0]).toBeCloseTo(sample[0]);
  expect(repeated[1]).toBeCloseTo(sample[1]);
  expect(repeated[2]).toBeCloseTo(sample[2]);
});

test('the seam diagnostic raster shows adjacency and both pole probes', () => {
  const diagnosticSize: Size = { width: 8, height: 4 };
  const shift = 3;
  function fieldAt(x: number): number {
    return periodicCoordinates(x, 1, diagnosticSize)[0];
  }
  const baseline = Array.from({ length: diagnosticSize.width }, (_, x) =>
    fieldAt(x),
  );
  const shifted = Array.from({ length: diagnosticSize.width }, (_, x) =>
    fieldAt(x - shift),
  );
  const seamWest = neighborIndex(diagnosticSize, 0, -1, 0);
  const seamEast = neighborIndex(
    diagnosticSize,
    diagnosticSize.width - 1,
    1,
    0,
  );
  const northProbe = neighborIndex(diagnosticSize, 0, 0, -1);
  const southProbe = neighborIndex(
    diagnosticSize,
    diagnosticSize.width * (diagnosticSize.height - 1),
    0,
    1,
  );

  expect(seamWest).toBe(7);
  expect(seamEast).toBe(0);
  expect(northProbe).toBe(-1);
  expect(southProbe).toBe(-1);
  expect(shifted).not.toEqual(baseline);
  shifted.forEach((value, x) => {
    const expected = baseline[wrapColumn(x - shift, diagnosticSize.width)];
    if (expected === undefined) {
      throw new Error('wrapped baseline index must be inside the grid');
    }
    expect(value).toBeCloseTo(expected);
  });

  const raster = Array.from({ length: diagnosticSize.height }, (_, row) =>
    shifted
      .map((value, column) => {
        const hue = Math.round((value + 1) * 120);
        return `<rect data-cell="${String(row)},${String(column)}" data-value="${String(value)}" x="${String(58 + column * 42)}" y="${String(78 + row * 27)}" width="38" height="23" rx="3" fill="hsl(${String(hue)} 42% 48%)"/>`;
      })
      .join(''),
  ).join('');
  const columnLabels = shifted
    .map((_, index) => {
      return `<text x="${String(77 + index * 42)}" y="193" text-anchor="middle">${String(index)}</text>`;
    })
    .join('');
  const rowLabels = Array.from(
    { length: diagnosticSize.height },
    (_, row) =>
      `<text x="44" y="${String(94 + row * 27)}" text-anchor="middle">${String(row)}</text>`,
  ).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="270" viewBox="0 0 520 270">
<rect width="100%" height="100%" fill="#f5f0e3"/>
<text x="24" y="30" font-family="sans-serif" font-size="18" fill="#203b37">World grid seam diagnostic</text>
<text x="24" y="52" font-family="sans-serif" font-size="13" fill="#203b37">width=8 · height=4 · shift=3 · periodic field cos(longitude)</text>
<text x="24" y="72" font-family="sans-serif" font-size="11" fill="#203b37">row</text>
${raster}
${rowLabels}
${columnLabels}
<line x1="56" y1="76" x2="56" y2="185" stroke="#c25b3e" stroke-width="3"/>
<line x1="394" y1="76" x2="394" y2="185" stroke="#c25b3e" stroke-width="3"/>
<text x="24" y="222" font-family="sans-serif" font-size="13" fill="#203b37">West of column 0 → column ${String(seamWest)}; east of column 7 → column ${String(seamEast)}</text>
<text x="24" y="244" font-family="sans-serif" font-size="13" fill="#203b37">North edge probe → ${String(northProbe)}; south edge probe → ${String(southProbe)} (no pole wrap)</text>
</svg>`;
  expect(svg).toContain('width=8 · height=4 · shift=3');
  expect(svg).toContain('North edge probe → -1; south edge probe → -1');
  expect(svg).toContain(
    'West of column 0 → column 7; east of column 7 → column 0',
  );
  expect(svg.match(/data-cell="/g)).toHaveLength(32);
  expect(svg).toContain(`data-cell="0,0" data-value="${String(shifted[0])}"`);
  expect(svg).toContain('>0</text>');
  expect(svg).toContain('>7</text>');
  expect(svg).toContain('>3</text>');

  const diagnosticPath = process.env['WORLD_GRID_DIAGNOSTIC_PATH'];
  if (diagnosticPath !== undefined) {
    writeFileSync(diagnosticPath, svg);
  }
});
