import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Mock } from 'vitest';
import { expect, test, vi } from 'vitest';

import type { PlaybackStatus } from '../../../../src/ui/explorer/playback-controls/PlaybackControls';
import { PlaybackControls } from '../../../../src/ui/explorer/playback-controls/PlaybackControls';

type Callbacks = {
  onPlayOrPause: Mock<() => void>;
  onNextSweep: Mock<() => void>;
  onRestart: Mock<() => void>;
  onShowFinalMap: Mock<() => void>;
};

function makeStatus(overrides: Partial<PlaybackStatus> = {}): PlaybackStatus {
  return {
    phase: 'ready',
    completed: 0,
    total: 10,
    reducedMotion: false,
    ...overrides,
  };
}

function makeCallbacks(): Callbacks {
  return {
    onPlayOrPause: vi.fn<() => void>(),
    onNextSweep: vi.fn<() => void>(),
    onRestart: vi.fn<() => void>(),
    onShowFinalMap: vi.fn<() => void>(),
  };
}

function renderControls(
  status: PlaybackStatus,
  callbacks: Callbacks = makeCallbacks(),
) {
  return {
    callbacks,
    ...render(
      <PlaybackControls
        status={status}
        onPlayOrPause={callbacks.onPlayOrPause}
        onNextSweep={callbacks.onNextSweep}
        onRestart={callbacks.onRestart}
        onShowFinalMap={callbacks.onShowFinalMap}
      />,
    ),
  };
}

