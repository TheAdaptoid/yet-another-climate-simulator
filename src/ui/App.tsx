import type { ReactElement } from 'react';
import { useId, useMemo, useState } from 'react';

import { dryRgb, waterRgb, wetRgb } from '../core/colors';
import { generateHeights } from '../core/terrain';
import type { DumpRate, MapSize } from '../core/types';
import {
  defaultDumpRate,
  defaultMapSize,
  defaultSeaLevel,
  dumpRates,
  mapSizes,
  maxSeed,
  minSeed,
  seaLevelMax,
  seaLevelMin,
} from '../core/types';
import { MapCanvas } from './MapCanvas';
import type { PlaybackMode } from './usePlayback';

/** Draws a fresh seed; zero is out of range (seeds start at minSeed), so redraw it. */
function drawSeed(): number {
  // noUncheckedIndexedAccess types index-0 reads as `number | undefined`; real draws always fill the buffer, so coerce rather than branch on an impossible case.
  let drawn = Number(crypto.getRandomValues(new Uint32Array(1))[0]);
  while (drawn === 0) {
    drawn = Number(crypto.getRandomValues(new Uint32Array(1))[0]);
  }
  return drawn;
}

/** Legend entries straight from the palette source — labels carry the meaning, swatches are decoration. */
const legendItems = [
  { label: 'Water', rgb: waterRgb },
  { label: 'Dry land', rgb: dryRgb },
  { label: 'Wet land', rgb: wetRgb },
] as const;

/** Digits-only, trimmed integer in [minSeed, maxSeed], or null when invalid. */
function parseSeed(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const value = Number(trimmed);
  if (value < minSeed || value > maxSeed) {
    return null;
  }
  return value;
}

export function App(): ReactElement {
  // One crypto draw at boot: the lazy initializer runs once and the draft derives from it.
  const [seed, setSeed] = useState(drawSeed);
  const [draft, setDraft] = useState(() => String(seed));
  const [seedError, setSeedError] = useState(false);
  // Stable per instance so aria-describedby resolves to this alert while it is shown.
  const seedErrorId = useId();
  const [mode, setMode] = useState<PlaybackMode>('instant');
  const [size, setSize] = useState<MapSize>(defaultMapSize);
  const [seaLevel, setSeaLevel] = useState<number>(defaultSeaLevel);
  const [dumpRate, setDumpRate] = useState<DumpRate>(defaultDumpRate);
  // Replay bumps this id; the MapCanvas key remount restores dry state at column 0.
  const [runId, setRunId] = useState(0);

  // Terrain only recomputes when seed or size actually change — unrelated re-renders keep it stable.
  const heights = useMemo(() => generateHeights(seed, size), [seed, size]);

  return (
    <main>
      <div className="toolbar">
        <label>
          Map size
          <select
            value={String(size)}
            onChange={(event) => {
              setSize(
                mapSizes.find(
                  (option) => option === Number(event.target.value),
                ) ?? defaultMapSize,
              );
            }}
          >
            {mapSizes.map((option) => (
              <option
                key={option}
                value={String(option)}
              >
                {String(option)}
              </option>
            ))}
          </select>
        </label>

        <div
          className="field"
          data-testid="sea-field"
        >
          <label>
            Sea level
            <input
              type="range"
              min={seaLevelMin}
              max={seaLevelMax}
              value={seaLevel}
              onChange={(event) => {
                setSeaLevel(Number(event.target.value));
              }}
            />
          </label>
          <output data-testid="sea-readout">{String(seaLevel)}</output>
        </div>

        <label>
          Dump rate
          <select
            value={String(dumpRate)}
            onChange={(event) => {
              setDumpRate(
                dumpRates.find(
                  (option) => option === Number(event.target.value),
                ) ?? defaultDumpRate,
              );
            }}
          >
            {dumpRates.map((option) => (
              <option
                key={option}
                value={String(option)}
              >
                {String(option)}
              </option>
            ))}
          </select>
        </label>

        <div
          className="field"
          data-testid="seed-field"
        >
          <label>
            Seed
            <input
              type="text"
              inputMode="numeric"
              aria-invalid={seedError || undefined}
              aria-describedby={seedError ? seedErrorId : undefined}
              value={draft}
              onChange={(event) => {
                const text = event.target.value;
                setDraft(text); // the raw draft stays editable, even when invalid
                const parsed = parseSeed(text);
                if (parsed !== null) {
                  setSeed(parsed); // valid drafts apply immediately, canonicalized
                  setSeedError(false);
                } else {
                  setSeedError(true); // inline error; the last valid world is kept on screen
                }
              }}
              onBlur={() => {
                const parsed = parseSeed(draft);
                if (parsed !== null) {
                  setDraft(String(parsed)); // canonicalize leading zeros in the field on blur
                }
              }}
            />
          </label>
          <output data-testid="seed-readout">{String(seed)}</output>
        </div>
        <button
          type="button"
          onClick={() => {
            const drawn = drawSeed();
            setDraft(String(drawn)); // fills the field even when the draft was invalid
            setSeed(drawn);
            setSeedError(false);
          }}
        >
          Regenerate
        </button>

        <div className="mode-toggle">
          <label>
            <input
              type="radio"
              name="playback-mode"
              checked={mode === 'instant'}
              onChange={() => {
                setMode('instant');
              }}
            />
            Instant
          </label>
          <label>
            <input
              type="radio"
              name="playback-mode"
              checked={mode === 'realtime'}
              onChange={() => {
                setMode('realtime');
              }}
            />
            Real-time
          </label>
        </div>

        <button
          type="button"
          disabled={mode !== 'realtime'}
          onClick={() => {
            setRunId((current) => current + 1); // key remount: dry state restored, column 0 restarts
          }}
        >
          Replay
        </button>

        {seedError && (
          <p
            id={seedErrorId}
            className="seed-error"
            role="alert"
          >
            {`Enter a whole number from ${String(minSeed)} to ${String(maxSeed)}.`}
          </p>
        )}
      </div>

      <MapCanvas
        key={runId}
        width={size}
        heights={heights}
        seaLevel={seaLevel}
        dumpRate={dumpRate}
        mode={mode}
      />

      <ul
        className="map-legend"
        data-testid="map-legend"
      >
        {legendItems.map(({ label, rgb }) => (
          <li key={label}>
            <span
              className="legend-swatch"
              data-testid="legend-swatch"
              aria-hidden="true"
              style={{ background: `rgb(${rgb.join(', ')})` }}
            />
            {label}
          </li>
        ))}
      </ul>
    </main>
  );
}
