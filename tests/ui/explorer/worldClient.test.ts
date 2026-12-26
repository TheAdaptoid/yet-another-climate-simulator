import { expect, test, vi } from 'vitest';

import type {
  ClientCommand,
  ReplayFrame,
  WorkerResponse,
} from '../../../src/core/runtime/protocol';
import type { WorldWorkerPort } from '../../../src/ui/explorer/worldClient';
import { createWorldClient } from '../../../src/ui/explorer/worldClient';

type Fields = { readonly label: string; readonly values: Uint8Array };

class FakeWorker implements WorldWorkerPort<string> {
  readonly listeners = new Map<string, Set<EventListener>>();
  readonly history = new Map<string, EventListener[]>();
  readonly sent: ClientCommand<string>[] = [];
  readonly transfers: Transferable[][] = [];
  terminated = false;
  throwOnPost = false;

  addEventListener(type: string, listener: EventListener): void {
    const listeners = this.listeners.get(type) ?? new Set<EventListener>();
    listeners.add(listener);
    this.listeners.set(type, listeners);
    const history = this.history.get(type) ?? [];
    history.push(listener);
    this.history.set(type, history);
  }

  removeEventListener(type: string, listener: EventListener): void {
    this.listeners.get(type)?.delete(listener);
  }

  postMessage(
    message: ClientCommand<string>,
    transfer: Transferable[] = [],
  ): void {
    if (this.throwOnPost) {
      throw new Error('post failed');
    }
    this.sent.push(message);
    this.transfers.push(transfer);
  }

  terminate(): void {
    this.terminated = true;
  }

  emit(message: WorkerResponse<Fields>): void {
    const event = new MessageEvent('message', { data: message });
    for (const listener of this.listeners.get('message') ?? []) {
      listener(event);
    }
  }

  emitLate(message: WorkerResponse<Fields>): void {
    const event = new MessageEvent('message', { data: message });
    for (const listener of this.history.get('message') ?? []) {
      listener(event);
    }
  }

  emitError(type: 'error' | 'messageerror', includeRemoved = false): void {
    const event = new Event(type);
    const listeners = includeRemoved
      ? (this.history.get(type) ?? [])
      : (this.listeners.get(type) ?? []);
    for (const listener of listeners) {
      listener(event);
    }
  }
}

function tick(): Promise<void> {
  return new Promise((resolve) => {
    queueMicrotask(resolve);
  });
}

test('coalesces same-turn settings requests to only the latest generic settings', async () => {
  const workers: FakeWorker[] = [];
  const client = createWorldClient<string, Fields>(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  });

  const first = client.compute('A');
  const second = client.compute('B');
  const third = client.compute('C');
  await tick();

  expect(await first).toBeUndefined();
  expect(await second).toBeUndefined();
  expect(workers).toHaveLength(1);
  expect(workers[0]?.sent).toEqual([
    { type: 'start', id: 3, kind: 'compute', settings: 'C' },
  ]);

  workers[0]?.emit({
    type: 'result',
    id: 3,
    fields: { label: 'C', values: new Uint8Array([3]) },
  });
  workers[0]?.emit({ type: 'complete', id: 3 });
  expect(await third).toMatchObject({ label: 'C' });
  client.dispose();
});

test('replaces an active worker and ignores its late result by identity and id', async () => {
  const workers: FakeWorker[] = [];
  const client = createWorldClient<string, Fields>(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  });
  const oldResult = client.compute('old');
  await tick();
  const newResult = client.compute('new');
  await tick();

  expect(workers[0]?.terminated).toBe(true);
  expect(await oldResult).toBeUndefined();
  workers[0]?.emitError('error', true);
  workers[1]?.emit({
    type: 'result',
    id: 2,
    fields: { label: 'fresh', values: new Uint8Array([2]) },
  });
  workers[1]?.emit({ type: 'complete', id: 2 });

  await expect(newResult).resolves.toMatchObject({ label: 'fresh' });
  client.dispose();
});

