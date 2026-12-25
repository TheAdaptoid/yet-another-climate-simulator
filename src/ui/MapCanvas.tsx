import type { ReactElement } from 'react';
import { useCallback, useId, useState } from 'react';

import { paintDryBuffer, paintRevealedBuffer } from '../core/colors';
import { simulateSweep } from '../core/simulate';
import type { DumpRate } from '../core/types';
import type { PlaybackMode } from './usePlayback';
import { startPlayback } from './usePlayback';

type MapCanvasProps = {
  readonly width: number; // W×W backing store in device pixels (DPR-independent)
  readonly heights: Uint8Array;
  readonly seaLevel: number;
  readonly dumpRate: DumpRate;
  readonly mode: PlaybackMode;
};

export function MapCanvas({
  width,
  heights,
  seaLevel,
  dumpRate,
  mode,
}: MapCanvasProps): ReactElement {
  // Hidden until the first playback step reveals a column; Instant never sets it.
  const [stormColumn, setStormColumn] = useState<number | null>(null);

  // Stable per instance so aria-describedby always resolves to this canvas's description.
  const descriptionId = useId();

  const attachCanvas = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      if (!canvas) {
        return; // legacy detach on unmount — Real-time teardown happens via the playback cleanup below
      }
      const context = canvas.getContext('2d');
      if (!context) {
        return; // no 2D context (jsdom, unsupported browser): paint nothing, run no playback
      }

      // Every re-attach is a fresh run (restart trigger or mode switch), so the
      // marker starts hidden and stays hidden until this playback's first column.
      setStormColumn(null);

      const sweep = simulateSweep(heights, width, seaLevel, dumpRate);
      const dryPaint = paintDryBuffer(heights, seaLevel);
      const revealedPaint = paintRevealedBuffer(
        heights,
        sweep.rain,
        seaLevel,
        sweep.maxLandRain,
      );

      if (mode === 'instant') {
        context.putImageData(new ImageData(revealedPaint, width, width), 0, 0); // the finished map, once
        return;
      }

      context.putImageData(new ImageData(dryPaint, width, width), 0, 0); // geography first — land still at t = 0
      const stopPlayback = startPlayback(
        width,
        (firstDueCol: number, lastDueCol: number) => {
          context.putImageData(
            new ImageData(revealedPaint, width, width),
            0,
            0,
            firstDueCol, // dirty-rect origin is always column-aligned; dx/dy stay 0
            0,
            lastDueCol - firstDueCol + 1,
            width,
          );
          setStormColumn(lastDueCol); // publish the latest column once per frame
        },
      );
      return stopPlayback; // React runs this on unmount: listener off, pending frame cancelled
    },
    [heights, mode, seaLevel, dumpRate, width],
  );

  return (
    <div className="map-frame">
      <div
        className="marker-gutter"
        data-testid="marker-gutter"
      >
        {stormColumn !== null && (
          <svg
            viewBox="0 0 12 8"
            width={12}
            height={8}
            aria-hidden="true"
            data-testid="cloud-marker"
            className="cloud-marker"
            style={{ left: `${String(((stormColumn + 0.5) / width) * 100)}%` }}
          >
            <polygon
              points="1,1 11,1 6,7"
              fill="#20242B"
              stroke="#FFFFFF"
            />
          </svg>
        )}
      </div>
      <canvas
        ref={attachCanvas}
        width={width}
        height={width}
        data-testid="map-canvas"
        className="map-canvas"
        role="img"
        aria-label="Rainfall map"
        aria-describedby={descriptionId}
      />
      <p
        id={descriptionId}
        className="visually-hidden"
        data-testid="map-description"
      >
        {`${String(width)}-by-${String(width)}-cell rainfall map. White is water; land runs from red (dry) to blue (the most rain in this run — relative colors, not an absolute scale). ${mode === 'instant' ? 'Painted instantly.' : 'Revealed over time as the storm sweeps left to right.'}`}
      </p>
    </div>
  );
}
