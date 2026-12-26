import type { ReactElement } from 'react';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import type { PlaybackStatus } from '../../../../src/ui/explorer/playback-controls/PlaybackControls';
import { PlaybackControls } from '../../../../src/ui/explorer/playback-controls/PlaybackControls';

function EvidenceHarness(): ReactElement {
  const [status, setStatus] = useState<PlaybackStatus>({
    phase: 'ready',
    completed: 0,
    total: 10,
    reducedMotion: false,
  });
  const [resumeCount, setResumeCount] = useState(0);

  function playOrPause(): void {
    if (status.phase === 'running' || status.phase === 'waiting') {
      setStatus({ ...status, phase: 'paused' });
      return;
    }
    if (status.phase === 'paused') {
      const direction = resumeCount % 2 === 0 ? -1 : 1;
      setResumeCount(resumeCount + 1);
      setStatus({
        ...status,
        phase: 'running',
        completed: direction === 1 ? 1 : 2,
        displayed: { pair: 1, direction },
      });
      return;
    }
    setStatus({
      ...status,
      phase: 'running',
      completed: 1,
      displayed: { pair: 1, direction: 1 },
    });
  }

  function nextSweep(): void {
    const direction = status.completed % 2 === 0 ? 1 : -1;
    setStatus({
      ...status,
      phase: status.completed + 1 === status.total ? 'complete' : 'running',
      completed: Math.min(status.total, status.completed + 1),
      displayed: { pair: Math.ceil((status.completed + 1) / 2), direction },
    });
  }

  function restart(): void {
    setStatus({
      phase: 'ready',
      completed: 0,
      total: 10,
      reducedMotion: false,
    });
  }

  return (
    <main className="evidence-page">
      <h1>Rainfall playback</h1>
      <p>Paired directional sweeps · fixture run 10 traversals</p>
      <PlaybackControls
        status={status}
        onPlayOrPause={playOrPause}
        onNextSweep={nextSweep}
        onRestart={restart}
        onShowFinalMap={() => {
          setStatus({
            phase: 'final',
            completed: status.total,
            total: status.total,
            reducedMotion: status.reducedMotion,
          });
        }}
      />
    </main>
  );
}

const root = document.getElementById('root');
if (!root) {
  throw new Error('Evidence root element is missing');
}

createRoot(root).render(<EvidenceHarness />);
