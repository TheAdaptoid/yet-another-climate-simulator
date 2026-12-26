import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';

import type {
  ExplorerWorld,
  WorldSettings,
} from '../../src/core/explorer/world';
import { paintLayer } from '../../src/core/map/layers';
import { ClimateExplorer } from '../../src/ui/explorer/ClimateExplorer';
import type { PlaybackFrame } from '../../src/ui/explorer/rainPlayback';

const originalContext = Object.getOwnPropertyDescriptor(
  HTMLCanvasElement.prototype,
  'getContext',
);

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (originalContext) {
    Object.defineProperty(
      HTMLCanvasElement.prototype,
      'getContext',
      originalContext,
    );
  }
});

const settings = { seed: 17, size: 64, seaLevel: 30, dumpRate: 2, passes: 5 };

function fixtureWorld(): ExplorerWorld {
  const cells = settings.size * settings.size;
  return {
    width: settings.size,
    height: settings.size,
    elevation: new Float32Array(cells).fill(40),
    temperature: new Float32Array(cells).fill(10),
    rainfall: new Float32Array(cells).fill(15),
    waterMask: new Uint8Array(cells),
    biomeIds: new Uint8Array(cells).fill(8),
    maximumLandRain: 15,
    passes: settings.passes,
  };
}

function stubCanvasPaint(): ReturnType<
  typeof vi.fn<(image: ImageData) => void>
> {
  const paint = vi.fn<(image: ImageData) => void>();
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: () => ({ putImageData: paint }),
  });
  vi.stubGlobal(
    'ImageData',
    class {
      readonly data: Uint8ClampedArray;

      constructor(data: Uint8ClampedArray) {
        this.data = data;
      }
    },
  );
  return paint;
}

test('selecting a map layer changes its legend without recomputing the world', async () => {
  const user = userEvent.setup();
  const world = fixtureWorld();
  const compute = vi
    .fn<(settings: WorldSettings) => Promise<ExplorerWorld>>()
    .mockResolvedValue(world);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

  render(
    <ClimateExplorer
      initialSettings={settings}
      createClient={() => ({
        compute,
        replay: () => ({ pull: () => Promise.resolve(null), close: vi.fn() }),
        dispose: vi.fn(),
      })}
      drawSeed={() => 3}
    />,
  );

  expect(await screen.findByText('Steppe')).toBeVisible();
  const selector = screen.getByRole('combobox', { name: 'Map view' });
  expect(selector).toHaveValue('biomes');
  await user.tab();
  await user.selectOptions(selector, 'rainfall');
  expect(await screen.findByText('15 model units')).toBeVisible();
  expect(screen.getByText(/Map image unavailable/)).toBeVisible();
  expect(
    screen.queryByRole('button', { name: 'Play sweeps' }),
  ).not.toBeInTheDocument();
  expect(selector).toHaveFocus();
  expect(compute).toHaveBeenCalledTimes(1);
});

test('the explorer renders with no matchMedia support', async () => {
  vi.stubGlobal('matchMedia', undefined);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  render(
    <ClimateExplorer
      initialSettings={settings}
      createClient={() => ({
        compute: () => Promise.resolve(fixtureWorld()),
        replay: () => ({ pull: () => Promise.resolve(null), close: vi.fn() }),
        dispose: vi.fn(),
      })}
      drawSeed={() => 3}
    />,
  );

  expect(await screen.findByText('Steppe')).toBeVisible();
  expect(screen.getByLabelText('World seed')).toBeEnabled();
});

