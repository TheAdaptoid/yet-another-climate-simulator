import { render, screen, within } from '@testing-library/react';
import { act } from 'react';
import { afterEach, expect, test, vi } from 'vitest';

import { MapCanvas } from '../../src/ui/MapCanvas';

type PlaybackFrame = (ts: number) => void;

type PutCall = {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  dx: number;
  dy: number;
  dirtyX: number | null;
  dirtyY: number | null;
  dirtyWidth: number | null;
  dirtyHeight: number | null;
};

const testWidth = 4; // tiny world: two water columns, then rising land on every row
const seaLevel = 30;
const dumpRate = 2;
const rowPattern = [10, 20, 50, 60];

let putCalls: PutCall[] = [];
let queuedFrames: PlaybackFrame[] = [];
let cancelledIds: number[] = [];
let nextFrameId = 0;

class TestImageData {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;

  constructor(data: Uint8ClampedArray, width: number, height: number) {
    this.data = data;
    this.width = width;
    this.height = height;
  }
}

function recordPut(
  image: ImageData,
  dx: number,
  dy: number,
  dirtyX?: number,
  dirtyY?: number,
  dirtyWidth?: number,
  dirtyHeight?: number,
): void {
  putCalls.push({
    data: image.data,
    width: image.width,
    height: image.height,
    dx,
    dy,
    dirtyX: dirtyX ?? null,
    dirtyY: dirtyY ?? null,
    dirtyWidth: dirtyWidth ?? null,
    dirtyHeight: dirtyHeight ?? null,
  });
}

function stubCanvasContext(provideContext: boolean): void {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: () => (provideContext ? { putImageData: recordPut } : null),
  });
}

function captureFrames(): void {
  vi.stubGlobal('requestAnimationFrame', (callback: PlaybackFrame) => {
    nextFrameId++;
    queuedFrames.push(callback);
    return nextFrameId; // distinct ids, like the real API
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    cancelledIds.push(id);
  });
  vi.stubGlobal('ImageData', TestImageData);
}

/** Invoke the most recently scheduled frame with a chosen timestamp. */
function drive(ts: number): void {
  const frame = queuedFrames.shift();
  if (!frame) {
    throw new Error('no playback frame was scheduled');
  }
  act(() => {
    frame(ts);
  });
}

function buildHeights(): Uint8Array {
  const heights = new Uint8Array(testWidth * testWidth);
  for (let r = 0; r < testWidth; r++) {
    heights.set(rowPattern, r * testWidth); // every row identical
  }
  return heights;
}

function markerLeft(): string | null {
  const marker = screen.queryByTestId('cloud-marker');
  if (!marker) {
    return null; // no marker rendered — hidden before the first step, or Instant mode
  }
  return marker.style.left;
}

afterEach(() => {
  // Every test stubs getContext before rendering; vitest isolates the environment per file.
  vi.unstubAllGlobals();
  putCalls = [];
  queuedFrames = [];
  cancelledIds = [];
  nextFrameId = 0;
});

test('instant mode paints the finished map once — no frames, no marker', () => {
  stubCanvasContext(true);
  captureFrames();
  render(
    <MapCanvas
      width={testWidth}
      heights={buildHeights()}
      seaLevel={seaLevel}
      dumpRate={dumpRate}
      mode="instant"
    />,
  );

  const canvas = screen.getByTestId<HTMLCanvasElement>('map-canvas');
  expect(canvas.width).toBe(testWidth); // W×W backing store, DPR-independent
  expect(canvas.height).toBe(testWidth);

  expect(putCalls.length).toBe(1); // the whole map, painted exactly once
  for (const call of putCalls) {
    expect([
      call.dirtyX,
      call.dirtyY,
      call.dirtyWidth,
      call.dirtyHeight,
    ]).toEqual([null, null, null, null]); // full-frame put, no dirty rect
    expect(Array.from(call.data.slice(8, 12))).toEqual([36, 85, 214, 255]); // row-0 land column 2 is fully wet — the REVEALED buffer
    expect(Array.from(call.data.slice(0, 4))).toEqual([255, 255, 255, 255]); // water stays pure white
  }

  expect(queuedFrames.length).toBe(0); // instant schedules no playback frames
  expect(markerLeft()).toBeNull(); // marker hidden in Instant mode
});

test('real-time mode paints the whole dry frame before any step', () => {
  stubCanvasContext(true);
  captureFrames();
  render(
    <MapCanvas
      width={testWidth}
      heights={buildHeights()}
      seaLevel={seaLevel}
      dumpRate={dumpRate}
      mode="realtime"
    />,
  );

  expect(putCalls.length).toBe(1); // geography first, land still at t = 0
  for (const call of putCalls) {
    expect([
      call.dirtyX,
      call.dirtyY,
      call.dirtyWidth,
      call.dirtyHeight,
    ]).toEqual([null, null, null, null]);
    expect(Array.from(call.data.slice(8, 12))).toEqual([210, 59, 50, 255]); // dry red at the first land column
  }

  expect(markerLeft()).toBeNull(); // hidden before the first step
});

