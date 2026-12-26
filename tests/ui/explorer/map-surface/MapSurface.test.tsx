import { render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { MapSurface } from '../../../../src/ui/explorer/map-surface/MapSurface';
import type {
  CanvasFrame,
  FrameSource,
} from '../../../../src/ui/explorer/map-surface/types';

type Paint = (frame: CanvasFrame) => void;

type PutCall = {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
  readonly x: number;
  readonly y: number;
};

const putCalls: PutCall[] = [];
let contextAvailable = true;
let contextError: Error | null = null;
let putError: Error | null = null;
let imageDataError: Error | null = null;
const cleanupCalls: string[] = [];

function makeFrame(
  width: number,
  height: number,
  color: readonly [number, number, number, number],
): CanvasFrame {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < rgba.length; index += 4) {
    rgba.set(color, index);
  }
  return { width, height, rgba };
}

function makeSource(name: string): {
  readonly source: FrameSource;
  readonly emit: Paint;
  readonly emitStale: Paint;
} {
  let paint: Paint | null = null;
  const callbacks: Paint[] = [];
  return {
    source: {
      subscribe: (nextPaint: Paint) => {
        paint = nextPaint;
        callbacks.push(nextPaint);
        return () => {
          cleanupCalls.push(name);
          paint = null;
        };
      },
    },
    emit: (frame: CanvasFrame) => {
      if (paint) {
        paint(frame);
      }
    },
    emitStale: (frame: CanvasFrame) => {
      callbacks[0]?.(frame);
    },
  };
}

class TestImageData {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;

  constructor(data: Uint8ClampedArray, width: number, height: number) {
    if (imageDataError) {
      throw imageDataError;
    }
    if (data.length !== width * height * 4) {
      throw new RangeError('RGBA byte count does not match frame dimensions');
    }
    this.data = data;
    this.width = width;
    this.height = height;
  }
}

function stubCanvas(): void {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: () => {
      if (contextError) {
        throw contextError;
      }
      return contextAvailable
        ? {
            putImageData: (image: ImageData, x: number, y: number): void => {
              if (putError) {
                throw putError;
              }
              putCalls.push({
                data: image.data,
                width: image.width,
                height: image.height,
                x,
                y,
              });
            },
          }
        : null;
    },
  });
  vi.stubGlobal('ImageData', TestImageData);
}

function renderSurface(
  source: FrameSource,
  onUnavailable: () => void = vi.fn(),
  title = 'Biomes map',
  onRecovered?: () => void,
): ReturnType<typeof render> {
  return render(
    <>
      <MapSurface
        title={title}
        descriptionId="active-map-description"
        source={source}
        onUnavailable={onUnavailable}
        {...(onRecovered ? { onRecovered } : {})}
      />
      <p id="active-map-description">2 by 3 cells. Blue is open water.</p>
      <button type="button">Change settings</button>
    </>,
  );
}

beforeEach(() => {
  putCalls.length = 0;
  cleanupCalls.length = 0;
});

afterEach(() => {
  contextAvailable = true;
  contextError = null;
  putError = null;
  imageDataError = null;
  vi.unstubAllGlobals();
});

test('paints each delivered frame once at exact backing dimensions and keeps natural shape', () => {
  stubCanvas();
  const fixture = makeSource('initial');
  renderSurface(fixture.source);

  expect(putCalls).toHaveLength(0);
  const frame = makeFrame(2, 3, [12, 34, 56, 255]);
  fixture.emit(frame);

  const canvas = screen.getByRole('img', { name: 'Biomes map' });
  expect(canvas).toHaveAttribute('width', '2');
  expect(canvas).toHaveAttribute('height', '3');
  expect(putCalls).toHaveLength(1);
  expect(putCalls[0]).toEqual({
    data: frame.rgba,
    width: 2,
    height: 3,
    x: 0,
    y: 0,
  });
});

test('associates the named canvas with the parent-owned description', () => {
  stubCanvas();
  const fixture = makeSource('accessible');
  renderSurface(fixture.source);

  const canvas = screen.getByRole('img', { name: 'Biomes map' });
  expect(canvas).toHaveAttribute('aria-describedby', 'active-map-description');
  expect(screen.getByText('2 by 3 cells. Blue is open water.')).toBeVisible();
});

