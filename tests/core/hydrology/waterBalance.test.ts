import { expect, test, vi } from 'vitest';

import { computeWaterBalance } from '../../../src/core/hydrology/waterBalance';

type Fixture = {
  readonly width: number;
  readonly height: number;
  readonly elevation: Float32Array;
  readonly seasonalC: readonly [Float32Array, Float32Array];
  readonly seasonalRain: readonly [Float32Array, Float32Array];
  readonly drainage: {
    readonly downstream: Int32Array;
    readonly order: Uint32Array;
    readonly poolDepth: Float32Array;
    readonly basinId: Int32Array;
    readonly slope: Float32Array;
  };
};

function fixture(width: number, elevations: readonly number[]): Fixture {
  const count = width * (elevations.length / width);
  const elevation = Float32Array.from(elevations);
  const downstream = new Int32Array(count);
  downstream.fill(-1);
  const order = Uint32Array.from({ length: count }, (_, index) => index);
  const poolDepth = new Float32Array(count);
  const basinId = new Int32Array(count);
  basinId.fill(-1);
  const slope = new Float32Array(count);
  return {
    width,
    height: count / width,
    elevation,
    seasonalC: [new Float32Array(count), new Float32Array(count)],
    seasonalRain: [new Float32Array(count), new Float32Array(count)],
    drainage: { downstream, order, poolDepth, basinId, slope },
  };
}

function run(input: Fixture, passes = 1) {
  return computeWaterBalance({
    size: { width: input.width, height: input.height },
    elevation: input.elevation,
    seaLevel: 0,
    seasonalC: input.seasonalC,
    seasonalRain: input.seasonalRain,
    passes,
    drainage: input.drainage,
  });
}

test('returns row-major output fields with bounded wetness and does not mutate inputs', () => {
  const input = fixture(3, [10, 10, 10]);
  input.seasonalRain[0].set([0.3, 0.3, 0.3]);
  const rainBefore = input.seasonalRain[0].slice();
  const result = run(input);

  expect(result.soilWetness).toBeInstanceOf(Float32Array);
  expect(result.wetland).toBeInstanceOf(Uint8Array);
  expect(result.waterMask).toBeInstanceOf(Uint8Array);
  expect(result.soilWetness).toHaveLength(3);
  expect(result.wetland).toHaveLength(3);
  expect(result.waterMask).toHaveLength(3);
  expect(
    [...result.soilWetness].every((value) => value >= 0 && value <= 1),
  ).toBe(true);
  expect(input.seasonalRain[0]).toEqual(rainBefore);
});

test('reuses seasonal saturation storage without changing the wetland classification', () => {
  const input = fixture(1, [10]);
  input.seasonalC[1][0] = 30;
  input.seasonalRain[0][0] = 3;
  let allocatedGrids = 0;
  class MeasuredFloat32Array extends Float32Array {
    constructor(length: number) {
      super(length);
      if (this.length === input.width * input.height) {
        allocatedGrids += 1;
      }
    }
  }

  vi.stubGlobal('Float32Array', MeasuredFloat32Array);
  try {
    const result = run(input);
    expect(result.soilWetness[0]).toBe(0.5);
    expect(result.wetland[0]).toBe(1);
    expect(allocatedGrids).toBe(2);
  } finally {
    vi.unstubAllGlobals();
  }
});

test('base water takes mask precedence and is not classified as land wetland', () => {
  const input = fixture(2, [0, 10]);
  input.seasonalRain[0].fill(3);
  input.seasonalRain[1].fill(3);
  const result = run(input);

  expect([...result.waterMask]).toEqual([1, 0]);
  expect(result.wetland[0]).toBe(0);
});

test('persistent inland water never overwrites a sea-level mask cell', () => {
  const input = fixture(3, [0, 10, 10]);
  input.drainage.basinId.fill(3);
  input.drainage.poolDepth.fill(2);
  input.seasonalRain[0].set([0, 20, 20]);
  input.seasonalRain[1].set([0, 20, 20]);

  expect(run(input).waterMask[0]).toBe(1);
});

