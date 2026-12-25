import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { landColor, paintDryBuffer, waterRgb } from '../../src/core/colors';
import { generateHeights } from '../../src/core/terrain';
import { defaultSeaLevel } from '../../src/core/types';
import { App } from '../../src/ui/App';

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

let putCalls: PutCall[] = [];
const liveFrames = new Map<number, PlaybackFrame>(); // id → callback; cancelled frames leave the queue
let cancelledIds: number[] = [];
let nextFrameId = 0;
let seedDraws: number[] = [];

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

function stubCanvasContext(): void {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: () => ({ putImageData: recordPut }),
  });
}

function captureFrames(): void {
  vi.stubGlobal('requestAnimationFrame', (callback: PlaybackFrame) => {
    nextFrameId++;
    liveFrames.set(nextFrameId, callback);
    return nextFrameId; // distinct ids, like the real API
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    cancelledIds.push(id);
    liveFrames.delete(id); // a cancelled frame must never fire again after a restart
  });
  vi.stubGlobal('ImageData', TestImageData);
}

/** Deterministic crypto draws — the boot seed is always 7 unless a test queues more. */
function stubCrypto(draws: number[]): void {
  seedDraws = draws;
  vi.stubGlobal('crypto', {
    getRandomValues(target: Uint32Array): Uint32Array {
      const next = seedDraws.shift();
      if (next === undefined) {
        throw new Error('unexpected crypto draw');
      }
      target[0] = next;
      return target;
    },
  });
}

/** Invoke the oldest still-queued frame — playbacks here are strictly sequential. */
function drive(ts: number): void {
  const id = pendingFrameId();
  const frame = liveFrames.get(id);
  if (!frame) {
    throw new Error('no playback frame was scheduled');
  }
  liveFrames.delete(id);
  act(() => {
    frame(ts);
  });
}

function pendingFrameId(): number {
  const ids = [...liveFrames.keys()];
  if (ids.length === 0) {
    throw new Error('no playback frame is queued');
  }
  return Math.min(...ids);
}

function markerLeft(): string | null {
  const marker = screen.queryByTestId('cloud-marker');
  if (!marker) {
    return null; // no marker rendered — hidden before the first step, or in Instant mode
  }
  return marker.style.left;
}

beforeEach(() => {
  putCalls = [];
  liveFrames.clear();
  cancelledIds = [];
  nextFrameId = 0;
  seedDraws = [];
  stubCanvasContext();
  captureFrames();
  stubCrypto([7]); // every test boots from the same world: seed 7, one draw consumed
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test('default render shows Instant mode at size 1024, sea level 30, dump rate 2 — Replay disabled', () => {
  render(<App />);

  expect(screen.getByLabelText<HTMLSelectElement>('Map size').value).toBe(
    '1024',
  );

  const slider = screen.getByLabelText<HTMLInputElement>('Sea level');
  expect(slider.value).toBe('30');
  expect(screen.getByTestId('sea-readout')).toHaveTextContent(/^30$/);

  expect(screen.getByLabelText<HTMLSelectElement>('Dump rate').value).toBe('2');

  expect(screen.getByLabelText<HTMLInputElement>('Seed').value).toBe('7');
  expect(screen.getByTestId('seed-readout')).toHaveTextContent(/^7$/);

  expect(screen.getByLabelText<HTMLInputElement>('Instant')).toBeChecked();
  expect(
    screen.getByLabelText<HTMLInputElement>('Real-time'),
  ).not.toBeChecked();
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: 'Replay' }),
  ).toBeDisabled();

  const canvas = screen.getByTestId<HTMLCanvasElement>('map-canvas');
  expect(canvas.width).toBe(1024); // W×W backing store, DPR-independent
  expect(canvas.height).toBe(1024);

  expect(putCalls.length).toBe(1); // Instant paints the finished map exactly once
  for (const call of putCalls) {
    expect([
      call.dirtyX,
      call.dirtyY,
      call.dirtyWidth,
      call.dirtyHeight,
    ]).toEqual([null, null, null, null]); // full-frame put, no dirty rect
  }

  expect(liveFrames.size).toBe(0); // Instant schedules no playback frames
  expect(screen.queryByRole('alert')).toBeNull(); // no seed error at boot
});

