import './map-controls.css';

import type { ReactElement } from 'react';
import { useId } from 'react';

export type MapView = 'altitude' | 'temperature' | 'rainfall' | 'biomes';

export type LegendEntry = { readonly label: string; readonly color: string };

export type LegendRamp = {
  readonly minLabel: string;
  readonly maxLabel: string;
  readonly stops: readonly string[];
};

export type MapLegend = {
  readonly title: string;
  readonly description: string;
  readonly entries: readonly LegendEntry[];
  readonly ramp?: LegendRamp;
};

export type MapViewSelectProps = {
  readonly view: MapView;
  readonly onViewChange: (view: MapView) => void;
};

export type MapLegendPanelProps = {
  readonly legend: MapLegend;
  readonly mapDescriptionId: string;
};

const mapViews: readonly { readonly value: MapView; readonly label: string }[] =
  [
    { value: 'altitude', label: 'Altitude' },
    { value: 'temperature', label: 'Temperature' },
    { value: 'rainfall', label: 'Rainfall' },
    { value: 'biomes', label: 'Biomes' },
  ];

export function MapViewSelect({
  view,
  onViewChange,
}: MapViewSelectProps): ReactElement {
  return (
    <label className="map-view-select">
      <span className="map-view-select__label">Map view</span>
      <select
        className="map-view-select__control"
        value={view}
        onChange={(event) => {
          const selectedView = mapViews.find((option) => {
            return option.value === event.currentTarget.value;
          });
          if (selectedView) {
            onViewChange(selectedView.value);
          }
        }}
      >
        {mapViews.map(({ value, label }) => (
          <option
            key={value}
            value={value}
          >
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function MapLegendPanel({
  legend,
  mapDescriptionId,
}: MapLegendPanelProps): ReactElement {
  const legendHeadingId = useId();
  const legendDescriptionId = useId();

  return (
    <section
      className="map-legend-panel"
      aria-labelledby={legendHeadingId}
      aria-describedby={`${legendDescriptionId} ${mapDescriptionId}`}
    >
      <h2
        className="map-legend-panel__title"
        id={legendHeadingId}
      >
        {legend.title}
      </h2>
      <p
        className="map-legend-panel__description"
        id={legendDescriptionId}
      >
        {legend.description}
      </p>
      {legend.ramp && (
        <div className="map-legend-panel__ramp">
          <span
            className="map-legend-panel__ramp-strip"
            role="img"
            aria-label={`${legend.title} color ramp from ${legend.ramp.minLabel} to ${legend.ramp.maxLabel}`}
            style={{
              background: `linear-gradient(90deg, ${legend.ramp.stops.join(', ')})`,
            }}
          />
          <div
            className="map-legend-panel__ramp-labels"
            aria-hidden="true"
          >
            <span>{legend.ramp.minLabel}</span>
            <span>{legend.ramp.maxLabel}</span>
          </div>
        </div>
      )}
      <ul className="map-legend-panel__entries">
        {legend.entries.map(({ color, label }) => (
          <li
            className="map-legend-panel__entry"
            key={label}
          >
            <span
              className="map-legend-panel__swatch"
              role="presentation"
              aria-hidden="true"
              style={{ backgroundColor: color }}
            />
            <span className="map-legend-panel__entry-label">{label}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
