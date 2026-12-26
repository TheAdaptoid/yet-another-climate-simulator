import { afterEach, expect, test, vi } from 'vitest';

import type {
  ExplorerWorld,
  WorldSettings,
} from '../../../src/core/explorer/world';
import type {
  ClientCommand,
  WorkerResponse,
} from '../../../src/core/runtime/protocol';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

test('the production worker entry transfers map fields and answers one replay pull at a time', async () => {
  const settings = {
    width: 64,
    height: 64,
    seed: 17,
    seaLevel: 30,
    dumpRate: 2,
    passes: 1,
  };
  const port = new EventTarget();
  const [messages, counts]: [WorkerResponse<ExplorerWorld>[], number[]] = [
    [],
    [],
  ];
  Object.assign(port, {
    postMessage(
      response: WorkerResponse<ExplorerWorld>,
      options: StructuredSerializeOptions,
    ) {
      counts.push(options.transfer?.length ?? 0);
      messages.push(structuredClone(response, options));
    },
  });
  vi.stubGlobal('self', port);
  await import('../../../src/core/explorer/worldWorker');

  function send(command: ClientCommand<WorldSettings>): void {
    port.dispatchEvent(new MessageEvent('message', { data: command }));
  }

  send({ type: 'start', id: 1, kind: 'compute', settings });
  await Promise.resolve();
  const result = messages.find((message) => message.type === 'result');
  expect(result?.fields.rainfall).toHaveLength(64 * 64);
  expect(
    counts[messages.findIndex((message) => message.type === 'result')],
  ).toBe(5);

  send({ type: 'start', id: 2, kind: 'replay', settings });
  expect(messages.some((message) => message.type === 'frame')).toBe(false);
  send({ type: 'pull', id: 2 });
  await Promise.resolve();
  expect(messages.filter((message) => message.type === 'frame')).toMatchObject([
    { pair: 1, direction: 1 },
  ]);
  send({ type: 'pull', id: 2 });
  await Promise.resolve();
  const frames = messages.filter((message) => message.type === 'frame');
  expect(frames).toMatchObject([
    { pair: 1, direction: 1 },
    { pair: 1, direction: -1 },
  ]);
  expect(frames[1]?.totalSoFar).toEqual(result?.fields.rainfall);
  expect(
    counts[messages.findIndex((message) => message.type === 'frame')],
  ).toBe(1);
});
