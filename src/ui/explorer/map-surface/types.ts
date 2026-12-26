import type { PointerEventHandler } from 'react';

export type CanvasFrame = {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray<ArrayBuffer>;
};

export type FrameSource = {
  readonly subscribe: (paint: (frame: CanvasFrame) => void) => () => void;
};

export type MapSurfaceProps = {
  readonly title: string;
  readonly descriptionId: string;
  readonly source: FrameSource;
  readonly onUnavailable: () => void;
  readonly onRecovered?: () => void;
  readonly onPointerUp?: PointerEventHandler<HTMLCanvasElement>;
};
