# Cancellable world worker implementation report

## Scope

Implemented workstream #14/#16 worker transport without wiring application
stages or editing the app. The runtime uses cloneable generic settings/results,
request IDs, injected runners, transferable payloads, and a `Worker` factory.

## Public API and invariants

- `createWorldClient<TSettings, TFields>(createWorker)` exposes `compute`,
  `openReplay`, the compatibility callback `startReplay`, `pullReplay`,
  `cancel`, and `dispose`.
- `openReplay(settings)` resolves to a pull-driven `ReplaySource`. Each pull
  returns one frame or `null` at EOF/cancellation. Replay frames carry a
  one-based pair, direction `1 | -1`, and an owned `Float32Array totalSoFar`.
- The client accepts only responses from its active worker and matching request
  ID. Replacement terminates blocked work; stale cancellation errors cannot
  enter the replacement job.
- A replay snapshot is copied before transfer so the runner's accumulator
  remains valid. Compute results transfer only runner-declared buffers.
- Successful compute/replay completion keeps a healthy worker available for
  sequential work. Faults, cancellation, close, supersession, and disposal
  terminate it.
- A compute `complete` without a preceding result rejects as a protocol error.

## Fixture demo

Route: `/tests/ui/explorer/workerDemo.html?autostart=1`

The demo imports the production client and handler through an actual module
Worker. It runs fixture settings A (seed 17) → B (seed 41) → C (seed 73). Each
superseded job occupies its worker with a synchronous fixture loop. C returns
and transfers a 2048 × 2048 `Float32Array` (4,194,304 values). The main-thread
heartbeat continues, and only C is accepted.

Evidence is stored outside the source tree:

- `/tmp/opencode/climate-worker-evidence/worker-demo-final.png`
- `/tmp/opencode/climate-worker-evidence/worker-demo-observed.json`
- `/tmp/opencode/climate-worker-evidence/firefox-about-memory-initial.png`
- `/tmp/opencode/climate-worker-evidence/firefox-process-memory.txt`

The memory screenshot is Firefox's `about:memory` UI. The process listing is
separate OS-level Firefox process RSS/VSZ evidence; it is not a browser
performance trace.

## Verification

- `npm run format:check`
- `npm run lint`
- `npm run typecheck`
- `npm test -- --maxWorkers=2` — 108 tests; 11 source files at 100% statement,
  branch, function, and line coverage.
- `npm run build`

## Integration notes

This workstream does not add the actual production worker entry or bind the
client to application stages. The independent demo worker uses deterministic
fixture runners and is not a climate simulation.
