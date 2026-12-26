import type {
  AcceptanceAdapter,
  AcceptanceReport,
  FixtureWorld,
  WorldSettings,
} from './contracts';
import { createFixtureWorld } from './fixtures';
import { summarizeWorld } from './metrics';

export async function runAcceptance<World>(
  adapter: AcceptanceAdapter<World>,
  settings: WorldSettings,
): Promise<AcceptanceReport> {
  const world = await adapter.run(settings);
  const metrics = adapter.summarize(world);
  const checks = {
    seamContinuity: metrics.seamGradientDelta <= 0.001,
    controlledRainShadow: metrics.rainShadowRatio > 1,
    wetlandPlacement:
      metrics.wetlandCount > 0 && metrics.wetlandWaterMismatches === 0,
    waterPixels: adapter.checkWaterPixels(world),
  };
  return { accepted: Object.values(checks).every(Boolean), checks, metrics };
}

export function defaultFixtureAdapter(): AcceptanceAdapter<FixtureWorld> {
  return {
    run: (settings) => {
      return createFixtureWorld({
        width: settings.width,
        height: settings.height,
      });
    },
    summarize: summarizeWorld,
    checkWaterPixels: (world) => world.waterPixelsMatch,
  };
}
