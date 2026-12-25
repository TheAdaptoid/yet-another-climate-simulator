import './diagnostic.css';

import type { ReactElement } from 'react';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import type { RunSettingsValues } from '../../../../src/ui/explorer/run-settings/RunSettings';
import { RunSettings } from '../../../../src/ui/explorer/run-settings/RunSettings';

function Diagnostic(): ReactElement {
  const [value, setValue] = useState<RunSettingsValues>({
    seed: 424_242,
    size: 512,
    seaLevel: 30,
    dumpRate: 2,
    passes: 5,
  });
  const [nextSeed] = useState(987_654_321);

  return (
    <main className="diagnostic">
      <header className="diagnostic__header">
        <p className="diagnostic__eyebrow">Watershed atlas · live fixture</p>
        <h1>World run settings</h1>
        <p className="diagnostic__intro">
          Change the active world without losing a valid run to an unfinished
          seed draft.
        </p>
      </header>
      <RunSettings
        value={value}
        drawSeed={() => nextSeed}
        onChange={setValue}
      />
      <p className="diagnostic__note">
        Deterministic fixture · New seed returns 987654321
      </p>
    </main>
  );
}

const root = document.getElementById('root');
if (!root) {
  throw new Error('Diagnostic root is missing');
}
createRoot(root).render(<Diagnostic />);
