import './cell-inspector.css';

import type { KeyboardEvent, PointerEvent, ReactElement } from 'react';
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
import { biomeNames, buildLegend, paintLayer } from '../../core/map/layers';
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

type SelectedCell = {
  readonly row: number;
  readonly column: number;
  readonly replayRainfall: number | undefined;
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
const cellMoves = new Map<string, readonly [number, number]>([
  ['ArrowLeft', [0, -1]],
  ['ArrowRight', [0, 1]],
  ['ArrowUp', [-1, 0]],
  ['ArrowDown', [1, 0]],
]);

function inspectCell(
  world: ExplorerWorld,
  row: number,
  column: number,
  rainfall: Float32Array | undefined,
): SelectedCell {
  const nextRow = Math.max(0, Math.min(world.height - 1, row));
  const nextColumn = ((column % world.width) + world.width) % world.width;
  return {
    row: nextRow,
    column: nextColumn,
    replayRainfall: rainfall?.[nextRow * world.width + nextColumn],
  };
}

function describeCell(
  world: ExplorerWorld,
  view: LayerId,
  cell: SelectedCell,
): string {
  const index = cell.row * world.width + cell.column;
  const water = world.waterMask[index];
  if (water === 1) {
    return 'Sea-level water';
  }
  if (water === 2) {
    return 'Inland lake';
  }
  switch (view) {
    case 'altitude':
      return `Altitude: ${String(world.elevation[index])} normalized units`;
    case 'temperature':
      return `Temperature: ${String(world.temperature[index] ?? 0)} °C`;
    case 'rainfall':
      return cell.replayRainfall === undefined
        ? `Rainfall: ${String(world.rainfall[index] ?? 0)} model units`
        : `Cumulative rainfall: ${String(cell.replayRainfall)} model units`;
    case 'biomes':
      return `Biome: ${biomeNames[world.biomeIds[index] ?? 0] ?? 'Unknown'}`;
  }
}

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
  const [selection, setSelection] = useState<SelectedCell>();
  const visibleRainfall = useRef<Float32Array>(undefined);
  const [source] = useState(createFrameChannel);
  const [attachedClient, setAttachedClient] = useState<ExplorerClient>();
  const replayRef = useRef<
    { controller: RainPlaybackController; close(): void } | undefined
  >(undefined);
  const sequence = useRef(0);
  const descriptionId = useId();
  const inspectorHelpId = useId();

  const stopReplay = useCallback(() => {
    replayRef.current?.close();
    replayRef.current = undefined;
  }, []);

  const inspectStaticRainfall = useCallback(() => {
    visibleRainfall.current = undefined;
    setSelection(
      (current) => current && { ...current, replayRainfall: undefined },
    );
  }, []);

  const startRun = useCallback(
    (client: ExplorerClient, next: RunSettingsValues) => {
      const normalized = toWorldSettings(next);
      const id = ++sequence.current;
      stopReplay();
      inspectStaticRainfall();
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
          setSelection((current) =>
            current
              ? {
                  row: Math.min(current.row, world.height - 1),
                  column: Math.min(current.column, world.width - 1),
                  replayRainfall: undefined,
                }
              : undefined,
          );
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
    [inspectStaticRainfall, stopReplay],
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

  function applySettings(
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
    inspectStaticRainfall();
    setPlayback(undefined);
    setPlaybackError(undefined);
    setView(next);
  }

  function selectCell(world: ExplorerWorld, row: number, column: number): void {
    setSelection(inspectCell(world, row, column, visibleRainfall.current));
  }

  function inspectPointer(
    event: PointerEvent<HTMLCanvasElement>,
    world: ExplorerWorld,
  ): void {
    if (event.button !== 0) {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    if (x < 0 || y < 0 || x >= rect.width || y >= rect.height) {
      return;
    }
    selectCell(
      world,
      Math.floor((y / rect.height) * world.height),
      Math.floor((x / rect.width) * world.width),
    );
  }

  function moveSelection(
    event: KeyboardEvent<HTMLButtonElement>,
    world: ExplorerWorld,
  ): void {
    const move = cellMoves.get(event.key);
    if (!selection || !move) {
      return;
    }
    event.preventDefault();
    selectCell(world, selection.row + move[0], selection.column + move[1]);
  }

  const valueReadout =
    displayed && selection
      ? `Cell ${String(selection.column)}, ${String(selection.row)} · ${describeCell(displayed.world, view, selection)}`
      : undefined;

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
          const rainfall = state.frame.totalSoFar;
          lastDrawn = rainfall;
          visibleRainfall.current = rainfall;
          setSelection(
            (current) =>
              current && {
                ...current,
                replayRainfall:
                  rainfall[
                    current.row * playingWorld.world.width + current.column
                  ],
              },
          );
          presentFrame(source, playingWorld, 'rainfall', rainfall);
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
    inspectStaticRainfall();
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
              <div
                className="cell-inspector-plot"
                hidden={canvasUnavailable}
              >
                <MapSurface
                  title={`${heading} map`}
                  descriptionId={descriptionId}
                  source={source}
                  onUnavailable={unavailable}
                  onRecovered={recovered}
                  onPointerUp={(event) => {
                    inspectPointer(event, displayed.world);
                  }}
                />
                {selection && (
                  <span
                    className="cell-inspector-marker"
                    style={{
                      left: `${String(((selection.column + 0.5) / displayed.world.width) * 100)}%`,
                      top: `${String(((selection.row + 0.5) / displayed.world.height) * 100)}%`,
                    }}
                    aria-hidden="true"
                  />
                )}
              </div>
            )}
            {canvasUnavailable && (
              <p
                className="cell-inspector-unavailable"
                role="status"
              >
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
            {displayed && (
              <div className="cell-inspector">
                <button
                  type="button"
                  aria-describedby={inspectorHelpId}
                  onClick={(event) => {
                    if (!selection) {
                      const { world } = displayed;
                      selectCell(
                        world,
                        Math.floor(world.height / 2),
                        Math.floor(world.width / 2),
                      );
                    }
                    event.currentTarget.focus();
                  }}
                  onKeyDown={(event) => {
                    moveSelection(event, displayed.world);
                  }}
                >
                  Inspect cell
                </button>
                <span
                  id={inspectorHelpId}
                  hidden
                >
                  Use arrow keys to move the selected cell.
                </span>
                <output
                  aria-label="Selected cell"
                  aria-live="polite"
                >
                  {valueReadout}
                </output>
              </div>
            )}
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
                  applySettings(attachedClient, next);
                }}
                drawSeed={drawSeed}
              />
              {error && (
                <>
                  <p role="alert">{error}</p>
                  <button
                    type="button"
                    onClick={() => {
                      applySettings(attachedClient, settings);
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
