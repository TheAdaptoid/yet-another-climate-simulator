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
  readonly landFraction: number;
  readonly waterFraction: number;
  readonly meanDeliveredRain: number;
  readonly wetlandCount: number;
  readonly biomeCounts: readonly number[];
  readonly waterPixelMismatches: number;
};

export type FixtureInvariantMetrics = {
  readonly seamGradientDelta: number;
  readonly controlledRainShadowRatio: number;
  readonly equalUpwindSupply: boolean;
  readonly wetlandWaterMismatches: number;
};

export type AcceptanceAdapter<World> = {
  readonly run: (settings: WorldSettings) => World | Promise<World>;
  readonly summarize: (world: World) => WorldMetrics;
  readonly checkWaterPixels: (world: World) => boolean;
};

export type FixtureAcceptanceAdapter<World> = AcceptanceAdapter<World> & {
  readonly summarizeFixtureInvariants: (
    world: World,
  ) => FixtureInvariantMetrics;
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
  readonly fixtureInvariants: FixtureInvariantMetrics;
};

export type DiagnosticReport<World> = {
  readonly world: World;
  readonly metrics: WorldMetrics;
  readonly waterPixelsMatch: boolean;
};

export type FixtureWorld = {
  readonly width: number;
  readonly height: number;
  readonly elevation: Float32Array;
  readonly rain: readonly [Float32Array, Float32Array];
  readonly waterMask: Uint8Array;
  readonly drainageOutlets: Uint8Array;
  readonly ridgeColumn: number;
  readonly upwindMoistureSupply: readonly [number, number];
  readonly windwardStrip: Uint8Array;
  readonly leewardStrip: Uint8Array;
  readonly wetlands: Uint8Array;
  readonly biomes: Uint8Array;
  readonly waterPixelsMatch: boolean;
};
