export type WorldSettings = {
  readonly width: number;
  readonly height: number;
  readonly seed: number;
  readonly seaLevel: number;
  readonly dumpRate: number;
  readonly passes: number;
};

export type WorldMetrics = {
  readonly width: number;
  readonly height: number;
  readonly seamGradientDelta: number;
  readonly landFraction: number;
  readonly waterFraction: number;
  readonly rainShadowRatio: number;
  readonly wetlandCount: number;
  readonly wetlandWaterMismatches: number;
  readonly biomeCounts: readonly number[];
  readonly waterPixelMismatches: number;
};

export type AcceptanceAdapter<World> = {
  readonly run: (settings: WorldSettings) => World | Promise<World>;
  readonly summarize: (world: World) => WorldMetrics;
  readonly checkWaterPixels: (world: World) => boolean;
};

export type AcceptanceChecks = {
  readonly seamContinuity: boolean;
  readonly controlledRainShadow: boolean;
  readonly wetlandPlacement: boolean;
  readonly waterPixels: boolean;
};

export type AcceptanceReport = {
  readonly accepted: boolean;
  readonly checks: AcceptanceChecks;
  readonly metrics: WorldMetrics;
};

export type FixtureWorld = {
  readonly width: number;
  readonly height: number;
  readonly elevation: Float32Array;
  readonly rain: readonly [Float32Array, Float32Array];
  readonly waterMask: Uint8Array;
  readonly drainageOutlets: Uint8Array;
  readonly wetlands: Uint8Array;
  readonly biomes: Uint8Array;
  readonly waterPixelsMatch: boolean;
};
