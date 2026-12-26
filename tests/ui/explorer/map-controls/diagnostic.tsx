import type { ReactElement } from 'react';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import type {
  MapLegend,
  MapView,
} from '../../../../src/ui/explorer/map-controls/MapControls';
import {
  MapLegendPanel,
  MapViewSelect,
} from '../../../../src/ui/explorer/map-controls/MapControls';

const legends: Record<MapView, MapLegend> = {
  altitude: {
    title: 'Altitude',
    description: 'Normalized world elevation units; these are not metres.',
    entries: [{ label: 'Water', color: '#1465C0' }],
    ramp: {
      minLabel: 'Sea level',
      maxLabel: '100 world units',
      stops: ['#414141', '#eeeeee'],
    },
  },
  temperature: {
    title: 'Temperature',
    description: 'Degrees Celsius, clipped outside this fixed range.',
    entries: [{ label: 'Water', color: '#1465C0' }],
    ramp: {
      minLabel: '−45 °C',
      maxLabel: '40 °C',
      stops: ['#2865a8', '#e9d88c', '#bd4e35'],
    },
  },
  rainfall: {
    title: 'Rainfall',
    description:
      'Total delivered rainfall in model units. The ramp ends at this run’s maximum over visible land.',
    entries: [
      { label: 'Water', color: '#1465C0' },
      { label: '0 model units · dry land', color: '#BC905D' },
      { label: 'No data · not computed', color: '#8A8A8A' },
    ],
    ramp: {
      minLabel: '0 model units',
      maxLabel: 'Run maximum',
      stops: ['#BC905D', '#20564E'],
    },
  },
  biomes: {
    title: 'Biomes',
    description: 'Categories from this world’s climate and water balance.',
    entries: [
      { label: 'Water', color: '#1465C0' },
      { label: 'Tropical seasonal forest', color: '#39784D' },
      { label: 'Temperate broadleaf and mixed forest', color: '#6C985E' },
      { label: 'Cold high-altitude alpine grassland', color: '#A6B68C' },
      { label: 'Subtropical desert and semi-arid scrubland', color: '#C6A875' },
      { label: 'Boreal needleleaf forest and woodland', color: '#49735B' },
      { label: 'Mediterranean woodland and shrubland', color: '#9A9E59' },
      { label: 'Montane cloud forest and humid highlands', color: '#5F8D80' },
    ],
  },
};

function Diagnostic(): ReactElement {
  const initialView =
    new URLSearchParams(window.location.search).get('view') ?? 'rainfall';
  const [view, setView] = useState<MapView>(
    initialView === 'biomes' ? 'biomes' : 'rainfall',
  );

  return (
    <main className="diagnostic">
      <header className="diagnostic__header">
        <h1>Read the landscape.</h1>
        <MapViewSelect
          view={view}
          onViewChange={setView}
        />
      </header>
      <figure className="diagnostic__figure">
        <div
          className="diagnostic__map"
          role="img"
          aria-label="Fixture map region; the world renderer is not wired in this worktree"
        >
          Renderer omitted in this controls-only fixture.
        </div>
        <figcaption className="diagnostic__caption">
          <MapLegendPanel
            legend={legends[view]}
            mapDescriptionId="fixture-map-description"
          />
          <p
            className="diagnostic__map-note"
            id="fixture-map-description"
          >
            Fixture map description. No world renderer is wired in this isolated
            worktree.
          </p>
        </figcaption>
      </figure>
    </main>
  );
}

const root = document.querySelector('#root');
if (root) {
  document.documentElement.style.colorScheme = 'light';
  document.documentElement.style.fontFamily = 'system-ui, sans-serif';
  document.documentElement.style.lineHeight = '1.5';
  document.body.style.margin = '0';
  document.body.style.background = '#eceee4';
  const diagnostic = document.createElement('style');
  diagnostic.textContent = `
    .diagnostic {
      --paper: #eceee4;
      --surface: #fbfaf4;
      --ink: #27392c;
      --muted: #4f6152;
      --rule: #cbd1bf;
      --plot-rule: #8b9b89;
      --control-line: #72836f;
      --focus: #81501e;
      box-sizing: border-box;
      max-inline-size: 60rem;
      min-block-size: 100vh;
      margin-inline: auto;
      padding: 1.25rem;
      background: var(--surface);
      color: var(--ink);
    }
    .diagnostic__header {
      display: flex;
      align-items: end;
      justify-content: space-between;
      gap: 1rem;
      padding-block-end: .75rem;
      border-block-end: 1px solid var(--rule);
    }
    .diagnostic__header h1 {
      margin: 0;
      font: 650 1.4rem/1.2 Georgia, serif;
    }
    .diagnostic__figure {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(12rem, 17rem);
      align-items: start;
      gap: 1rem;
      margin: 1rem 0 0;
    }
    .diagnostic__map {
      display: grid;
      place-items: center;
      min-block-size: 16rem;
      padding: 1rem;
      border: 1px solid var(--plot-rule);
      background: var(--paper);
      color: var(--muted);
      text-align: center;
    }
    .diagnostic__caption { min-inline-size: 0; }
    .diagnostic__map-note {
      margin: .65rem 0 0;
      color: var(--muted);
      font-size: .75rem;
    }
    @media (max-width: 42rem) {
      .diagnostic { padding: .75rem; }
      .diagnostic__header { align-items: start; flex-direction: column; }
      .diagnostic__figure { grid-template-columns: minmax(0, 1fr); }
      .diagnostic__map { min-block-size: 8rem; }
    }
  `;
  document.head.append(diagnostic);
  createRoot(root).render(<Diagnostic />);
}
