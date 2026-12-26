import type { ReactElement } from 'react';
import {
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import type { ExplorerWorld, WorldSettings } from '../../core/explorer/world';
import { normalizeWorldSettings } from '../../core/explorer/world';
import type { LayerId, LayerScale } from '../../core/map/layers';
import { buildLegend, paintLayer } from '../../core/map/layers';
import { MapLegendPanel, MapViewSelect } from './map-controls/MapControls';
import { MapSurface } from './map-surface/MapSurface';
import type { CanvasFrame, FrameSource } from './map-surface/types';
import type { PlaybackStatus } from './playback-controls/PlaybackControls';
import { PlaybackControls } from './playback-controls/PlaybackControls';
import type {
  PlaybackSource,
  RainPlaybackController,
  RainPlaybackStatus,
} from './rainPlayback';
import { createRainPlayback } from './rainPlayback';
import type { RunSettingsValues } from './run-settings/RunSettings';
import { RunSettings } from './run-settings/RunSettings';
import { ExplorerShell } from './shell/ExplorerShell';

type ExplorerClient = {
  compute(settings: WorldSettings): Promise<ExplorerWorld | undefined>;
  replay(settings: WorldSettings): PlaybackSource;
  dispose(): void;
};

type ClimateExplorerProps = {
  readonly initialSettings: RunSettingsValues;
  readonly createClient: () => ExplorerClient;
  readonly drawSeed: () => number;
};

type DisplayedWorld = {
  readonly world: ExplorerWorld;
  readonly settings: WorldSettings;
  readonly scale: LayerScale;
};

const layerNames: Record<LayerId, string> = {
  altitude: 'Altitude',
  temperature: 'Temperature',
  rainfall: 'Rainfall',
  biomes: 'Biomes',
};
const motionPreference = '(prefers-reduced-motion: reduce)';
const playbackPhases: Record<RainPlaybackStatus, PlaybackStatus['phase']> = {
  final: 'final',
  waiting: 'waiting',
  showing: 'running',
  paused: 'paused',
  ready: 'ready',
  complete: 'complete',
  error: 'ready',
};

function toWorldSettings({
  size,
  ...settings
}: RunSettingsValues): WorldSettings {
  return normalizeWorldSettings({ width: size, height: size, ...settings });
}

function createFrameChannel(): FrameSource & {
  publish(frame: CanvasFrame): void;
} {
  let latest: CanvasFrame | undefined;
  let subscriber: ((frame: CanvasFrame) => void) | undefined;
  return {
    subscribe(paint) {
      subscriber = paint;
      if (latest) {
        paint(latest);
      }
      return () => {
        subscriber = undefined;
      };
    },
    publish(frame) {
      latest = frame;
      subscriber?.(frame);
    },
  };
}

function presentFrame(
  source: ReturnType<typeof createFrameChannel>,
  displayed: DisplayedWorld,
  view: LayerId,
  rainfall = displayed.world.rainfall,
): void {
  const { world, scale } = displayed;
  source.publish({
    width: world.width,
    height: world.height,
    rgba: paintLayer(view, { ...world, rainfall }, scale),
  });
}

export function ClimateExplorer({
  initialSettings,
  createClient,
  drawSeed,
}: ClimateExplorerProps): ReactElement {
  const [settings, setSettings] = useState(initialSettings);
  const [view, setView] = useState<LayerId>('biomes');
  const [displayed, setDisplayed] = useState<DisplayedWorld>();
  const [updating, setUpdating] = useState(true);
  const [error, setError] = useState<string>();
  const [canvasUnavailable, setCanvasUnavailable] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(
    () =>
      typeof matchMedia === 'function' && matchMedia(motionPreference).matches,
  );
  const [playback, setPlayback] =
    useState<Omit<PlaybackStatus, 'reducedMotion'>>();
  const [playbackError, setPlaybackError] = useState<string>();
  const [source] = useState(createFrameChannel);
  const [attachedClient, setAttachedClient] = useState<ExplorerClient>();
  const replayRef = useRef<
    { controller: RainPlaybackController; close(): void } | undefined
  >(undefined);
  const sequence = useRef(0);
  const descriptionId = useId();

  const stopReplay = useCallback(() => {
    replayRef.current?.close();
    replayRef.current = undefined;
  }, []);

  const startRun = useCallback(
    (client: ExplorerClient, next: RunSettingsValues) => {
      const normalized = toWorldSettings(next);
      const id = ++sequence.current;
      stopReplay();
      setPlayback(undefined);
      setPlaybackError(undefined);
      setUpdating(true);
      setError(undefined);
      void client.compute(normalized).then(
        (world) => {
          if (id !== sequence.current) {
            return;
          }
          setUpdating(false);
          if (!world) {
            return;
          }
          setDisplayed({
            world,
            settings: normalized,
            scale: {
              seaLevel: normalized.seaLevel,
              temperatureMin: -45,
              temperatureMax: 40,
              rainMaxVisibleLand: world.maximumLandRain,
            },
          });
          setView('biomes');
        },
        (reason: unknown) => {
          if (id !== sequence.current) {
            return;
          }
          setUpdating(false);
          setError(
            reason instanceof Error
              ? reason.message
              : 'The world could not be generated.',
          );
        },
      );
    },
    [stopReplay],
  );

  const attach = useCallback(() => {
    const client = createClient();
    setAttachedClient(client);
    const motion =
      typeof matchMedia === 'function'
        ? matchMedia(motionPreference)
        : undefined;
    function updateMotion(event: MediaQueryListEvent): void {
      setReducedMotion(event.matches);
      replayRef.current?.controller.setReducedMotion(event.matches);
    }
    function updateVisibility(): void {
      replayRef.current?.controller.setVisible(!document.hidden);
    }
    motion?.addEventListener('change', updateMotion);
    document.addEventListener('visibilitychange', updateVisibility);
    startRun(client, initialSettings);
    return () => {
      sequence.current++;
      motion?.removeEventListener('change', updateMotion);
      document.removeEventListener('visibilitychange', updateVisibility);
      stopReplay();
      client.dispose();
    };
  }, [createClient, initialSettings, startRun, stopReplay]);

  const unavailable = useCallback(() => {
    stopReplay();
    setCanvasUnavailable(true);
  }, [stopReplay]);
  const recovered = useCallback(() => {
    setCanvasUnavailable(false);
  }, []);

  function changeSettings(
    client: ExplorerClient,
    next: RunSettingsValues,
  ): void {
    setSettings(next);
    const restoreFinalRainfall = replayRef.current !== undefined && displayed;
    startRun(client, next);
    if (restoreFinalRainfall) {
      presentFrame(source, restoreFinalRainfall, 'rainfall');
    }
  }

  useLayoutEffect(() => {
    if (displayed) {
      presentFrame(source, displayed, view);
    }
  }, [displayed, source, view]);

  function selectView(next: LayerId): void {
    stopReplay();
    setPlayback(undefined);
    setPlaybackError(undefined);
    setView(next);
  }

  function openReplay(
    client: ExplorerClient,
    playingWorld: DisplayedWorld,
  ): RainPlaybackController {
    stopReplay();
    setPlaybackError(undefined);
    let timer: number | undefined;
    let showing = false;
    let lastDrawn: Float32Array | undefined;
    const controller = createRainPlayback({
      source: client.replay(playingWorld.settings),
      passes: playingWorld.settings.passes,
      now: () => performance.now(),
      onState(state) {
        showing = state.status === 'showing';
        if (showing && timer === undefined) {
          timer = requestAnimationFrame(tick);
        }
        if (state.frame && lastDrawn !== state.frame.totalSoFar) {
          lastDrawn = state.frame.totalSoFar;
          presentFrame(source, playingWorld, 'rainfall', lastDrawn);
        }
        if (state.error !== null) {
          setPlaybackError(state.error);
        }
        const metadata = state.frame
          ? {
              displayed: {
                pair: state.frame.pair,
                direction: state.frame.direction,
              },
            }
          : {};
        setPlayback({
          phase: playbackPhases[state.status],
          completed: state.completed,
          total: state.total,
          ...metadata,
        });
      },
    });
    function tick(): void {
      controller.tick();
      timer = showing ? requestAnimationFrame(tick) : undefined;
    }
    replayRef.current = {
      controller,
      close() {
        showing = false;
        if (timer !== undefined) {
          cancelAnimationFrame(timer);
        }
        controller.close();
      },
    };
    controller.setReducedMotion(reducedMotion);
    controller.setVisible(!document.hidden);
    return controller;
  }

  function playOrPause(
    client: ExplorerClient,
    playingWorld: DisplayedWorld,
  ): void {
    const active = replayRef.current?.controller;
    if (
      active &&
      (playback?.phase === 'running' || playback?.phase === 'waiting')
    ) {
      active.pause();
    } else if (active && playback?.phase === 'paused') {
      active.resume();
    } else {
      openReplay(client, playingWorld).play();
    }
  }

  function nextSweep(
    client: ExplorerClient,
    playingWorld: DisplayedWorld,
  ): void {
    const active = replayRef.current?.controller;
    const reusable = active && !playbackError && playback?.phase !== 'complete';
    (reusable ? active : openReplay(client, playingWorld)).next();
  }

  function showStatic(
    phase: 'final' | 'ready',
    playingWorld: DisplayedWorld,
  ): void {
    stopReplay();
    setPlaybackError(undefined);
    const total = playingWorld.settings.passes * 2;
    setPlayback({ phase, completed: phase === 'final' ? total : 0, total });
    presentFrame(source, playingWorld, 'rainfall');
  }

  const heading = layerNames[view];
  const legend = useMemo(
    () =>
      displayed
        ? buildLegend(view, displayed.world, displayed.scale)
        : { title: heading, description: 'No map data yet.', entries: [] },
    [displayed, heading, view],
  );
  const dimensions = displayed
    ? `${String(displayed.world.width)} × ${String(displayed.world.height)} cells`
    : `${String(settings.size)} × ${String(settings.size)} cells`;

  return (
    <div ref={attach}>
      <ExplorerShell
        mapHeading={heading}
        dimensionText={dimensions}
        viewControl={
          <MapViewSelect
            view={view}
            onViewChange={selectView}
          />
        }
        plot={
          <>
            {displayed && (
              <MapSurface
                title={`${heading} map`}
                descriptionId={descriptionId}
                source={source}
                onUnavailable={unavailable}
                onRecovered={recovered}
              />
            )}
            {canvasUnavailable && (
              <p role="status">
                Map image unavailable. The legend and settings are still
                available.
              </p>
            )}
            {updating && (
              <p role="status">
                {displayed ? 'Updating world…' : 'Generating world…'}
              </p>
            )}
          </>
        }
        legend={
          <>
            <MapLegendPanel
              legend={legend}
              mapDescriptionId={descriptionId}
            />
            <p id={descriptionId}>{dimensions}. Blue shows open water.</p>
          </>
        }
        playback={
          view === 'rainfall' &&
          attachedClient &&
          displayed &&
          !updating &&
          !canvasUnavailable && (
            <>
              <PlaybackControls
                status={{
                  ...(playback ?? {
                    phase: 'final',
                    completed: displayed.settings.passes * 2,
                    total: displayed.settings.passes * 2,
                  }),
                  reducedMotion,
                }}
                onPlayOrPause={() => {
                  playOrPause(attachedClient, displayed);
                }}
                onNextSweep={() => {
                  nextSweep(attachedClient, displayed);
                }}
                onRestart={() => {
                  showStatic('ready', displayed);
                }}
                onShowFinalMap={() => {
                  showStatic('final', displayed);
                }}
              />
              {playbackError && <p role="alert">{playbackError}</p>}
            </>
          )
        }
        settings={
          attachedClient && (
            <>
              <RunSettings
                value={settings}
                onChange={(next) => {
                  changeSettings(attachedClient, next);
                }}
                drawSeed={drawSeed}
              />
              {error && (
                <>
                  <p role="alert">{error}</p>
                  <button
                    type="button"
                    onClick={() => {
                      startRun(attachedClient, settings);
                    }}
                  >
                    Retry generation
                  </button>
                </>
              )}
            </>
          )
        }
        modelExplanation={
          <p>
            Tectonic plates and volcanoes shape the land. Temperature and
            rainfall follow latitude, elevation, and ocean exposure. Soil
            moisture helps determine which biomes grow.
          </p>
        }
      />
    </div>
  );
}
