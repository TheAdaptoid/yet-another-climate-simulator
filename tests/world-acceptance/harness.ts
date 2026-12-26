import type {
  AcceptanceAdapter,
  AcceptanceReport,
  DiagnosticReport,
  FixtureAcceptanceAdapter,
  FixtureWorld,
  WorldSettings,
} from './contracts';
import { createFixtureWorld } from './fixtures';
import { summarizeFixtureInvariants, summarizeWorld } from './metrics';

export async function runAcceptance<World>(
  adapter: FixtureAcceptanceAdapter<World>,
  settings: WorldSettings,
): Promise<AcceptanceReport> {
  const diagnostics = await runDiagnostics(adapter, settings);
  const fixtureInvariants = adapter.summarizeFixtureInvariants(
    diagnostics.world,
  );
  const checks = {
    seamContinuity: fixtureInvariants.seamGradientDelta <= 0.001,
    controlledRainShadow:
      fixtureInvariants.equalUpwindSupply &&
      fixtureInvariants.controlledRainShadowRatio > 1,
    wetlandPlacement:
      diagnostics.metrics.wetlandCount > 0 &&
      fixtureInvariants.wetlandWaterMismatches === 0,
    waterPixels: diagnostics.waterPixelsMatch,
  };
  return {
    accepted: Object.values(checks).every(Boolean),
    checks,
    metrics: diagnostics.metrics,
    fixtureInvariants,
  };
}

export async function runDiagnostics<World>(
  adapter: AcceptanceAdapter<World>,
  settings: WorldSettings,
): Promise<DiagnosticReport<World>> {
  const world = await adapter.run(settings);
  return {
    world,
    metrics: adapter.summarize(world),
    waterPixelsMatch: adapter.checkWaterPixels(world),
  };
}

export function defaultFixtureAdapter(): FixtureAcceptanceAdapter<FixtureWorld> {
  return {
    run: (settings) => {
      return createFixtureWorld({
        width: settings.width,
        height: settings.height,
      });
    },
    summarize: summarizeWorld,
    summarizeFixtureInvariants,
    checkWaterPixels: (world) => world.waterPixelsMatch,
  };
}
