import { expect, test } from 'vitest';

import type {
  ClientCommand,
  ReplayFrame,
  WorkerResponse,
} from '../../../src/core/runtime/protocol';
import { makeReplayFrame } from '../../../src/core/runtime/protocol';
import { createWorkerHandler } from '../../../src/core/runtime/workerHandler';

type Settings = { readonly seed: number };
type Fields = { readonly values: Uint8Array };
type Posted = {
  readonly message: WorkerResponse<Fields>;
  readonly transfer: Transferable[];
};
type Port = {
  postMessage(message: WorkerResponse<Fields>, transfer?: Transferable[]): void;
};

function recorder(): { posted: Posted[]; port: Port } {
  const posted: Posted[] = [];
  return {
    posted,
    port: {
      postMessage(message, transfer = []) {
        posted.push({ message, transfer });
      },
    },
  };
}

function flush(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

test('computes fields and transfers only adapter-declared buffers', async () => {
  const { posted, port } = recorder();
  const values = new Uint8Array([1, 2]);
  const handler = createWorkerHandler<Settings, Fields>(port, {
    compute: () => ({ values }),
    replay: () => [][Symbol.iterator](),
    transferables: (fields) => [fields.values.buffer],
  });

  handler({
    type: 'start',
    id: 7,
    kind: 'compute',
    settings: { seed: 42 },
  } satisfies ClientCommand<Settings>);
  await flush();

  expect(posted).toContainEqual({
    message: { type: 'result', id: 7, fields: { values } },
    transfer: [values.buffer],
  });
});

test('sends progress before the result while the job is active', async () => {
  const { posted, port } = recorder();
  const handler = createWorkerHandler<Settings, Fields>(port, {
    compute(_settings, checkpoint, progress) {
      checkpoint();
      progress('terrain');
      return { values: new Uint8Array(1) };
    },
    replay(_settings, checkpoint) {
      checkpoint();
      return [][Symbol.iterator]();
    },
    transferables: () => [],
  });

  handler({ type: 'start', id: 10, kind: 'compute', settings: { seed: 10 } });
  await flush();

  expect(posted.map(({ message }) => message.type)).toEqual([
    'progress',
    'result',
    'complete',
  ]);
});

test('ignores pulls for non-active jobs and non-replay jobs', async () => {
  const { posted, port } = recorder();
  const handler = createWorkerHandler<Settings, Fields>(port, {
    compute: () => ({ values: new Uint8Array(0) }),
    replay: () => [][Symbol.iterator](),
    transferables: () => [],
  });

  handler({ type: 'start', id: 1, kind: 'compute', settings: { seed: 1 } });
  handler({ type: 'pull', id: 1 });
  handler({ type: 'pull', id: 2 });
  await flush();

  expect(posted.some(({ message }) => message.type === 'frame')).toBe(false);
});

test('streams exactly one correctly ordered owned frame per pull', async () => {
  const { posted, port } = recorder();
  const frames = [
    makeReplayFrame(1, 1, new Float32Array([1])),
    makeReplayFrame(1, -1, new Float32Array([2])),
    makeReplayFrame(2, 1, new Float32Array([3])),
    makeReplayFrame(2, -1, new Float32Array([4])),
  ];
  const handler = createWorkerHandler<Settings, Fields>(port, {
    compute: () => ({ values: new Uint8Array(0) }),
    replay(_settings, checkpoint) {
      checkpoint();
      return frames[Symbol.iterator]();
    },
    transferables: () => [],
  });

  handler({ type: 'start', id: 4, kind: 'replay', settings: { seed: 9 } });
  await flush();
  expect(posted.some(({ message }) => message.type === 'frame')).toBe(false);

  for (let index = 0; index < frames.length; index++) {
    handler({ type: 'pull', id: 4 });
    await flush();
    const frameCalls = posted.filter(({ message }) => message.type === 'frame');
    expect(frameCalls).toHaveLength(index + 1);
    const sent = frameCalls[index]?.message;
    expect(sent).toMatchObject({
      type: 'frame',
      id: 4,
      pair: frames[index]?.pair,
      direction: frames[index]?.direction,
    });
    if (sent?.type !== 'frame') {
      throw new Error('Expected a replay frame response');
    }
    expect(sent.totalSoFar.buffer).toBeInstanceOf(ArrayBuffer);
    expect(frameCalls[index]?.transfer).toEqual([sent.totalSoFar.buffer]);
  }

  handler({ type: 'pull', id: 4 });
  await flush();
  expect(posted.at(-1)?.message).toEqual({ type: 'complete', id: 4 });
});

test('transfers an owned replay snapshot once and preserves the next frame', async () => {
  const posted: Posted[] = [];
  const port: Port = {
    postMessage(message, transfer = []) {
      const cloned = structuredClone({ message, transfer }, { transfer });
      posted.push(cloned);
    },
  };
  const accumulator = new Float32Array([12, 24]);
  const first = makeReplayFrame(1, 1, accumulator);
  accumulator[0] = 99;
  const second = makeReplayFrame(1, -1, accumulator);
  const frames: ReplayFrame[] = [first, second];
  const handler = createWorkerHandler<Settings, Fields>(port, {
    compute: () => ({ values: new Uint8Array(0) }),
    replay: () => frames[Symbol.iterator](),
    transferables: () => [],
  });

  handler({ type: 'start', id: 17, kind: 'replay', settings: { seed: 17 } });
  handler({ type: 'pull', id: 17 });
  await flush();
  const firstSent = posted.find(({ message }) => message.type === 'frame');

  if (firstSent?.message.type !== 'frame') {
    throw new Error('Expected a replay frame');
  }
  expect(first.totalSoFar.byteLength).toBe(0);
  expect(Array.from(firstSent.message.totalSoFar)).toEqual([12, 24]);
  expect(firstSent.transfer).toHaveLength(1);

  handler({ type: 'pull', id: 17 });
  await flush();
  const frameMessages = posted.filter(
    ({ message }) => message.type === 'frame',
  );
  const secondSent = frameMessages[1]?.message;
  expect(secondSent).toMatchObject({ type: 'frame', pair: 1, direction: -1 });
  if (secondSent?.type !== 'frame') {
    throw new Error('Expected the next replay frame');
  }
  expect(Array.from(secondSent.totalSoFar)).toEqual([99, 24]);
});

test('duplicate pulls while a snapshot is pending do not advance twice', async () => {
  const { posted, port } = recorder();
  let resolveNext:
    | ((value: IteratorResult<ReturnType<typeof makeReplayFrame>>) => void)
    | undefined;
  let calls = 0;
  const iterator: AsyncIterator<ReturnType<typeof makeReplayFrame>> = {
    next() {
      calls++;
      return new Promise((resolve) => {
        resolveNext = resolve;
      });
    },
  };
  const handler = createWorkerHandler<Settings, Fields>(port, {
    compute: () => ({ values: new Uint8Array(0) }),
    replay: () => iterator,
    transferables: () => [],
  });

  handler({ type: 'start', id: 5, kind: 'replay', settings: { seed: 5 } });
  handler({ type: 'pull', id: 5 });
  handler({ type: 'pull', id: 5 });
  expect(calls).toBe(1);

  resolveNext?.({
    done: false,
    value: makeReplayFrame(1, 1, new Float32Array([8])),
  });
  await flush();
  expect(posted.filter(({ message }) => message.type === 'frame')).toHaveLength(
    1,
  );
});

test('cancels an async compute without posting a stale result or error', async () => {
  const { posted, port } = recorder();
  let finish: ((fields: Fields) => void) | undefined;
  const handler = createWorkerHandler<Settings, Fields>(port, {
    compute: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
    replay: () => [][Symbol.iterator](),
    transferables: () => [],
  });

  handler({ type: 'start', id: 6, kind: 'compute', settings: { seed: 6 } });
  await flush();
  handler({ type: 'cancel', id: 6 });
  finish?.({ values: new Uint8Array([6]) });
  await flush();

  expect(
    posted.some(
      ({ message }) =>
        message.id === 6 &&
        (message.type === 'result' || message.type === 'error'),
    ),
  ).toBe(false);
});

test('suppresses a late runner rejection after a replacement starts', async () => {
  const { posted, port } = recorder();
  let rejectOld: ((error: Error) => void) | undefined;
  let reportOldProgress: ((stage: string) => void) | undefined;
  const handler = createWorkerHandler<Settings, Fields>(port, {
    compute(settings, _checkpoint, progress) {
      if (settings.seed === 1) {
        reportOldProgress = progress;
        return new Promise((_resolve, reject) => {
          rejectOld = reject;
        });
      }
      return { values: new Uint8Array([2]) };
    },
    replay: () => [][Symbol.iterator](),
    transferables: () => [],
  });

  handler({ type: 'start', id: 11, kind: 'compute', settings: { seed: 1 } });
  handler({ type: 'start', id: 12, kind: 'compute', settings: { seed: 2 } });
  reportOldProgress?.('stale');
  rejectOld?.(new Error('stale failure'));
  await flush();

  expect(posted.some(({ message }) => message.id === 11)).toBe(false);
  expect(
    posted.some(
      ({ message }) => message.id === 12 && message.type === 'result',
    ),
  ).toBe(true);
});

test('ignores wrong-id cancellation and drops a pending replay pull after cancel', async () => {
  const { posted, port } = recorder();
  let resolveNext:
    | ((value: IteratorResult<ReturnType<typeof makeReplayFrame>>) => void)
    | undefined;
  const iterator: AsyncIterator<ReturnType<typeof makeReplayFrame>> = {
    next() {
      return new Promise((resolve) => {
        resolveNext = resolve;
      });
    },
  };
  const handler = createWorkerHandler<Settings, Fields>(port, {
    compute: () => ({ values: new Uint8Array(0) }),
    replay: () => iterator,
    transferables: () => [],
  });

  handler({ type: 'start', id: 15, kind: 'replay', settings: { seed: 15 } });
  handler({ type: 'cancel', id: 99 });
  handler({ type: 'pull', id: 15 });
  handler({ type: 'cancel', id: 15 });
  resolveNext?.({
    done: false,
    value: makeReplayFrame(1, 1, new Float32Array(1)),
  });
  await flush();

  expect(posted.some(({ message }) => message.type === 'frame')).toBe(false);
});

test('reports runner failures as structured job errors', async () => {
  const { posted, port } = recorder();
  const handler = createWorkerHandler<Settings, Fields>(port, {
    compute() {
      throw new Error('compute failed');
    },
    replay: () => [][Symbol.iterator](),
    transferables: () => [],
  });

  handler({ type: 'start', id: 8, kind: 'compute', settings: { seed: 8 } });
  await flush();

  expect(posted.at(-1)?.message).toEqual({
    type: 'error',
    id: 8,
    message: 'compute failed',
  });
});

test('rejects replay frames that violate pair and direction ordering', async () => {
  const { posted, port } = recorder();
  const handler = createWorkerHandler<Settings, Fields>(port, {
    compute: () => ({ values: new Uint8Array(0) }),
    replay: () =>
      [makeReplayFrame(1, -1, new Float32Array(0))][Symbol.iterator](),
    transferables: () => [],
  });

  handler({ type: 'start', id: 9, kind: 'replay', settings: { seed: 9 } });
  handler({ type: 'pull', id: 9 });
  await flush();

  expect(posted.at(-1)?.message).toEqual({
    type: 'error',
    id: 9,
    message: 'Replay frame order is invalid',
  });
});

test('reports replay initialization and non-Error compute failures', async () => {
  const { posted, port } = recorder();
  const handler = createWorkerHandler<Settings, Fields>(port, {
    compute() {
      const failure = new Error('compute unavailable');
      Object.setPrototypeOf(failure, null);
      return Promise.reject(failure);
    },
    replay() {
      throw new Error('replay unavailable');
    },
    transferables: () => [],
  });

  handler({ type: 'start', id: 13, kind: 'replay', settings: { seed: 13 } });
  expect(posted.at(-1)?.message).toEqual({
    type: 'error',
    id: 13,
    message: 'replay unavailable',
  });
  handler({ type: 'start', id: 16, kind: 'compute', settings: { seed: 16 } });
  await flush();

  expect(posted.at(-1)?.message).toEqual({
    type: 'error',
    id: 16,
    message: 'Worker job failed',
  });
});

test('contains a failure while posting a structured job error', async () => {
  const port: Port = {
    postMessage() {
      throw new Error('port closed');
    },
  };
  const handler = createWorkerHandler<Settings, Fields>(port, {
    compute() {
      throw new Error('compute failed');
    },
    replay: () => [][Symbol.iterator](),
    transferables: () => [],
  });

  handler({ type: 'start', id: 14, kind: 'compute', settings: { seed: 14 } });
  await flush();
  expect(true).toBe(true);
});
