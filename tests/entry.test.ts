import { act, fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { ExplorerWorld, WorldSettings } from '../src/core/explorer/world';
import type {
  ClientCommand,
  WorkerResponse,
} from '../src/core/runtime/protocol';

const canvasContext = Object.getOwnPropertyDescriptor(
  HTMLCanvasElement.prototype,
  'getContext',
);

class TestWorker extends EventTarget {
  static instances: TestWorker[] = [];
  readonly commands: ClientCommand<WorldSettings>[] = [];
  terminated = false;

  constructor() {
    super();
    TestWorker.instances.push(this);
  }

  postMessage(command: ClientCommand<WorldSettings>): void {
    this.commands.push(command);
  }

  terminate(): void {
    this.terminated = true;
  }

  emit(response: WorkerResponse<ExplorerWorld>): void {
    this.dispatchEvent(new MessageEvent('message', { data: response }));
  }
}

class TestImageData {
  readonly data: Uint8ClampedArray;

  constructor(data: Uint8ClampedArray) {
    this.data = data;
  }
}

function makeRoot(): void {
  const root = document.createElement('div');
  root.id = 'root';
  document.body.append(root);
}

beforeEach(() => {
  vi.resetModules();
  TestWorker.instances = [];
  document.body.replaceChildren();
  vi.stubGlobal('crypto', {
    getRandomValues(target: Uint32Array): Uint32Array {
      target[0] = 7;
      return target;
    },
  });
});

afterEach(() => {
  if (canvasContext) {
    Object.defineProperty(
      HTMLCanvasElement.prototype,
      'getContext',
      canvasContext,
    );
  }
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

test('mounts the atlas with its defaults and keeps settings available without a worker', async () => {
  vi.stubGlobal('Worker', undefined);
  makeRoot();

  await act(async () => {
    await import('../src/main');
  });

  expect(screen.getByLabelText('Map size')).toHaveValue('1024');
  expect(screen.getByLabelText('Sea level')).toHaveValue('30');
  expect(screen.getByLabelText('World seed')).toHaveValue('7');
  expect(screen.getByLabelText('Pass pairs')).toHaveValue('5');
  expect(screen.getByLabelText('Dump rate')).toHaveValue('2');
  expect(screen.getByLabelText('Map view')).toHaveValue('biomes');
  expect(screen.getByRole('alert')).toHaveTextContent(
    'World generation needs a browser with web worker support.',
  );
  expect(screen.getByLabelText('World seed')).toBeEnabled();
});

test('the entry point displays worker results and surfaces a failed replay', async () => {
  const user = userEvent.setup();
  let draws = 0;
  vi.stubGlobal('crypto', {
    getRandomValues(bytes: Uint32Array): Uint32Array {
      bytes[0] = draws++ === 0 ? 0 : 7;
      return bytes;
    },
  });
  vi.stubGlobal('Worker', TestWorker);
  vi.stubGlobal('ImageData', TestImageData);
  const paint = vi.fn();
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: () => ({ putImageData: paint }),
  });
  makeRoot();
  await act(async () => {
    await import('../src/main');
  });

  expect(screen.getByLabelText('World seed')).toHaveValue('7');
  await user.selectOptions(screen.getByLabelText('Map size'), '64');
  const worker = TestWorker.instances.at(-1);
  const start = worker?.commands.at(-1);
  if (!worker || start?.type !== 'start') {
    throw new Error('Expected the atlas to start a worker job.');
  }
  expect(start.settings).toEqual({
    seed: 7,
    width: 64,
    height: 64,
    passes: 5,
    seaLevel: 30,
    dumpRate: 2,
  });
  const count = 64 * 64;
  const fields = {
    width: 64,
    height: 64,
    passes: 5,
    elevation: new Float32Array(count).fill(55),
    temperature: new Float32Array(count).fill(19),
    rainfall: new Float32Array(count).fill(4),
    waterMask: new Uint8Array(count),
    biomeIds: new Uint8Array(count).fill(8),
    maximumLandRain: 4,
  };
  act(() => {
    worker.emit({ type: 'result', id: start.id, fields });
    worker.emit({ type: 'complete', id: start.id });
  });
  expect(await screen.findByRole('img', { name: 'Biomes map' })).toBeVisible();
  expect(paint).toHaveBeenCalled();
  await user.selectOptions(screen.getByLabelText('Map view'), 'rainfall');
  await user.click(screen.getByRole('button', { name: 'Play sweeps' }));
  const firstPull = worker.commands.at(-1);
  if (firstPull?.type !== 'pull') {
    throw new Error('Expected replay to pull its first sweep.');
  }
  act(() => {
    worker.emit({
      type: 'frame',
      id: firstPull.id,
      pair: 1,
      direction: 1,
      totalSoFar: new Float32Array(count).fill(2),
    });
  });
  expect(await screen.findByText('Pair 1 of 5 · West → east')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Show final map' }));
  const play = screen.getByRole('button', { name: 'Play sweeps' });
  expect(play).toHaveFocus();
  expect(worker.terminated).toBe(true);
  await user.click(play);
  const replacement = TestWorker.instances.at(-1);
  const pull = replacement?.commands.at(-1);
  if (!replacement || pull?.type !== 'pull') {
    throw new Error('Expected replay to pull from a replacement worker.');
  }
  act(() => {
    replacement.emit({
      type: 'error',
      id: pull.id,
      message: 'Replay interrupted',
    });
  });
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Replay interrupted',
  );
  expect(screen.getByRole('img', { name: 'Rainfall map' })).toBeVisible();
});

test('the atlas replay wrapper reports a worker failure and tolerates closing while pulling', async () => {
  const user = userEvent.setup();
  vi.stubGlobal('Worker', TestWorker);
  vi.stubGlobal('ImageData', TestImageData);
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: () => ({ putImageData: vi.fn() }),
  });
  makeRoot();
  await act(async () => {
    await import('../src/main');
  });

  const worker = TestWorker.instances[0];
  const start = worker?.commands[0];
  if (!worker || start?.type !== 'start') {
    throw new Error('Expected the atlas to start a worker job.');
  }
  const count = 1024 * 1024;
  act(() => {
    worker.emit({
      type: 'result',
      id: start.id,
      fields: {
        width: 1024,
        height: 1024,
        passes: 5,
        elevation: new Float32Array(count),
        temperature: new Float32Array(count),
        rainfall: new Float32Array(count),
        waterMask: new Uint8Array(count),
        biomeIds: new Uint8Array(count).fill(8),
        maximumLandRain: 1,
      },
    });
    worker.emit({ type: 'complete', id: start.id });
  });
  await screen.findByRole('img', { name: 'Biomes map' });
  await user.selectOptions(screen.getByLabelText('Map view'), 'rainfall');
  await user.click(screen.getByRole('button', { name: 'Play sweeps' }));
  const replay = TestWorker.instances.at(-1);
  const replayStart = replay?.commands[0];
  if (!replay || replayStart?.type !== 'start') {
    throw new Error('Expected replay to start a worker job.');
  }
  act(() => {
    replay.dispatchEvent(new Event('error'));
  });
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'World worker failed',
  );
  expect(screen.getByRole('img', { name: 'Rainfall map' })).toBeVisible();
});

