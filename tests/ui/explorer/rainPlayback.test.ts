import { expect, test, vi } from 'vitest';

import type {
  PlaybackFrame,
  PlaybackSource,
  RainPlaybackState,
} from '../../../src/ui/explorer/rainPlayback';
import { createRainPlayback } from '../../../src/ui/explorer/rainPlayback';

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
};

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = noop;
  let reject: (reason: unknown) => void = noop;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function noop(): void {
  return undefined;
}

function frame(pair: number, direction: 1 | -1, value: number): PlaybackFrame {
  return { pair, direction, totalSoFar: new Float32Array([value, value + 1]) };
}

function sequenceSource(
  frames: PlaybackFrame[],
): PlaybackSource & { pulls: number; closed: number } {
  let index = 0;
  const source: PlaybackSource & { pulls: number; closed: number } = {
    pulls: 0,
    closed: 0,
    pull: () => {
      const selected = frames[index];
      index++;
      source.pulls++;
      return Promise.resolve(selected ?? null);
    },
    close: () => {
      source.closed++;
    },
  };
  return source;
}

function controlledSource(): PlaybackSource & {
  requests: Deferred<PlaybackFrame | null>[];
  signals: AbortSignal[];
  closed: number;
} {
  const source: PlaybackSource & {
    requests: Deferred<PlaybackFrame | null>[];
    signals: AbortSignal[];
    closed: number;
  } = {
    requests: [],
    signals: [],
    closed: 0,
    pull(signal) {
      const request = deferred<PlaybackFrame | null>();
      source.requests.push(request);
      source.signals.push(signal);
      return request.promise;
    },
    close() {
      source.closed++;
    },
  };
  return source;
}

function harness(
  source: PlaybackSource,
  passes = 1,
): {
  getState: () => RainPlaybackState;
  now: { value: number };
  controller: ReturnType<typeof createRainPlayback>;
  onState: ReturnType<typeof vi.fn>;
} {
  const now = { value: 0 };
  let state: RainPlaybackState | undefined;
  const onState = vi.fn((nextState: RainPlaybackState) => {
    state = nextState;
  });
  const controller = createRainPlayback({
    source,
    passes,
    now: () => now.value,
    onState,
  });
  return {
    now,
    controller,
    onState,
    getState: () => {
      if (!state) {
        throw new Error('state was not published');
      }
      return state;
    },
  };
}

