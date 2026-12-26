import type {
  ClientCommand,
  Direction,
  ReplayFrame,
  WorkerResponse,
} from '../../core/runtime/protocol';
import { isWorkerResponse } from '../../core/runtime/protocol';

export type WorldWorkerPort<TSettings> = {
  addEventListener(type: string, listener: EventListener): void;
  removeEventListener(type: string, listener: EventListener): void;
  postMessage(
    message: ClientCommand<TSettings>,
    transfer?: Transferable[],
  ): void;
  terminate(): void;
};

export type ReplaySource = {
  readonly id: number;
  pull(signal: AbortSignal): Promise<ReplayFrame | null>;
  close(): void;
};

type ActiveJob<TSettings, TFields> = {
  readonly worker: WorldWorkerPort<TSettings>;
  readonly id: number;
  readonly kind: 'compute' | 'replay';
  readonly cleanup: () => void;
  readonly onProgress?: (stage: string) => void;
  readonly onFrame?: (frame: ReplayFrame) => void;
  readonly onError?: (error: Error) => void;
  readonly resolveCompute?: (fields: TFields | undefined) => void;
  readonly rejectCompute?: (error: Error) => void;
  readonly resolveSource?: (source: ReplaySource | undefined) => void;
  resolvePull: ((frame: ReplayFrame | null) => void) | undefined;
  rejectPull: ((error: Error) => void) | undefined;
  removeAbortListener: (() => void) | undefined;
  pendingPull: boolean;
  resultReceived: boolean;
  replayDone: boolean;
  sourceClosed: boolean;
  expectedPair: number;
  expectedDirection: Direction;
};

type PendingJob<TSettings, TFields> = {
  readonly id: number;
  readonly kind: 'compute' | 'replay';
  readonly settings: TSettings;
  readonly onProgress?: (stage: string) => void;
  readonly onFrame?: (frame: ReplayFrame) => void;
  readonly onError?: (error: Error) => void;
  readonly resolveCompute?: (fields: TFields | undefined) => void;
  readonly rejectCompute?: (error: Error) => void;
  readonly resolveSource?: (source: ReplaySource | undefined) => void;
};

export type WorldClient<TSettings, TFields> = {
  compute(
    settings: TSettings,
    onProgress?: (stage: string) => void,
  ): Promise<TFields | undefined>;
  openReplay(
    settings: TSettings,
    onError?: (error: Error) => void,
  ): Promise<ReplaySource | undefined>;
  startReplay(
    settings: TSettings,
    onFrame: (frame: ReplayFrame) => void,
    onError?: (error: Error) => void,
  ): Promise<number | undefined>;
  pullReplay(): void;
  cancel(): void;
  dispose(): void;
};

function toError(error: unknown, fallback: string): Error {
  return error instanceof Error ? error : new Error(fallback);
}

function errorFromResponse<TFields>(
  response: WorkerResponse<TFields> & { readonly type: 'error' },
): Error {
  return new Error(response.message);
}