test('each readout stays grouped with its control at every width', () => {
  render(<App />);

  // grouping is a DOM contract jsdom can assert: the readout lives inside the same field unit as its control, so toolbar wrapping can never strand it on its own line
  const seedField = screen.getByTestId('seed-field');
  expect(
    within(seedField).getByLabelText<HTMLInputElement>('Seed'),
  ).toBeDefined();
  expect(within(seedField).getByTestId('seed-readout')).toBeDefined();

  const seaField = screen.getByTestId('sea-field');
  expect(
    within(seaField).getByLabelText<HTMLInputElement>('Sea level'),
  ).toBeDefined();
  expect(within(seaField).getByTestId('sea-readout')).toBeDefined();
});

test('the map legend swatches match the real palette', () => {
  render(<App />);

  // Expected colors are derived from the color functions themselves, so a palette change moves the test with it — no duplicated literals that could drift.
  const water = `rgb(${waterRgb.join(', ')})`;
  const dryEnd = landColor(0, 1); // t=0: the ramp's dry end
  const wetEnd = landColor(1, 1); // t=1: the ramp's wet end
  const swatches = screen.getAllByTestId('legend-swatch');

  expect(swatches.map((swatch) => swatch.style.background)).toEqual([
    water,
    `rgb(${dryEnd.join(', ')})`,
    `rgb(${wetEnd.join(', ')})`,
  ]);
});

test('the legend names each map color in plain language', () => {
  render(<App />);

  const items = within(screen.getByTestId('map-legend')).getAllByRole(
    'listitem',
  );
  expect(items.map((item) => item.textContent.trim())).toEqual([
    'Water',
    'Dry land',
    'Wet land',
  ]);
  // swatches are decoration: meaning comes from the text, never color alone
  for (const swatch of screen.getAllByTestId('legend-swatch')) {
    expect(swatch).toHaveAttribute('aria-hidden', 'true');
  }
});

test('a valid seeded draft applies immediately; the raw text is canonicalized on blur', async () => {
  render(<App />);
  const user = userEvent.setup();
  const field = screen.getByLabelText<HTMLInputElement>('Seed');

  fireEvent.change(field, { target: { value: '042' } }); // leading zeros allowed — same world as 42
  expect(screen.getByTestId('seed-readout')).toHaveTextContent(/^42$/);
  expect(field.value).toBe('042'); // the raw draft stays until blur
  expect(putCalls.length).toBe(2); // the new world repainted immediately

  field.focus();
  await user.tab(); // blur canonicalizes valid text in the field
  expect(field.value).toBe('42');
  expect(screen.getByTestId('seed-readout')).toHaveTextContent(/^42$/);
});

test('invalid drafts show an inline error and keep the last valid world', async () => {
  render(<App />);
  const user = userEvent.setup();
  const field = screen.getByLabelText<HTMLInputElement>('Seed');

  fireEvent.change(field, { target: { value: 'abc' } });
  expect(screen.getByRole('alert')).toBeInTheDocument();
  expect(screen.getByTestId('seed-readout')).toHaveTextContent(/^7$/); // last valid world kept
  expect(putCalls.length).toBe(1); // no repaint — the seed never changed

  field.focus();
  await user.tab(); // invalid text stays editable through blur
  expect(field.value).toBe('abc');
  expect(screen.getByRole('alert')).toBeInTheDocument();

  fireEvent.change(field, { target: { value: '0' } }); // below minSeed
  expect(screen.getByRole('alert')).toBeInTheDocument();
  fireEvent.change(field, { target: { value: String(4_294_967_296) } }); // above maxSeed
  expect(screen.getByRole('alert')).toBeInTheDocument();
  expect(putCalls.length).toBe(1); // still frozen across every invalid draft
});

test('Regenerate fills field and readout, overriding an invalid draft', async () => {
  stubCrypto([7, 12_345]); // boot draw, then the Regenerate draw
  render(<App />);
  const user = userEvent.setup();

  fireEvent.change(screen.getByLabelText<HTMLInputElement>('Seed'), {
    target: { value: 'abc' },
  });
  expect(screen.getByRole('alert')).toBeInTheDocument();

  await user.click(
    screen.getByRole<HTMLButtonElement>('button', { name: 'Regenerate' }),
  );
  expect(screen.getByLabelText<HTMLInputElement>('Seed').value).toBe('12345');
  expect(screen.getByTestId('seed-readout')).toHaveTextContent(/^12345$/);
  expect(screen.queryByRole('alert')).toBeNull(); // the invalid draft is overridden, error cleared
  expect(putCalls.length).toBe(2); // the new world repainted in Instant mode
});

