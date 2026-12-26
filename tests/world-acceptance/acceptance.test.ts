import { mkdir, writeFile } from 'node:fs/promises';

import { describe, expect, it } from 'vitest';

import { benchmarkReviewTargets, runBenchmark } from './bench';
import { renderDiagnosticHtml as buildDiagnosticPage } from './diagnostics';
import {
  createAllLandDrainageFixture,
  createFixtureWorld,
  fixtureAdapter,
} from './fixtures';
import { runAcceptance, runDiagnostics } from './harness';

const settings = {
  width: 8,
  height: 4,
  seed: 42,
  seaLevel: 30,
  dumpRate: 2,
  passes: 5,
} as const;

describe('world acceptance harness', () => {
  it('accepts a controlled continuous world with matched rain shadow and wetland', async () => {
    const report = await runAcceptance(fixtureAdapter(), settings);

    expect(report.accepted).toBe(true);
    expect(report.checks.seamContinuity).toBe(true);
    expect(report.checks.controlledRainShadow).toBe(true);
    expect(report.checks.wetlandPlacement).toBe(true);
    expect(report.checks.waterPixels).toBe(true);
    expect(report.metrics.landFraction).toBeGreaterThan(0);
    expect(report.metrics.biomeCounts.length).toBeGreaterThan(0);
    expect(report.fixtureInvariants.seamGradientDelta).toBe(0);
    expect(report.fixtureInvariants.controlledRainShadowRatio).toBeGreaterThan(
      1,
    );
    expect(report.fixtureInvariants.equalUpwindSupply).toBe(true);
    expect(report.fixtureInvariants.controlledRainShadowRatio).toBeGreaterThan(
      1,
    );
    expect(Object.hasOwn(report.metrics, 'controlledRainShadowRatio')).toBe(
      false,
    );
  });

  it('exposes production diagnostics without fixture-specific gates', async () => {
    const adapter = fixtureAdapter();
    const { metrics, waterPixelsMatch } = await runDiagnostics(
      adapter,
      settings,
    );

    expect(metrics.meanDeliveredRain).toBeGreaterThan(0);
    expect(metrics).not.toHaveProperty('seamGradientDelta');
    expect(metrics).not.toHaveProperty('controlledRainShadowRatio');
    expect(waterPixelsMatch).toBe(true);
  });

  it('rejects a seam discontinuity without hiding other fixture results', async () => {
    const world = createFixtureWorld({ seamDefect: true });
    const report = await runAcceptance(fixtureAdapter(world), settings);

    expect(report.accepted).toBe(false);
    expect(report.checks.seamContinuity).toBe(false);
    expect(report.checks.controlledRainShadow).toBe(true);
    expect(report.checks.wetlandPlacement).toBe(true);
  });

  it('rejects a rendered water-color mismatch independently', async () => {
    const world = createFixtureWorld({ waterPixelMismatch: true });
    const report = await runAcceptance(fixtureAdapter(world), settings);

    expect(report.accepted).toBe(false);
    expect(report.checks.waterPixels).toBe(false);
    expect(report.checks.seamContinuity).toBe(true);
  });

  it('rejects a wetland placed on an open-water cell', async () => {
    const world = createFixtureWorld({ wetlandOnWater: true });
    const report = await runAcceptance(fixtureAdapter(world), settings);

    expect(report.accepted).toBe(false);
    expect(report.checks.wetlandPlacement).toBe(false);
    expect(report.checks.seamContinuity).toBe(true);
  });

  it('rejects a controlled ridge fixture with reversed windward and leeward rain', async () => {
    const world = createFixtureWorld({ rainShadowDefect: true });
    const report = await runAcceptance(fixtureAdapter(world), settings);

    expect(report.accepted).toBe(false);
    expect(report.checks.controlledRainShadow).toBe(false);
    expect(
      report.fixtureInvariants.controlledRainShadowRatio,
    ).toBeLessThanOrEqual(1);
  });

  it('uses a non-flat ridge with paired strips and equal seasonal supply', () => {
    const world = createFixtureWorld();
    const ridge = world.ridgeColumn;
    const north = world.elevation[ridge] ?? 0;
    const west = world.elevation[ridge - 1] ?? 0;
    const east = world.elevation[ridge + 1] ?? 0;

    expect(north).toBeGreaterThan(west);
    expect(north).toBeGreaterThan(east);
    expect(world.upwindMoistureSupply[0]).toBe(world.upwindMoistureSupply[1]);
    expect(world.windwardStrip.reduce((sum, value) => sum + value, 0)).toBe(
      world.leewardStrip.reduce((sum, value) => sum + value, 0),
    );
  });

  it('reports dry and wet reference fixtures without imposing natural-world gates', () => {
    const dry = createFixtureWorld({ climate: 'dry' });
    const wet = createFixtureWorld({ climate: 'wet' });
    const dryMetrics = fixtureAdapter(dry).summarize(dry);
    const wetMetrics = fixtureAdapter(wet).summarize(wet);

    expect(dryMetrics.meanDeliveredRain).toBeLessThan(
      wetMetrics.meanDeliveredRain,
    );
    expect(dryMetrics).not.toHaveProperty('rainShadowRatio');
  });

  it('provides a static non-flat all-land drainage/outlet fixture', () => {
    const fixture = createAllLandDrainageFixture();
    const outletIndex = fixture.drainageOutlets.findIndex(
      (outlet) => outlet === 1,
    );
    const outletElevation = fixture.elevation[outletIndex];

    expect(fixture.waterMask.every((mask) => mask === 0)).toBe(true);
    expect(
      fixture.elevation.some((height) => height !== fixture.elevation[0]),
    ).toBe(true);
    expect(
      fixture.drainageOutlets.reduce((sum, outlet) => sum + outlet, 0),
    ).toBe(1);
    expect(outletElevation).toBe(Math.min(...fixture.elevation));
  });

  it('reports seeded fixture validity without requiring every biome in each seed', () => {
    for (const seed of [7, 42, 2026]) {
      const world = createFixtureWorld({ width: 12, height: 6, seed });
      expect(world.elevation).toHaveLength(72);
      expect(
        [...world.elevation].every(
          (value) => Number.isFinite(value) && value >= 0 && value <= 100,
        ),
      ).toBe(true);
      expect(
        [...world.rain[0], ...world.rain[1]].every((value) => value >= 0),
      ).toBe(true);
      expect(
        [...world.waterMask].every(
          (mask) => mask === 0 || mask === 1 || mask === 2,
        ),
      ).toBe(true);
      expect(
        world.drainageOutlets.reduce((sum, outlet) => sum + outlet, 0),
      ).toBe(1);
      expect(
        [...world.biomes].every((biome) => biome >= 0 && biome <= 255),
      ).toBe(true);
    }
  });

  it('measures cold and warm runs with injectable time and reports unavailable memory explicitly', async () => {
    let time = 0;
    let calls = 0;
    const result = await runBenchmark(
      { ...settings, width: 2048, height: 2048, passes: 10 },
      {
        metadata: {
          cpu: 'fixture CPU',
          os: 'fixture OS',
          browser: 'fixture browser',
          revision: 'fixture revision',
          date: '2026-12-25',
        },
        now: () => time,
        warmRuns: 3,
        run: () => {
          calls += 1;
          time += calls * 100;
          return Promise.resolve({
            world: calls,
            instrumentation: {
              workerWallTimeMs: calls * 100,
              mainThreadLongTasks: 0,
              traceArtifact: null,
              peakCombinedMemoryBytes: null,
              retainedReplayBytes: 0,
              retainedReplaySnapshots: 0,
              responsiveDuringCompute: true,
            },
          });
        },
      },
    );

    expect(calls).toBe(4);
    expect(result.metadata).toEqual({
      cpu: 'fixture CPU',
      os: 'fixture OS',
      browser: 'fixture browser',
      revision: 'fixture revision',
      date: '2026-12-25',
    });
    expect(result.cold.durationMs).toBe(100);
    expect(result.warmSamples.map((sample) => sample.durationMs)).toEqual([
      200, 300, 400,
    ]);
    expect(result.warmSamples).toHaveLength(3);
    expect(
      result.warmSamples.map(
        (sample) => sample.instrumentation.workerWallTimeMs,
      ),
    ).toEqual([200, 300, 400]);
    expect(benchmarkReviewTargets(result).warmCompute.status).toBe('pass');
    expect(benchmarkReviewTargets(result).memory.status).toBe('unavailable');
    expect(benchmarkReviewTargets(result).mainThreadLongTasks.status).toBe(
      'pass',
    );
    expect(benchmarkReviewTargets(result).replaySnapshots.status).toBe('pass');
  });

  it('marks insufficient warm samples and over-budget measurements distinctly', async () => {
    let time = 0;
    const settingsForBench = { ...settings, width: 2048, height: 2048 };
    const result = await runBenchmark(settingsForBench, {
      metadata: {
        cpu: 'test',
        os: 'test',
        browser: 'test',
        revision: 'test',
        date: '2026-12-25',
      },
      now: () => {
        time += 11_000;
        return time;
      },
      warmRuns: 2,
      run: () =>
        Promise.resolve({
          world: 1,
          instrumentation: {
            workerWallTimeMs: 11_000,
            mainThreadLongTasks: 2,
            traceArtifact: null,
            peakCombinedMemoryBytes: 600 * 1024 * 1024,
            retainedReplayBytes: 0,
            retainedReplaySnapshots: 2,
            responsiveDuringCompute: false,
          },
        }),
    });

    expect(benchmarkReviewTargets(result)).toEqual({
      warmCompute: { status: 'over-budget', observed: [11_000, 11_000] },
      memory: {
        status: 'over-budget',
        observed: [600 * 1024 * 1024, 600 * 1024 * 1024],
      },
      mainThreadLongTasks: { status: 'over-budget', observed: [2, 2] },
      replaySnapshots: { status: 'over-budget', observed: [2, 2] },
    });
  });

  it('marks fewer than three passing warm samples as insufficient', async () => {
    let time = 0;
    const result = await runBenchmark(settings, {
      metadata: {
        cpu: 'test',
        os: 'test',
        browser: 'test',
        revision: 'test',
        date: '2026-12-25',
      },
      now: () => {
        time += 100;
        return time;
      },
      warmRuns: 2,
      run: () =>
        Promise.resolve({
          world: 1,
          instrumentation: {
            workerWallTimeMs: 100,
            mainThreadLongTasks: 0,
            traceArtifact: null,
            peakCombinedMemoryBytes: 100,
            retainedReplayBytes: 0,
            retainedReplaySnapshots: 0,
            responsiveDuringCompute: true,
          },
        }),
    });

    expect(benchmarkReviewTargets(result)).toEqual({
      warmCompute: { status: 'insufficient', observed: [100, 100] },
      memory: { status: 'insufficient', observed: [100, 100] },
      mainThreadLongTasks: { status: 'insufficient', observed: [0, 0] },
      replaySnapshots: { status: 'insufficient', observed: [0, 0] },
    });
  });

  it('renders the passing and failing fixture diagnostic capture as HTML', async () => {
    const passing = await runAcceptance(fixtureAdapter(), settings);
    const failing = await runAcceptance(
      fixtureAdapter(createFixtureWorld({ seamDefect: true })),
      settings,
    );
    const capture = buildDiagnosticPage([
      { label: 'Controlled positive', report: passing },
      { label: 'Deliberate seam defect', report: failing },
    ]);

    expect(capture).toContain('Controlled positive');
    expect(capture).toContain('Deliberate seam defect');
    expect(capture).toContain('PASS');
    expect(capture).toContain('FAIL');
    expect(capture).toContain('seamContinuity: fail');
    expect(capture).toContain('Mean delivered rain');
    expect(capture).toContain('Controlled rain-shadow ratio');
    expect(capture).toContain('class="plots"');
    const evidenceDirectory = '/tmp/opencode/world-acceptance';
    await mkdir(evidenceDirectory, { recursive: true });
    await writeFile(`${evidenceDirectory}/diagnostics.html`, capture);
  });

  it('supports asynchronous adapters and propagates runner errors', async () => {
    const adapter = fixtureAdapter();
    const asynchronousAdapter = {
      ...adapter,
      run: () => Promise.resolve(createFixtureWorld()),
    };
    expect((await runAcceptance(asynchronousAdapter, settings)).accepted).toBe(
      true,
    );
    await expect(
      runAcceptance(
        { ...adapter, run: () => Promise.reject(new Error('cancelled')) },
        settings,
      ),
    ).rejects.toThrow('cancelled');
  });

  it('preserves all-land and all-water fixture extremes in summaries', async () => {
    const allLand = createFixtureWorld();
    const landOnly = {
      ...allLand,
      waterMask: new Uint8Array(allLand.waterMask.length),
    };
    const allWater = {
      ...allLand,
      waterMask: new Uint8Array(allLand.width * allLand.height).fill(1),
    };
    const landMetrics = (
      await runAcceptance(fixtureAdapter(landOnly), settings)
    ).metrics;
    const waterMetrics = (
      await runAcceptance(fixtureAdapter(allWater), settings)
    ).metrics;

    expect(landMetrics.landFraction).toBe(1);
    expect(landMetrics.waterFraction).toBe(0);
    expect(waterMetrics.landFraction).toBe(0);
    expect(waterMetrics.waterFraction).toBe(1);
  });
});
