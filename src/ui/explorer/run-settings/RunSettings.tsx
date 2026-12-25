import './run-settings.css';

import type { ReactElement } from 'react';
import { useId, useState } from 'react';

export type RunSettingsValues = {
  seed: number;
  size: number;
  seaLevel: number;
  dumpRate: number;
  passes: number;
};

export type RunSettingsProps = {
  value: RunSettingsValues;
  onChange: (next: RunSettingsValues) => void;
  drawSeed: () => number;
};

const mapSizes = [64, 128, 256, 512, 1024, 2048] as const;
const dumpRates = [1, 2, 3, 4, 5] as const;
const passPairs = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

function parseSeed(text: string): number | null {
  const trimmed = text.trim();
  if (!/^[0-9]+$/.test(trimmed)) {
    return null;
  }
  const seed = Number(trimmed);
  if (!Number.isSafeInteger(seed) || seed < 1 || seed > 4_294_967_295) {
    return null;
  }
  return seed;
}

function sameValues(
  left: RunSettingsValues,
  right: RunSettingsValues,
): boolean {
  return (
    left.seed === right.seed &&
    left.size === right.size &&
    left.seaLevel === right.seaLevel &&
    left.dumpRate === right.dumpRate &&
    left.passes === right.passes
  );
}

export function RunSettings({
  value,
  onChange,
  drawSeed,
}: RunSettingsProps): ReactElement {
  const [draftSeed, setDraftSeed] = useState(value.seed);
  const [seedDraft, setSeedDraft] = useState(String(value.seed));
  const [seedError, setSeedError] = useState(false);
  const idPrefix = useId();
  const seedErrorId = useId();
  const pairsHelpId = useId();
  const seedId = `${idPrefix}-world-seed`;
  const sizeId = `${idPrefix}-world-size`;
  const seaLevelId = `${idPrefix}-world-sea-level`;
  const dumpRateId = `${idPrefix}-world-dump-rate`;
  const passPairsId = `${idPrefix}-world-pass-pairs`;

  if (draftSeed !== value.seed) {
    setDraftSeed(value.seed);
    setSeedDraft(String(value.seed));
    setSeedError(false);
  }

  function update(next: RunSettingsValues): void {
    if (!sameValues(value, next)) {
      onChange(next);
    }
  }

  function updateSeedDraft(text: string): void {
    setSeedDraft(text);
    const seed = parseSeed(text);
    if (seed === null) {
      setSeedError(true);
      return;
    }
    setSeedError(false);
    update({ ...value, seed });
  }

  return (
    <div
      className="run-settings"
      role="group"
      aria-label="World run settings"
    >
      <div className="run-settings__field run-settings__seed">
        <label
          className="run-settings__label"
          data-testid="run-setting-label"
          htmlFor={seedId}
        >
          World seed
        </label>
        <input
          id={seedId}
          className="run-settings__control run-settings__seed-input"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={seedDraft}
          aria-invalid={seedError || undefined}
          aria-describedby={seedError ? seedErrorId : undefined}
          onChange={(event) => {
            updateSeedDraft(event.target.value);
          }}
          onBlur={() => {
            const seed = parseSeed(seedDraft);
            if (seed !== null) {
              setSeedDraft(String(seed));
            }
          }}
        />
        <output
          className="run-settings__readout"
          data-testid="active-seed"
        >
          {String(value.seed)}
        </output>
        <button
          className="run-settings__button"
          type="button"
          onClick={() => {
            const seed = drawSeed();
            if (
              !Number.isSafeInteger(seed) ||
              seed < 1 ||
              seed > 4_294_967_295
            ) {
              setSeedError(true);
              return;
            }
            setSeedDraft(String(seed));
            setSeedError(false);
            update({ ...value, seed });
          }}
        >
          New seed
        </button>
        {seedError && (
          <p
            className="run-settings__error"
            id={seedErrorId}
            role="alert"
          >
            Enter a whole number from 1 to 4294967295.
          </p>
        )}
      </div>

      <div className="run-settings__field">
        <label
          className="run-settings__label"
          data-testid="run-setting-label"
          htmlFor={sizeId}
        >
          Map size
        </label>
        <select
          id={sizeId}
          className="run-settings__control"
          value={String(value.size)}
          onChange={(event) => {
            const size = Number(event.target.value);
            if (mapSizes.some((option) => option === size)) {
              update({ ...value, size });
            }
          }}
        >
          {mapSizes.map((size) => (
            <option
              key={size}
              value={String(size)}
            >
              {String(size)} × {String(size)}
            </option>
          ))}
        </select>
      </div>

      <div className="run-settings__field run-settings__sea-level">
        <label
          className="run-settings__label"
          data-testid="run-setting-label"
          htmlFor={seaLevelId}
        >
          Sea level
        </label>
        <input
          id={seaLevelId}
          className="run-settings__control run-settings__range"
          type="range"
          min="0"
          max="100"
          step="1"
          value={value.seaLevel}
          onChange={(event) => {
            update({ ...value, seaLevel: Number(event.target.value) });
          }}
        />
        <output
          className="run-settings__readout"
          data-testid="sea-level-readout"
          htmlFor={seaLevelId}
        >
          {String(value.seaLevel)} world elevation units
        </output>
      </div>

      <div className="run-settings__field">
        <label
          className="run-settings__label"
          data-testid="run-setting-label"
          htmlFor={dumpRateId}
        >
          Dump rate
        </label>
        <select
          id={dumpRateId}
          className="run-settings__control"
          value={String(value.dumpRate)}
          onChange={(event) => {
            const dumpRate = Number(event.target.value);
            if (dumpRates.some((option) => option === dumpRate)) {
              update({ ...value, dumpRate });
            }
          }}
        >
          {dumpRates.map((dumpRate) => (
            <option
              key={dumpRate}
              value={String(dumpRate)}
            >
              {String(dumpRate)}×
            </option>
          ))}
        </select>
      </div>

      <div className="run-settings__field">
        <label
          className="run-settings__label"
          data-testid="run-setting-label"
          htmlFor={passPairsId}
        >
          Pass pairs
        </label>
        <select
          id={passPairsId}
          className="run-settings__control"
          aria-describedby={pairsHelpId}
          value={String(value.passes)}
          onChange={(event) => {
            const passes = Number(event.target.value);
            if (passPairs.some((option) => option === passes)) {
              update({ ...value, passes });
            }
          }}
        >
          {passPairs.map((passes) => (
            <option
              key={passes}
              value={String(passes)}
            >
              {String(passes)} {passes === 1 ? 'pair' : 'pairs'}
            </option>
          ))}
        </select>
        <p
          className="run-settings__help"
          id={pairsHelpId}
        >
          Each pair runs one sweep in each direction. 5 pairs run 10 sweeps.
        </p>
      </div>
    </div>
  );
}
