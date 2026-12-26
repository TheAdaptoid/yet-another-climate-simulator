import type { WorldSettings } from './contracts';

export type BenchmarkMetadata = {
  readonly cpu: string;
  readonly os: string;
  readonly browser: string;
  readonly revision: string;
  readonly date: string;
};

export type BenchmarkInstrumentation = {
  readonly workerWallTimeMs: number | null;
  readonly mainThreadLongTasks: number | null;
  readonly traceArtifact: string | null;
  readonly peakCombinedMemoryBytes: number | null;
  readonly retainedReplayBytes: number | null;
  readonly retainedReplaySnapshots: number | null;
  readonly responsiveDuringCompute: boolean | null;
};

export type BenchmarkSample<World> = {
  readonly world: World;
  readonly durationMs: number;
  readonly instrumentation: BenchmarkInstrumentation;
};

export type BenchmarkResult<World = unknown> = {
  readonly metadata: BenchmarkMetadata;
  readonly settings: WorldSettings;
  readonly cold: BenchmarkSample<World>;
  readonly warmSamples: readonly BenchmarkSample<World>[];
};

export type BenchmarkOptions<World> = {
  readonly metadata: BenchmarkMetadata;
  readonly run: (
    settings: WorldSettings,
  ) => Promise<{
    readonly world: World;
    readonly instrumentation: BenchmarkInstrumentation;
  }>;
  readonly now: () => number;
  readonly warmRuns: number;
};

export async function runBenchmark<World>(
  settings: WorldSettings,
  options: BenchmarkOptions<World>,
): Promise<BenchmarkResult<World>> {
  async function measure(): Promise<BenchmarkSample<World>> {
    const start = options.now();
    const result = await options.run(settings);
    const durationMs = options.now() - start;
    return { ...result, durationMs };
  }
  const cold = await measure();
  const warmSamples: BenchmarkSample<World>[] = [];
  for (let index = 0; index < options.warmRuns; index += 1) {
    warmSamples.push(await measure());
  }
  return { metadata: options.metadata, settings, cold, warmSamples };
}

export type BenchmarkAssessment = {
  readonly status: 'pass' | 'insufficient' | 'unavailable' | 'over-budget';
  readonly observed: readonly number[];
};

export type BenchmarkReview = {
  readonly warmCompute: BenchmarkAssessment;
  readonly memory: BenchmarkAssessment;
  readonly mainThreadLongTasks: BenchmarkAssessment;
  readonly replaySnapshots: BenchmarkAssessment;
};

export function benchmarkReviewTargets<World>(
  result: BenchmarkResult<World>,
): BenchmarkReview {
  const workerDurationSamples = result.warmSamples.map(
    (sample) => sample.instrumentation.workerWallTimeMs,
  );
  const memorySamples = result.warmSamples.map(
    (sample) => sample.instrumentation.peakCombinedMemoryBytes,
  );
  const longTaskSamples = result.warmSamples.map(
    (sample) => sample.instrumentation.mainThreadLongTasks,
  );
  const snapshotSamples = result.warmSamples.map(
    (sample) => sample.instrumentation.retainedReplaySnapshots,
  );
  return {
    warmCompute: assess(
      workerDurationSamples,
      workerDurationSamples.length < 3,
      10_000,
    ),
    memory: assess(memorySamples, memorySamples.length < 3, 512 * 1024 * 1024),
    mainThreadLongTasks: assess(longTaskSamples, longTaskSamples.length < 3, 0),
    replaySnapshots: assess(snapshotSamples, snapshotSamples.length < 3, 1),
  };
}

function assess(
  samples: readonly (number | null)[],
  insufficientSamples: boolean,
  budget: number,
): BenchmarkAssessment {
  const observed = samples.filter(
    (sample): sample is number => sample !== null,
  );
  if (observed.some((sample) => sample > budget)) {
    return { status: 'over-budget', observed };
  }
  if (insufficientSamples) {
    return { status: 'insufficient', observed };
  }
  if (observed.length !== samples.length) {
    return { status: 'unavailable', observed };
  }
  return { status: 'pass', observed };
}
