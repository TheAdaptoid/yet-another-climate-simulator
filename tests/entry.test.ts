import { act, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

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

// jsdom provides neither ImageData nor a working getContext; Instant mode paints once at mount.
function stubCanvasContext(): void {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: () => ({
      putImageData(image: ImageData): void {
        expect(image.data.length).toBeGreaterThan(0); // the paint really carries pixels
      },
    }),
  });
}

beforeEach(() => {
  vi.resetModules();
  document.body.replaceChildren();
  vi.stubGlobal('ImageData', TestImageData);
  stubCanvasContext();
  vi.stubGlobal('crypto', {
    getRandomValues(target: Uint32Array): Uint32Array {
      target[0] = 7; // deterministic boot seed for the smoke assertions below
      return target;
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

// A 1024×1024 mount runs real terrain generation and painting under coverage
// instrumentation; give it headroom over vitest's 5 s default on slow machines.
test('mounts the simulator into #root with its default world', async () => {
  const root = document.createElement('div');
  root.id = 'root';
  document.body.append(root);

  await act(async () => {
    await import('../src/main');
  });

  expect(screen.getByLabelText<HTMLSelectElement>('Map size').value).toBe(
    '1024',
  );
  expect(screen.getByTestId('sea-readout')).toHaveTextContent(/^30$/);
  expect(screen.getByLabelText<HTMLInputElement>('Seed').value).toBe('7');
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: 'Replay' }),
  ).toBeDisabled();
}, 20_000);

test('reports a missing root element', async () => {
  await expect(import('../src/main')).rejects.toThrow('Missing #root element');
});
