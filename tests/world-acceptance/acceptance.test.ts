import { mkdir, writeFile } from 'node:fs/promises';

import { describe, expect, it } from 'vitest';

import { benchmarkReviewTargets, runBenchmark } from './bench';
import { renderDiagnosticHtml as buildDiagnosticPage } from './diagnostics';
import { createFixtureWorld, fixtureAdapter } from './fixtures';
import { runAcceptance } from './harness';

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
        now: () => time,
        warmRuns: 3,
        run: () => {
          calls += 1;
          time += calls * 100;
          return Promise.resolve({
            world: calls,
            instrumentation: {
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
    expect(result.coldDurationMs).toBe(100);
    expect(result.warmDurationsMs).toEqual([200, 300, 400]);
    expect(benchmarkReviewTargets(result)).toEqual({
      warmComputeWithinTarget: true,
      memoryWithinTarget: null,
      noMainThreadLongTasks: true,
      atMostOnePrefetchedSnapshot: true,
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
