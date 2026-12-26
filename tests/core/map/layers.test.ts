import { describe, expect, it } from 'vitest';

import type {
  LayerFields,
  LayerId,
  LayerScale,
} from '../../../src/core/map/layers';
import { buildLegend, paintLayer } from '../../../src/core/map/layers';

const width = 6;
const height = 3;
const colorVisionMatrices: readonly (readonly (readonly number[])[])[] = [
  [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
];

function makeFields(): LayerFields {
  return {
    width,
    height,
    elevation: new Float32Array([
      20, 30, 70, 90, 55, 20, 20, 60, 80, 92, 35, 20, 20, 40, 65, 85, 50, 20,
    ]),
    temperature: new Float32Array([
      -20, -10, -45, 0, 20, -15, -15, -5, -25, 8, 35, -10, -5, 5, -15, 18, 40,
      0,
    ]),
    rainfall: new Float32Array([
      0, 0, 20, 40, 50, 0, 0, 10, 30, 0, 80, 0, 0, 20, 0, 60, 100, 0,
    ]),
    biomeIds: new Uint8Array([
      0, 1, 2, 3, 4, 0, 0, 5, 6, 7, 8, 0, 0, 9, 10, 16, 17, 0,
    ]),
    waterMask: new Uint8Array([
      1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 2, 1, 1, 0, 0, 0, 0, 1,
    ]),
  };
}

function makeScale(seaLevel = 30): LayerScale {
  return {
    seaLevel,
    rainMaxVisibleLand: 100,
    temperatureMin: -45,
    temperatureMax: 40,
  };
}

function pixelAt(pixels: Uint8ClampedArray, index: number): number[] {
  return Array.from(pixels.slice(index * 4, index * 4 + 4));
}

function linearChannel(hex: string): number {
  const encoded = Number.parseInt(hex, 16) / 255;
  return encoded <= 0.04045
    ? encoded / 12.92
    : ((encoded + 0.055) / 1.055) ** 2.4;
}

function linearRgb(color: string): number[] {
  return [1, 3, 5].map((offset) =>
    linearChannel(color.slice(offset, offset + 2)),
  );
}

function simulatedRgb(
  color: string,
  matrix: readonly (readonly number[])[],
): number[] {
  const rgb = linearRgb(color);
  return matrix.map((row) =>
    Math.max(
      0,
      Math.min(
        1,
        row.reduce(
          (sum, coefficient, index) => sum + coefficient * (rgb[index] ?? 0),
          0,
        ),
      ),
    ),
  );
}

function colorDistance(
  left: readonly number[],
  right: readonly number[],
): number {
  return Math.sqrt(
    left.reduce(
      (sum, value, index) => sum + (value - (right[index] ?? 0)) ** 2,
      0,
    ),
  );
}

describe('four map layer painters', () => {
  const layerIds: readonly LayerId[] = [
    'altitude',
    'temperature',
    'rainfall',
    'biomes',
  ];

  it('paints both water mask codes with identical reserved opaque blue in every layer', () => {
    const fields = makeFields();
    const expectedWater = [20, 101, 192, 255];

    for (const layer of layerIds) {
      const pixels = paintLayer(layer, fields, makeScale());
      expect(pixels).toHaveLength(width * height * 4);
      expect(pixelAt(pixels, 0)).toEqual(expectedWater);
      expect(pixelAt(pixels, 10)).toEqual(expectedWater);
      expect(pixelAt(pixels, 7)).not.toEqual(expectedWater);
      for (let i = 0; i < width * height; i++) {
        expect(pixels[i * 4 + 3]).toBe(255);
      }
    }
  });

  it('does not mutate borrowed fields', () => {
    const fields = makeFields();
    const before = {
      elevation: fields.elevation.slice(),
      temperature: fields.temperature.slice(),
      rainfall: fields.rainfall.slice(),
      biomeIds: fields.biomeIds.slice(),
      waterMask: fields.waterMask.slice(),
    };

    for (const layer of layerIds) {
      paintLayer(layer, fields, makeScale());
      buildLegend(layer, fields, makeScale());
    }

    expect(fields.elevation).toEqual(before.elevation);
    expect(fields.temperature).toEqual(before.temperature);
    expect(fields.rainfall).toEqual(before.rainfall);
    expect(fields.biomeIds).toEqual(before.biomeIds);
    expect(fields.waterMask).toEqual(before.waterMask);
  });

  it('uses safe dry defaults for unavailable fixture cells', () => {
    const fields = makeFields();
    const sparse: LayerFields = {
      ...fields,
      elevation: new Float32Array(0),
      temperature: new Float32Array(0),
      rainfall: new Float32Array(0),
      biomeIds: new Uint8Array(0),
      waterMask: new Uint8Array(0),
    };
    for (const layer of layerIds) {
      expect(paintLayer(layer, sparse, makeScale())).toHaveLength(
        width * height * 4,
      );
      expect(buildLegend(layer, sparse, makeScale()).title).not.toBe('');
    }
  });

  it('maps altitude from sea level to 100 without evaluating a flooded denominator', () => {
    const fields = makeFields();
    const pixels = paintLayer('altitude', fields, makeScale());
    expect(pixelAt(pixels, 1)).toEqual([0, 0, 0, 255]);
    expect(pixelAt(pixels, 3)[0]).toBeGreaterThan(pixelAt(pixels, 1)[0] ?? 0);

    const flooded = { ...fields, waterMask: new Uint8Array(width * height) };
    const floodedScale = { ...makeScale(100), seaLevel: 100 };
    const floodedPixels = paintLayer('altitude', flooded, floodedScale);
    expect(pixelAt(floodedPixels, 1)).toEqual([0, 0, 0, 255]);
    expect(buildLegend('altitude', flooded, floodedScale).ramp).toBeUndefined();
  });

  it('uses the opposite horizontal edge when calculating relief', () => {
    const fields = makeFields();
    const wrapped: LayerFields = {
      ...fields,
      width: 3,
      height: 1,
      elevation: new Float32Array([70, 40, 80]),
      temperature: new Float32Array(3),
      rainfall: new Float32Array(3),
      biomeIds: new Uint8Array(3),
      waterMask: new Uint8Array(3),
    };
    expect(pixelAt(paintLayer('altitude', wrapped, makeScale()), 0)).toEqual([
      158, 158, 158, 255,
    ]);
  });

  it('clamps temperature to documented endpoints and reports clipped values', () => {
    const fields = makeFields();
    const temperatures = new Float32Array(fields.temperature);
    temperatures[1] = -100;
    temperatures[2] = -100;
    temperatures[3] = 100;
    const clippedFields = { ...fields, temperature: temperatures };
    const pixels = paintLayer('temperature', clippedFields, makeScale());
    const legend = buildLegend('temperature', clippedFields, makeScale());

    expect(pixelAt(pixels, 1)).toEqual(pixelAt(pixels, 2));
    expect(pixelAt(pixels, 3)).not.toEqual(pixelAt(pixels, 1));
    expect(legend.ramp?.minLabel.toLowerCase()).toContain('clipped');
    expect(legend.ramp?.maxLabel.toLowerCase()).toContain('clipped');
    expect(legend.ramp?.stops.every((stop) => stop !== '#1465C0')).toBe(true);

    const beyondRamp = new Float32Array(fields.temperature);
    beyondRamp[1] = 41;
    const extendedFields = { ...fields, temperature: beyondRamp };
    const extendedScale = { ...makeScale(), temperatureMax: 41 };
    expect(
      pixelAt(paintLayer('temperature', extendedFields, extendedScale), 1),
    ).toEqual([169, 79, 60, 255]);
  });

  it('uses fixed rainfall scale, dry fallback, and never paints water blue on land', () => {
    const fields = makeFields();
    const pixels = paintLayer('rainfall', fields, makeScale());
    expect(pixelAt(pixels, 1)).toEqual([188, 144, 93, 255]);
    expect(pixelAt(pixels, 16)).toEqual([32, 86, 78, 255]);
    expect(pixelAt(pixels, 1)).not.toEqual(pixelAt(pixels, 7));
    const replayFields = {
      ...fields,
      rainfall: new Float32Array(fields.rainfall),
    };
    replayFields.rainfall[1] = 50;
    const replayPixel = pixelAt(
      paintLayer('rainfall', replayFields, makeScale()),
      1,
    );
    expect(replayPixel).toEqual([110, 115, 86, 255]);
    expect(replayPixel).not.toEqual([32, 86, 78, 255]);

    const zeroRain = { ...fields, rainfall: new Float32Array(width * height) };
    const zeroLegend = buildLegend('rainfall', zeroRain, makeScale());
    expect(zeroLegend.description.toLowerCase()).toContain('zero');
    expect(
      zeroLegend.entries.some(
        (entry) => entry.color.toUpperCase() === '#BC905D',
      ),
    ).toBe(true);
    expect(pixelAt(paintLayer('rainfall', zeroRain, makeScale()), 1)).toEqual([
      188, 144, 93, 255,
    ]);
    expect(
      pixelAt(
        paintLayer('rainfall', fields, {
          ...makeScale(),
          rainMaxVisibleLand: 0,
        }),
        1,
      ),
    ).toEqual([188, 144, 93, 255]);
    expect(
      buildLegend('rainfall', fields, {
        ...makeScale(),
        rainMaxVisibleLand: 12.5,
      }).ramp?.maxLabel,
    ).toContain('12.5');

    const noLand = {
      ...fields,
      waterMask: new Uint8Array(width * height).fill(2),
    };
    expect(buildLegend('rainfall', noLand, makeScale()).ramp).toBeUndefined();
  });

  it('interpolates palette channels deterministically between source stops', () => {
    const fields = makeFields();
    const rain = new Float32Array(fields.rainfall);
    rain[1] = 50;
    const pixels = paintLayer(
      'rainfall',
      { ...fields, rainfall: rain },
      makeScale(),
    );
    expect(pixelAt(pixels, 1)).toEqual([110, 115, 86, 255]);
  });

  it('lists only present biome categories and never uses reserved water blue', () => {
    const fields = makeFields();
    fields.biomeIds[2] = 255;
    const legend = buildLegend('biomes', fields, makeScale());
    expect(legend.entries.map((entry) => entry.label)).toEqual(
      expect.arrayContaining([
        'Ice',
        'Peatland',
        'Marsh',
        'Swamp',
        'Hot desert',
        'Cold desert',
        'Temperate grassland',
        'Savanna',
        'Tropical seasonal forest',
        'Tropical rainforest',
      ]),
    );
    expect(legend.entries).toHaveLength(10);
    expect(
      legend.entries.every((entry) => entry.color.toUpperCase() !== '#1465C0'),
    ).toBe(true);
    expect(pixelAt(paintLayer('biomes', fields, makeScale()), 2)).toEqual([
      103, 123, 130, 255,
    ]);

    const absent = {
      ...makeFields(),
      biomeIds: new Uint8Array(width * height),
    };
    expect(buildLegend('biomes', absent, makeScale()).entries).toEqual([]);
  });

  it('uses the stable code-order names and distinct swatches for all 18 biome IDs', () => {
    const fields = makeFields();
    const allClasses: LayerFields = {
      ...fields,
      width: 18,
      height: 1,
      elevation: new Float32Array(18).fill(50),
      temperature: new Float32Array(18),
      rainfall: new Float32Array(18),
      biomeIds: Uint8Array.from({ length: 18 }, (_, id) => id),
      waterMask: new Uint8Array(18),
    };
    const legend = buildLegend('biomes', allClasses, makeScale());
    expect(legend.entries).toHaveLength(17);
    expect(new Set(legend.entries.map((entry) => entry.color)).size).toBe(17);
    expect(legend.entries.map((entry) => entry.label)).toEqual([
      'Ice',
      'Tundra',
      'Peatland',
      'Marsh',
      'Swamp',
      'Hot desert',
      'Cold desert',
      'Steppe',
      'Temperate grassland',
      'Savanna',
      'Mediterranean scrub',
      'Boreal forest',
      'Temperate woodland',
      'Temperate deciduous forest',
      'Temperate rainforest',
      'Tropical seasonal forest',
      'Tropical rainforest',
    ]);
    expect(legend.entries.map((entry) => entry.color)).toEqual([
      '#DCEBF0',
      '#B7C7C5',
      '#826B57',
      '#8BA99A',
      '#536D5B',
      '#D8B46A',
      '#B99B72',
      '#B2A15D',
      '#A5A85C',
      '#C99C4A',
      '#97744D',
      '#426A51',
      '#6A8957',
      '#4D7952',
      '#36705A',
      '#2C8056',
      '#174F38',
    ]);
    const pixels = paintLayer('biomes', allClasses, makeScale());
    for (const entry of legend.entries) {
      const id = legend.entries.indexOf(entry) + 1;
      const channels = entry.color
        .slice(1)
        .match(/.{2}/g)
        ?.map((channel) => Number.parseInt(channel, 16));
      expect(pixelAt(pixels, id)).toEqual([...(channels ?? []), 255]);
    }
  });

  it('keeps key biome transitions distinguishable under common simulations', () => {
    const fields = makeFields();
    const allClasses: LayerFields = {
      ...fields,
      width: 18,
      height: 1,
      elevation: new Float32Array(18).fill(50),
      temperature: new Float32Array(18),
      rainfall: new Float32Array(18),
      biomeIds: Uint8Array.from({ length: 18 }, (_, id) => id),
      waterMask: new Uint8Array(18),
    };
    const entries = buildLegend('biomes', allClasses, makeScale()).entries;
    const colorsByLabel = new Map(
      entries.map((entry) => [entry.label, entry.color]),
    );
    const transitions = [
      ['Ice', 'Tundra'],
      ['Hot desert', 'Cold desert'],
      ['Peatland', 'Marsh'],
      ['Marsh', 'Swamp'],
      ['Boreal forest', 'Temperate woodland'],
      ['Temperate rainforest', 'Tropical rainforest'],
    ] as const;
    for (const matrix of colorVisionMatrices) {
      for (const [left, right] of transitions) {
        const leftColor = colorsByLabel.get(left);
        const rightColor = colorsByLabel.get(right);
        expect(leftColor).toBeDefined();
        expect(rightColor).toBeDefined();
        if (leftColor === undefined || rightColor === undefined) {
          continue;
        }
        expect(
          colorDistance(
            simulatedRgb(leftColor, matrix),
            simulatedRgb(rightColor, matrix),
          ),
        ).toBeGreaterThan(0.08);
      }
    }
  });

  it('provides data-only legends for all-water and all-land maps without canvas globals', () => {
    const fields = makeFields();
    const allWater = {
      ...fields,
      waterMask: new Uint8Array(width * height).fill(1),
    };
    for (const layer of layerIds) {
      expect(buildLegend(layer, allWater, makeScale()).title).not.toBe('');
    }
    expect(
      buildLegend('temperature', allWater, makeScale()).ramp,
    ).toBeUndefined();

    const allLand = { ...fields, waterMask: new Uint8Array(width * height) };
    for (const layer of layerIds) {
      expect(buildLegend(layer, allLand, makeScale()).entries).toBeDefined();
    }
  });
});
