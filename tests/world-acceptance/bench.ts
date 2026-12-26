import type { WorldSettings } from './contracts';

export type BenchmarkInstrumentation = {
  readonly workerWallTimeMs?: number;
  readonly mainThreadLongTasks: number | null;
  readonly traceArtifact: string | null;
  readonly peakCombinedMemoryBytes: number | null;
  readonly retainedReplayBytes: number | null;
  readonly retainedReplaySnapshots: number | null;
  readonly responsiveDuringCompute: boolean | null;
};

export type BenchmarkRun<World> = {
  readonly world: World;
  readonly instrumentation: BenchmarkInstrumentation;
};

export type BenchmarkResult = {
  readonly settings: WorldSettings;
  readonly coldDurationMs: number;
  readonly warmDurationsMs: readonly number[];
  readonly instrumentation: BenchmarkInstrumentation;
};

export type BenchmarkOptions<World> = {
  readonly run: (settings: WorldSettings) => Promise<BenchmarkRun<World>>;
  readonly now: () => number;
  readonly warmRuns: number;
};

export async function runBenchmark<World>(
  settings: WorldSettings,
  options: BenchmarkOptions<World>,
): Promise<BenchmarkResult> {
  let instrumentation: BenchmarkInstrumentation = {
    mainThreadLongTasks: null,
    traceArtifact: null,
    peakCombinedMemoryBytes: null,
    retainedReplayBytes: null,
    retainedReplaySnapshots: null,
    responsiveDuringCompute: null,
  };
  async function measure(): Promise<number> {
    const start = options.now();
    const result = await options.run(settings);
    const duration = options.now() - start;
    instrumentation = result.instrumentation;
    return duration;
  }
  const coldDurationMs = await measure();
  const warmDurationsMs: number[] = [];
  for (let index = 0; index < options.warmRuns; index += 1) {
    warmDurationsMs.push(await measure());
  }
  return { settings, coldDurationMs, warmDurationsMs, instrumentation };
}

export function benchmarkReviewTargets(result: BenchmarkResult): {
  readonly warmComputeWithinTarget: boolean | null;
  readonly memoryWithinTarget: boolean | null;
  readonly noMainThreadLongTasks: boolean | null;
  readonly atMostOnePrefetchedSnapshot: boolean | null;
} {
  const warm =
    result.warmDurationsMs.length === 0
      ? null
      : result.warmDurationsMs.every((duration) => duration <= 10_000);
  const memory =
    result.instrumentation.peakCombinedMemoryBytes === null
      ? null
      : result.instrumentation.peakCombinedMemoryBytes <= 512 * 1024 * 1024;
  const longTasks =
    result.instrumentation.mainThreadLongTasks === null
      ? null
      : result.instrumentation.mainThreadLongTasks === 0;
  const snapshots =
    result.instrumentation.retainedReplaySnapshots === null
      ? null
      : result.instrumentation.retainedReplaySnapshots <= 1;
  return {
    warmComputeWithinTarget: warm,
    memoryWithinTarget: memory,
    noMainThreadLongTasks: longTasks,
    atMostOnePrefetchedSnapshot: snapshots,
  };
}