test('reduced-motion replay waits for Next sweep and closes when leaving Rainfall', async () => {
  const user = userEvent.setup();
  const world = fixtureWorld();
  stubCanvasPaint();
  vi.stubGlobal('matchMedia', () =>
    Object.assign(new EventTarget(), { matches: true }),
  );
  const pull = vi
    .fn<() => Promise<PlaybackFrame | null>>()
    .mockResolvedValueOnce({
      pair: 1,
      direction: 1,
      totalSoFar: new Float32Array(64 * 64).fill(3),
    })
    .mockResolvedValueOnce({
      pair: 1,
      direction: -1,
      totalSoFar: new Float32Array(64 * 64).fill(6),
    });
  const close = vi.fn();
  const replay = vi.fn(() => ({ pull, close }));
  render(
    <ClimateExplorer
      initialSettings={settings}
      createClient={() => ({
        compute: () => Promise.resolve(world),
        replay,
        dispose: vi.fn(),
      })}
      drawSeed={() => 3}
    />,
  );

  await screen.findByRole('img', { name: 'Biomes map' });
  const selector = screen.getByRole('combobox', { name: 'Map view' });
  await user.selectOptions(selector, 'rainfall');
  expect(replay).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Next sweep' }));
  expect(await screen.findByText('Pair 1 of 5 · West → east')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Next sweep' }));
  expect(await screen.findByText('Pair 1 of 5 · East → west')).toBeVisible();
  expect(pull).toHaveBeenCalledTimes(2);
  await user.selectOptions(selector, 'biomes');
  expect(close).toHaveBeenCalledTimes(1);
});

test('a superseded result cannot replace the newer world or its rainfall scale', async () => {
  const user = userEvent.setup();
  const world = fixtureWorld();
  const stale = Promise.withResolvers<ExplorerWorld>();
  const latest = Promise.withResolvers<ExplorerWorld>();
  const compute = vi
    .fn<(settings: WorldSettings) => Promise<ExplorerWorld>>()
    .mockResolvedValueOnce(world)
    .mockReturnValueOnce(stale.promise)
    .mockReturnValueOnce(latest.promise);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  render(
    <ClimateExplorer
      initialSettings={settings}
      createClient={() => ({
        compute,
        replay: () => ({ pull: () => Promise.resolve(null), close: vi.fn() }),
        dispose: vi.fn(),
      })}
      drawSeed={() => 3}
    />,
  );

  await screen.findByText('Steppe');
  const selector = screen.getByRole('combobox', { name: 'Map view' });
  await user.selectOptions(selector, 'rainfall');
  const dump = screen.getByRole('combobox', { name: 'Dump rate' });
  await user.selectOptions(dump, '3');
  await user.selectOptions(dump, '5');
  expect(screen.getByText('Updating world…')).toBeVisible();
  expect(screen.getByText('15 model units')).toBeVisible();
  await act(async () => {
    latest.resolve({ ...world, maximumLandRain: 27 });
    await latest.promise;
  });
  expect(selector).toHaveValue('biomes');
  await user.selectOptions(selector, 'rainfall');
  await act(async () => {
    stale.resolve({ ...world, maximumLandRain: 99 });
    await stale.promise;
  });
  expect(screen.getByText('27 model units')).toBeVisible();
  expect(screen.queryByText('99 model units')).not.toBeInTheDocument();
  expect(compute).toHaveBeenCalledTimes(3);
});

test('a failed worker job keeps the previous world until settings retry succeeds', async () => {
  const user = userEvent.setup();
  const world = fixtureWorld();
  const compute = vi
    .fn<(settings: WorldSettings) => Promise<ExplorerWorld>>()
    .mockResolvedValueOnce(world)
    .mockRejectedValueOnce(new Error('World worker failed'))
    .mockResolvedValueOnce({
      ...world,
      biomeIds: new Uint8Array(64 * 64).fill(3),
    });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  render(
    <ClimateExplorer
      initialSettings={settings}
      createClient={() => ({
        compute,
        replay: () => ({ pull: () => Promise.resolve(null), close: vi.fn() }),
        dispose: vi.fn(),
      })}
      drawSeed={() => 3}
    />,
  );

  expect(await screen.findByText('Steppe')).toBeVisible();
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Pass pairs' }),
    '1',
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'World worker failed',
  );
  expect(screen.getByText('Steppe')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Retry generation' }));
  expect(await screen.findByText('Peatland')).toBeVisible();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(compute).toHaveBeenLastCalledWith({
    width: 64,
    height: 64,
    seed: 17,
    seaLevel: 30,
    dumpRate: 2,
    passes: 1,
  });
});

test('an empty successful generation ends updating and keeps the last completed world', async () => {
  const user = userEvent.setup();
  const world = fixtureWorld();
  const compute = vi
    .fn<(settings: WorldSettings) => Promise<ExplorerWorld | undefined>>()
    .mockResolvedValueOnce(world)
    .mockResolvedValueOnce(undefined);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  render(
    <ClimateExplorer
      initialSettings={settings}
      createClient={() => ({
        compute,
        replay: () => ({ pull: () => Promise.resolve(null), close: vi.fn() }),
        dispose: vi.fn(),
      })}
      drawSeed={() => 3}
    />,
  );

  expect(await screen.findByText('Steppe')).toBeVisible();
  await user.selectOptions(screen.getByLabelText('Pass pairs'), '1');
  expect(screen.queryByText('Updating world…')).not.toBeInTheDocument();
  expect(screen.getByText('Steppe')).toBeVisible();
});

test('a stale rejected generation cannot replace the current world or show an error', async () => {
  const user = userEvent.setup();
  const world = fixtureWorld();
  const stale = Promise.withResolvers<ExplorerWorld>();
  const compute = vi
    .fn<(settings: WorldSettings) => Promise<ExplorerWorld>>()
    .mockResolvedValueOnce(world)
    .mockReturnValueOnce(stale.promise)
    .mockResolvedValueOnce(world);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  render(
    <ClimateExplorer
      initialSettings={settings}
      createClient={() => ({
        compute,
        replay: () => ({ pull: () => Promise.resolve(null), close: vi.fn() }),
        dispose: vi.fn(),
      })}
      drawSeed={() => 3}
    />,
  );

  expect(await screen.findByText('Steppe')).toBeVisible();
  const pairs = screen.getByLabelText('Pass pairs');
  await user.selectOptions(pairs, '1');
  await user.selectOptions(pairs, '2');
  await act(async () => {
    stale.reject(new Error('Stale worker failure'));
    await stale.promise.catch(() => undefined);
  });
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByText('Steppe')).toBeVisible();
});

