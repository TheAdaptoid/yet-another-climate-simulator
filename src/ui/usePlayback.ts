const stepMs = 10; // pinned: one column per whole accumulated 10 ms

export type PlaybackStep = (firstDueCol: number, lastDueCol: number) => void;
export type PlaybackMode = 'instant' | 'realtime';

/**
 * Reveals columns left→right at a fixed simulation cadence, independent of the
 * display refresh rate. Returns a cleanup that removes the visibility listener
 * and cancels any still-pending frame, so unmounting mid-playback never leaves
 * an orphaned rAF loop behind.
 */
export function startPlayback(width: number, onStep: PlaybackStep): () => void {
  let revealed = -1; // no columns revealed yet
  let accumulatorMs = 0; // sub-step remainder is retained across frames
  let lastTs: number | null = null;
  let pendingFrame: number | null = null; // id of the scheduled frame, or null when none is queued

  function onVisibility(): void {
    if (!document.hidden) {
      lastTs = null; // reset clock after hidden — no catch-up burst
    }
  }
  document.addEventListener('visibilitychange', onVisibility);

  function frame(ts: number): void {
    // First frame — or the first frame after returning from hidden — sets the
    // baseline, so elapsed time since the baseline is zero on that frame.
    const previous = lastTs ?? ts;
    accumulatorMs += ts - previous;
    lastTs = ts;

    let due = revealed;
    while (accumulatorMs >= stepMs && due < width - 1) {
      due++;
      accumulatorMs -= stepMs; // keep the remainder
    }
    if (due > revealed) {
      onStep(revealed + 1, due); // paint all newly due columns together this frame
      revealed = due;
    }
    pendingFrame = null; // this frame has fired; only a reschedule below re-queues one
    if (revealed < width - 1) {
      pendingFrame = requestAnimationFrame(frame);
    }
  }

  pendingFrame = requestAnimationFrame(frame);
  return () => {
    document.removeEventListener('visibilitychange', onVisibility);
    if (pendingFrame !== null) {
      cancelAnimationFrame(pendingFrame); // drop the queued frame; playback ends here
      pendingFrame = null;
    }
  };
}
