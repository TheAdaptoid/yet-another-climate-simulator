import { expect, test } from 'vitest';

import type { ReplayFrame } from '../../../src/core/runtime/protocol';
import {
  isWorkerResponse,
  makeReplayFrame,
  ownFloat32Array,
} from '../../../src/core/runtime/protocol';

test('makes a cumulative frame snapshot owned independently of its accumulator', () => {
  const accumulator = new Float32Array([1, 2, 3]);
  const frame = makeReplayFrame(1, 1, accumulator);

  expect(frame).toEqual({
    pair: 1,
    direction: 1,
    totalSoFar: new Float32Array([1, 2, 3]),
  });
  expect(frame.totalSoFar).not.toBe(accumulator);
  accumulator[0] = 9;
  expect(frame.totalSoFar[0]).toBe(1);
});

test('accepts only one-based pair numbers and the shared direction values', () => {
  expect(() => makeReplayFrame(0, 1, new Float32Array(0))).toThrow();
  expect(() => makeReplayFrame(1, 0, new Float32Array(0))).toThrow();
});

test('copies borrowed subarrays and returns only their exact owned buffer', () => {
  const shared = new Float32Array([10, 11, 12, 13]);
  const borrowed = shared.subarray(1, 3);
  const owned = ownFloat32Array(borrowed, false);

  expect(owned.value).toEqual(new Float32Array([11, 12]));
  expect(owned.value.buffer.byteLength).toBe(
    2 * Float32Array.BYTES_PER_ELEMENT,
  );
  expect(owned.value.buffer).not.toBe(shared.buffer);
  expect(owned.transfer).toEqual([owned.value.buffer]);
  expect(shared).toEqual(new Float32Array([10, 11, 12, 13]));
});

test('keeps an already-owned exact view without copying', () => {
  const source = new Float32Array([4, 5]);
  const owned = ownFloat32Array(source, true);

  expect(owned.value).toBe(source);
  expect(owned.transfer).toEqual([source.buffer]);
});

test('copies partial and shared views before claiming transfer ownership', () => {
  const backing = new Float32Array([2, 3, 5]);
  const view = backing.subarray(1);
  const partial = ownFloat32Array(view, true);
  expect(partial.value).not.toBe(view);
  expect(Array.from(partial.value)).toEqual([3, 5]);
  expect(partial.value.buffer).not.toBe(backing.buffer);

  const shared = new Float32Array(new SharedArrayBuffer(8));
  shared.set([8, 13]);
  const independent = ownFloat32Array(shared, true);
  expect(independent.value.buffer).toBeInstanceOf(ArrayBuffer);
  expect(independent.value.buffer).not.toBe(shared.buffer);
  expect(Array.from(independent.value)).toEqual([8, 13]);
});

test('replay frames keep exact pair and direction protocol values', () => {
  const frame: ReplayFrame = makeReplayFrame(3, -1, new Float32Array([7]));

  expect(frame.pair).toBe(3);
  expect(frame.direction).toBe(-1);
});

test('validates each worker response shape and rejects malformed messages', () => {
  expect(isWorkerResponse({ type: 'progress', id: 1, stage: 'terrain' })).toBe(
    true,
  );
  expect(isWorkerResponse({ type: 'result', id: 1, fields: 'fixture' })).toBe(
    true,
  );
  expect(
    isWorkerResponse({
      type: 'frame',
      id: 1,
      pair: 1,
      direction: 1,
      totalSoFar: new Float32Array(1),
    }),
  ).toBe(true);
  expect(isWorkerResponse({ type: 'complete', id: 1 })).toBe(true);
  expect(isWorkerResponse({ type: 'error', id: 1, message: 'failed' })).toBe(
    true,
  );

  expect(isWorkerResponse(null)).toBe(false);
  expect(isWorkerResponse('not a message')).toBe(false);
  expect(isWorkerResponse({ type: 'complete' })).toBe(false);
  expect(isWorkerResponse({ type: 'progress', id: 1, stage: 9 })).toBe(false);
  expect(isWorkerResponse({ type: 'result', id: 1 })).toBe(false);
  expect(
    isWorkerResponse({
      type: 'frame',
      id: 1,
      pair: 1,
      direction: 0,
      totalSoFar: new Float32Array(1),
    }),
  ).toBe(false);
  expect(
    isWorkerResponse({
      type: 'frame',
      id: 1,
      pair: 1,
      direction: 1,
      totalSoFar: new Uint8Array(1),
    }),
  ).toBe(false);
  expect(isWorkerResponse({ type: 'error', id: 1, message: 4 })).toBe(false);
  expect(isWorkerResponse({ type: 'unknown', id: 1 })).toBe(false);
});

test('rejects non-integer and negative pair numbers', () => {
  expect(() => makeReplayFrame(1.5, 1, new Float32Array(0))).toThrow();
  expect(() => makeReplayFrame(-1, 1, new Float32Array(0))).toThrow();
});
