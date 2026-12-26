import type { ClientCommand } from '../runtime/protocol';
import { createWorkerHandler } from '../runtime/workerHandler';
import { createClimateModel } from './model';
import type { ExplorerWorld, WorldSettings } from './world';

const model = createClimateModel();
const handle = createWorkerHandler<WorldSettings, ExplorerWorld>(
  {
    postMessage(message, transfer = []) {
      self.postMessage(message, { transfer });
    },
  },
  {
    compute(settings, checkpoint, progress) {
      progress('Generating world');
      return model.runWorld(settings, checkpoint);
    },
    replay: model.replayRainfall,
    transferables(fields) {
      return [
        fields.elevation.buffer,
        fields.temperature.buffer,
        fields.rainfall.buffer,
        fields.waterMask.buffer,
        fields.biomeIds.buffer,
      ].filter((buffer) => buffer instanceof ArrayBuffer);
    },
  },
);

self.addEventListener(
  'message',
  (event: MessageEvent<ClientCommand<WorldSettings>>) => {
    handle(event.data);
  },
);