test('pulls replay frames on demand and preserves pair, direction, and values', async () => {
  const worker = new FakeWorker();
  const client = createWorldClient<string, Fields>(() => worker);
  const started = client.openReplay('fixture');
  await tick();
  const source = await started;
  if (!source) {
    throw new Error('Expected replay source');
  }

  const firstPull = source.pull(new AbortController().signal);
  const duplicatePull = source.pull(new AbortController().signal);
  expect(worker.sent.filter((message) => message.type === 'pull')).toEqual([
    { type: 'pull', id: 1 },
  ]);
  const totalSoFar = new Float32Array([1, 4]);
  worker.emit({ type: 'frame', id: 1, pair: 1, direction: 1, totalSoFar });
  await expect(firstPull).resolves.toEqual({
    pair: 1,
    direction: 1,
    totalSoFar,
  });
  await expect(duplicatePull).resolves.toBeNull();

  const nextPull = source.pull(new AbortController().signal);
  expect(worker.sent.filter((message) => message.type === 'pull')).toHaveLength(
    2,
  );
  source.close();
  await expect(nextPull).resolves.toBeNull();
  client.dispose();
});

test('ignores unsolicited frames and responses with the wrong request id', async () => {
  const worker = new FakeWorker();
  const client = createWorldClient<string, Fields>(() => worker);
  const started = client.openReplay('fixture');
  await tick();
  const source = await started;
  if (!source) {
    throw new Error('Expected replay source');
  }

  worker.emit({
    type: 'frame',
    id: 1,
    pair: 1,
    direction: 1,
    totalSoFar: new Float32Array(1),
  });
  const pull = source.pull(new AbortController().signal);
  worker.emit({
    type: 'frame',
    id: 999,
    pair: 1,
    direction: 1,
    totalSoFar: new Float32Array(1),
  });
  worker.emit({
    type: 'frame',
    id: 1,
    pair: 1,
    direction: 1,
    totalSoFar: new Float32Array(1),
  });
  await expect(pull).resolves.toMatchObject({ pair: 1, direction: 1 });
  client.dispose();
});

test('reports out-of-order frames and messageerror as recoverable failures', async () => {
  const worker = new FakeWorker();
  const client = createWorldClient<string, Fields>(() => worker);
  const onError = vi.fn();
  const started = client.openReplay('fixture', onError);
  await tick();
  const source = await started;
  if (!source) {
    throw new Error('Expected replay source');
  }
  const pull = source.pull(new AbortController().signal);
  worker.emit({
    type: 'frame',
    id: 1,
    pair: 1,
    direction: -1,
    totalSoFar: new Float32Array(0),
  });
  expect(onError).toHaveBeenCalledWith(
    new Error('World worker sent an out-of-order replay frame'),
  );
  expect(worker.terminated).toBe(true);
  await expect(pull).rejects.toThrow('out-of-order replay frame');

  const secondWorker = new FakeWorker();
  const secondClient = createWorldClient<string, Fields>(() => secondWorker);
  const result = secondClient.compute('messageerror');
  await tick();
  secondWorker.emitError('messageerror');
  await expect(result).rejects.toThrow('World worker message failed');
  secondClient.dispose();
});

test('handles completion without a compute result and cancels pending requests', async () => {
  const workers: FakeWorker[] = [];
  const client = createWorldClient<string, Fields>(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  });
  const completed = client.compute('done');
  await tick();
  workers[0]?.emit({
    type: 'result',
    id: 1,
    fields: { label: 'done', values: new Uint8Array(1) },
  });
  workers[0]?.emit({ type: 'complete', id: 1 });
  await expect(completed).resolves.toMatchObject({ label: 'done' });

  const pending = client.compute('pending');
  const replaced = client.openReplay('replacement');
  await tick();
  await expect(pending).resolves.toBeUndefined();
  await expect(replaced).resolves.toMatchObject({ id: 3 });
  client.cancel();
  expect(workers[0]?.terminated).toBe(true);
  client.cancel();
  client.dispose();
  client.dispose();
});

test('fails a replay pull that cannot be posted', async () => {
  const worker = new FakeWorker();
  const client = createWorldClient<string, Fields>(() => worker);
  const onError = vi.fn();
  const started = client.openReplay('fixture', onError);
  await tick();
  const source = await started;
  if (!source) {
    throw new Error('Expected replay source');
  }
  worker.throwOnPost = true;

  const pull = source.pull(new AbortController().signal);

  expect(onError).toHaveBeenCalledWith(new Error('post failed'));
  expect(worker.terminated).toBe(true);
  await expect(pull).rejects.toThrow('post failed');
  client.dispose();
});