test('ready phase exposes labeled native progress and starts playback', () => {
  const { callbacks } = renderControls(makeStatus());

  const progress = screen.getByLabelText('Rainfall playback progress');
  expect(progress.tagName).toBe('PROGRESS');
  expect(progress).toHaveAttribute('value', '0');
  expect(progress).toHaveAttribute('max', '10');
  expect(screen.getByRole('status')).toHaveTextContent('Ready to play');
  expect(screen.getByRole('button', { name: 'Play sweeps' })).toBeEnabled();
  expect(
    screen.queryByRole('button', { name: 'Restart' }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Show final map' })).toBeEnabled();
  expect(screen.getByRole('status')).not.toContainElement(progress);

  fireEvent.click(screen.getByRole('button', { name: 'Play sweeps' }));
  expect(callbacks.onPlayOrPause).toHaveBeenCalledOnce();
});

test('running phase pauses and keeps frame metadata outside the live status', () => {
  const status = makeStatus({
    phase: 'running',
    completed: 3,
    displayed: { pair: 2, direction: 1 },
  });
  const { callbacks } = renderControls(status);

  expect(screen.getByRole('status')).toHaveTextContent('Playback running');
  expect(screen.getByText('Pair 2 of 5 · West → east')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Pause' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Restart' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Show final map' })).toBeEnabled();

  fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
  expect(callbacks.onPlayOrPause).toHaveBeenCalledOnce();
  expect(screen.getByRole('status')).not.toHaveTextContent('Pair 2');
});

test('waiting phase retains displayed direction and reports waiting separately', () => {
  renderControls(
    makeStatus({
      phase: 'waiting',
      completed: 4,
      displayed: { pair: 2, direction: -1 },
    }),
  );

  expect(screen.getByText('Pair 2 of 5 · East → west')).toBeInTheDocument();
  expect(screen.getByText('Waiting for next sweep')).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('Preparing next sweep');
});

test('paused phase resumes and reduced motion steps only on Next sweep', () => {
  const callbacks = makeCallbacks();
  const { rerender } = renderControls(
    makeStatus({ phase: 'paused', completed: 3 }),
    callbacks,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
  expect(callbacks.onPlayOrPause).toHaveBeenCalledOnce();

  rerender(
    <PlaybackControls
      status={makeStatus({ phase: 'ready', reducedMotion: true })}
      onPlayOrPause={callbacks.onPlayOrPause}
      onNextSweep={callbacks.onNextSweep}
      onRestart={callbacks.onRestart}
      onShowFinalMap={callbacks.onShowFinalMap}
    />,
  );

  expect(
    screen.queryByRole('button', { name: 'Play sweeps' }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Next sweep' }));
  expect(callbacks.onNextSweep).toHaveBeenCalledOnce();
  expect(callbacks.onPlayOrPause).toHaveBeenCalledOnce();
});

test('complete phase can restart and retains complete progress', () => {
  const { callbacks } = renderControls(
    makeStatus({
      phase: 'complete',
      completed: 10,
      displayed: { pair: 5, direction: -1 },
    }),
  );

  const progress = screen.getByLabelText('Rainfall playback progress');
  expect(progress).toHaveAttribute('value', '10');
  expect(progress).toHaveAttribute('max', '10');
  expect(screen.getByRole('status')).toHaveTextContent('Playback complete');
  expect(screen.getByText('Pair 5 of 5 · East → west')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Restart' }));
  expect(callbacks.onRestart).toHaveBeenCalledOnce();
});

test('final phase names the final map and omits active direction', () => {
  renderControls(
    makeStatus({
      phase: 'final',
      completed: 10,
      displayed: { pair: 5, direction: -1 },
    }),
  );

  expect(screen.getByText('Final rainfall map')).toBeInTheDocument();
  expect(screen.queryByText(/East → west|West → east/)).not.toBeInTheDocument();
  expect(screen.getByLabelText('Rainfall playback progress')).toHaveAttribute(
    'value',
    '10',
  );
  expect(screen.getByRole('status')).toHaveTextContent(
    'Showing final rainfall map',
  );
  expect(
    screen.queryByRole('button', { name: 'Restart' }),
  ).not.toBeInTheDocument();
});

test('keyboard Show final action returns focus to the primary action after disabling', async () => {
  const callbacks = makeCallbacks();
  const { rerender } = renderControls(makeStatus(), callbacks);
  const user = userEvent.setup();
  const showFinal = screen.getByRole('button', { name: 'Show final map' });

  await user.tab();
  await user.tab();
  expect(showFinal).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(callbacks.onShowFinalMap).toHaveBeenCalledOnce();

  rerender(
    <PlaybackControls
      status={makeStatus({ phase: 'final', completed: 10 })}
      onPlayOrPause={callbacks.onPlayOrPause}
      onNextSweep={callbacks.onNextSweep}
      onRestart={callbacks.onRestart}
      onShowFinalMap={callbacks.onShowFinalMap}
    />,
  );
  expect(screen.getByRole('button', { name: 'Play sweeps' })).toHaveFocus();
});

test('restart hands focus back when the owner resets playback to ready', () => {
  const callbacks = makeCallbacks();
  const { rerender } = renderControls(
    makeStatus({ phase: 'running', completed: 2 }),
    callbacks,
  );
  const restart = screen.getByRole('button', { name: 'Restart' });
  restart.focus();

  fireEvent.click(restart);
  expect(callbacks.onRestart).toHaveBeenCalledOnce();
  rerender(
    <PlaybackControls
      status={makeStatus()}
      onPlayOrPause={callbacks.onPlayOrPause}
      onNextSweep={callbacks.onNextSweep}
      onRestart={callbacks.onRestart}
      onShowFinalMap={callbacks.onShowFinalMap}
    />,
  );
  expect(screen.getByRole('button', { name: 'Play sweeps' })).toHaveFocus();
});

test('restart and final-map commands are available in their specified phases', () => {
  const phases: PlaybackStatus['phase'][] = [
    'running',
    'waiting',
    'paused',
    'complete',
  ];
  for (const phase of phases) {
    const { unmount } = renderControls(makeStatus({ phase, completed: 2 }));
    expect(screen.getByRole('button', { name: 'Restart' })).toBeEnabled();
    unmount();
  }

  const showFinalPhases: PlaybackStatus['phase'][] = [
    'ready',
    'running',
    'waiting',
    'paused',
  ];
  for (const phase of showFinalPhases) {
    const { unmount } = renderControls(makeStatus({ phase, completed: 2 }));
    expect(
      screen.getByRole('button', { name: 'Show final map' }),
    ).toBeEnabled();
    unmount();
  }
});
