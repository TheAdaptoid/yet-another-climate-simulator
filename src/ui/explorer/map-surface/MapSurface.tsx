import './map-surface.css';

import type { ReactElement } from 'react';
import { useCallback } from 'react';

import type { CanvasFrame, MapSurfaceProps } from './types';

function isDomException(error: unknown): error is DOMException {
  return error instanceof DOMException;
}

function isRecoverablePaintError(error: unknown): error is DOMException {
  return isDomException(error) && error.name === 'InvalidStateError';
}

export function MapSurface({
  title,
  descriptionId,
  source,
  onUnavailable,
  onRecovered,
  onPointerUp,
}: MapSurfaceProps): ReactElement {
  const attachCanvas = useCallback(
    (canvas: HTMLCanvasElement) => {
      canvas.setAttribute('role', 'img');
      canvas.removeAttribute('aria-hidden');
      canvas.hidden = false;

      let active = true;
      let unavailableReported = false;
      function reportUnavailable(): void {
        if (unavailableReported) {
          return;
        }
        unavailableReported = true;
        canvas.removeAttribute('role');
        canvas.setAttribute('aria-hidden', 'true');
        canvas.hidden = true;
        onUnavailable();
      }

      let context: CanvasRenderingContext2D | null;
      try {
        context = canvas.getContext('2d');
      } catch (error) {
        if (!isDomException(error)) {
          throw error;
        }
        reportUnavailable();
        return () => {
          active = false;
        };
      }

      if (!context) {
        reportUnavailable();
        return () => {
          active = false;
        };
      }
      const drawingContext = context;

      function paint(frame: CanvasFrame): void {
        if (!active) {
          return;
        }

        canvas.width = frame.width;
        canvas.height = frame.height;
        try {
          const image = new ImageData(frame.rgba, frame.width, frame.height);
          drawingContext.putImageData(image, 0, 0);
        } catch (error) {
          if (!isRecoverablePaintError(error)) {
            throw error;
          }
          reportUnavailable();
          return;
        }

        if (unavailableReported) {
          unavailableReported = false;
          canvas.setAttribute('role', 'img');
          canvas.removeAttribute('aria-hidden');
          canvas.hidden = false;
          onRecovered?.();
        }
      }

      const unsubscribe = source.subscribe(paint);
      return () => {
        active = false;
        unsubscribe();
      };
    },
    [onRecovered, onUnavailable, source],
  );

  return (
    <canvas
      ref={attachCanvas}
      width={1}
      height={1}
      className="map-surface"
      role="img"
      aria-label={title}
      aria-describedby={descriptionId}
      onPointerUp={onPointerUp}
    />
  );
}