test('playback reveals column strips left→right and tracks the marker', () => {
  stubCanvasContext(true);
  captureFrames();
  render(
    <MapCanvas
      width={testWidth}
      heights={buildHeights()}
      seaLevel={seaLevel}
      dumpRate={dumpRate}
      mode="realtime"
    />,
  );

  drive(0); // baseline frame — reveals nothing yet
  expect(markerLeft()).toBeNull(); // still hidden after the empty baseline

  drive(10); // column 0 due
  expect(markerLeft()).toBe('12.5%'); // (0 + 0.5) / 4 across the gutter

  drive(20); // column 1 due
  expect(markerLeft()).toBe('37.5%');

  drive(30); // column 2 due
  expect(markerLeft()).toBe('62.5%');

  drive(40); // column 3 — the final column; playback stops itself here
  expect(markerLeft()).toBe('87.5%');
  expect(queuedFrames.length).toBe(0); // nothing left scheduled after the last column

  expect(putCalls.length).toBe(5); // one dry frame plus four column strips
  const stripRects = putCalls
    .slice(1)
    .map((call) => [call.dirtyX, call.dirtyWidth]);
  expect(stripRects).toEqual([
    [0, 1],
    [1, 1],
    [2, 1],
    [3, 1],
  ]);
  for (const call of putCalls.slice(1)) {
    expect([call.dx, call.dy]).toEqual([0, 0]); // dirty-rect origin is always 0,0
    expect(Array.from(call.data.slice(8, 12))).toEqual([36, 85, 214, 255]); // strips carry the revealed ramp
  }
});

test('one frame owing several columns paints a single wide strip', () => {
  stubCanvasContext(true);
  captureFrames();
  render(
    <MapCanvas
      width={testWidth}
      heights={buildHeights()}
      seaLevel={seaLevel}
      dumpRate={dumpRate}
      mode="realtime"
    />,
  );

  drive(0); // baseline
  drive(25); // two whole steps due in this frame; remainder kept by playback

  expect(putCalls.length).toBe(2); // dry frame + one strip covering both columns
  for (const call of putCalls.slice(1)) {
    expect([call.dirtyX, call.dirtyWidth]).toEqual([0, 2]); // span = lastDue − firstDue + 1
  }

  expect(markerLeft()).toBe('37.5%'); // marker tracks the latest column (1)
});

test('a canvas without a 2D context paints nothing and starts no playback', () => {
  stubCanvasContext(false); // getContext honestly returns null, as jsdom does unstubbed
  captureFrames();
  render(
    <MapCanvas
      width={testWidth}
      heights={buildHeights()}
      seaLevel={seaLevel}
      dumpRate={dumpRate}
      mode="realtime"
    />,
  );

  expect(putCalls.length).toBe(0);
  expect(queuedFrames.length).toBe(0); // playback aborted before scheduling anything
});

test('unmounting mid-playback cancels the queued playback frame', () => {
  stubCanvasContext(true);
  captureFrames();
  const { unmount } = render(
    <MapCanvas
      width={testWidth}
      heights={buildHeights()}
      seaLevel={seaLevel}
      dumpRate={dumpRate}
      mode="realtime"
    />,
  ); // schedules frame id 1 at mount

  drive(0); // baseline fires; the rescheduled frame (id 2) is still queued
  unmount(); // React runs the ref's playback cleanup on teardown

  expect(cancelledIds).toEqual([2]); // no orphaned rAF loop survives the component
});

test('the cloud marker lives in a reserved gutter strip above the canvas', () => {
  stubCanvasContext(true);
  captureFrames();
  render(
    <MapCanvas
      width={testWidth}
      heights={buildHeights()}
      seaLevel={seaLevel}
      dumpRate={dumpRate}
      mode="realtime"
    />,
  );

  // querySelectorAll returns document order, so this pins the strip before the canvas
  const ordered = screen
    .getAllByTestId(/^(marker-gutter|map-canvas)$/)
    .map((element) => element.getAttribute('data-testid'));
  expect(ordered).toEqual(['marker-gutter', 'map-canvas']); // reserved from the start — no layout shift when the marker appears

  drive(0); // baseline — nothing revealed yet
  drive(10); // column 0 due — the marker appears
  const gutter = screen.getByTestId('marker-gutter');
  expect(within(gutter).getByTestId('cloud-marker')).toBeDefined(); // the SVG sits inside the gutter, never over map pixels
});
