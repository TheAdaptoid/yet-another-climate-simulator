import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { useState } from 'react';
import { expect, test, vi } from 'vitest';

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
    description: 'Normalized world elevation units; not measured metres.',
    entries: [{ label: 'Water', color: '#1465C0' }],
    ramp: {
      minLabel: 'Sea level',
      maxLabel: '100 world units',
      stops: ['#414141', '#eeeeee'],
    },
  },
  temperature: {
    title: 'Temperature',
    description: 'Degrees Celsius; values clip outside the shown range.',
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
      'Total delivered rainfall in model units. The scale ends at this run’s maximum over visible land. Zero is dry land; no data is unavailable.',
    entries: [
      { label: 'Water', color: '#1465C0' },
      { label: 'Zero rainfall · dry land', color: '#BC905D' },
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
    description:
      'Biome categories from this world’s climate and water balance.',
    entries: [
      { label: 'Water', color: '#1465C0' },
      { label: 'Tropical seasonal forest', color: '#39784D' },
      { label: 'Temperate broadleaf and mixed forest', color: '#6C985E' },
      { label: 'Cold high-altitude alpine grassland', color: '#A6B68C' },
      { label: 'Subtropical desert and semi-arid scrubland', color: '#C6A875' },
    ],
  },
};

function FixtureShell({
  onViewChange,
}: {
  readonly onViewChange?: (view: MapView) => void;
}): ReactElement {
  const [view, setView] = useState<MapView>('rainfall');

  function changeView(nextView: MapView): void {
    setView(nextView);
    onViewChange?.(nextView);
  }

  return (
    <>
      <header data-testid="view-control-slot">
        <MapViewSelect
          view={view}
          onViewChange={changeView}
        />
      </header>
      <figure data-testid="legend-slot">
        <p id="map-description">Fixture map description.</p>
        <div
          role="img"
          aria-label="Fixture climate map"
        />
        <MapLegendPanel
          legend={legends[view]}
          mapDescriptionId="map-description"
        />
      </figure>
    </>
  );
}

test('renders the controlled view selector and the selected renderer legend', () => {
  render(<FixtureShell />);

  const viewSlot = screen.getByTestId('view-control-slot');
  const legendSlot = screen.getByTestId('legend-slot');
  const selector = within(viewSlot).getByRole<HTMLSelectElement>('combobox', {
    name: 'Map view',
  });
  expect(within(viewSlot).queryByRole('region')).toBeNull();
  expect(within(legendSlot).queryByRole('combobox')).toBeNull();
  expect(
    Array.from(selector.options).map((option) => [
      option.textContent,
      option.value,
    ]),
  ).toEqual([
    ['Altitude', 'altitude'],
    ['Temperature', 'temperature'],
    ['Rainfall', 'rainfall'],
    ['Biomes', 'biomes'],
  ]);
  expect(selector.value).toBe('rainfall');

  const legend = within(legendSlot).getByRole('region', { name: 'Rainfall' });
  expect(legend.getAttribute('aria-describedby')?.split(' ')).toContain(
    'map-description',
  );
  expect(
    within(legend).getByText(/Total delivered rainfall in model units/),
  ).toBeInTheDocument();
  expect(
    within(legend)
      .getAllByRole('listitem')
      .map((entry) => entry.textContent),
  ).toEqual(['Water', 'Zero rainfall · dry land', 'No data · not computed']);
  expect(within(legend).getByText('0 model units')).toBeInTheDocument();
  expect(within(legend).getByText('Run maximum')).toBeInTheDocument();
  expect(
    within(legend).getByRole('img', {
      name: 'Rainfall color ramp from 0 model units to Run maximum',
    }),
  ).toHaveAttribute(
    'style',
    'background: linear-gradient(90deg, rgb(188, 144, 93), rgb(32, 86, 78));',
  );
  for (const swatch of within(legend).getAllByRole('presentation', {
    hidden: true,
  })) {
    expect(swatch).toHaveAttribute('aria-hidden', 'true');
  }
  expect(screen.queryByLabelText(/seed|sea level|dump rate/i)).toBeNull();
});

test('keyboard navigation and view changes preserve selector focus', async () => {
  const onViewChange = vi.fn<(view: MapView) => void>();
  const user = userEvent.setup();
  render(<FixtureShell onViewChange={onViewChange} />);

  const selector = within(
    screen.getByTestId('view-control-slot'),
  ).getByRole<HTMLSelectElement>('combobox', { name: 'Map view' });
  await user.tab();
  expect(selector).toHaveFocus();
  await user.keyboard('{ArrowDown}');
  expect(selector).toHaveFocus();
  await user.selectOptions(selector, 'temperature');
  expect(onViewChange).toHaveBeenLastCalledWith('temperature');
  expect(selector).toHaveFocus();

  await user.selectOptions(selector, 'altitude');
  expect(onViewChange).toHaveBeenLastCalledWith('altitude');
  expect(selector).toHaveFocus();

  await user.selectOptions(selector, 'temperature');
  expect(onViewChange).toHaveBeenLastCalledWith('temperature');
  expect(selector).toHaveFocus();

  await user.selectOptions(selector, 'rainfall');
  expect(onViewChange).toHaveBeenLastCalledWith('rainfall');
  expect(selector).toHaveFocus();
  expect(onViewChange).toHaveBeenCalledTimes(4);
});

