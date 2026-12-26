export type PlaybackDirection = 1 | -1;

export type PlaybackFrame = {
  readonly pair: number;
  readonly direction: PlaybackDirection;
  readonly totalSoFar: Float32Array;
};

export type PlaybackSource = {
  readonly pull: (signal: AbortSignal) => Promise<PlaybackFrame | null>;
  readonly close: () => void;
};

export type RainPlaybackStatus =
  'final' | 'waiting' | 'showing' | 'paused' | 'ready' | 'complete' | 'error';

export type RainPlaybackState = {
  readonly status: RainPlaybackStatus;
  readonly frame: PlaybackFrame | null;
  readonly completed: number;
  readonly total: number;
  readonly progress: number;
  readonly error: string | null;
};

export type RainPlaybackOptions = {
  readonly source: PlaybackSource;
  readonly passes: number;
  readonly now: () => number;
  readonly onState: (state: RainPlaybackState) => void;
};

export type RainPlaybackController = {
  readonly play: () => void;
  readonly pause: () => void;
  readonly resume: () => void;
  readonly next: () => void;
  readonly restart: (source: PlaybackSource) => void;
  readonly showFinal: () => void;
  readonly setReducedMotion: (enabled: boolean) => void;
  readonly setVisible: (visible: boolean) => void;
  readonly tick: () => void;
  readonly close: () => void;
};

const holdMs = 500;