test('reports structured and worker errors to the current compute promise', async () => {
  const workers: FakeWorker[] = [];
  const client = createWorldClient<string, Fields>(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  });
  const structured = client.compute('structured');
  await tick();
  workers[0]?.emit({ type: 'error', id: 1, message: 'runner failed' });
  await expect(structured).rejects.toThrow('runner failed');

  const runtime = client.compute('runtime');
  await tick();
  workers[1]?.emitError('error');
  await expect(runtime).rejects.toThrow('World worker failed');
  client.dispose();
});

test('reports factory and postMessage failures as recoverable errors', async () => {
  const factoryFailure = createWorldClient<string, Fields>(() => {
    throw new Error('creation failed');
  });
  await expect(factoryFailure.compute('x')).rejects.toThrow('creation failed');
  factoryFailure.dispose();

  const nonErrorFailure = createWorldClient<string, Fields>(() => {
    const failure = new Error('lost prototype');
    Object.setPrototypeOf(failure, null);
    throw failure;
  });
  await expect(nonErrorFailure.compute('x')).rejects.toThrow(
    'World worker could not be created',
  );
  nonErrorFailure.dispose();

  const worker = new FakeWorker();
  worker.throwOnPost = true;
  const postFailure = createWorldClient<string, Fields>(() => worker);
  await expect(postFailure.compute('x')).rejects.toThrow('post failed');
  expect(worker.terminated).toBe(true);
  postFailure.dispose();
});

test('dispose terminates the worker, removes listeners, and resolves active work as cancelled', async () => {
  const worker = new FakeWorker();
  const client = createWorldClient<string, Fields>(() => worker);
  const result = client.compute('pending');
  await tick();

  client.dispose();

  expect(await result).toBeUndefined();
  expect(worker.terminated).toBe(true);
  expect(
    [...worker.listeners.values()].every((listeners) => listeners.size === 0),
  ).toBe(true);
});

test('does not surface stale worker errors after replacement', async () => {
  const workers: FakeWorker[] = [];
  const client = createWorldClient<string, Fields>(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  });
  const stale = client.compute('stale');
  await tick();
  const latest = client.compute('latest');
  await tick();
  workers[0]?.emitError('messageerror', true);

  await expect(stale).resolves.toBeUndefined();
  workers[1]?.emit({
    type: 'result',
    id: 2,
    fields: { label: 'latest', values: new Uint8Array(0) },
  });
  workers[1]?.emit({ type: 'complete', id: 2 });
  await expect(latest).resolves.toMatchObject({ label: 'latest' });
  client.dispose();
});

test('accepts generic cloneable results without concrete world imports', async () => {
  const worker = new FakeWorker();
  const client = createWorldClient<string, Fields>(() => worker);
  const result = client.compute('seed-string');
  await tick();

  worker.emit({
    type: 'result',
    id: 1,
    fields: { label: 'typed', values: new Uint8Array([7]) },
  });
  worker.emit({ type: 'complete', id: 1 });
  await expect(result).resolves.toEqual({
    label: 'typed',
    values: new Uint8Array([7]),
  });
  client.dispose();
});

test('delivers progress for compute and ignores result or progress during replay', async () => {
  const workers: FakeWorker[] = [];
  const client = createWorldClient<string, Fields>(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  });
  const progress = vi.fn();
  const result = client.compute('progress', progress);
  await tick();
  workers[0]?.emit({ type: 'progress', id: 1, stage: 'terrain' });
  workers[0]?.emit({
    type: 'result',
    id: 1,
    fields: { label: 'done', values: new Uint8Array(0) },
  });
  workers[0]?.emit({ type: 'complete', id: 1 });
  await expect(result).resolves.toMatchObject({ label: 'done' });
  expect(progress).toHaveBeenCalledWith('terrain');

  const replay = client.openReplay('replay');
  await tick();
  const source = await replay;
  if (!source) {
    throw new Error('Expected replay source');
  }
  workers[0]?.emit({ type: 'progress', id: 2, stage: 'ignored' });
  workers[0]?.emit({
    type: 'result',
    id: 2,
    fields: { label: 'ignored', values: new Uint8Array(0) },
  });
  const firstPull = source.pull(new AbortController().signal);
  workers[0]?.emit({
    type: 'frame',
    id: 2,
    pair: 1,
    direction: 1,
    totalSoFar: new Float32Array([1]),
  });
  await expect(firstPull).resolves.toMatchObject({ pair: 1, direction: 1 });
  const secondPull = source.pull(new AbortController().signal);
  workers[0]?.emit({
    type: 'frame',
    id: 2,
    pair: 1,
    direction: -1,
    totalSoFar: new Float32Array([2]),
  });
  await expect(secondPull).resolves.toMatchObject({ pair: 1, direction: -1 });
  client.dispose();
});

