import { afterEach, expect, test, vi } from 'vitest';

import { startPlayback } from '../../src/ui/usePlayback';

type PlaybackFrame = (ts: number) => void;

let queuedFrames: PlaybackFrame[] = [];
let cancelledIds: number[] = [];
let nextFrameId = 0;

function captureFrames(): void {
  vi.stubGlobal('requestAnimationFrame', (callback: PlaybackFrame) => {
    nextFrameId++;
    queuedFrames.push(callback);
    return nextFrameId; // distinct ids, like the real API
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    cancelledIds.push(id);
  });
}

/** Invoke the most recently scheduled frame with a chosen timestamp. */
function drive(ts: number): void {
  const frame = queuedFrames.shift();
  if (!frame) {
    throw new Error('no playback frame was scheduled');
  }
  frame(ts);
}

function setDocumentHidden(hidden: boolean): void {
  Object.defineProperty(document, 'hidden', {
    configurable: true,
    value: hidden,
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  queuedFrames = [];
  cancelledIds = [];
  nextFrameId = 0;
  setDocumentHidden(false);
});

test('reveals exactly one column per whole accumulated step', () => {
  captureFrames();
  const steps: [number, number][] = [];
  const stop = startPlayback(8, (firstDueCol, lastDueCol) => {
    steps.push([firstDueCol, lastDueCol]);
  });

  drive(0); // baseline frame — nothing due yet
  expect(steps.length).toBe(0);

  drive(10);
  drive(20);

  expect(steps).toEqual([
    [0, 0],
    [1, 1],
  ]);
  stop();
});

test('keeps the sub-step remainder across frames', () => {
  captureFrames();
  const steps: [number, number][] = [];
  const stop = startPlayback(8, (firstDueCol, lastDueCol) => {
    steps.push([firstDueCol, lastDueCol]);
  });

  drive(0); // baseline at ts 0
  drive(7); // accumulator 7 — below a step
  expect(steps.length).toBe(0);

  drive(14); // accumulator now 14 → one column revealed, remainder 4 kept
  expect(steps).toEqual([[0, 0]]);

  drive(20); // +6 ms on the retained remainder reaches 10 → second column
  expect(steps).toEqual([
    [0, 0],
    [1, 1],
  ]);
  stop();
});

test('paints all newly due columns together in one frame', () => {
  captureFrames();
  const steps: [number, number][] = [];
  const stop = startPlayback(8, (firstDueCol, lastDueCol) => {
    steps.push([firstDueCol, lastDueCol]);
  });

  drive(0);
  drive(25); // two whole steps due in one frame; remainder 5 retained

  expect(steps).toEqual([[0, 1]]);
  stop();
});

test('stops scheduling once the final column is revealed', () => {
  captureFrames();
  const steps: [number, number][] = [];
  const stop = startPlayback(3, (firstDueCol, lastDueCol) => {
    steps.push([firstDueCol, lastDueCol]);
  });

  drive(0);
  drive(10);
  drive(20);
  drive(30); // reveals column 2 — the final column of width 3

  expect(steps).toEqual([
    [0, 0],
    [1, 1],
    [2, 2],
  ]);
  expect(queuedFrames.length).toBe(0); // playback is done; nothing left scheduled
  stop();
  expect(cancelledIds).toEqual([]); // nothing pending → cleanup cancels no frame
});

test('returning from hidden resets the clock so no catch-up burst fires', () => {
  captureFrames();
  const steps: [number, number][] = [];
  const stop = startPlayback(8, (firstDueCol, lastDueCol) => {
    steps.push([firstDueCol, lastDueCol]);
  });

  drive(0); // baseline at ts 0

  setDocumentHidden(true);
  document.dispatchEvent(new Event('visibilitychange')); // leaving: clock untouched
  setDocumentHidden(false);
  document.dispatchEvent(new Event('visibilitychange')); // returning: clock reset

  drive(10_000); // ten seconds "hidden" — but the reset means no burst
  expect(steps.length).toBe(0);

  drive(10_010); // normal cadence resumes from the fresh baseline
  expect(steps).toEqual([[0, 0]]);
  stop();
});

test('cleanup cancels the pending frame and removes the visibility listener', () => {
  captureFrames();
  const removeSpy = vi.spyOn(document, 'removeEventListener');
  const stop = startPlayback(8, () => undefined);

  drive(0); // baseline only; the rescheduled frame (id 2) is still queued
  stop();

  expect(removeSpy).toHaveBeenCalledWith(
    'visibilitychange',
    expect.any(Function),
  );
  expect(cancelledIds).toEqual([2]); // the queued frame is dropped, not orphaned
});