async function flushPromises(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

test('starts final and only pulls after explicit play', async () => {
  const source = sequenceSource([frame(1, 1, 2), frame(1, -1, 4)]);
  const { controller, getState } = harness(source);

  expect(getState().status).toBe('final');
  expect(source.pulls).toBe(0);
  controller.play();
  await flushPromises();

  expect(getState().frame).toEqual(frame(1, 1, 2));
  expect(getState().status).toBe('showing');
  expect(getState().completed).toBe(1);
  expect(getState().total).toBe(2);
  expect(getState().progress).toBe(50);
  expect(source.pulls).toBe(1);
});

test('advances through expected pair directions and completes exactly', async () => {
  const frames = [
    frame(1, 1, 1),
    frame(1, -1, 2),
    frame(2, 1, 3),
    frame(2, -1, 4),
  ];
  const source = sequenceSource(frames);
  const { controller, getState, now } = harness(source, 2);
  controller.play();

  for (const expectedFrame of frames) {
    await flushPromises();
    expect(getState().frame).toEqual(expectedFrame);
    now.value += 500;
    controller.tick();
  }
  await flushPromises();

  expect(getState().completed).toBe(4);
  expect(getState().progress).toBe(100);
  expect(getState().status).toBe('complete');
  expect(getState().frame).toEqual(frames[3]);
  expect(source.closed).toBe(1);
  expect(source.pulls).toBe(4);
});

test('completion closes the source once across restart and final close', async () => {
  const completedSource = sequenceSource([frame(1, 1, 1), frame(1, -1, 2)]);
  const replacement = sequenceSource([frame(1, 1, 3), frame(1, -1, 4)]);
  const { controller, now } = harness(completedSource);
  controller.play();
  await flushPromises();
  now.value = 500;
  controller.tick();
  await flushPromises();

  expect(completedSource.closed).toBe(1);
  expect(completedSource.pulls).toBe(2);
  controller.restart(replacement);
  controller.close();

  expect(completedSource.closed).toBe(1);
  expect(completedSource.pulls).toBe(2);
  expect(replacement.closed).toBe(1);
});

test('pause preserves partial hold and resume uses only the remaining time', async () => {
  const source = sequenceSource([frame(1, 1, 1), frame(1, -1, 2)]);
  const { controller, getState, now } = harness(source);
  controller.play();
  await flushPromises();
  now.value = 200;
  controller.pause();
  now.value = 1200;
  controller.resume();
  controller.tick();

  expect(getState().frame?.direction).toBe(1);
  expect(getState().completed).toBe(1);
  now.value = 1499;
  controller.tick();
  expect(getState().frame?.direction).toBe(1);
  now.value = 1500;
  controller.tick();
  await flushPromises();
  expect(getState().frame?.direction).toBe(-1);
});

test('resume at the start of a hold establishes a fresh timestamp anchor', async () => {
  const source = sequenceSource([frame(1, 1, 1), frame(1, -1, 2)]);
  const { controller, getState, now } = harness(source);
  controller.play();
  await flushPromises();
  controller.pause();
  controller.resume();
  now.value = 499;
  controller.tick();
  expect(getState().completed).toBe(1);
  now.value = 500;
  controller.tick();
  await flushPromises();

  expect(getState().frame?.direction).toBe(-1);
});

test('reduced motion pauses and next advances one completed snapshot', async () => {
  const source = sequenceSource([
    frame(1, 1, 1),
    frame(1, -1, 2),
    frame(2, 1, 3),
  ]);
  const { controller, getState, now } = harness(source, 2);
  controller.play();
  await flushPromises();
  controller.setReducedMotion(true);
  expect(getState().status).toBe('paused');

  controller.next();
  await flushPromises();
  expect(getState().frame?.direction).toBe(-1);
  expect(getState().completed).toBe(2);
  now.value += 5000;
  controller.tick();
  expect(getState().completed).toBe(2);

  controller.next();
  await flushPromises();
  expect(getState().frame?.pair).toBe(2);
  expect(getState().completed).toBe(3);
});

test('play with reduced motion enabled remains paused until manual next', async () => {
  const source = sequenceSource([frame(1, 1, 1), frame(1, -1, 2)]);
  const { controller, getState } = harness(source);
  controller.setReducedMotion(true);
  controller.play();
  await flushPromises();

  expect(getState().status).toBe('paused');
  expect(source.pulls).toBe(0);
  controller.next();
  await flushPromises();
  expect(getState().frame?.direction).toBe(1);
});

test('suspends timing on hidden document and resets anchor on return', async () => {
  const source = sequenceSource([frame(1, 1, 1), frame(1, -1, 2)]);
  const { controller, getState, now } = harness(source);
  controller.play();
  await flushPromises();
  now.value = 100;
  controller.setVisible(false);
  now.value = 5000;
  controller.tick();
  expect(getState().completed).toBe(1);

  controller.setVisible(true);
  controller.tick();
  expect(getState().completed).toBe(1);
  now.value = 5500;
  controller.tick();
  await flushPromises();
  expect(getState().frame?.direction).toBe(-1);
});

test('early null is recoverable error and null after final expected frame completes', async () => {
  const earlySource = sequenceSource([frame(1, 1, 1)]);
  const early = harness(earlySource, 2);
  early.controller.play();
  await flushPromises();
  early.now.value = 500;
  early.controller.tick();
  await flushPromises();
  expect(early.getState().status).toBe('error');
  expect(early.getState().completed).toBe(1);
  expect(earlySource.closed).toBe(1);

  const completeSource = sequenceSource([frame(1, 1, 1), frame(1, -1, 2)]);
  const complete = harness(completeSource);
  complete.controller.play();
  await flushPromises();
  complete.now.value = 500;
  complete.controller.tick();
  await flushPromises();
  complete.now.value = 1000;
  complete.controller.tick();
  await flushPromises();
  expect(complete.getState().status).toBe('complete');
  expect(complete.getState().completed).toBe(2);
  expect(completeSource.closed).toBe(1);
});

test('restart aborts old pull and late result cannot replace current run', async () => {
  const oldSource = controlledSource();
  const newSource = sequenceSource([frame(1, 1, 8), frame(1, -1, 9)]);
  const { controller, getState } = harness(oldSource);
  controller.play();
  expect(oldSource.requests).toHaveLength(1);
  controller.restart(newSource);
  expect(oldSource.signals[0]?.aborted).toBe(true);
  expect(oldSource.closed).toBe(1);
  controller.play();
  await flushPromises();
  oldSource.requests[0]?.resolve(frame(1, 1, 1));
  await flushPromises();

  expect(getState().frame).toEqual(frame(1, 1, 8));
  expect(getState().completed).toBe(1);
});

test('late rejection from an aborted source is ignored', async () => {
  const oldSource = controlledSource();
  const { controller, getState } = harness(oldSource);
  controller.play();
  controller.restart(sequenceSource([frame(1, 1, 8)]));
  oldSource.requests[0]?.reject(new Error('stale error'));
  await flushPromises();

  expect(getState().status).toBe('final');
  expect(getState().error).toBeNull();
});

test('show final aborts pending pull and close suppresses later publication', async () => {
  const source = controlledSource();
  const { controller, getState, onState } = harness(source);
  controller.play();
  controller.showFinal();
  expect(source.signals[0]?.aborted).toBe(true);
  expect(getState().status).toBe('final');
  const publicationCount = onState.mock.calls.length;
  source.requests[0]?.resolve(frame(1, 1, 1));
  await flushPromises();
  expect(onState.mock.calls).toHaveLength(publicationCount);

  controller.close();
  expect(source.closed).toBe(1);
  controller.play();
  expect(onState.mock.calls).toHaveLength(publicationCount);
});

test('rejected source pull publishes recoverable error', async () => {
  const source = controlledSource();
  const { controller, getState } = harness(source);
  controller.play();
  source.requests[0]?.reject(new Error('fixture failure'));
  await flushPromises();

  expect(getState().status).toBe('error');
  expect(getState().completed).toBe(0);
  expect(getState().error).toBe('fixture failure');
  expect(source.closed).toBe(1);
  controller.play();
  controller.next();
  await flushPromises();
  expect(source.requests).toHaveLength(1);
  expect(getState().status).toBe('error');
});

test('non-Error pull rejection is converted to readable error text', async () => {
  const source = controlledSource();
  const { controller, getState } = harness(source);
  controller.play();
  source.requests[0]?.reject('fixture failure');
  await flushPromises();

  expect(getState().status).toBe('error');
  expect(getState().error).toBe('fixture failure');
});

test('manual next during reduced motion cannot auto-advance after the hold', async () => {
  const source = sequenceSource([frame(1, 1, 1), frame(1, -1, 2)]);
  const { controller, getState, now } = harness(source);
  controller.setReducedMotion(true);
  controller.next();
  await flushPromises();
  expect(getState().frame?.direction).toBe(1);
  now.value = 9000;
  controller.tick();
  expect(getState().completed).toBe(1);
});

test('rejects malformed frame order without changing displayed progress', async () => {
  const source = sequenceSource([frame(2, -1, 5)]);
  const { controller, getState } = harness(source, 2);
  controller.play();
  await flushPromises();

  expect(getState().status).toBe('error');
  expect(getState().completed).toBe(0);
  expect(getState().error).toContain('Unexpected rainfall snapshot');
});

test('pausing a pending pull and resuming displays its prefetched frame', async () => {
  const source = controlledSource();
  const { controller, getState } = harness(source);
  controller.play();
  controller.pause();
  source.requests[0]?.resolve(frame(1, 1, 3));
  await flushPromises();
  expect(getState().status).toBe('paused');
  expect(getState().frame).toBeNull();

  controller.resume();
  expect(getState().frame?.direction).toBe(1);
  expect(getState().status).toBe('showing');
});

test('next consumes one snapshot prefetched while paused', async () => {
  const source = controlledSource();
  const { controller, getState } = harness(source);
  controller.play();
  controller.pause();
  source.requests[0]?.resolve(frame(1, 1, 3));
  await flushPromises();

  controller.next();
  expect(getState().frame?.direction).toBe(1);
  expect(getState().completed).toBe(1);
  expect(source.requests).toHaveLength(1);
});

test('resume holds a prefetched next snapshot until the current hold finishes', async () => {
  const source = controlledSource();
  const { controller, getState, now } = harness(source);
  controller.play();
  source.requests[0]?.resolve(frame(1, 1, 1));
  await flushPromises();
  now.value = 500;
  controller.tick();
  expect(source.requests).toHaveLength(2);
  controller.pause();
  source.requests[1]?.resolve(frame(1, -1, 2));
  await flushPromises();
  controller.resume();
  expect(getState().frame?.direction).toBe(1);
  now.value = 1000;
  controller.tick();

  expect(getState().frame?.direction).toBe(-1);
  expect(getState().completed).toBe(2);
});

test('visibility pauses elapsed active time and resumes from a fresh anchor', async () => {
  const source = sequenceSource([frame(1, 1, 1), frame(1, -1, 2)]);
  const { controller, getState, now } = harness(source);
  controller.play();
  await flushPromises();
  now.value = 100;
  controller.setVisible(false);
  now.value = 8000;
  controller.tick();
  expect(getState().completed).toBe(1);
  controller.setVisible(true);
  controller.tick();
  expect(getState().completed).toBe(1);
  now.value = 8500;
  controller.tick();
  await flushPromises();
  expect(getState().frame?.direction).toBe(-1);
});

test('visibility changes do not start playback when the run is idle', () => {
  const source = sequenceSource([frame(1, 1, 1)]);
  const { controller, getState } = harness(source);
  controller.setVisible(false);
  controller.setVisible(true);

  expect(getState().status).toBe('final');
  expect(source.pulls).toBe(0);
  controller.close();
});

test('restart while closed and repeated close are harmless', () => {
  const source = sequenceSource([]);
  const replacement = sequenceSource([]);
  const { controller, getState } = harness(source);
  controller.close();
  controller.close();
  controller.restart(replacement);
  controller.showFinal();
  controller.setReducedMotion(true);
  controller.setVisible(false);
  controller.pause();
  controller.resume();
  controller.next();
  controller.tick();

  expect(source.closed).toBe(1);
  expect(replacement.closed).toBe(0);
  expect(getState().status).toBe('final');
});

test('zero passes publishes complete progress without requesting a snapshot', () => {
  const source = sequenceSource([]);
  const { controller, getState } = harness(source, 0);
  controller.play();

  expect(getState().progress).toBe(100);
  expect(source.pulls).toBe(0);
  controller.close();
});

test('disabling reduced motion leaves a stepped frame paused', async () => {
  const source = sequenceSource([frame(1, 1, 1), frame(1, -1, 2)]);
  const { controller, getState } = harness(source);
  controller.setReducedMotion(true);
  controller.next();
  await flushPromises();
  controller.setReducedMotion(false);

  expect(getState().status).toBe('paused');
  expect(getState().frame?.direction).toBe(1);
  controller.close();
});

test('restart while reduced motion is enabled starts ready and disabling returns final', () => {
  const source = sequenceSource([]);
  const replacement = sequenceSource([]);
  const { controller, getState } = harness(source);
  controller.setReducedMotion(true);
  controller.restart(replacement);
  expect(getState().status).toBe('ready');
  controller.setReducedMotion(false);

  expect(getState().status).toBe('final');
  controller.close();
});

test('visibility restoration starts a waiting initial pull', async () => {
  const source = controlledSource();
  const { controller, getState } = harness(source);
  controller.play();
  controller.setVisible(false);
  controller.setVisible(true);
  source.requests[0]?.resolve(frame(1, 1, 1));
  await flushPromises();

  expect(getState().frame?.direction).toBe(1);
  expect(getState().completed).toBe(1);
});

test('snapshot resolving while hidden displays when visibility returns', async () => {
  const source = controlledSource();
  const { controller, getState } = harness(source);
  controller.play();
  controller.setVisible(false);
  source.requests[0]?.resolve(frame(1, 1, 1));
  await flushPromises();
  expect(getState().frame).toBeNull();
  controller.setVisible(true);

  expect(getState().frame?.direction).toBe(1);
  expect(getState().completed).toBe(1);
});

test('enabling reduced motion during a pending pull holds the result ready', async () => {
  const source = controlledSource();
  const { controller, getState } = harness(source);
  controller.play();
  controller.setReducedMotion(true);
  source.requests[0]?.resolve(frame(1, 1, 1));
  await flushPromises();

  expect(getState().status).toBe('ready');
  expect(getState().frame).toBeNull();
  controller.next();
  expect(getState().frame?.direction).toBe(1);
});

test('next while a pull is in flight does not request or display a duplicate', async () => {
  const source = controlledSource();
  const { controller, getState } = harness(source);
  controller.play();
  controller.next();
  expect(source.requests).toHaveLength(1);
  source.requests[0]?.resolve(frame(1, 1, 1));
  await flushPromises();

  expect(getState().completed).toBe(1);
  expect(source.requests).toHaveLength(1);
});

test('play after completion and next after final do not change state', async () => {
  const source = sequenceSource([frame(1, 1, 1), frame(1, -1, 2)]);
  const { controller, getState, now } = harness(source);
  controller.play();
  await flushPromises();
  now.value = 500;
  controller.tick();
  await flushPromises();
  now.value = 1000;
  controller.tick();
  const completed = getState();
  controller.play();
  controller.next();

  expect(getState()).toEqual(completed);
  expect(source.pulls).toBe(2);
});
