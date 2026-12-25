import './playback-controls.css';

import type { ReactElement, RefObject } from 'react';
import { useCallback, useId, useLayoutEffect, useRef } from 'react';

export type PlaybackStatus = {
  phase: 'final' | 'ready' | 'running' | 'waiting' | 'paused' | 'complete';
  completed: number;
  total: number;
  displayed?: { pair: number; direction: 1 | -1 };
  reducedMotion: boolean;
};

export type PlaybackControlsProps = {
  readonly status: PlaybackStatus;
  readonly onPlayOrPause: () => void;
  readonly onNextSweep: () => void;
  readonly onRestart: () => void;
  readonly onShowFinalMap: () => void;
};

type ActionName = 'restart' | 'final';

function directionLabel(direction: 1 | -1 | undefined): string | null {
  if (direction === 1) {
    return 'West → east';
  }
  if (direction === -1) {
    return 'East → west';
  }
  return null;
}

function statusMessage(phase: PlaybackStatus['phase']): string {
  switch (phase) {
    case 'ready':
      return 'Ready to play';
    case 'running':
      return 'Playback running';
    case 'waiting':
      return 'Preparing next sweep';
    case 'paused':
      return 'Sweep paused';
    case 'complete':
      return 'Playback complete';
    case 'final':
      return 'Showing final rainfall map';
  }
}

function primaryLabel(phase: PlaybackStatus['phase']): string {
  switch (phase) {
    case 'ready':
      return 'Play sweeps';
    case 'running':
      return 'Pause';
    case 'waiting':
      return 'Pause';
    case 'paused':
      return 'Resume';
    case 'complete':
      return 'Play sweeps';
    case 'final':
      return 'Play sweeps';
  }
}

function useFocusHandoff(
  phase: PlaybackStatus['phase'],
  primaryRef: RefObject<HTMLButtonElement | null>,
): (action: ActionName) => void {
  const pendingAction = useRef<ActionName | null>(null);
  const previousPhase = useRef(phase);

  useLayoutEffect(() => {
    const action = pendingAction.current;
    const changedToActionPhase =
      previousPhase.current !== phase &&
      ((action === 'final' && phase === 'final') ||
        (action === 'restart' && phase === 'ready'));
    if (changedToActionPhase) {
      primaryRef.current?.focus();
      pendingAction.current = null;
    }
    previousPhase.current = phase;
  }, [phase, primaryRef]);

  return useCallback((action: ActionName) => {
    pendingAction.current = action;
  }, []);
}

export function PlaybackControls({
  status,
  onPlayOrPause,
  onNextSweep,
  onRestart,
  onShowFinalMap,
}: PlaybackControlsProps): ReactElement {
  const primaryRef = useRef<HTMLButtonElement>(null);
  const progressId = useId();
  const markPendingAction = useFocusHandoff(status.phase, primaryRef);
  const final = status.phase === 'final';
  const primaryText = status.reducedMotion
    ? 'Next sweep'
    : primaryLabel(status.phase);
  const showRestart = ['running', 'waiting', 'paused', 'complete'].includes(
    status.phase,
  );
  const showFinal = ['ready', 'running', 'waiting', 'paused'].includes(
    status.phase,
  );
  const displayed = status.displayed;
  const directionText = directionLabel(displayed?.direction);
  const totalPairs = Math.ceil(status.total / 2);

  function invokeAction(action: ActionName, callback: () => void): void {
    markPendingAction(action);
    callback();
  }

  return (
    <section
      className="rain-playback"
      aria-label="Rainfall playback controls"
    >
      <div className="rain-playback__summary">
        <p
          className="rain-playback__status"
          role="status"
          aria-live="polite"
        >
          {statusMessage(status.phase)}
        </p>
        <label
          className="rain-playback__progress-label"
          htmlFor={progressId}
        >
          Rainfall playback progress
        </label>
        <progress
          className="rain-playback__progress"
          id={progressId}
          value={status.completed}
          max={status.total}
        >
          {String(status.completed)} of {String(status.total)} sweeps
        </progress>
        <p className="rain-playback__count">
          {String(status.completed)} of {String(status.total)} sweeps
        </p>
        {!final && displayed && directionText && (
          <p className="rain-playback__frame">
            {`Pair ${String(displayed.pair)} of ${String(totalPairs)} · ${directionText}`}
          </p>
        )}
        {status.phase === 'waiting' && (
          <p className="rain-playback__waiting">Waiting for next sweep</p>
        )}
        {final && <p className="rain-playback__final">Final rainfall map</p>}
      </div>
      <div className="rain-playback__actions">
        <button
          ref={primaryRef}
          type="button"
          className="rain-playback__primary"
          onClick={() => {
            if (status.reducedMotion) {
              onNextSweep();
            } else {
              onPlayOrPause();
            }
          }}
        >
          {primaryText}
        </button>
        {showRestart && (
          <button
            type="button"
            onClick={() => {
              invokeAction('restart', onRestart);
            }}
          >
            Restart
          </button>
        )}
        {showFinal && (
          <button
            type="button"
            onClick={() => {
              invokeAction('final', onShowFinalMap);
            }}
          >
            Show final map
          </button>
        )}
      </div>
    </section>
  );
}
