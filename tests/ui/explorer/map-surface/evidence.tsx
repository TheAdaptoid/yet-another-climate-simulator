import type { ReactElement } from 'react';
import { useCallback, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { MapSurface } from '../../../../src/ui/explorer/map-surface/MapSurface';
import type {
  CanvasFrame,
  FrameSource,
} from '../../../../src/ui/explorer/map-surface/types';

type Paint = (frame: CanvasFrame) => void;

const frameWidth = 320;
const frameHeight = 160;
const listeners = new Set<Paint>();

const source: FrameSource = {
  subscribe: (paint: Paint) => {
    listeners.add(paint);
    paint(makeFrame(1));
    return () => {
      listeners.delete(paint);
    };
  },
};

function pixelColor(
  cellX: number,
  cellY: number,
  revision: number,
): readonly [number, number, number, number] {
  if (cellX < 7 || cellX > 33) {
    return [53, 125, 166, 255];
  }
  const ridge = Math.abs(cellX - 18) + Math.floor(cellY / 2);
  if (ridge < 8) {
    return revision % 2 === 0 ? [180, 127, 67, 255] : [147, 113, 75, 255];
  }
  return (cellX + cellY) % 3 === 0 ? [98, 139, 85, 255] : [156, 171, 111, 255];
}

function makeFrame(revision: number): CanvasFrame {
  const rgba = new Uint8ClampedArray(frameWidth * frameHeight * 4);
  for (let y = 0; y < frameHeight; y += 1) {
    for (let x = 0; x < frameWidth; x += 1) {
      const cellX = Math.floor(x / 8);
      const cellY = Math.floor(y / 8);
      const index = (y * frameWidth + x) * 4;
      rgba.set(pixelColor(cellX, cellY, revision), index);
    }
  }
  return { width: frameWidth, height: frameHeight, rgba };
}

function deliver(revision: number): void {
  const frame = makeFrame(revision);
  for (const paint of listeners) {
    paint(frame);
  }
}

function Diagnostic(): ReactElement {
  const [revision, setRevision] = useState(1);
  const [settings, setSettings] = useState('Default sample');
  const [unavailable, setUnavailable] = useState(false);
  const onUnavailable = useCallback(() => {
    setUnavailable(true);
  }, []);
  return (
    <main className="diagnostic">
      <header>
        <h1>Accessible map surface</h1>
        <p>
          Live 320 × 160 pixel fixture. Use the controls to replace its frame.
        </p>
      </header>
      <section className="map-panel">
        <h2>Biomes map</h2>
        <MapSurface
          title="Biomes map"
          descriptionId="fixture-description"
          source={source}
          onUnavailable={onUnavailable}
        />
        <div className="fixture-controls">
          <button
            type="button"
            data-testid="deliver-next"
            onClick={() => {
              const next = revision + 1;
              setRevision(next);
              deliver(next);
            }}
          >
            Deliver frame {String(revision + 1)}
          </button>
          <button
            type="button"
            data-testid="settings"
            onClick={() => {
              setSettings((current) =>
                current === 'Default sample'
                  ? 'Settings changed'
                  : 'Default sample',
              );
            }}
          >
            Toggle sample setting
          </button>
          <output data-testid="settings-value">{settings}</output>
        </div>
        <p
          className="fixture-description"
          id="fixture-description"
        >
          320 by 160 cells. Blue is open water; green is forest and grassland;
          brown marks high ground. Fixture frame {String(revision)}.
        </p>
        <ul
          className="fixture-legend"
          aria-label="Map legend"
        >
          <li>
            <span
              className="fixture-swatch"
              style={{ backgroundColor: 'rgb(53, 125, 166)' }}
              aria-hidden="true"
            />
            Open water
          </li>
          <li>
            <span
              className="fixture-swatch"
              style={{ backgroundColor: 'rgb(98, 139, 85)' }}
              aria-hidden="true"
            />
            Forest
          </li>
          <li>
            <span
              className="fixture-swatch"
              style={{ backgroundColor: 'rgb(147, 113, 75)' }}
              aria-hidden="true"
            />
            High ground
          </li>
        </ul>
        {unavailable && (
          <p
            className="unavailable"
            role="status"
          >
            Map pixels are unavailable. The map description, legend, and
            settings remain usable.
          </p>
        )}
      </section>
    </main>
  );
}

if (new URLSearchParams(window.location.search).has('unavailable')) {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: () => null,
  });
}

const root = document.getElementById('root');
if (!root) {
  throw new Error('Diagnostic root element is missing');
}
createRoot(root).render(<Diagnostic />);