test('short structural arrays use safe defaults and ignore out-of-range order entries', () => {
  const empty = new Float32Array(0);
  const noBasin = computeWaterBalance({
    size: { width: 1, height: 1 },
    elevation: empty,
    seaLevel: -1,
    seasonalC: [empty, empty],
    seasonalRain: [empty, empty],
    passes: 1,
    drainage: {
      downstream: new Int32Array(0),
      order: Uint32Array.from([0, 3]),
      poolDepth: empty,
      basinId: new Int32Array(0),
      slope: empty,
    },
  });
  const basin = computeWaterBalance({
    size: { width: 1, height: 1 },
    elevation: empty,
    seaLevel: -1,
    seasonalC: [empty, empty],
    seasonalRain: [Float32Array.of(3), Float32Array.of(3)],
    passes: 1,
    drainage: {
      downstream: new Int32Array(0),
      order: Uint32Array.of(0),
      poolDepth: Float32Array.of(2),
      basinId: Int32Array.of(1),
      slope: empty,
    },
  });

  expect([...noBasin.waterMask]).toEqual([0]);
  expect([...noBasin.soilWetness]).toEqual([0]);
  expect(basin.soilWetness[0]).toBeGreaterThan(0);
});

test('proportionally scaled annual rain gives the same normalized balance', () => {
  const onePair = fixture(2, [10, 10]);
  const fivePairs = fixture(2, [10, 10]);
  for (const season of [0, 1] as const) {
    onePair.seasonalRain[season].fill(1.2);
    fivePairs.seasonalRain[season].fill(6);
  }

  expect(run(onePair, 1).soilWetness[0]).toBeCloseTo(
    run(fivePairs, 5).soilWetness[0] ?? 0,
    6,
  );
  expect(run(onePair, 1).soilWetness[1]).toBeCloseTo(
    run(fivePairs, 5).soilWetness[1] ?? 0,
    6,
  );
  expect(run(onePair, 1).wetland).toEqual(run(fivePairs, 5).wetland);
});

test('equal rain does not make a steep slope wetland but can saturate a floodplain', () => {
  const input = fixture(3, [10, 10, 10]);
  input.drainage.slope.set([8, 0, 0]);
  input.seasonalRain[0].fill(1.9);
  input.seasonalRain[1].fill(1.9);
  const result = run(input);

  expect(result.wetland[0]).toBe(0);
  expect(result.wetland[1]).toBeGreaterThan(0);
});

test('gentle grade uses the drainage rise units instead of a normalized slope', () => {
  const input = fixture(1, [10]);
  input.drainage.slope[0] = 2;
  input.seasonalC[0][0] = 20;
  input.seasonalC[1][0] = 20;
  input.seasonalRain[0][0] = 3;
  input.seasonalRain[1][0] = 3;

  expect(run(input).wetland[0]).toBe(2);
});

test('a closed bowl forms a connected common-level lake footprint when persistent', () => {
  const input = fixture(5, [12, 10, 10, 10, 12]);
  input.drainage.basinId.fill(4);
  input.drainage.poolDepth.fill(2);
  input.drainage.slope.fill(0);
  input.seasonalRain[0].set([0, 3.5, 3.5, 3.5, 0]);
  input.seasonalRain[1].set([0, 3.5, 3.5, 3.5, 0]);
  const result = run(input);

  expect([...result.waterMask]).toEqual([0, 2, 2, 2, 0]);
  expect([...result.wetland]).toEqual([0, 0, 0, 0, 0]);
});

test('seasonally dry bowl remains land and a rainless bowl cannot create a lake', () => {
  const seasonal = fixture(3, [12, 10, 12]);
  seasonal.drainage.basinId.fill(7);
  seasonal.drainage.poolDepth.fill(2);
  seasonal.seasonalRain[1].set([0, 3.5, 0]);
  const drySeason = run(seasonal);

  const rainless = fixture(3, [12, 10, 12]);
  rainless.drainage.basinId.fill(7);
  rainless.drainage.poolDepth.fill(2);
  const dryWorld = run(rainless);

  expect([...drySeason.waterMask]).toEqual([0, 0, 0]);
  expect(drySeason.wetland[1]).toBe(1);
  expect([...dryWorld.waterMask]).toEqual([0, 0, 0]);
  expect([...dryWorld.soilWetness]).toEqual([0, 0, 0]);
});

test('cool persistent saturation is peatland and warm saturation is swamp', () => {
  const cool = fixture(2, [10, 10]);
  cool.seasonalC[0].fill(2);
  cool.seasonalC[1].fill(-5);
  cool.seasonalRain[0].fill(2.5);
  cool.seasonalRain[1].fill(2.5);
  const warm = fixture(2, [10, 10]);
  warm.seasonalC[0].fill(24);
  warm.seasonalC[1].fill(18);
  warm.seasonalRain[0].fill(3);
  warm.seasonalRain[1].fill(3);

  expect(run(cool).wetland[0]).toBe(3);
  expect(run(warm).wetland[0]).toBe(2);
});

