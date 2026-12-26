import type { ClientCommand, ReplayFrame, WorkerResponse } from './protocol';
import { ownFloat32Array } from './protocol';

export type WorkerHandlerPort<TFields> = {
  postMessage(
    message: WorkerResponse<TFields>,
    transfer?: Transferable[],
  ): void;
};

export type WorkerRunners<TSettings, TFields> = {
  compute(
    settings: TSettings,
    checkpoint: () => void,
    progress: (stage: string) => void,
  ): TFields | Promise<TFields>;
  replay(
    settings: TSettings,
    checkpoint: () => void,
  ): Iterator<ReplayFrame> | AsyncIterator<ReplayFrame>;
  transferables(fields: TFields): readonly Transferable[];
};

type ActiveJob = {
  readonly id: number;
  readonly kind: 'compute' | 'replay';
  cancelled: boolean;
  pendingPull: boolean;
  iterator?: Iterator<ReplayFrame> | AsyncIterator<ReplayFrame>;
  expectedPair: number;
  expectedDirection: 1 | -1;
};

class CancelledJob extends Error {}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Worker job failed';
}

function checkpointFor(job: ActiveJob): () => void {
  return (): void => {
    checkpoint(job);
  };
}

function checkpoint(job: ActiveJob): void {
  if (!job.cancelled) {
    return;
  }
  throw new CancelledJob();
}

export function createWorkerHandler<TSettings, TFields>(
  port: WorkerHandlerPort<TFields>,
  runners: WorkerRunners<TSettings, TFields>,
): (command: ClientCommand<TSettings>) => void {
  let active: ActiveJob | undefined;

  function isCurrent(job: ActiveJob): boolean {
    return active === job && !job.cancelled;
  }

  function postError(job: ActiveJob, error: unknown): void {
    if (!isCurrent(job)) {
      return;
    }
    try {
      port.postMessage({
        type: 'error',
        id: job.id,
        message: errorMessage(error),
      });
    } catch {
      // The client also listens for worker-level message errors.
    }
    active = undefined;
  }

  async function runCompute(
    job: ActiveJob,
    settings: TSettings,
  ): Promise<void> {
    try {
      const fields = await runners.compute(
        settings,
        checkpointFor(job),
        (stage) => {
          if (isCurrent(job)) {
            port.postMessage({ type: 'progress', id: job.id, stage });
          }
        },
      );
      checkpoint(job);
      port.postMessage({ type: 'result', id: job.id, fields }, [
        ...runners.transferables(fields),
      ]);
      if (isCurrent(job)) {
        port.postMessage({ type: 'complete', id: job.id });
        active = undefined;
      }
    } catch (error) {
      if (!(error instanceof CancelledJob)) {
        postError(job, error);
      }
    }
  }

  async function runReplayPull(job: ActiveJob): Promise<void> {
    if (!job.iterator || job.pendingPull || !isCurrent(job)) {
      return;
    }
    job.pendingPull = true;
    try {
      const next = await job.iterator.next();
      checkpoint(job);
      if (next.done) {
        port.postMessage({ type: 'complete', id: job.id });
        active = undefined;
        return;
      }
      const frame = next.value;
      if (
        frame.pair !== job.expectedPair ||
        frame.direction !== job.expectedDirection
      ) {
        throw new Error('Replay frame order is invalid');
      }
      const owned = ownFloat32Array(frame.totalSoFar, false);
      port.postMessage(
        {
          type: 'frame',
          id: job.id,
          pair: frame.pair,
          direction: frame.direction,
          totalSoFar: owned.value,
        },
        [...owned.transfer],
      );
      if (job.expectedDirection === 1) {
        job.expectedDirection = -1;
      } else {
        job.expectedDirection = 1;
        job.expectedPair++;
      }
    } catch (error) {
      if (!(error instanceof CancelledJob)) {
        postError(job, error);
      }
    } finally {
      job.pendingPull = false;
    }
  }

  function startReplay(job: ActiveJob, settings: TSettings): void {
    try {
      job.iterator = runners.replay(settings, checkpointFor(job));
      checkpoint(job);
    } catch (error) {
      postError(job, error);
    }
  }

  return function handle(command: ClientCommand<TSettings>): void {
    if (command.type === 'cancel') {
      if (active?.id === command.id) {
        active.cancelled = true;
        active = undefined;
      }
      return;
    }
    if (command.type === 'pull') {
      if (active?.id === command.id && active.kind === 'replay') {
        void runReplayPull(active);
      }
      return;
    }

    if (active) {
      active.cancelled = true;
    }
    const job: ActiveJob = {
      id: command.id,
      kind: command.kind,
      cancelled: false,
      pendingPull: false,
      expectedPair: 1,
      expectedDirection: 1,
    };
    active = job;
    if (command.kind === 'compute') {
      void runCompute(job, command.settings);
    } else {
      startReplay(job, command.settings);
    }
  };
}
