export type Direction = 1 | -1;

export type ReplayFrame = {
  readonly pair: number;
  readonly direction: Direction;
  readonly totalSoFar: Float32Array;
};

export type OwnedArray<TArray extends Float32Array> = {
  readonly value: TArray;
  readonly transfer: readonly ArrayBuffer[];
};

export type ClientCommand<TSettings> =
  | {
      readonly type: 'start';
      readonly id: number;
      readonly kind: 'compute' | 'replay';
      readonly settings: TSettings;
    }
  | { readonly type: 'pull'; readonly id: number }
  | { readonly type: 'cancel'; readonly id: number };

export type WorkerResponse<TFields> =
  | { readonly type: 'progress'; readonly id: number; readonly stage: string }
  | { readonly type: 'result'; readonly id: number; readonly fields: TFields }
  | {
      readonly type: 'frame';
      readonly id: number;
      readonly pair: number;
      readonly direction: Direction;
      readonly totalSoFar: Float32Array;
    }
  | { readonly type: 'complete'; readonly id: number }
  | { readonly type: 'error'; readonly id: number; readonly message: string };

export function isWorkerResponse<TFields>(
  value: unknown,
): value is WorkerResponse<TFields> {
  if (typeof value !== 'object' || value === null || !('type' in value)) {
    return false;
  }
  if (!('id' in value) || typeof value.id !== 'number') {
    return false;
  }
  if (value.type === 'progress') {
    return 'stage' in value && typeof value.stage === 'string';
  }
  if (value.type === 'result') {
    return 'fields' in value;
  }
  if (value.type === 'frame') {
    return (
      'pair' in value &&
      typeof value.pair === 'number' &&
      'direction' in value &&
      isDirection(value.direction) &&
      'totalSoFar' in value &&
      value.totalSoFar instanceof Float32Array
    );
  }
  if (value.type === 'complete') {
    return true;
  }
  return (
    value.type === 'error' &&
    'message' in value &&
    typeof value.message === 'string'
  );
}

function isDirection(value: unknown): value is Direction {
  return value === 1 || value === -1;
}

export function ownFloat32Array(
  source: Float32Array,
  alreadyOwned: boolean,
): OwnedArray<Float32Array> {
  const buffer = source.buffer;
  if (
    alreadyOwned &&
    buffer instanceof ArrayBuffer &&
    source.byteOffset === 0 &&
    source.byteLength === buffer.byteLength
  ) {
    return { value: source, transfer: [buffer] };
  }
  const ownedBuffer = new ArrayBuffer(source.byteLength);
  const value = new Float32Array(ownedBuffer);
  value.set(source);
  return { value, transfer: [ownedBuffer] };
}

export function makeReplayFrame(
  pair: number,
  direction: number,
  totalSoFar: Float32Array,
): ReplayFrame {
  if (!Number.isInteger(pair) || pair < 1) {
    throw new RangeError('Replay pair must be a one-based positive integer');
  }
  if (!isDirection(direction)) {
    throw new RangeError('Replay direction must be 1 or -1');
  }
  return {
    pair,
    direction,
    // Runners can transfer this full owned buffer directly. Borrowed, shared,
    // or partial views are copied here so their source remains valid.
    totalSoFar: ownFloat32Array(totalSoFar, false).value,
  };
}