test('a non-Error generation failure uses the accessible fallback message', async () => {
  const user = userEvent.setup();
  const compute = vi
    .fn<(settings: WorldSettings) => Promise<ExplorerWorld | undefined>>()
    .mockResolvedValueOnce(fixtureWorld())
    .mockRejectedValueOnce('worker unavailable');
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  render(
    <ClimateExplorer
      initialSettings={settings}
      createClient={() => ({
        compute,
        replay: () => ({ pull: () => Promise.resolve(null), close: vi.fn() }),
        dispose: vi.fn(),
      })}
      drawSeed={() => 3}
    />,
  );

  expect(await screen.findByText('Steppe')).toBeVisible();
  await user.selectOptions(screen.getByLabelText('Pass pairs'), '1');
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'The world could not be generated.',
  );
});

test('a failed settings change during replay restores the last completed rainfall map', async () => {
  const user = userEvent.setup();
  const world = fixtureWorld();
  const paint = stubCanvasPaint();
  const compute = vi
    .fn<() => Promise<ExplorerWorld>>()
    .mockResolvedValueOnce(world)
    .mockRejectedValueOnce(new Error('World worker failed'));
  const close = vi.fn();

  render(
    <ClimateExplorer
      initialSettings={settings}
      createClient={() => ({
        compute,
        replay: () => ({
          pull() {
            return Promise.resolve({
              pair: 1,
              direction: 1,
              totalSoFar: new Float32Array(64 * 64).fill(3),
            });
          },
          close,
        }),
        dispose: vi.fn(),
      })}
      drawSeed={() => 3}
    />,
  );
  await screen.findByRole('img', { name: 'Biomes map' });
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Map view' }),
    'rainfall',
  );
  await user.click(screen.getByRole('button', { name: 'Play sweeps' }));
  expect(await screen.findByText('Pair 1 of 5 · West → east')).toBeVisible();
  const finalRain = paintLayer('rainfall', world, {
    seaLevel: 30,
    rainMaxVisibleLand: 15,
    temperatureMin: -45,
    temperatureMax: 40,
  });
  expect(paint.mock.lastCall?.[0].data).not.toEqual(finalRain);

  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Pass pairs' }),
    '1',
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'World worker failed',
  );
  expect(close).toHaveBeenCalledOnce();
  expect(screen.getByText('Final rainfall map')).toBeVisible();
  expect(paint.mock.lastCall?.[0].data).toEqual(finalRain);
});

