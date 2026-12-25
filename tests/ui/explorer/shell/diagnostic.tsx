import { createRoot } from 'react-dom/client';

import { ExplorerShell } from '../../../../src/ui/explorer/shell/ExplorerShell';

const isRainfall =
  new URLSearchParams(window.location.search).get('view') === 'rainfall';
const root = document.querySelector('#root');

if (!root) {
  throw new Error('Diagnostic root element is missing.');
}

createRoot(root).render(
  <ExplorerShell
    mapHeading={isRainfall ? 'Rainfall' : 'Biomes'}
    dimensionText="1024 × 1024 cells"
    viewControl={
      <button type="button">
        {isRainfall ? 'Rainfall view' : 'Biomes view'}
      </button>
    }
    plot={
      <div
        className="diagnostic-map"
        aria-label="Static map fixture"
      >
        <span>North</span>
        <span>Watershed atlas fixture</span>
        <span>South</span>
      </div>
    }
    legend={
      isRainfall ? (
        <div className="diagnostic-rain-legend">
          <span>Low rainfall</span>
          <span>High rainfall</span>
        </div>
      ) : (
        <ul
          className="diagnostic-biome-legend"
          aria-label="Biome categories"
        >
          <li>
            <i className="swatch swatch-desert" />
            Desert
          </li>
          <li>
            <i className="swatch swatch-grassland" />
            Grassland
          </li>
          <li>
            <i className="swatch swatch-forest" />
            Temperate forest
          </li>
          <li>
            <i className="swatch swatch-taiga" />
            Boreal forest
          </li>
          <li>
            <i className="swatch swatch-tundra" />
            Tundra
          </li>
          <li>
            <i className="swatch swatch-wetland" />
            Wetland
          </li>
        </ul>
      )
    }
    playback={
      isRainfall ? (
        <button type="button">Paused · pass pair 2 · west to east</button>
      ) : undefined
    }
    settings={
      <div className="diagnostic-controls">
        <label>
          World seed
          <input
            value="20481207"
            readOnly
          />
        </label>
        <label>
          Pass pairs
          <select defaultValue="5">
            <option value="1">1 pair</option>
            <option value="5">5 pairs</option>
            <option value="10">10 pairs</option>
          </select>
        </label>
        <p role="alert">Fixture: settings error state for visual review.</p>
      </div>
    }
    modelExplanation={
      <p>
        Terrain, seasonal climate, rainfall and drainage shape these map
        categories. Model elevations use normalized world units.
      </p>
    }
  />,
);

const diagnosticStyles = document.createElement('style');
diagnosticStyles.textContent = `
  .diagnostic-map {
    display: grid;
    block-size: 100%;
    place-content: center;
    gap: 1rem;
    color: #27392c;
    background:
      radial-gradient(ellipse at 32% 38%, #7a966b 0 8%, transparent 8.5%),
      radial-gradient(ellipse at 58% 48%, #a7b783 0 15%, transparent 15.5%),
      radial-gradient(ellipse at 68% 28%, #718c62 0 7%, transparent 7.5%),
      #bdd0c6;
    font: 600 0.875rem/1.3 'Avenir Next', Avenir, sans-serif;
    text-align: center;
  }
  .diagnostic-map span {
    padding: 0.25rem 0.5rem;
    background: rgb(251 250 244 / 78%);
  }
  .diagnostic-biome-legend {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.65rem 1rem;
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: 0.875rem;
  }
  .diagnostic-biome-legend li {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-block-size: 1.5rem;
  }
  .swatch { inline-size: 0.75rem; block-size: 0.75rem; }
  .swatch-desert { background: #d8bb79; }
  .swatch-grassland { background: #91a65e; }
  .swatch-forest { background: #416c4d; }
  .swatch-taiga { background: #557c78; }
  .swatch-tundra { background: #c6cbb9; }
  .swatch-wetland { background: #477d75; }
  .diagnostic-rain-legend {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    min-block-size: 2.5rem;
    align-items: center;
    padding-inline: 0.75rem;
    background: linear-gradient(90deg, #c29554, #9b9c5b, #558d66);
    color: #fff;
    font-size: 0.75rem;
    text-shadow: 0 1px 3px #26372a;
  }
  .diagnostic-controls { display: grid; gap: 1rem; }
  .diagnostic-controls label { display: grid; gap: 0.35rem; }
  .diagnostic-controls [role="alert"] { color: var(--error-on-pine); }
`;
document.head.append(diagnosticStyles);