test('does not start requests after disposal', async () => {
  const worker = new FakeWorker();
  const client = createWorldClient<string, Fields>(() => worker);
  client.dispose();

  await expect(client.compute('after-dispose')).resolves.toBeUndefined();
  await expect(client.openReplay('after-dispose')).resolves.toBeUndefined();
  expect(worker.sent).toHaveLength(0);
});

test('reuses one healthy worker across completed sequential compute jobs', async () => {
  const workers: FakeWorker[] = [];
  const client = createWorldClient<string, Fields>(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  });
  const first = client.compute('A');
  await tick();
  workers[0]?.emit({
    type: 'result',
    id: 1,
    fields: { label: 'A', values: new Uint8Array([1]) },
  });
  workers[0]?.emit({ type: 'complete', id: 1 });
  await expect(first).resolves.toMatchObject({ label: 'A' });

  const second = client.compute('B');
  await tick();

  expect(workers).toHaveLength(1);
  expect(workers[0]?.terminated).toBe(false);
  expect(workers[0]?.sent.at(-1)).toEqual({
    type: 'start',
    id: 2,
    kind: 'compute',
    settings: 'B',
  });
  workers[0]?.emit({
    type: 'result',
    id: 2,
    fields: { label: 'B', values: new Uint8Array([2]) },
  });
  workers[0]?.emit({ type: 'complete', id: 2 });
  await expect(second).resolves.toMatchObject({ label: 'B' });
  client.dispose();
});

test('resolves compute only after completion so awaited jobs reuse the worker', async () => {
  const workers: FakeWorker[] = [];
  const client = createWorldClient<string, Fields>(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  });
  const first = client.compute('A');
  await tick();

  workers[0]?.emit({
    type: 'result',
    id: 1,
    fields: { label: 'A', values: new Uint8Array([1]) },
  });
  setTimeout(() => {
    workers[0]?.emit({ type: 'complete', id: 1 });
  }, 0);
  await expect(first).resolves.toMatchObject({ label: 'A' });
  expect(workers).toHaveLength(1);

  const second = client.compute('B');
  await tick();
  expect(workers).toHaveLength(1);
  expect(workers[0]?.terminated).toBe(false);
  expect(workers[0]?.sent.at(-1)).toEqual({
    type: 'start',
    id: 2,
    kind: 'compute',
    settings: 'B',
  });

  workers[0]?.emit({
    type: 'result',
    id: 2,
    fields: { label: 'B', values: new Uint8Array([2]) },
  });
  workers[0]?.emit({ type: 'complete', id: 2 });
  await expect(second).resolves.toMatchObject({ label: 'B' });
  client.dispose();
});

test('rejects a compute that completes without a result', async () => {
  const worker = new FakeWorker();
  const client = createWorldClient<string, Fields>(() => worker);
  const result = client.compute('missing-result');
  await tick();
  worker.emit({ type: 'complete', id: 1 });

  await expect(result).rejects.toThrow('completed without a result');
  expect(worker.terminated).toBe(true);
  client.dispose();
});

test('worker faults after a result but before completion reject compute', async () => {
  const worker = new FakeWorker();
  const client = createWorldClient<string, Fields>(() => worker);
  const result = client.compute('result-then-error');
  await tick();
  worker.emit({
    type: 'result',
    id: 1,
    fields: { label: 'result', values: new Uint8Array(1) },
  });
  worker.emitError('error');

  await expect(result).rejects.toThrow('World worker failed');
  expect(worker.terminated).toBe(true);
  client.dispose();
});