export function createRainPlayback(
  options: RainPlaybackOptions,
): RainPlaybackController {
  const total = options.passes * 2;
  let source = options.source;
  let generation = 0;
  let abortController: AbortController | null = null;
  let inFlight = false;
  let prefetched: PlaybackFrame | null = null;
  let frame: PlaybackFrame | null = null;
  let completed = 0;
  let status: RainPlaybackStatus = 'final';
  let error: string | null = null;
  let reducedMotion = false;
  let visible = true;
  let closed = false;
  let playing = false;
  let manualStepPending = false;
  let holdRemaining = holdMs;
  let lastTick = options.now();
  let sourceClosed = false;

  function publish(): void {
    options.onState({
      status,
      frame,
      completed,
      total,
      progress: total === 0 ? 100 : (completed / total) * 100,
      error,
    });
  }

  function closeSource(): void {
    if (!sourceClosed) {
      sourceClosed = true;
      source.close();
    }
  }

  function cancelPull(): void {
    generation++;
    abortController?.abort();
    abortController = null;
    inFlight = false;
    prefetched = null;
    closeSource();
  }

  function expected(pair: number, direction: PlaybackDirection): boolean {
    const expectedIndex = completed;
    const expectedPair = Math.floor(expectedIndex / 2) + 1;
    const expectedDirection: PlaybackDirection =
      expectedIndex % 2 === 0 ? 1 : -1;
    return pair === expectedPair && direction === expectedDirection;
  }

  function display(nextFrame: PlaybackFrame): void {
    frame = nextFrame;
    completed++;
    status = reducedMotion ? 'ready' : 'showing';
    holdRemaining = holdMs;
    lastTick = options.now();
    if (completed === total) {
      status = 'complete';
      playing = false;
      closeSource();
    } else if (reducedMotion) {
      playing = false;
    }
    manualStepPending = false;
    publish();
  }

  function fail(message: string): void {
    status = 'error';
    error = message;
    playing = false;
    manualStepPending = false;
    closeSource();
    publish();
  }

  function pullNext(): void {
    if (
      closed ||
      sourceClosed ||
      inFlight ||
      prefetched ||
      completed >= total
    ) {
      return;
    }
    inFlight = true;
    status = 'waiting';
    const requestGeneration = generation;
    const request = new AbortController();
    abortController = request;
    publish();
    void source.pull(request.signal).then(
      (result) => {
        if (closed || requestGeneration !== generation) {
          return;
        }
        inFlight = false;
        abortController = null;
        if (result === null) {
          fail(
            `Rainfall source ended after ${String(completed)} of ${String(total)} snapshots`,
          );
          return;
        }
        if (!expected(result.pair, result.direction)) {
          fail(
            `Unexpected rainfall snapshot ${String(result.pair)}/${String(result.direction)}`,
          );
          return;
        }
        if (manualStepPending && visible) {
          display(result);
        } else if (
          playing &&
          visible &&
          !reducedMotion &&
          (frame === null || holdRemaining === 0)
        ) {
          display(result);
        } else {
          prefetched = result;
          if (reducedMotion) {
            status = 'ready';
          } else {
            status = 'paused';
          }
          publish();
        }
      },
      (reason: unknown) => {
        if (closed || requestGeneration !== generation) {
          return;
        }
        inFlight = false;
        abortController = null;
        fail(reason instanceof Error ? reason.message : String(reason));
      },
    );
  }

  function advance(): void {
    if (prefetched) {
      const nextFrame = prefetched;
      prefetched = null;
      display(nextFrame);
      return;
    }
    pullNext();
  }

  function play(): void {
    if (closed || sourceClosed || status === 'complete') {
      return;
    }
    error = null;
    playing = true;
    manualStepPending = false;
    if (frame) {
      lastTick = options.now();
    }
    if (visible && !reducedMotion) {
      if (prefetched) {
        if (!frame) {
          advance();
        } else {
          status = 'showing';
          lastTick = options.now();
          publish();
        }
      } else {
        if (!frame) {
          pullNext();
        } else {
          status = 'showing';
          lastTick = options.now();
          publish();
        }
      }
    } else {
      status = 'paused';
      publish();
    }
  }

  function pause(): void {
    if (closed || !playing) {
      return;
    }
    if (status === 'showing') {
      holdRemaining = Math.max(0, holdRemaining - (options.now() - lastTick));
    }
    playing = false;
    status = 'paused';
    lastTick = options.now();
    publish();
  }

  function resume(): void {
    if (closed || status !== 'paused') {
      return;
    }
    play();
  }

  function next(): void {
    if (closed || sourceClosed || completed >= total || inFlight) {
      return;
    }
    playing = false;
    manualStepPending = true;
    if (prefetched) {
      advance();
      return;
    }
    pullNext();
  }

  function restart(nextSource: PlaybackSource): void {
    if (closed) {
      return;
    }
    cancelPull();
    source = nextSource;
    sourceClosed = false;
    frame = null;
    completed = 0;
    if (reducedMotion) {
      status = 'ready';
    } else {
      status = 'final';
    }
    error = null;
    playing = false;
    manualStepPending = false;
    holdRemaining = holdMs;
    lastTick = options.now();
    publish();
  }

  function showFinal(): void {
    if (closed) {
      return;
    }
    cancelPull();
    status = 'final';
    playing = false;
    manualStepPending = false;
    lastTick = options.now();
    publish();
  }

  function setReducedMotion(enabled: boolean): void {
    if (closed || reducedMotion === enabled) {
      return;
    }
    reducedMotion = enabled;
    if (enabled && playing) {
      pause();
    } else if (!enabled && status === 'ready') {
      status = frame ? 'paused' : 'final';
      publish();
    }
  }

  function setVisible(nextVisible: boolean): void {
    if (closed || visible === nextVisible) {
      return;
    }
    visible = nextVisible;
    if (!visible && playing) {
      if (status === 'showing') {
        holdRemaining = Math.max(0, holdRemaining - (options.now() - lastTick));
      }
      lastTick = options.now();
      status = 'paused';
      publish();
    } else if (visible && playing) {
      lastTick = options.now();
      if (prefetched && frame === null && !reducedMotion) {
        advance();
        return;
      }
      status = frame ? 'showing' : 'waiting';
      if (!frame) {
        pullNext();
      }
      publish();
    }
  }

  function tick(): void {
    if (
      closed ||
      !playing ||
      !visible ||
      reducedMotion ||
      status !== 'showing'
    ) {
      return;
    }
    const timestamp = options.now();
    const previous = lastTick;
    lastTick = timestamp;
    holdRemaining = Math.max(0, holdRemaining - (timestamp - previous));
    if (holdRemaining === 0 && completed < total) {
      advance();
    }
  }

  function close(): void {
    if (closed) {
      return;
    }
    cancelPull();
    closed = true;
    playing = false;
  }

  publish();
  return {
    play,
    pause,
    resume,
    next,
    restart,
    showFinal,
    setReducedMotion,
    setVisible,
    tick,
    close,
  };
}
