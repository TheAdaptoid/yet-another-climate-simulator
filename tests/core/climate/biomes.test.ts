import { describe, expect, test } from 'vitest';

import { classifyBiomes } from '../../../src/core/climate/biomes';

type Fixture = {
  name: string;
  temperature: readonly [number, number];
  rain: readonly [number, number];
  passes?: number;
  wetness?: number;
  wetland?: number;
  water?: number;
  expected: number;
};

function classify(fixture: Fixture): number {
  const input = {
    seasonalC: [
      new Float32Array([fixture.temperature[0]]),
      new Float32Array([fixture.temperature[1]]),
    ] as const,
    seasonalRain: [
      new Float32Array([fixture.rain[0]]),
      new Float32Array([fixture.rain[1]]),
    ] as const,
    passes: fixture.passes ?? 1,
    soilWetness: new Float32Array([fixture.wetness ?? 0.7]),
    wetland: new Uint8Array([fixture.wetland ?? 0]),
    waterMask: new Uint8Array([fixture.water ?? 0]),
  };
  return classifyBiomes(input)[0] ?? -1;
}

const classFixtures: Fixture[] = [
  { name: 'water', temperature: [20, 10], rain: [1, 1], water: 1, expected: 0 },
  {
    name: 'lake water',
    temperature: [20, 10],
    rain: [1, 1],
    water: 2,
    expected: 0,
  },
  { name: 'ice', temperature: [-1, -5], rain: [1, 1], wetland: 3, expected: 1 },
  { name: 'tundra', temperature: [9, 2], rain: [1, 1], expected: 2 },
  {
    name: 'peatland',
    temperature: [20, 10],
    rain: [1, 1],
    wetland: 3,
    expected: 3,
  },
  {
    name: 'marsh',
    temperature: [20, 10],
    rain: [1, 1],
    wetland: 1,
    expected: 4,
  },
  {
    name: 'swamp',
    temperature: [20, 10],
    rain: [1, 1],
    wetland: 2,
    expected: 5,
  },
  {
    name: 'hot desert',
    temperature: [30, 25],
    rain: [0, 0],
    wetness: 0.2,
    expected: 6,
  },
  {
    name: 'cold desert',
    temperature: [10, 2],
    rain: [0, 0],
    wetness: 0.2,
    expected: 7,
  },
  { name: 'steppe', temperature: [20, 10], rain: [0.7, 0.7], expected: 8 },
  {
    name: 'temperate grassland',
    temperature: [20, 10],
    rain: [1, 1],
    expected: 9,
  },
  { name: 'savanna', temperature: [26, 22], rain: [1, 1], expected: 10 },
  {
    name: 'Mediterranean scrub',
    temperature: [22, 10],
    rain: [0.5, 1.5],
    expected: 11,
  },
  { name: 'boreal forest', temperature: [11, 0], rain: [2, 2], expected: 12 },
  {
    name: 'temperate woodland',
    temperature: [20, 10],
    rain: [1.1, 1.1],
    wetness: 0.6,
    expected: 13,
  },
  {
    name: 'temperate deciduous forest',
    temperature: [20, 10],
    rain: [0.5, 2.5],
    expected: 14,
  },
  {
    name: 'temperate rainforest',
    temperature: [15, 9],
    rain: [1, 1],
    expected: 15,
  },
  {
    name: 'tropical seasonal forest',
    temperature: [26, 22],
    rain: [1.4, 1.4],
    wetness: 0.5,
    expected: 16,
  },
  {
    name: 'tropical rainforest',
    temperature: [26, 22],
    rain: [2, 2],
    wetness: 0.7,
    expected: 17,
  },
];