test('Regenerate redraws a zero draw — seeds start at 1', async () => {
  stubCrypto([7, 0, 5]); // boot draw, a zero to redraw, then the replacement
  render(<App />);
  const user = userEvent.setup();

  await user.click(
    screen.getByRole<HTMLButtonElement>('button', { name: 'Regenerate' }),
  );
  expect(screen.getByLabelText<HTMLInputElement>('Seed').value).toBe('5');
  expect(screen.getByTestId('seed-readout')).toHaveTextContent(/^5$/);
});

test('an invalid draft marks the seed field aria-invalid and links it to the alert', () => {
  render(<App />);
  const field = screen.getByLabelText<HTMLInputElement>('Seed');

  expect(field.getAttribute('aria-invalid')).toBeNull(); // clean at boot — no stale association
  expect(field.getAttribute('aria-describedby')).toBeNull();

  fireEvent.change(field, { target: { value: 'abc' } });
  expect(field).toHaveAttribute('aria-invalid', 'true'); // announced as an invalid field
  const alert = screen.getByRole('alert');
  expect(field.getAttribute('aria-describedby')).toBe(alert.id); // points at the visible error
  expect(screen.getByTestId('seed-readout')).toHaveTextContent(/^7$/); // world untouched by the marking

  fireEvent.change(field, { target: { value: '42' } }); // valid again — both clear together
  expect(field.getAttribute('aria-invalid')).toBeNull();
  expect(field.getAttribute('aria-describedby')).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
});

test('Regenerate clears aria-invalid and the description link', async () => {
  stubCrypto([7, 12_345]); // boot draw, then the Regenerate draw
  render(<App />);
  const user = userEvent.setup();
  const field = screen.getByLabelText<HTMLInputElement>('Seed');

  fireEvent.change(field, { target: { value: 'abc' } });
  expect(field).toHaveAttribute('aria-invalid', 'true');
  expect(field.getAttribute('aria-describedby')).toBe(
    screen.getByRole('alert').id,
  );

  await user.click(
    screen.getByRole<HTMLButtonElement>('button', { name: 'Regenerate' }),
  );
  expect(field.value).toBe('12345'); // fresh valid draft fills the field
  expect(field.getAttribute('aria-invalid')).toBeNull(); // invalid state cleared by the override
  expect(field.getAttribute('aria-describedby')).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
});

test('kept-invalid typing keeps one alert element and one stable link', () => {
  render(<App />);
  const field = screen.getByLabelText<HTMLInputElement>('Seed');

  fireEvent.change(field, { target: { value: 'abc' } });
  const firstAlert = screen.getByRole('alert'); // role="alert" announces on mount — exactly once here
  expect(firstAlert.id).not.toBe(''); // a real id — an empty one silently breaks the describedby link

  fireEvent.change(field, { target: { value: 'abcdef' } }); // still invalid — no re-announce churn
  fireEvent.change(field, { target: { value: '0' } }); // below minSeed — still the same alert node

  expect(screen.getAllByRole('alert')).toHaveLength(1); // one alert only, never stacked copies
  expect(screen.getByRole('alert')).toBe(firstAlert); // React kept the same element across keystrokes
  expect(field.getAttribute('aria-describedby')).toBe(firstAlert.id); // the link stays pointed at it
});

test('Real-time enables Replay, repaints on parameter change, and switching back disables it', async () => {
  render(<App />);
  const user = userEvent.setup();

  await user.click(screen.getByLabelText<HTMLInputElement>('Real-time'));
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: 'Replay' }),
  ).toBeEnabled();
  expect(putCalls.length).toBe(2); // the whole map painted dry before any step

  drive(0); // baseline frame — reveals nothing yet
  expect(putCalls.length).toBe(2);

  drive(10); // column 0 due — one strip painted
  expect(putCalls.length).toBe(3);
  expect(
    putCalls.slice(2).map((call) => [call.dirtyX, call.dirtyWidth]),
  ).toEqual([[0, 1]]);

  const pendingBeforeChange = pendingFrameId(); // the queued frame a parameter change must cancel
  await user.selectOptions(
    screen.getByLabelText<HTMLSelectElement>('Dump rate'),
    '3',
  );

  expect(cancelledIds).toEqual([pendingBeforeChange]); // restart cancels the queued playback frame
  expect(putCalls.length).toBe(4); // dry geography painted again on restart
  expect(
    putCalls.slice(-1).map((call) => [call.dirtyX, call.dirtyWidth]),
  ).toEqual([[null, null]]);

  drive(0); // baseline of the restarted playback — reveals nothing
  expect(putCalls.length).toBe(4);
  drive(10); // column 0 again — playback restarted from the left edge
  expect(putCalls.length).toBe(5);
  expect(
    putCalls.slice(-1).map((call) => [call.dirtyX, call.dirtyWidth]),
  ).toEqual([[0, 1]]);

  await user.click(screen.getByLabelText<HTMLInputElement>('Instant'));
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: 'Replay' }),
  ).toBeDisabled();
  expect(putCalls.length).toBe(6); // Instant repaints the finished map once
});