export function createWorldClient<TSettings, TFields>(
  createWorker: () => WorldWorkerPort<TSettings>,
): WorldClient<TSettings, TFields> {
  let sequence = 0;
  let active: ActiveJob<TSettings, TFields> | undefined;
  let availableWorker: WorldWorkerPort<TSettings> | undefined;
  let pending: PendingJob<TSettings, TFields> | undefined;
  let flushQueued = false;
  let disposed = false;

  function settlePull(
    job: ActiveJob<TSettings, TFields>,
    frame: ReplayFrame | null,
  ): void {
    job.removeAbortListener?.();
    job.removeAbortListener = undefined;
    job.pendingPull = false;
    job.resolvePull?.(frame);
    job.resolvePull = undefined;
    job.rejectPull = undefined;
  }

  function cancelActive(): void {
    if (!active) {
      return;
    }
    const job = active;
    active = undefined;
    job.cleanup();
    job.worker.terminate();
    job.resolveCompute?.(undefined);
    job.resolveSource?.(undefined);
    if (job.pendingPull) {
      settlePull(job, null);
    }
  }

  function cancelPending(): void {
    if (!pending) {
      return;
    }
    pending.resolveCompute?.(undefined);
    pending.resolveSource?.(undefined);
    pending = undefined;
  }

  function closeJob(
    job: ActiveJob<TSettings, TFields>,
    keepWorker: boolean,
  ): void {
    active = undefined;
    job.cleanup();
    if (keepWorker && !disposed) {
      availableWorker = job.worker;
    } else {
      job.worker.terminate();
    }
  }

  function failJob(job: ActiveJob<TSettings, TFields>, error: Error): void {
    closeJob(job, false);
    if (!job.resultReceived) {
      job.rejectCompute?.(error);
    }
    job.resolveSource?.(undefined);
    if (job.pendingPull) {
      job.removeAbortListener?.();
      job.removeAbortListener = undefined;
      job.pendingPull = false;
      job.rejectPull?.(error);
      job.resolvePull = undefined;
      job.rejectPull = undefined;
    }
    job.onError?.(error);
  }

  function closeReplay(job: ActiveJob<TSettings, TFields>): void {
    job.sourceClosed = true;
    if (active === job) {
      cancelActive();
    }
  }

  function readReplay(
    job: ActiveJob<TSettings, TFields>,
    signal: AbortSignal,
  ): Promise<ReplayFrame | null> {
    if (
      signal.aborted ||
      job.sourceClosed ||
      job.replayDone ||
      active !== job
    ) {
      return Promise.resolve(null);
    }
    if (job.pendingPull) {
      return Promise.resolve(null);
    }
    return new Promise((resolve, reject) => {
      job.pendingPull = true;
      job.resolvePull = resolve;
      job.rejectPull = reject;
      function onAbort(): void {
        closeReplay(job);
      }
      signal.addEventListener('abort', onAbort, { once: true });
      job.removeAbortListener = function removeAbortListener(): void {
        signal.removeEventListener('abort', onAbort);
      };
      try {
        job.worker.postMessage({
          type: 'pull',
          id: job.id,
        } satisfies ClientCommand<TSettings>);
      } catch (error) {
        failJob(job, toError(error, 'World worker pull failed'));
      }
    });
  }

  function acceptMessage(
    job: ActiveJob<TSettings, TFields>,
    response: WorkerResponse<TFields>,
  ): void {
    if (active !== job || response.id !== job.id) {
      return;
    }
    if (response.type === 'progress') {
      if (job.kind === 'compute') {
        job.onProgress?.(response.stage);
      }
      return;
    }
    if (response.type === 'result') {
      if (job.kind === 'compute') {
        job.resultReceived = true;
        job.resolveCompute?.(response.fields);
      }
      return;
    }
    if (response.type === 'frame') {
      if (job.kind !== 'replay' || !job.pendingPull) {
        return;
      }
      if (
        response.pair !== job.expectedPair ||
        response.direction !== job.expectedDirection
      ) {
        failJob(
          job,
          new Error('World worker sent an out-of-order replay frame'),
        );
        return;
      }
      const frame: ReplayFrame = {
        pair: response.pair,
        direction: response.direction,
        totalSoFar: response.totalSoFar,
      };
      settlePull(job, frame);
      if (job.expectedDirection === 1) {
        job.expectedDirection = -1;
      } else {
        job.expectedDirection = 1;
        job.expectedPair++;
      }
      job.onFrame?.(frame);
      return;
    }
    if (response.type === 'error') {
      failJob(job, errorFromResponse(response));
      return;
    }
    if (job.kind === 'compute') {
      if (!job.resultReceived) {
        failJob(job, new Error('World worker completed without a result'));
        return;
      }
      closeJob(job, true);
      return;
    }
    job.replayDone = true;
    if (job.pendingPull) {
      settlePull(job, null);
    }
    closeJob(job, true);
  }

  function startJob(job: PendingJob<TSettings, TFields>): void {
    let worker: WorldWorkerPort<TSettings>;
    try {
      worker = availableWorker ?? createWorker();
      availableWorker = undefined;
    } catch (error) {
      const failure = toError(error, 'World worker could not be created');
      job.rejectCompute?.(failure);
      job.resolveSource?.(undefined);
      job.onError?.(failure);
      return;
    }

    function onMessage(event: Event): void {
      if (
        active?.worker === worker &&
        'data' in event &&
        isWorkerResponse<TFields>(event.data)
      ) {
        acceptMessage(active, event.data);
      }
    }
    function onError(): void {
      if (active?.worker === worker) {
        failJob(active, new Error('World worker failed'));
      }
    }
    function onMessageError(): void {
      if (active?.worker === worker) {
        failJob(active, new Error('World worker message failed'));
      }
    }
    function cleanup(): void {
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
      worker.removeEventListener('messageerror', onMessageError);
    }
    const current: ActiveJob<TSettings, TFields> = {
      worker,
      id: job.id,
      kind: job.kind,
      cleanup,
      ...(job.onProgress ? { onProgress: job.onProgress } : {}),
      ...(job.onFrame ? { onFrame: job.onFrame } : {}),
      ...(job.onError ? { onError: job.onError } : {}),
      ...(job.resolveCompute ? { resolveCompute: job.resolveCompute } : {}),
      ...(job.rejectCompute ? { rejectCompute: job.rejectCompute } : {}),
      ...(job.resolveSource ? { resolveSource: job.resolveSource } : {}),
      resolvePull: undefined,
      rejectPull: undefined,
      removeAbortListener: undefined,
      pendingPull: false,
      resultReceived: false,
      replayDone: false,
      sourceClosed: false,
      expectedPair: 1,
      expectedDirection: 1,
    };
    active = current;
    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
    worker.addEventListener('messageerror', onMessageError);
    try {
      worker.postMessage({
        type: 'start',
        id: job.id,
        kind: job.kind,
        settings: job.settings,
      } satisfies ClientCommand<TSettings>);
      if (job.kind === 'replay') {
        job.resolveSource?.({
          id: job.id,
          pull(signal) {
            return readReplay(current, signal);
          },
          close() {
            closeReplay(current);
          },
        });
      }
    } catch (error) {
      failJob(current, toError(error, 'World worker request failed'));
    }
  }

  function schedule(job: PendingJob<TSettings, TFields>): void {
    if (disposed) {
      job.resolveCompute?.(undefined);
      job.resolveSource?.(undefined);
      return;
    }
    cancelActive();
    cancelPending();
    pending = job;
    if (!flushQueued) {
      flushQueued = true;
      queueMicrotask(() => {
        flushQueued = false;
        const latest = pending;
        pending = undefined;
        if (latest) {
          startJob(latest);
        }
      });
    }
  }

  function compute(
    settings: TSettings,
    onProgress?: (stage: string) => void,
  ): Promise<TFields | undefined> {
    return new Promise((resolve, reject) => {
      sequence++;
      schedule({
        id: sequence,
        kind: 'compute',
        settings,
        ...(onProgress ? { onProgress } : {}),
        resolveCompute: resolve,
        rejectCompute: reject,
      });
    });
  }

  function requestReplay(
    settings: TSettings,
    onFrame?: (frame: ReplayFrame) => void,
    onError?: (error: Error) => void,
  ): Promise<ReplaySource | undefined> {
    return new Promise((resolve) => {
      sequence++;
      schedule({
        id: sequence,
        kind: 'replay',
        settings,
        ...(onFrame ? { onFrame } : {}),
        ...(onError ? { onError } : {}),
        resolveSource: resolve,
      });
    });
  }

  function openReplay(
    settings: TSettings,
    onError?: (error: Error) => void,
  ): Promise<ReplaySource | undefined> {
    return requestReplay(settings, undefined, onError);
  }

  async function startReplay(
    settings: TSettings,
    onFrame: (frame: ReplayFrame) => void,
    onError?: (error: Error) => void,
  ): Promise<number | undefined> {
    const source = await requestReplay(settings, onFrame, onError);
    return source?.id;
  }

  function pullReplay(): void {
    if (active?.kind !== 'replay' || active.pendingPull) {
      return;
    }
    const source = active;
    void readReplay(source, new AbortController().signal).catch(
      () => undefined,
    );
  }

  function cancel(): void {
    cancelPending();
    cancelActive();
  }

  function dispose(): void {
    if (disposed) {
      return;
    }
    disposed = true;
    cancelPending();
    cancelActive();
    availableWorker?.terminate();
    availableWorker = undefined;
  }

  return { compute, openReplay, startReplay, pullReplay, cancel, dispose };
}