test('replaces sources, unsubscribes the old source, and ignores a stale callback', () => {
  stubCanvas();
  const first = makeSource('first');
  const second = makeSource('second');
  const view = renderSurface(first.source);

  view.rerender(
    <>
      <MapSurface
        title="Temperature map"
        descriptionId="active-map-description"
        source={second.source}
        onUnavailable={vi.fn()}
      />
      <p id="active-map-description">Temperature in both seasons.</p>
      <button type="button">Change settings</button>
    </>,
  );

  expect(cleanupCalls).toEqual(['first']);
  first.emitStale(makeFrame(4, 1, [9, 8, 7, 255]));
  expect(putCalls).toHaveLength(0);
  expect(screen.getByRole('img', { name: 'Temperature map' })).toHaveAttribute(
    'aria-describedby',
    'active-map-description',
  );
  second.emit(makeFrame(3, 2, [90, 80, 70, 255]));
  expect(putCalls).toHaveLength(1);
  expect([putCalls[0]?.width, putCalls[0]?.height]).toEqual([3, 2]);
});

test('unmounting unsubscribes exactly once', () => {
  stubCanvas();
  const fixture = makeSource('unmount');
  const view = renderSurface(fixture.source);

  view.unmount();
  expect(cleanupCalls).toEqual(['unmount']);
});

test('Strict Mode replay invalidates the first subscription before the second paints', () => {
  stubCanvas();
  const fixture = makeSource('strict');
  render(
    <StrictMode>
      <MapSurface
        title="Biomes map"
        descriptionId="active-map-description"
        source={fixture.source}
        onUnavailable={vi.fn()}
      />
      <p id="active-map-description">Map description.</p>
    </StrictMode>,
  );

  expect(cleanupCalls).toEqual(['strict']);
  fixture.emitStale(makeFrame(2, 2, [1, 2, 3, 255]));
  expect(putCalls).toHaveLength(0);
  fixture.emit(makeFrame(2, 2, [4, 5, 6, 255]));
  expect(putCalls).toHaveLength(1);
});

test('prop-only rerenders do not resubscribe or repaint', () => {
  stubCanvas();
  const fixture = makeSource('stable');
  const onUnavailable = vi.fn();
  const view = renderSurface(fixture.source, onUnavailable);
  fixture.emit(makeFrame(2, 3, [1, 2, 3, 255]));
  const firstCallCount = putCalls.length;

  view.rerender(
    <>
      <MapSurface
        title="Biomes map"
        descriptionId="active-map-description"
        source={fixture.source}
        onUnavailable={onUnavailable}
      />
      <p id="active-map-description">Updated textual result.</p>
      <button type="button">Change settings</button>
    </>,
  );

  expect(putCalls).toHaveLength(firstCallCount);
  expect(cleanupCalls).toEqual([]);
});

test('reports a missing context once and leaves the accessible fallback available', () => {
  stubCanvas();
  contextAvailable = false;
  const fixture = makeSource('missing-context');
  const onUnavailable = vi.fn();
  renderSurface(fixture.source, onUnavailable);
  fixture.emit(makeFrame(2, 3, [1, 2, 3, 255]));

  expect(onUnavailable).toHaveBeenCalledTimes(1);
  expect(putCalls).toHaveLength(0);
  expect(screen.getByText('2 by 3 cells. Blue is open water.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Change settings' })).toBeEnabled();
  expect(screen.queryByRole('img', { name: 'Biomes map' })).toBeNull();
  expect(screen.getByLabelText('Biomes map')).toHaveAttribute('hidden');
});

test('reports a DOM context acquisition failure and hides the empty canvas', () => {
  stubCanvas();
  contextError = new DOMException(
    '2D context unavailable',
    'NotSupportedError',
  );
  const fixture = makeSource('context-exception');
  const onUnavailable = vi.fn();

  renderSurface(fixture.source, onUnavailable);

  expect(onUnavailable).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('img', { name: 'Biomes map' })).toBeNull();
  expect(screen.getByText('2 by 3 cells. Blue is open water.')).toBeVisible();
});

test('does not turn a programmer context error into an unavailable fallback', () => {
  stubCanvas();
  contextError = new Error('unexpected context contract error');
  const fixture = makeSource('programmer-context-error');
  const onUnavailable = vi.fn();

  expect(() => {
    renderSurface(fixture.source, onUnavailable);
  }).toThrow();
  expect(onUnavailable).not.toHaveBeenCalled();
});

