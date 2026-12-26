import { render, screen, within } from '@testing-library/react';
import { expect, test } from 'vitest';

import { ExplorerShell } from '../../../../src/ui/explorer/shell/ExplorerShell';

function renderBiomesShell(): void {
  render(
    <ExplorerShell
      mapHeading="Biomes"
      dimensionText="1024 × 1024 cells"
      viewControl={<button type="button">Biomes view</button>}
      plot={<div aria-label="Canvas unavailable">Map preview unavailable</div>}
      legend={
        <ul aria-label="Biome legend">
          <li>Desert</li>
          <li>Temperate forest</li>
          <li>Wetland</li>
        </ul>
      }
      settings={<p role="alert">Passes must be between 1 and 10.</p>}
      modelExplanation={
        <p>Model version and limits supplied by integration.</p>
      }
    />,
  );
}

test('renders map and settings landmarks with fixture content in reading order', () => {
  renderBiomesShell();

  expect(screen.getByText('Climate Simulator')).toBeInTheDocument();
  expect(
    screen.getByRole('heading', { level: 1, name: 'Read the landscape.' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('main')).toBeInTheDocument();
  const map = screen.getByRole('region', { name: 'Biomes' });
  const settings = screen.getByRole('complementary', { name: 'Run settings' });
  expect(within(map).getByText('1024 × 1024 cells')).toBeInTheDocument();
  expect(
    within(map).getByRole('button', { name: 'Biomes view' }),
  ).toBeInTheDocument();
  expect(within(map).getByLabelText('Canvas unavailable')).toBeInTheDocument();
  expect(
    within(map).getByRole('list', { name: 'Biome legend' }),
  ).toHaveTextContent('DesertTemperate forestWetland');
  expect(within(settings).getByRole('alert')).toHaveTextContent(
    'Passes must be between 1 and 10.',
  );
  expect(within(settings).getByText('How the model works')).toBeInTheDocument();
  expect(settings).toHaveTextContent(
    'Model version and limits supplied by integration.',
  );
  expect(
    screen.queryByText('Rainfall playback fixture'),
  ).not.toBeInTheDocument();
  expect(screen.getByText('North Pole')).toBeInTheDocument();
  expect(screen.getByText('Equator')).toBeInTheDocument();
  expect(screen.getByText('South Pole')).toBeInTheDocument();
  expect(screen.queryByRole('contentinfo')).not.toBeInTheDocument();

  const orderedContent = [
    within(map).getByRole('button', { name: 'Biomes view' }),
    within(map).getByLabelText('Canvas unavailable'),
    within(map).getByRole('list', { name: 'Biome legend' }),
    settings,
  ];
  const readingOrderIsForward = orderedContent
    .slice(0, -1)
    .every((preceding, index) => {
      const following = orderedContent[index + 1];
      return (
        following !== undefined &&
        preceding.compareDocumentPosition(following) ===
          Node.DOCUMENT_POSITION_FOLLOWING
      );
    });
  expect(readingOrderIsForward).toBe(true);
});

test('renders supplied rainfall playback in its optional slot', () => {
  render(
    <ExplorerShell
      mapHeading="Rainfall"
      dimensionText="64 × 64 cells"
      viewControl={<button type="button">Rainfall view</button>}
      plot={<div>Rainfall map</div>}
      legend={<p>0–100 model units</p>}
      playback={<button type="button">Paused · pass pair 2</button>}
      settings={<p>Settings fixture</p>}
      modelExplanation={<p>Explanation fixture</p>}
    />,
  );

  expect(
    screen.getByRole('button', { name: 'Paused · pass pair 2' }),
  ).toBeInTheDocument();
  expect(screen.getByTestId('explorer-playback')).toBeInTheDocument();
});

test('omits the optional playback slot when no playback is supplied', () => {
  render(
    <ExplorerShell
      mapHeading="Rainfall"
      dimensionText="64 × 64 cells"
      viewControl={<button type="button">Rainfall view</button>}
      plot={<div>Rainfall map</div>}
      legend={<p>Ochre to river-green rainfall ramp</p>}
      settings={<p>Settings fixture</p>}
      modelExplanation={<p>Explanation fixture</p>}
    />,
  );

  expect(screen.getByRole('region', { name: 'Rainfall' })).toBeInTheDocument();
  expect(
    screen.getByText('Ochre to river-green rainfall ramp'),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Paused · pass pair 2' }),
  ).not.toBeInTheDocument();
  expect(screen.queryByTestId('explorer-playback')).not.toBeInTheDocument();
});

test.each([null, false, true])(
  'omits the optional playback slot for an empty child (%s)',
  (playback) => {
    render(
      <ExplorerShell
        mapHeading="Rainfall"
        dimensionText="64 × 64 cells"
        viewControl={<button type="button">Rainfall view</button>}
        plot={<div>Rainfall map</div>}
        legend={<p>Rainfall ramp</p>}
        playback={playback}
        settings={<p>Settings fixture</p>}
        modelExplanation={<p>Explanation fixture</p>}
      />,
    );

    expect(screen.queryByTestId('explorer-playback')).not.toBeInTheDocument();
  },
);
