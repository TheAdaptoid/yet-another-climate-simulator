import { makeReplayFrame } from '../../../src/core/runtime/protocol.ts';
import { createWorkerHandler } from '../../../src/core/runtime/workerHandler.ts';

const workerScope = globalThis;

const handler = createWorkerHandler(workerScope, {
  compute(settings, checkpoint, progress) {
    let checksum = settings.seed >>> 0;
    const reportEvery = Math.max(1, Math.floor(settings.iterations / 4));
    for (let step = 0; step < settings.iterations; step++) {
      if (step % reportEvery === 0) {
        checkpoint();
        progress(
          `${settings.label}: ${Math.floor((step / settings.iterations) * 100)}%`,
        );
      }
      checksum = (checksum * 1664525 + 1013904223) >>> 0;
    }
    const values = new Float32Array(settings.width * settings.width);
    for (let index = 0; index < values.length; index++) {
      values[index] = (index * settings.seed + checksum) % 256;
    }
    return { label: settings.label, seed: settings.seed, checksum, values };
  },
  replay(settings, checkpoint) {
    const total = new Float32Array(settings.width * settings.width);
    for (let index = 0; index < total.length; index++) {
      if (index % 16384 === 0) {
        checkpoint();
      }
      total[index] = (index + settings.seed) % 100;
    }
    return [makeReplayFrame(1, 1, total), makeReplayFrame(1, -1, total)][
      Symbol.iterator
    ]();
  },
  transferables(fields) {
    return [fields.values.buffer];
  },
});

workerScope.addEventListener('message', (event) => {
  handler(event.data);
});