test('routed runoff contributes downstream once and leaves no duplicate source store', () => {
  const input = fixture(2, [10, 10]);
  input.drainage.downstream.set([1, -1]);
  input.drainage.order.set([0, 1]);
  input.drainage.slope[0] = 8;
  input.seasonalRain[0][0] = 4;
  const result = run(input);

  expect(result.soilWetness[1]).toBeGreaterThan(result.soilWetness[0] ?? 0);
  expect(result.soilWetness[0]).toBeLessThan(1);
  expect(result.wetland[1]).toBe(1);

  const sourceFinalSoil = 2 * 0.7 * (result.soilWetness[0] ?? 0) - 0.7;
  const valleyFinalSoil = 2 * 1.5 * (result.soilWetness[1] ?? 0) - 1.5;
  expect(sourceFinalSoil).toBeCloseTo(0.15, 5);
  expect(valleyFinalSoil).toBeCloseTo(0.95, 5);
  expect(4).toBeCloseTo(2.2 + 0.7 + sourceFinalSoil + valleyFinalSoil, 5);
});

test('tied outlet roots sharing a spill basin form one lake but separate bowls do not', () => {
  const tied = fixture(5, [12, 10, 10, 10, 12]);
  tied.drainage.basinId.fill(8);
  tied.drainage.poolDepth.fill(2);
  tied.drainage.downstream.set([1, -1, 1, -1, 3]);
  tied.drainage.order.set([0, 2, 4, 1, 3]);
  tied.seasonalRain[0].set([0, 3.5, 3.5, 3.5, 0]);
  tied.seasonalRain[1].set([0, 3.5, 3.5, 3.5, 0]);

  const separate = fixture(7, [12, 10, 10, 12, 10, 10, 12]);
  separate.drainage.basinId.set([1, 1, 1, -1, 2, 2, 2]);
  separate.drainage.poolDepth.fill(2);
  separate.seasonalRain[0].set([0, 3.5, 3.5, 0, 0, 0, 0]);
  separate.seasonalRain[1].set([0, 3.5, 3.5, 0, 0, 0, 0]);

  expect([...run(tied).waterMask]).toEqual([0, 2, 2, 2, 0]);
  expect([...run(separate).waterMask]).toEqual([0, 2, 2, 0, 0, 0, 0]);
});

test('a lake footprint must persist in the same cells through both seasons', () => {
  const input = fixture(7, [12, 10, 12, 11, 11, 12, 12]);
  input.drainage.basinId.fill(9);
  input.drainage.poolDepth.fill(2);
  input.seasonalRain[0].set([0, 3.2, 0, 0, 0, 0, 0]);
  input.seasonalRain[1].set([0, 0, 0, 6, 6, 0, 0]);

  expect([...run(input).waterMask]).toEqual([0, 0, 0, 0, 0, 0, 0]);
});

test('seam-adjacent basin roots share pond storage through longitude wrap', () => {
  const input = fixture(5, [10, 10, 10, 10, 10]);
  input.drainage.basinId.fill(-1);
  input.drainage.basinId.set([11, -1, -1, -1, 11]);
  input.drainage.poolDepth.set([2, 0, 0, 0, 1]);
  input.seasonalRain[0].set([3.5, 0, 0, 0, 0.7]);
  input.seasonalRain[1].set(input.seasonalRain[0]);
  input.drainage.downstream[0] = 1;
  input.drainage.downstream[4] = 3;
  input.drainage.order.set([0, 4, 1, 3, 2]);

  expect(run(input).soilWetness[4]).toBeGreaterThan(0);
  expect([...run(input).waterMask]).toEqual([2, 0, 0, 0, 2]);
});

test('a basin only marks one connected inundated footprint at the common level', () => {
  const input = fixture(5, [12, 10, 12, 10, 12]);
  input.drainage.basinId.fill(9);
  input.drainage.poolDepth.fill(2);
  input.seasonalRain[0].set([0, 3.5, 0, 3.5, 0]);
  input.seasonalRain[1].set([0, 3.5, 0, 3.5, 0]);

  expect([...run(input).waterMask]).toEqual([0, 2, 0, 0, 0]);
});

test('basin redistribution does not route across the poles', () => {
  const input = fixture(3, [10, 12, 12, 12, 12, 12, 10, 12, 12]);
  input.drainage.basinId.fill(-1);
  input.drainage.basinId[0] = 11;
  input.drainage.basinId[6] = 11;
  input.drainage.poolDepth[0] = 2;
  input.drainage.poolDepth[6] = 2;
  input.seasonalRain[0][0] = 3.5;
  input.seasonalRain[1][0] = 3.5;

  expect([...run(input).waterMask]).toEqual([2, 0, 0, 0, 0, 0, 0, 0, 0]);
});