test('reports a recoverable DOM paint error once without swallowing invalid frame errors', () => {
  stubCanvas();
  const fixture = makeSource('paint-error');
  const onUnavailable = vi.fn();
  renderSurface(fixture.source, onUnavailable);
  putError = new DOMException('canvas unavailable', 'InvalidStateError');
  fixture.emit(makeFrame(2, 3, [1, 2, 3, 255]));
  fixture.emit(makeFrame(2, 3, [4, 5, 6, 255]));

  expect(onUnavailable).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('img', { name: 'Biomes map' })).toBeNull();
});

test('recovers on a later frame from the same source without resubscribing', () => {
  stubCanvas();
  const fixture = makeSource('recover');
  const onUnavailable = vi.fn();
  const onRecovered = vi.fn();
  renderSurface(fixture.source, onUnavailable, 'Biomes map', onRecovered);

  putError = new DOMException('temporary draw failure', 'InvalidStateError');
  fixture.emit(makeFrame(2, 3, [1, 2, 3, 255]));
  expect(onUnavailable).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText('Biomes map')).toHaveAttribute('hidden');
  expect(onRecovered).not.toHaveBeenCalled();

  putError = null;
  const recoveredFrame = makeFrame(3, 2, [9, 8, 7, 255]);
  fixture.emit(recoveredFrame);
  fixture.emit(makeFrame(2, 2, [6, 5, 4, 255]));

  expect(onUnavailable).toHaveBeenCalledTimes(1);
  expect(onRecovered).toHaveBeenCalledTimes(1);
  expect(cleanupCalls).toEqual([]);
  expect(screen.getByRole('img', { name: 'Biomes map' })).not.toHaveAttribute(
    'hidden',
  );
  expect([putCalls[0]?.width, putCalls[0]?.height]).toEqual([3, 2]);
  expect(putCalls[0]?.data).toBe(recoveredFrame.rgba);
});

test('recovers from ImageData InvalidStateError without requiring a recovery callback', () => {
  stubCanvas();
  const fixture = makeSource('image-data-recover');
  const onUnavailable = vi.fn();
  renderSurface(fixture.source, onUnavailable);

  imageDataError = new DOMException(
    'temporary image data failure',
    'InvalidStateError',
  );
  fixture.emit(makeFrame(2, 3, [1, 2, 3, 255]));
  expect(onUnavailable).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText('Biomes map')).toHaveAttribute('hidden');

  imageDataError = null;
  const recoveredFrame = makeFrame(2, 3, [9, 8, 7, 255]);
  fixture.emit(recoveredFrame);

  expect(onUnavailable).toHaveBeenCalledTimes(1);
  expect(cleanupCalls).toEqual([]);
  expect(screen.getByRole('img', { name: 'Biomes map' })).not.toHaveAttribute(
    'hidden',
  );
  expect(putCalls[0]?.data).toBe(recoveredFrame.rgba);
});

test('lets programmer errors from the canvas API propagate', () => {
  stubCanvas();
  const fixture = makeSource('programmer-error');
  renderSurface(fixture.source);
  putError = new Error('unexpected canvas contract error');

  expect(() => {
    fixture.emit(makeFrame(2, 3, [1, 2, 3, 255]));
  }).toThrow('unexpected canvas contract error');
});

test('does not turn invalid frame data into an unavailable-context fallback', () => {
  stubCanvas();
  const fixture = makeSource('invalid-frame');
  const onUnavailable = vi.fn();
  renderSurface(fixture.source, onUnavailable);

  expect(() => {
    fixture.emit({ width: 2, height: 3, rgba: new Uint8ClampedArray(4) });
  }).toThrow(RangeError);
  expect(onUnavailable).not.toHaveBeenCalled();
  expect(screen.getByRole('img', { name: 'Biomes map' })).toBeVisible();
});

test('does not treat an ImageData IndexSizeError as a transient paint failure', () => {
  stubCanvas();
  const fixture = makeSource('invalid-image-data');
  const onUnavailable = vi.fn();
  renderSurface(fixture.source, onUnavailable);
  imageDataError = new DOMException(
    'frame dimensions do not match',
    'IndexSizeError',
  );

  expect(() => {
    fixture.emit(makeFrame(2, 3, [1, 2, 3, 255]));
  }).toThrow('frame dimensions do not match');
  expect(onUnavailable).not.toHaveBeenCalled();
  expect(screen.getByRole('img', { name: 'Biomes map' })).toBeVisible();
});
