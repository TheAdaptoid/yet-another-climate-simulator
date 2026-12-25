import './explorer-shell.css';

import type { ReactElement, ReactNode } from 'react';
import { useId } from 'react';

export type ExplorerShellProps = {
  mapHeading: string;
  dimensionText: string;
  viewControl: ReactNode;
  plot: ReactNode;
  legend: ReactNode;
  playback?: ReactNode;
  settings: ReactNode;
  modelExplanation: ReactNode;
};

export function ExplorerShell({
  mapHeading,
  dimensionText,
  viewControl,
  plot,
  legend,
  playback,
  settings,
  modelExplanation,
}: ExplorerShellProps): ReactElement {
  const mapTitleId = useId();
  const settingsTitleId = useId();

  return (
    <div className="explorer-shell">
      <header className="explorer-masthead">
        <span
          className="explorer-contour-mark"
          aria-hidden="true"
        >
          <svg
            viewBox="0 0 48 48"
            focusable="false"
          >
            <path d="M4 31c7-13 14-13 21 0s13 13 19 0" />
            <path d="M4 23c7-13 14-13 21 0s13 13 19 0" />
            <path d="M4 15c7-13 14-13 21 0s13 13 19 0" />
          </svg>
        </span>
        <span>Climate Simulator</span>
      </header>

      <h1 className="explorer-page-title">Read the landscape.</h1>

      <main className="explorer-atlas">
        <section
          className="explorer-map"
          aria-labelledby={mapTitleId}
        >
          <header className="explorer-map-header">
            <div className="explorer-map-title-group">
              <h2 id={mapTitleId}>{mapHeading}</h2>
              <p className="explorer-dimensions">{dimensionText}</p>
            </div>
            <div className="explorer-view-control">{viewControl}</div>
          </header>

          <figure className="explorer-map-figure">
            <div className="explorer-plot-row">
              <div
                className="explorer-latitude-labels"
                aria-hidden="true"
              >
                <span>North Pole</span>
                <span>Equator</span>
                <span>South Pole</span>
              </div>
              <div className="explorer-plot-surface">{plot}</div>
            </div>
            <figcaption className="explorer-legend">{legend}</figcaption>
          </figure>

          {playback !== undefined &&
            playback !== null &&
            playback !== false &&
            playback !== true && (
              <div
                className="explorer-playback"
                data-testid="explorer-playback"
              >
                {playback}
              </div>
            )}
        </section>

        <aside
          className="explorer-settings"
          aria-labelledby={settingsTitleId}
        >
          <h2 id={settingsTitleId}>Run settings</h2>
          <div className="explorer-settings-content">{settings}</div>
          <details className="explorer-model-details">
            <summary>How the model works</summary>
            <div className="explorer-model-copy">{modelExplanation}</div>
          </details>
        </aside>
      </main>
    </div>
  );
}
