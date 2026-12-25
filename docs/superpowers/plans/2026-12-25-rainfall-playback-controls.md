# Rainfall Playback Controls Implementation Plan

> **For agentic workers:** use the executing-plans skill to implement this plan
> task by task. Keep the checklist and verify each step.

**Goal:** Add an independently testable, accessible rainfall playback-controls
presentation for direction-aware paired sweeps, without owning the scheduler or
integration shell.

**Architecture:** A presentational React component receives the exact
`PlaybackStatus` view model and callbacks from the playback owner in
workstream 13. It renders semantic native progress, state messaging,
pair/direction labels, and buttons; local CSS stays scoped to the component. No
imports from the pending sibling, no scheduler, and no changes to shared app
wiring.

**Tech Stack:** React 19, TypeScript 6, Vitest 5, Testing Library, CSS.

**Spec:** GitHub issue #19, verified body at
`/tmp/opencode/climate-issue-bodies/18.md`; shared contract/index: GitHub issue
#2, relevant verified body at `/tmp/opencode/climate-issue-bodies/15.md`.

## Global constraints

- Node `>=24.15.0 <25`; no dependency changes.
- Own only `src/ui/explorer/playback-controls/` and its matching tests. Do not
  edit app entry points, global styles, README, or sibling modules.
- Use named exports and explicit exported function types, separate type
  imports/exports, no `useEffect`, no inline ESLint overrides.
- Keep every new `src/` file at 100% branch, function, line, and statement
  coverage.
- No simulated storm/front, map overlay, arrow, column ticks, or hatching.

## Review focus

- A delayed snapshot must not relabel the currently displayed frame: test
  displayed pair/direction plus a distinct waiting status.
- Direction must be truthful at both signs: fixture tests assert `East → west`
  and `West → east`.
- At final state, no active direction appears and progress is complete: assert
  label `Final rainfall map`, value equals max, and no direction text.
- Focus must remain usable when its action disables: keyboard test invokes Show
  final map and verifies focus returns to the primary action.
- Numeric progress updates must not spam announcements: assert the
  progress/counter is outside `role=status`, while meaningful phase text is
  politely announced.

## Ownership and seam

Create `src/ui/explorer/playback-controls/PlaybackControls.tsx` and
`playback-controls.css`; create
`tests/ui/explorer/playback-controls/PlaybackControls.test.tsx`.

The component exports `PlaybackStatus` and `PlaybackControlsProps`, plus
`PlaybackControls(props): ReactElement`. `PlaybackStatus` is exactly:

```ts
type PlaybackStatus = {
  phase: 'final' | 'ready' | 'running' | 'waiting' | 'paused' | 'complete';
  completed: number;
  total: number;
  displayed?: { pair: number; direction: 1 | -1 };
  reducedMotion: boolean;
};
```

Props: `status: PlaybackStatus`; `onPlayOrPause(): void`; `onNextSweep(): void`;
`onRestart(): void`; `onShowFinalMap(): void`. Callbacks are commands only; the
owner supplies updated props. `completed` and `total` count directional
traversals, not pair count; pair display uses `ceil(total / 2)` as its
denominator and the actual `displayed.pair` metadata. Direction `1` means
increasing columns, west to east (`West → east`); `-1` means decreasing columns,
east to west (`East → west`). The component owns no timers, scheduler, playback
state, global listeners, or map pixels.

## Ordered build checklist

### 1. Define behavior in fixture-driven tests

- [ ] Create the test file with controlled `PlaybackStatus` fixtures and
      callback spies; render component directly, not through the app.
- [ ] Assert all six phases, native `<progress>` label
      `Rainfall playback progress`, numeric `value={completed}` and
      `max={total}`, and phase-specific polite `role=status` copy. Keep changing
      count and direction outside the live region.
- [ ] Assert pair copy for each direction, and delayed state where displayed
      metadata remains unchanged while a separate waiting hint is shown.
- [ ] Assert primary action labels: `Play sweeps`, `Pause`, `Resume`;
      reduced-motion uses `Next sweep`. Assert Restart and Show final map
      availability where applicable and callback dispatch.
- [ ] Assert final map copy suppresses direction; assert completion reaches
      100%. Assert keyboard invocation and focus restoration if an invoked
      action disables itself.
- [ ] Run
      `npm exec -- vitest run tests/ui/explorer/playback-controls/PlaybackControls.test.tsx`;
      expected initial failure because the component is absent.

### 2. Implement the view model presentation

- [ ] Add exact types and named component export in `PlaybackControls.tsx`.
      Derive labels only from `status`; never infer direction from progress
      count or a pending next frame.
- [ ] Use native `<progress>` with associated visible `<label>` and fallback
      text, a separate `role="status"` with `aria-live="polite"`, and ordinary
      non-live frame/counter text.
- [ ] Render actual callbacks; no scheduler or state mutation. For focus return
      when an action makes its focused control disabled, use a ref to the
      primary action and a narrowly scoped focus handoff after the prop
      transition; cover both relevant cases without `useEffect`.
- [ ] Add local styles for clear grouping, visible keyboard focus, and
      responsive wrapping; no global CSS edits.
- [ ] Run targeted test above, then `npm run format:check`, `npm run lint`,
      `npm run typecheck`, and `npm test`. Resolve coverage for the new source
      file with phase/branch fixtures.

### 3. Capture reproducible visual evidence

- [ ] Before integration, render the actual `PlaybackControls` component in a
      small temporary diagnostic route/harness only if it can be done without
      modifying owned or shared files; otherwise use a test-runner-rendered
      diagnostic importing the production component and real callbacks that
      update fixture props.
- [ ] Capture a short screen recording showing both direction labels, pause then
      resume, and keyboard focus after Show final map. Include the
      command/route, fixture status values, and revision in the PR evidence
      notes. A mockup or static screenshot is insufficient.
- [ ] Once wired into the app, prefer the real app recording with a fixed
      fixture/run that visibly reaches both directions and pause/resume. If
      isolated capture cannot execute real callbacks and update the component,
      report this as an integration blocker rather than fabricating evidence.

### 4. Final verification and handoff

- [ ] Confirm only the owned component, local stylesheet, and matching fixture
      test are changed.
- [ ] Run
      `npm run format:check && npm run lint && npm run typecheck && npm test && npm run build`
      under the required Node version; preserve 100% per-file coverage.
- [ ] Attach the reproducible screenshot/video to the implementation PR and
      state command/route, fixture or seed/settings, and revision.

## Contract uncertainties for owner

1. Issue #19 says labels “e.g. Pair 2 of 5” while the shared contract defines
   `completed` and `total` as directional traversals. The plan assumes
   `displayed.pair` is 1-based and pair denominator is `ceil(total / 2)`;
   confirm this with workstream 13.
2. The issue names Play sweeps, Pause, Resume and Next sweep but does not fully
   pin visibility/enabling of Restart and Show final map in every phase. Tests
   should follow the issue’s “available when applicable” rule unless the owner
   supplies a stricter phase matrix.