test('replay sources resolve ordered pulls, expose EOF, and reuse a healthy worker', async () => {
  const workers: FakeWorker[] = [];
  const client = createWorldClient<string, Fields>(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  });
  const source = await client.openReplay('R');
  expect(source).toBeDefined();
  if (!source) {
    throw new Error('Expected replay source');
  }

  const firstPull = source.pull(new AbortController().signal);
  expect(workers[0]?.sent.at(-1)).toEqual({ type: 'pull', id: 1 });
  const firstFrame = {
    pair: 1,
    direction: 1,
    totalSoFar: new Float32Array([3]),
  } satisfies ReplayFrame;
  workers[0]?.emit({ type: 'frame', id: 1, ...firstFrame });
  await expect(firstPull).resolves.toEqual(firstFrame);

  const secondPull = source.pull(new AbortController().signal);
  workers[0]?.emit({
    type: 'frame',
    id: 1,
    pair: 1,
    direction: -1,
    totalSoFar: new Float32Array([4]),
  });
  await expect(secondPull).resolves.toMatchObject({ pair: 1, direction: -1 });

  const eofPull = source.pull(new AbortController().signal);
  workers[0]?.emit({ type: 'complete', id: 1 });
  await expect(eofPull).resolves.toBeNull();
  expect(workers[0]?.terminated).toBe(false);

  const result = client.compute('after-replay');
  await tick();
  expect(workers).toHaveLength(1);
  expect(workers[0]?.sent.at(-1)).toMatchObject({
    type: 'start',
    id: 2,
    settings: 'after-replay',
  });
  client.dispose();
  await expect(result).resolves.toBeUndefined();
});

test('aborting a pull settles it, and closing an old source cannot cancel replacement work', async () => {
  const workers: FakeWorker[] = [];
  const client = createWorldClient<string, Fields>(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  });
  const source = await client.openReplay('old-replay');
  if (!source) {
    throw new Error('Expected replay source');
  }
  const abort = new AbortController();
  const cancelledPull = source.pull(abort.signal);
  abort.abort();
  await expect(cancelledPull).resolves.toBeNull();

  const latest = client.compute('latest');
  await tick();
  source.close();
  expect(workers[1]?.sent.at(-1)).toMatchObject({
    type: 'start',
    id: 2,
    settings: 'latest',
  });
  workers[0]?.emitLate({
    type: 'error',
    id: 1,
    message: 'stale replay cancellation',
  });
  workers[1]?.emit({
    type: 'result',
    id: 2,
    fields: { label: 'latest', values: new Uint8Array([9]) },
  });
  workers[1]?.emit({ type: 'complete', id: 2 });
  await expect(latest).resolves.toMatchObject({ label: 'latest' });
  client.dispose();
});

test('a superseded replay source cannot pull from or close its replacement', async () => {
  const workers: FakeWorker[] = [];
  const client = createWorldClient<string, Fields>(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  });
  const source = await client.openReplay('old-source');
  if (!source) {
    throw new Error('Expected replay source');
  }
  const result = client.compute('replacement');
  await tick();
  await expect(source.pull(new AbortController().signal)).resolves.toBeNull();
  source.close();
  expect(workers[1]?.terminated).toBe(false);
  workers[1]?.emit({
    type: 'result',
    id: 2,
    fields: { label: 'replacement', values: new Uint8Array(1) },
  });
  workers[1]?.emit({ type: 'complete', id: 2 });
  await expect(result).resolves.toMatchObject({ label: 'replacement' });
  client.dispose();
});

test('limits a replay source to one in-flight pull and supports early close', async () => {
  const worker = new FakeWorker();
  const client = createWorldClient<string, Fields>(() => worker);
  const source = await client.openReplay('bounded');
  if (!source) {
    throw new Error('Expected replay source');
  }
  const firstPull = source.pull(new AbortController().signal);
  await expect(source.pull(new AbortController().signal)).resolves.toBeNull();
  expect(worker.sent.filter((message) => message.type === 'pull')).toHaveLength(
    1,
  );

  source.close();
  await expect(firstPull).resolves.toBeNull();
  expect(worker.terminated).toBe(true);
  await expect(source.pull(new AbortController().signal)).resolves.toBeNull();
  client.dispose();
});

test('exposes EOF even when a replay completes without an outstanding pull', async () => {
  const worker = new FakeWorker();
  const client = createWorldClient<string, Fields>(() => worker);
  const source = await client.openReplay('empty');
  if (!source) {
    throw new Error('Expected replay source');
  }
  const alreadyAborted = new AbortController();
  alreadyAborted.abort();
  await expect(source.pull(alreadyAborted.signal)).resolves.toBeNull();
  worker.emit({ type: 'complete', id: source.id });

  await expect(source.pull(new AbortController().signal)).resolves.toBeNull();
  expect(worker.terminated).toBe(false);
  client.dispose();
});

test('settles a request cancelled before its queued worker start', async () => {
  const workers: FakeWorker[] = [];
  const client = createWorldClient<string, Fields>(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  });
  const pending = client.compute('queued');
  client.cancel();

  await expect(pending).resolves.toBeUndefined();
  await tick();
  expect(workers).toHaveLength(0);
  client.dispose();
});
