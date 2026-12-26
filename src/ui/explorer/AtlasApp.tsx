import type { ReactElement } from 'react';
import { useState } from 'react';

import type { ExplorerWorld, WorldSettings } from '../../core/explorer/world';
import { ClimateExplorer } from './ClimateExplorer';
import type { PlaybackSource } from './rainPlayback';
import { createWorldClient } from './worldClient';

function drawSeed(): number {
  const bytes = new Uint32Array(1);
  do {
    crypto.getRandomValues(bytes);
  } while (bytes[0] === 0);
  return Number(bytes[0]);
}

function createExplorerClient() {
  const workerClient = createWorldClient<WorldSettings, ExplorerWorld>(() => {
    if (typeof Worker !== 'function') {
      throw new Error(
        'World generation needs a browser with web worker support.',
      );
    }
    return new Worker(
      new URL('../../core/explorer/worldWorker.ts', import.meta.url),
      { type: 'module' },
    );
  });
  return {
    compute(settings: WorldSettings) {
      return workerClient.compute(settings);
    },
    dispose() {
      workerClient.dispose();
    },
    replay(settings: WorldSettings): PlaybackSource {
      let failure: Error | undefined;
      const opening = workerClient.openReplay(settings, (error) => {
        failure = error;
      });
      return {
        async pull(signal) {
          const source = await opening;
          if (failure) {
            throw failure;
          }
          return source?.pull(signal) ?? null;
        },
        close() {
          void opening.then((source) => source?.close());
        },
      };
    },
  };
}

export function AtlasApp(): ReactElement {
  const [settings] = useState(() => ({
    seed: drawSeed(),
    size: 1024,
    seaLevel: 30,
    dumpRate: 2,
    passes: 5,
  }));
  return (
    <ClimateExplorer
      initialSettings={settings}
      createClient={createExplorerClient}
      drawSeed={drawSeed}
    />
  );
}