test('renders supplied altitude and temperature units without changing their data', async () => {
  const user = userEvent.setup();
  render(<FixtureShell />);
  const selector = within(
    screen.getByTestId('view-control-slot'),
  ).getByRole<HTMLSelectElement>('combobox', { name: 'Map view' });

  await user.selectOptions(selector, 'altitude');
  expect(
    screen.getByText('Normalized world elevation units; not measured metres.'),
  ).toBeInTheDocument();
  expect(screen.getByText('100 world units')).toBeInTheDocument();

  await user.selectOptions(selector, 'temperature');
  expect(
    screen.getByText('Degrees Celsius; values clip outside the shown range.'),
  ).toBeInTheDocument();
  expect(screen.getByText('−45 °C')).toBeInTheDocument();
  expect(screen.getByText('40 °C')).toBeInTheDocument();
});

test('keeps a dense biome legend text-readable with parent-provided swatches', async () => {
  const user = userEvent.setup();
  render(<FixtureShell />);
  await user.selectOptions(
    within(screen.getByTestId('view-control-slot')).getByRole('combobox', {
      name: 'Map view',
    }),
    'biomes',
  );

  const legend = within(screen.getByTestId('legend-slot')).getByRole('region', {
    name: 'Biomes',
  });
  expect(
    within(legend)
      .getAllByRole('listitem')
      .map((entry) => entry.textContent),
  ).toEqual([
    'Water',
    'Tropical seasonal forest',
    'Temperate broadleaf and mixed forest',
    'Cold high-altitude alpine grassland',
    'Subtropical desert and semi-arid scrubland',
  ]);
  expect(
    within(legend).getByText('Temperate broadleaf and mixed forest'),
  ).toBeInTheDocument();
  expect(
    within(legend).getByText('Subtropical desert and semi-arid scrubland'),
  ).toBeInTheDocument();
  expect(
    within(legend)
      .getAllByRole('presentation', { hidden: true })
      .map((swatch) => swatch.getAttribute('style')),
  ).toEqual([
    'background-color: rgb(20, 101, 192);',
    'background-color: rgb(57, 120, 77);',
    'background-color: rgb(108, 152, 94);',
    'background-color: rgb(166, 182, 140);',
    'background-color: rgb(198, 168, 117);',
  ]);
});

test('the accessible rainfall explanation distinguishes a zero from missing data', () => {
  render(<FixtureShell />);
  const legend = within(screen.getByTestId('legend-slot')).getByRole('region', {
    name: 'Rainfall',
  });

  expect(
    within(legend).getByText('Zero rainfall · dry land'),
  ).toBeInTheDocument();
  expect(
    within(legend).getByText('No data · not computed'),
  ).toBeInTheDocument();
});

test('the supplied legend can be rendered beside the supplied map description', () => {
  render(<FixtureShell />);
  const mapDescription = screen.getByText('Fixture map description.');
  const legend = within(screen.getByTestId('legend-slot')).getByRole('region', {
    name: 'Rainfall',
  });

  expect(mapDescription).toHaveAttribute('id', 'map-description');
  expect(legend.getAttribute('aria-describedby')?.split(' ')).toContain(
    mapDescription.id,
  );
});

test('separate legend panels keep their generated IDs distinct', () => {
  render(
    <>
      <p id="map-description-one">First map description.</p>
      <MapLegendPanel
        legend={legends.rainfall}
        mapDescriptionId="map-description-one"
      />
      <p id="map-description-two">Second map description.</p>
      <MapLegendPanel
        legend={legends.biomes}
        mapDescriptionId="map-description-two"
      />
    </>,
  );

  const [firstLegend, secondLegend] = screen.getAllByRole('region');
  expect(firstLegend).toBeDefined();
  expect(secondLegend).toBeDefined();
  expect(firstLegend?.getAttribute('aria-labelledby')).not.toBe(
    secondLegend?.getAttribute('aria-labelledby'),
  );
  expect(firstLegend?.getAttribute('aria-describedby')?.split(' ')).toContain(
    'map-description-one',
  );
  expect(secondLegend?.getAttribute('aria-describedby')?.split(' ')).toContain(
    'map-description-two',
  );
});

test('ignores values outside the controlled view options', () => {
  const onViewChange = vi.fn<(view: MapView) => void>();
  render(<FixtureShell onViewChange={onViewChange} />);
  const selector = within(
    screen.getByTestId('view-control-slot'),
  ).getByRole<HTMLSelectElement>('combobox', { name: 'Map view' });

  fireEvent.change(selector, { target: { value: 'not-a-view' } });

  expect(onViewChange).not.toHaveBeenCalled();
  expect(selector.value).toBe('rainfall');
});