test('playback controls pause, resume, reverse, and return keyboard focus on restart', async () => {
  const user = userEvent.setup();
  const world = fixtureWorld();
  stubCanvasPaint();
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const ticks = new Map<number, FrameRequestCallback>();
  let nextId = 0;
  vi.stubGlobal('requestAnimationFrame', (tick: FrameRequestCallback) => {
    ticks.set(++nextId, tick);
    return nextId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    ticks.delete(id);
  });
  function advanceClock(time: number): void {
    now = time;
    const due = [...ticks.values()];
    ticks.clear();
    for (const tick of due) {
      tick(now);
    }
  }
  const motion = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal('matchMedia', () => motion);
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  const pull = vi
    .fn<() => Promise<PlaybackFrame | null>>()
    .mockResolvedValueOnce({
      pair: 1,
      direction: 1,
      totalSoFar: new Float32Array(64 * 64).fill(1),
    })
    .mockResolvedValueOnce({
      pair: 1,
      direction: -1,
      totalSoFar: new Float32Array(64 * 64).fill(2),
    });
  const close = vi.fn();

  render(
    <ClimateExplorer
      initialSettings={settings}
      createClient={() => ({
        compute: () => Promise.resolve(world),
        replay: () => ({ pull, close }),
        dispose: vi.fn(),
      })}
      drawSeed={() => 3}
    />,
  );
  await screen.findByRole('img', { name: 'Biomes map' });
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
    motion.dispatchEvent(
      Object.assign(new Event('change'), { matches: false }),
    );
  });
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Map view' }),
    'rainfall',
  );
  await user.click(screen.getByRole('button', { name: 'Play sweeps' }));
  expect(await screen.findByText('Pair 1 of 5 · West → east')).toBeVisible();
  act(() => {
    advanceClock(100);
  });
  await user.click(screen.getByRole('button', { name: 'Pause' }));
  expect(screen.getByText('Sweep paused')).toBeVisible();
  act(() => {
    advanceClock(600);
  });
  expect(pull).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('button', { name: 'Resume' }));
  act(() => {
    hidden.mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    advanceClock(1200);
  });
  expect(pull).toHaveBeenCalledTimes(1);
  act(() => {
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    advanceClock(1700);
  });
  expect(await screen.findByText('Pair 1 of 5 · East → west')).toBeVisible();
  act(() => {
    motion.dispatchEvent(Object.assign(new Event('change'), { matches: true }));
  });
  expect(screen.getByRole('button', { name: 'Next sweep' })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Restart' }));
  expect(screen.getByRole('button', { name: 'Next sweep' })).toHaveFocus();
  expect(screen.getByText('0 of 10 sweeps', { selector: 'p' })).toBeVisible();
  expect(close).toHaveBeenCalledOnce();
});

test('a paint failure keeps the legend available and allows playback once the canvas recovers', async () => {
  const user = userEvent.setup();
  const paint = stubCanvasPaint();
  paint.mockImplementationOnce(() => {
    throw new DOMException(
      'Canvas temporarily unavailable',
      'InvalidStateError',
    );
  });
  render(
    <ClimateExplorer
      initialSettings={settings}
      createClient={() => ({
        compute: () => Promise.resolve(fixtureWorld()),
        replay: () => ({ pull: () => Promise.resolve(null), close: vi.fn() }),
        dispose: vi.fn(),
      })}
      drawSeed={() => 3}
    />,
  );

  expect(await screen.findByText('Steppe')).toBeVisible();
  expect(screen.getByText(/Map image unavailable/)).toBeVisible();
  await user.selectOptions(screen.getByLabelText('Map view'), 'rainfall');
  expect(
    await screen.findByRole('img', { name: 'Rainfall map' }),
  ).toBeVisible();
  expect(screen.queryByText(/Map image unavailable/)).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Play sweeps' })).toBeEnabled();
});