test('the atlas surfaces a replay start failure before its source opens', async () => {
  const user = userEvent.setup();
  class ReplayStartFails extends TestWorker {
    override postMessage(command: ClientCommand<WorldSettings>): void {
      if (command.type === 'start' && command.kind === 'replay') {
        throw new Error('Replay start failed');
      }
      super.postMessage(command);
    }
  }
  vi.stubGlobal('Worker', ReplayStartFails);
  vi.stubGlobal('ImageData', TestImageData);
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: () => ({ putImageData: vi.fn() }),
  });
  makeRoot();
  await act(async () => {
    await import('../src/main');
  });
  const worker = TestWorker.instances[0];
  const start = worker?.commands[0];
  if (!worker || start?.type !== 'start') {
    throw new Error('Expected the atlas to start a worker job.');
  }
  const count = 1024 * 1024;
  act(() => {
    worker.emit({
      type: 'result',
      id: start.id,
      fields: {
        width: 1024,
        height: 1024,
        passes: 5,
        elevation: new Float32Array(count),
        temperature: new Float32Array(count),
        rainfall: new Float32Array(count),
        waterMask: new Uint8Array(count),
        biomeIds: new Uint8Array(count).fill(8),
        maximumLandRain: 1,
      },
    });
    worker.emit({ type: 'complete', id: start.id });
  });
  await screen.findByRole('img', { name: 'Biomes map' });
  await user.selectOptions(screen.getByLabelText('Map view'), 'rainfall');
  await user.click(screen.getByRole('button', { name: 'Play sweeps' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Replay start failed',
  );
});

test('changing settings supersedes an unopened replay and leaves generation active', async () => {
  vi.stubGlobal('Worker', TestWorker);
  vi.stubGlobal('ImageData', TestImageData);
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: () => ({ putImageData: vi.fn() }),
  });
  makeRoot();
  await act(async () => {
    await import('../src/main');
  });
  const worker = TestWorker.instances[0];
  const start = worker?.commands[0];
  if (!worker || start?.type !== 'start') {
    throw new Error('Expected the atlas to start a worker job.');
  }
  const count = 1024 * 1024;
  act(() => {
    worker.emit({
      type: 'result',
      id: start.id,
      fields: {
        width: 1024,
        height: 1024,
        passes: 5,
        elevation: new Float32Array(count),
        temperature: new Float32Array(count),
        rainfall: new Float32Array(count),
        waterMask: new Uint8Array(count),
        biomeIds: new Uint8Array(count).fill(8),
        maximumLandRain: 1,
      },
    });
    worker.emit({ type: 'complete', id: start.id });
  });
  await screen.findByRole('img', { name: 'Biomes map' });
  const mapView = screen.getByLabelText('Map view');
  fireEvent.change(mapView, { target: { value: 'rainfall' } });
  const play = await screen.findByRole('button', { name: 'Play sweeps' });
  const pairs = screen.getByLabelText('Pass pairs');
  fireEvent.click(play);
  fireEvent.change(pairs, { target: { value: '1' } });
  await act(async () => {
    await Promise.resolve();
  });
  expect(screen.getByText('Updating world…')).toBeVisible();
  expect(
    worker.commands.filter((command) => command.type === 'start'),
  ).toHaveLength(2);
  expect(worker.commands.at(-1)).toMatchObject({
    type: 'start',
    kind: 'compute',
  });
});

test('reports a missing root element', async () => {
  await expect(import('../src/main')).rejects.toThrow('Missing #root element');
});