test('Replay restores the dry pre-playback buffer and restarts from column 0', async () => {
  render(<App />);
  const user = userEvent.setup();

  await user.selectOptions(
    screen.getByLabelText<HTMLSelectElement>('Map size'),
    '64',
  );
  expect(screen.getByTestId<HTMLCanvasElement>('map-canvas').width).toBe(64); // new world at width 64

  await user.click(screen.getByLabelText<HTMLInputElement>('Real-time'));
  drive(0); // baseline — nothing revealed
  drive(10); // column 0 strip — playback under way

  await user.click(
    screen.getByRole<HTMLButtonElement>('button', { name: 'Replay' }),
  );

  const expectedDry = paintDryBuffer(generateHeights(7, 64), defaultSeaLevel); // width 64 matches the select
  expect(putCalls.length).toBe(5); // the remount repainted the dry frame in full
  expect(
    putCalls.slice(-1).map((call) => [call.dirtyX, call.dirtyWidth]),
  ).toEqual([[null, null]]);
  expect(putCalls.slice(-1).map((call) => Array.from(call.data))).toEqual([
    Array.from(expectedDry),
  ]);

  drive(0); // baseline of the restarted playback — reveals nothing
  expect(putCalls.length).toBe(5);
  drive(10); // first strip sits back at column 0 — restart proven
  expect(putCalls.length).toBe(6);
  expect(
    putCalls.slice(-1).map((call) => [call.dirtyX, call.dirtyWidth]),
  ).toEqual([[0, 1]]);
});

test('out-of-options select values fall back to the defaults', async () => {
  render(<App />);
  const user = userEvent.setup();
  const sizeSelect = screen.getByLabelText<HTMLSelectElement>('Map size');
  const dumpSelect = screen.getByLabelText<HTMLSelectElement>('Dump rate');

  await user.selectOptions(sizeSelect, '64'); // leave the default so a fallback visibly changes state
  await user.selectOptions(dumpSelect, '3');

  fireEvent.change(sizeSelect, { target: { value: '999' } }); // synthetic change no option can produce
  expect(sizeSelect.value).toBe('1024'); // snaps back to defaultMapSize

  fireEvent.change(dumpSelect, { target: { value: '7' } });
  expect(dumpSelect.value).toBe('2'); // snaps back to defaultDumpRate
});

test('the sea-level slider updates its readout and repaints the finished map', () => {
  render(<App />);
  const slider = screen.getByLabelText<HTMLInputElement>('Sea level');

  fireEvent.change(slider, { target: { value: '50' } }); // sync — user-event typing does not set range values

  expect(slider.value).toBe('50');
  expect(screen.getByTestId('sea-readout')).toHaveTextContent(/^50$/);
  expect(putCalls.length).toBe(2); // one more full put at the new sea level
  expect(
    putCalls.slice(-1).map((call) => [call.dirtyX, call.dirtyWidth]),
  ).toEqual([[null, null]]);
});

test('switching to Instant after playback frames hides the marker immediately', async () => {
  render(<App />);
  const user = userEvent.setup();

  await user.selectOptions(
    screen.getByLabelText<HTMLSelectElement>('Map size'),
    '64',
  );
  expect(screen.queryByTestId('cloud-marker')).toBeNull(); // Instant never shows a marker

  await user.click(screen.getByLabelText<HTMLInputElement>('Real-time'));
  drive(0); // baseline frame — reveals nothing yet
  drive(10); // column 0 due — the marker appears mid-playback
  expect(markerLeft()).toBe('0.78125%'); // (0 + 0.5) / 64 across the map

  await user.click(screen.getByLabelText<HTMLInputElement>('Instant'));

  expect(screen.queryByTestId('cloud-marker')).toBeNull(); // gone the moment Instant is chosen
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: 'Replay' }),
  ).toBeDisabled();
  expect(liveFrames.size).toBe(0); // no playback frames survive the switch
});

