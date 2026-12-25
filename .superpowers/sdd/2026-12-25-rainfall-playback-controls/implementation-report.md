# Rainfall playback controls — implementation report

## Scope

Implemented the controlled presentation and local styles at
`src/ui/explorer/playback-controls/`, with the matching fixture tests and
diagnostic at `tests/ui/explorer/playback-controls/`. The component owns no
scheduler or playback state. Direction labels use the displayed snapshot
metadata, waiting is separate, and final state omits direction.

## Test evidence

- **RED:**
  `npm exec -- vitest run tests/ui/explorer/playback-controls/PlaybackControls.test.tsx`
  failed because the requested `PlaybackControls` module did not exist.
- **GREEN:** The same targeted command passed: 9 tests.
- **Root checks:** `npm run format:check`, `npm run lint`, `npm run typecheck`,
  `npm test -- --maxWorkers=2`, and `npm run build` all passed.
- **Coverage:** 8 test files, 74 tests; 9 source files fully covered.
  Statements, branches, functions, and lines are all 100%.
- **UI detector:**
  `node /home/marion/.opencode/skills/impeccable/scripts/detect.mjs --json src/ui/explorer/playback-controls/PlaybackControls.tsx src/ui/explorer/playback-controls/playback-controls.css`
  returned `[]`.

## Visual evidence

Recording:
`/tmp/opencode/climate-evidence/playback-controls/rainfall-playback-controls.mp4`

The recording comes from the actual component in
`tests/ui/explorer/playback-controls/evidence.html`, driven by functional
fixture callbacks: start at ready, start a run displaying pair 1 west-to-east,
pause, resume with pair 1 east-to-west, then keyboard-activate Show final map
and capture focus on the primary action. Firefox headless, 860×720, 10 total
directional traversals. Reproduce with:

```bash
python3 /tmp/opencode/capture-playback-controls.py
```

Individual screenshots are in the same evidence directory: `step-01-ready.png`,
`step-02-east-running.png`, `step-03-paused.png`, `step-04-west-running.png`,
and `step-05-final-focused.png`.

## Commit

Implementation and plan: `5f8671f` —
`Add accessible rainfall playback controls`.