describe('classifyBiomes', () => {
  test.each(classFixtures)('classifies $name as ID $expected', (fixture) => {
    expect(classify(fixture)).toBe(fixture.expected);
  });

  test('uses final water first, then ice, then wetland codes', () => {
    expect(
      classify({
        name: 'water over warm wetland',
        temperature: [20, 10],
        rain: [1, 1],
        water: 2,
        wetland: 1,
        expected: 0,
      }),
    ).toBe(0);
    expect(
      classify({
        name: 'ice over wetland',
        temperature: [-1, -5],
        rain: [1, 1],
        wetland: 1,
        expected: 1,
      }),
    ).toBe(1);
    expect(
      classify({
        name: 'wetland over tundra',
        temperature: [9, 2],
        rain: [1, 1],
        wetland: 1,
        expected: 4,
      }),
    ).toBe(4);
  });

  test('does not mutate borrowed fields and returns a new row-major output', () => {
    const seasonalC = [
      new Float32Array([20, 26]),
      new Float32Array([10, 22]),
    ] as const;
    const seasonalRain = [
      new Float32Array([0.5, 2]),
      new Float32Array([2.5, 2]),
    ] as const;
    const soilWetness = new Float32Array([0.7, 0.7]);
    const wetland = new Uint8Array([0, 0]);
    const waterMask = new Uint8Array([0, 0]);
    const before = [
      ...seasonalC[0],
      ...seasonalC[1],
      ...seasonalRain[0],
      ...seasonalRain[1],
      ...soilWetness,
      ...wetland,
      ...waterMask,
    ];

    const result = classifyBiomes({
      seasonalC,
      seasonalRain,
      passes: 1,
      soilWetness,
      wetland,
      waterMask,
    });

    expect(result).toBeInstanceOf(Uint8Array);
    expect(result).toHaveLength(2);
    expect(Array.from(result)).toEqual([14, 17]);
    expect([
      ...seasonalC[0],
      ...seasonalC[1],
      ...seasonalRain[0],
      ...seasonalRain[1],
      ...soilWetness,
      ...wetland,
      ...waterMask,
    ]).toEqual(before);
  });

  test('rejects a field shorter than the final water mask', () => {
    expect(() =>
      classifyBiomes({
        seasonalC: [new Float32Array(), new Float32Array()],
        seasonalRain: [new Float32Array(), new Float32Array()],
        passes: 1,
        soilWetness: new Float32Array(),
        wetland: new Uint8Array(),
        waterMask: new Uint8Array([0]),
      }),
    ).toThrow('Biome input fields must match waterMask length');
  });

  test('normalizes rainfall by pass pairs', () => {
    const onePair = classify({
      name: 'one',
      temperature: [26, 22],
      rain: [1.4, 1.4],
      expected: 16,
    });
    const twoPairs = classify({
      name: 'two',
      temperature: [26, 22],
      rain: [2.8, 2.8],
      passes: 2,
      expected: 16,
    });
    expect(twoPairs).toBe(onePair);
  });

  test.each([
    { supply: 0.649, expected: 8 },
    { supply: 0.651, expected: 9 },
    { supply: 0.899, expected: 9 },
    { supply: 0.901, expected: 13 },
    { supply: 1.149, expected: 13 },
    { supply: 1.151, expected: 14 },
  ])('applies supply boundary near $supply', ({ supply, expected }) => {
    const rain = supply * 1.15;
    expect(
      classify({
        name: 'supply boundary',
        temperature: [20, 10],
        rain: [rain, rain],
        wetness: 0.6,
        expected,
      }),
    ).toBe(expected);
  });

  test.each([
    { supply: 0.4, rain: 0.5, wetness: 0.2, expected: 8 },
    { supply: 0.65, rain: 0.8125, wetness: 0.5, expected: 9 },
    { supply: 0.9, rain: 1.125, wetness: 0.5, expected: 13 },
    { supply: 1.15, rain: 1.4375, wetness: 0.5, expected: 14 },
  ])(
    'uses the next biome at the exact supply cutoff $supply',
    ({ rain, wetness, expected }) => {
      // At 17.5 °C, demand is 1.25; these rain amounts survive Float32 storage exactly.
      expect(
        classify({
          name: 'exact supply cutoff',
          temperature: [17.5, 17.5],
          rain: [rain, rain],
          wetness,
          expected,
        }),
      ).toBe(expected);
    },
  );

  test.each([
    {
      supply: 0.399,
      temperature: [20, 10] as const,
      wetness: 0.2,
      expected: 7,
    },
    {
      supply: 0.401,
      temperature: [20, 10] as const,
      wetness: 0.2,
      expected: 8,
    },
    {
      supply: 0.899,
      temperature: [26, 22] as const,
      wetness: 0.7,
      expected: 10,
    },
    {
      supply: 0.901,
      temperature: [26, 22] as const,
      wetness: 0.5,
      expected: 16,
    },
  ])(
    'applies climate supply cutoff near $supply',
    ({ supply, temperature, wetness, expected }) => {
      const rain =
        supply * (0.55 + 0.04 * ((temperature[0] + temperature[1]) / 2));
      expect(
        classify({
          name: 'climate supply boundary',
          temperature,
          rain: [rain, rain],
          wetness,
          expected,
        }),
      ).toBe(expected);
    },
  );

  test.each([
    { supply: 0.449, expected: 8 },
    { supply: 0.451, expected: 11 },
    { supply: 1.149, expected: 11 },
    { supply: 1.151, expected: 14 },
  ])(
    'applies Mediterranean supply boundary near $supply',
    ({ supply, expected }) => {
      const dryRain = 0.1;
      const wetRain = supply * 2.38 - dryRain;
      expect(
        classify({
          name: 'Mediterranean supply boundary',
          temperature: [22, 10],
          rain: [dryRain, wetRain],
          expected,
        }),
      ).toBe(expected);
    },
  );

  test.each([
    { temperature: [20, 18] as const, expected: 17 },
    { temperature: [20, 17.99] as const, expected: 15 },
  ])(
    'checks tropical temperature floor at $temperature',
    ({ temperature, expected }) => {
      expect(
        classify({
          name: 'tropical temperature floor',
          temperature,
          rain: [2, 2],
          expected,
        }),
      ).toBe(expected);
    },
  );

  test.each([
    { dryRain: 1.099, wetRain: 1.9, wetness: 0.7, expected: 16 },
    { dryRain: 1.1, wetRain: 1.9, wetness: 0.7, expected: 17 },
    { dryRain: 1.4, wetRain: 1.4, wetness: 0.599, expected: 16 },
    { dryRain: 1.4, wetRain: 1.4, wetness: 0.6, expected: 17 },
  ])(
    'applies tropical rainforest cutoff at dry rain $dryRain / wetness $wetness',
    (fixture) => {
      expect(
        classify({
          name: 'tropical rainforest boundary',
          temperature: [26, 22],
          rain: [fixture.dryRain, fixture.wetRain],
          wetness: fixture.wetness,
          expected: fixture.expected,
        }),
      ).toBe(fixture.expected);
    },
  );

  test.each([
    {
      temperature: [20, 10] as const,
      rain: [0.5, 1.001] as const,
      expected: 11,
    },
    { temperature: [20, 10] as const, rain: [0.5, 1] as const, expected: 9 },
    { temperature: [20, 10] as const, rain: [0.5, 0.5] as const, expected: 8 },
  ])(
    'requires a warm-season dry contrast for Mediterranean scrub',
    (fixture) => {
      expect(classify({ name: 'Mediterranean contrast', ...fixture })).toBe(
        fixture.expected,
      );
    },
  );

  test.each([
    { temperature: [20, 15] as const, rain: [0.5, 1.5] as const, expected: 11 },
    {
      temperature: [19.99, 10] as const,
      rain: [0.5, 1.5] as const,
      expected: 9,
    },
    {
      temperature: [20, 14.98] as const,
      rain: [0.5, 1.5] as const,
      expected: 11,
    },
    { temperature: [25, 15] as const, rain: [0.5, 1.5] as const, expected: 9 },
  ])('checks Mediterranean temperature boundaries', (fixture) => {
    expect(classify({ name: 'Mediterranean temperature', ...fixture })).toBe(
      fixture.expected,
    );
  });

  test.each([
    { temperature: [20, -4] as const, rain: [0.3, 0.7] as const, expected: 11 },
    {
      temperature: [20, -4.02] as const,
      rain: [0.3, 0.7] as const,
      expected: 8,
    },
  ])('checks Mediterranean lower mean-temperature boundary', (fixture) => {
    expect(classify({ name: 'Mediterranean lower bound', ...fixture })).toBe(
      fixture.expected,
    );
  });

  test.each([
    {
      temperature: [15, 9] as const,
      rain: [0.999, 0.999] as const,
      wetness: 0.7,
      expected: 13,
    },
    {
      temperature: [15, 9] as const,
      rain: [1, 1] as const,
      wetness: 0.6501,
      expected: 15,
    },
    {
      temperature: [10, 2] as const,
      rain: [1, 1] as const,
      wetness: 0.7,
      expected: 15,
    },
  ])(
    'checks temperate rainforest moisture and temperature boundaries',
    (fixture) => {
      expect(
        classify({ name: 'temperate rainforest boundary', ...fixture }),
      ).toBe(fixture.expected);
    },
  );

  test.each([
    { wetness: 0.449, expected: 13 },
    { wetness: 0.4501, expected: 14 },
  ])(
    'checks woodland wetness boundary at $wetness',
    ({ wetness, expected }) => {
      expect(
        classify({
          name: 'woodland boundary',
          temperature: [20, 10],
          rain: [0.5, 2.5],
          wetness,
          expected,
        }),
      ).toBe(expected);
    },
  );

  test.each([
    { wetness: 0.299, expected: 7 },
    { wetness: 0.3, expected: 8 },
  ])('applies desert wetness boundary at $wetness', ({ wetness, expected }) => {
    expect(
      classify({
        name: 'desert wetness boundary',
        temperature: [17, 15],
        rain: [0, 0],
        wetness,
        expected,
      }),
    ).toBe(expected);
  });

  test.each([
    {
      name: 'north ordering',
      temperature: [22, 10] as const,
      rain: [0.5, 1.5] as const,
    },
    {
      name: 'south ordering',
      temperature: [10, 22] as const,
      rain: [1.5, 0.5] as const,
    },
  ])(
    'pairs Mediterranean warm and dry seasons for $name',
    ({ temperature, rain }) => {
      expect(
        classify({ name: 'Mediterranean', temperature, rain, expected: 11 }),
      ).toBe(11);
    },
  );

  test.each(classFixtures)(
    'preserves $name when both season lanes swap',
    (fixture) => {
      const swapped = classify({
        ...fixture,
        temperature: [fixture.temperature[1], fixture.temperature[0]],
        rain: [fixture.rain[1], fixture.rain[0]],
      });
      expect(swapped).toBe(fixture.expected);
    },
  );

  test('does not call a temperature tie warm-and-dry based on lane zero', () => {
    expect(
      classify({
        name: 'temperature tie',
        temperature: [15, 15],
        rain: [0.5, 1.5],
        expected: 9,
      }),
    ).toBe(9);
  });

  test.each([
    {
      name: 'warm season below zero',
      temperature: [-0.01, -8] as const,
      expected: 1,
    },
    { name: 'warm season at zero', temperature: [0, -8] as const, expected: 2 },
    {
      name: 'warm season below ten',
      temperature: [9.99, 2] as const,
      expected: 2,
    },
    { name: 'warm season at ten', temperature: [10, 2] as const, expected: 15 },
  ])('uses cold boundary: $name', ({ temperature, expected }) => {
    expect(
      classify({ name: 'cold boundary', temperature, rain: [2, 2], expected }),
    ).toBe(expected);
  });

  test.each([
    {
      temperature: [18, 18] as const,
      rain: [0, 0] as const,
      wetness: 0.2,
      expected: 6,
    },
    {
      temperature: [17.99, 17.99] as const,
      rain: [0, 0] as const,
      wetness: 0.2,
      expected: 7,
    },
  ])('splits hot and cold desert at mean 18 °C', (fixture) => {
    expect(classify({ name: 'desert boundary', ...fixture })).toBe(
      fixture.expected,
    );
  });

  test('does not put a class quota on output', () => {
    const result = classifyBiomes({
      seasonalC: [new Float32Array([20, 20]), new Float32Array([10, 10])],
      seasonalRain: [new Float32Array([1, 1]), new Float32Array([1, 1])],
      passes: 1,
      soilWetness: new Float32Array([0.7, 0.7]),
      wetland: new Uint8Array([0, 0]),
      waterMask: new Uint8Array([0, 0]),
    });
    expect(Array.from(result)).toEqual([9, 9]);
  });
});