type RestartTrigger = {
  readonly name: string; // interpolates into the test title
  readonly widthAfter: number; // canvas width once the trigger lands
  readonly apply: () => void | Promise<void>;
};

const restartTriggers: readonly RestartTrigger[] = [
  {
    name: 'seed',
    widthAfter: 64, // same world width; only the terrain changes
    apply: () => {
      fireEvent.change(screen.getByLabelText<HTMLInputElement>('Seed'), {
        target: { value: '42' },
      });
    },
  },
  {
    name: 'map size',
    widthAfter: 128,
    apply: async () => {
      const user = userEvent.setup();
      await user.selectOptions(
        screen.getByLabelText<HTMLSelectElement>('Map size'),
        '128',
      );
    },
  },
  {
    name: 'sea level',
    widthAfter: 64,
    apply: () => {
      fireEvent.change(screen.getByLabelText<HTMLInputElement>('Sea level'), {
        target: { value: '50' },
      });
    },
  },
  {
    name: 'dump rate',
    widthAfter: 64,
    apply: async () => {
      const user = userEvent.setup();
      await user.selectOptions(
        screen.getByLabelText<HTMLSelectElement>('Dump rate'),
        '3',
      );
    },
  },
  {
    name: 'Replay',
    widthAfter: 64,
    apply: async () => {
      const user = userEvent.setup();
      await user.click(
        screen.getByRole<HTMLButtonElement>('button', { name: 'Replay' }),
      );
    },
  },
];

test.each(restartTriggers)(
  'the $name restart hides the marker until the first new column arrives',
  async ({ widthAfter, apply }) => {
    render(<App />);
    const user = userEvent.setup();

    await user.selectOptions(
      screen.getByLabelText<HTMLSelectElement>('Map size'),
      '64',
    );
    await user.click(screen.getByLabelText<HTMLInputElement>('Real-time'));
    drive(0); // baseline — nothing revealed yet
    drive(30); // columns 0–2 due in one frame; the marker parks on column 2
    expect(markerLeft()).toBe('3.90625%'); // (2 + 0.5) / 64 across the map

    await apply();

    expect(screen.queryByTestId('cloud-marker')).toBeNull(); // hidden the instant playback restarts
    drive(0); // baseline of the restarted playback — nothing revealed
    expect(screen.queryByTestId('cloud-marker')).toBeNull();
    drive(10); // first column of the new run lands back at the left edge
    expect(markerLeft()).toBe(`${String((0.5 / widthAfter) * 100)}%`);
  },
);

test('the marker stays on the final column when playback finishes', async () => {
  render(<App />);
  const user = userEvent.setup();

  await user.selectOptions(
    screen.getByLabelText<HTMLSelectElement>('Map size'),
    '64',
  );
  await user.click(screen.getByLabelText<HTMLInputElement>('Real-time'));

  drive(0); // baseline — nothing revealed yet
  drive(640); // a whole minute of accumulated time runs playback to the last column
  expect(markerLeft()).toBe('99.2188%'); // (63 + 0.5) / 64 = 99.21875%, which jsdom serializes to six significant digits
  expect(liveFrames.size).toBe(0); // playback stopped itself at the final column
});

test('the canvas description tracks the chosen map size', async () => {
  render(<App />);
  const user = userEvent.setup();

  expect(screen.getByTestId('map-description').textContent).toContain(
    '1024-by-1024', // defaultMapSize wired into the accessible text
  );

  await user.selectOptions(
    screen.getByLabelText<HTMLSelectElement>('Map size'),
    '64',
  );
  expect(screen.getByTestId('map-description').textContent).toContain(
    '64-by-64', // the new size replaces the old one
  );
});

test('the canvas description tracks the playback mode', async () => {
  render(<App />);
  const user = userEvent.setup();

  expect(screen.getByTestId('map-description').textContent).toContain(
    'Painted instantly', // boot mode is Instant
  );

  await user.click(screen.getByLabelText<HTMLInputElement>('Real-time'));
  expect(screen.getByTestId('map-description').textContent).toContain(
    'Revealed over time as the storm sweeps left to right',
  );

  await user.click(screen.getByLabelText<HTMLInputElement>('Instant'));
  expect(screen.getByTestId('map-description').textContent).toContain(
    'Painted instantly', // back again on switch
  );
});
