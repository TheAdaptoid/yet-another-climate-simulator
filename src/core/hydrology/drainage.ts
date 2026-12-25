export type DrainageInput = {
  readonly size: { readonly width: number; readonly height: number };
  readonly elevation: Float32Array;
  readonly seaLevel: number;
  readonly neighbor: (index: number, dx: number, dy: number) => number;
};

export type Drainage = {
  readonly downstream: Int32Array;
  readonly order: Uint32Array;
  readonly catchment: Uint32Array;
  readonly poolDepth: Float32Array;
  readonly basinId: Int32Array;
  readonly slope: Float32Array;
  /** 0 is routed land, 1 is sea-level water, and 2 is an internal outlet. */
  readonly terminalKind: Uint8Array;
};

type HeapEntry = { readonly index: number; readonly spill: number };

function readAt<T>(array: ArrayLike<T>, index: number): T {
  const value = array[index];
  if (value === undefined) {
    throw new RangeError('Drainage index is outside the allocated grid');
  }
  return value;
}

function pushHeap(heap: HeapEntry[], entry: HeapEntry): void {
  heap.push(entry);
  let child = heap.length - 1;
  while (child > 0) {
    const parent = Math.floor((child - 1) / 2);
    const parentEntry = readAt(heap, parent);
    if (
      parentEntry.spill < entry.spill ||
      (parentEntry.spill === entry.spill && parentEntry.index < entry.index)
    ) {
      break;
    }
    heap[child] = parentEntry;
    child = parent;
  }
  heap[child] = entry;
}

function popHeap(heap: HeapEntry[]): HeapEntry {
  const first = readAt(heap, 0);
  const last = readAt(heap, heap.length - 1);
  heap.pop();
  if (heap.length === 0) {
    return first;
  }
  let parent = 0;
  while (parent * 2 + 1 < heap.length) {
    const left = parent * 2 + 1;
    const right = left + 1;
    let child = left;
    const leftEntry = readAt(heap, left);
    const rightEntry = heap[right];
    if (
      rightEntry !== undefined &&
      (rightEntry.spill < leftEntry.spill ||
        (rightEntry.spill === leftEntry.spill &&
          rightEntry.index < leftEntry.index))
    ) {
      child = right;
    }
    const childEntry = readAt(heap, child);
    if (
      last.spill < childEntry.spill ||
      (last.spill === childEntry.spill && last.index < childEntry.index)
    ) {
      break;
    }
    heap[parent] = childEntry;
    parent = child;
  }
  heap[parent] = last;
  return first;
}

function cardinalNeighbors(
  index: number,
  neighbor: DrainageInput['neighbor'],
): number[] {
  const result: number[] = [];
  for (const [dx, dy] of [
    [0, -1],
    [-1, 0],
    [1, 0],
    [0, 1],
  ] as const) {
    const next = neighbor(index, dx, dy);
    if (next >= 0) {
      result.push(next);
    }
  }
  return result;
}

function findTerminals(input: DrainageInput): {
  readonly terminals: number[];
  readonly terminalKind: Uint8Array;
} {
  const { elevation, seaLevel } = input;
  const count = elevation.length;
  const terminalKind = new Uint8Array(count);
  const terminals: number[] = [];
  const componentSeen = new Uint8Array(count);
  const queue = new Uint32Array(count);

  for (let start = 0; start < count; start++) {
    if (componentSeen[start] === 1) {
      continue;
    }
    let head = 0;
    let tail = 0;
    let lowest = start;
    let hasWater = false;
    queue[tail++] = start;
    componentSeen[start] = 1;
    while (head < tail) {
      const index = readAt(queue, head++);
      const height = readAt(elevation, index);
      if (height <= seaLevel) {
        hasWater = true;
        terminalKind[index] = 1;
        terminals.push(index);
      }
      if (
        height < readAt(elevation, lowest) ||
        (elevation[index] === elevation[lowest] && index < lowest)
      ) {
        lowest = index;
      }
      for (const next of cardinalNeighbors(index, input.neighbor)) {
        if (componentSeen[next] === 0) {
          componentSeen[next] = 1;
          queue[tail++] = next;
        }
      }
    }
    if (!hasWater) {
      terminalKind[lowest] = 2;
      terminals.push(lowest);
    }
  }
  return { terminals, terminalKind };
}

export function analyzeDrainage(input: DrainageInput): Drainage {
  const { elevation, neighbor } = input;
  const count = elevation.length;
  const downstream = new Int32Array(count);
  downstream.fill(-1);
  const poolDepth = new Float32Array(count);
  const basinId = new Int32Array(count);
  basinId.fill(-1);
  const slope = new Float32Array(count);
  const catchment = new Uint32Array(count);
  const filled = new Float64Array(count);
  const discovered = new Uint8Array(count);
  const order = new Uint32Array(count);
  const { terminals, terminalKind } = findTerminals(input);
  const heap: HeapEntry[] = [];
  let discoveredCount = 0;

  for (const terminal of terminals) {
    discovered[terminal] = 1;
    filled[terminal] =
      terminalKind[terminal] === 1
        ? input.seaLevel
        : readAt(elevation, terminal);
    order[discoveredCount++] = terminal;
    pushHeap(heap, { index: terminal, spill: readAt(filled, terminal) });
  }

  while (heap.length > 0) {
    const current = popHeap(heap);
    for (const next of cardinalNeighbors(current.index, neighbor)) {
      if (discovered[next] === 1) {
        continue;
      }
      discovered[next] = 1;
      downstream[next] = current.index;
      filled[next] = Math.max(readAt(elevation, next), current.spill);
      order[discoveredCount++] = next;
      pushHeap(heap, { index: next, spill: readAt(filled, next) });
    }
  }

  // Each receiver was discovered before its children; reversing discovery
  // therefore puts every child before its receiver, regardless of heap order.
  order.reverse();
  for (let index = 0; index < count; index++) {
    if (readAt(elevation, index) > input.seaLevel) {
      catchment[index] = 1;
      const depth = readAt(filled, index) - readAt(elevation, index);
      poolDepth[index] = depth > 0 ? depth : 0;
    }
    for (const next of cardinalNeighbors(index, neighbor)) {
      const rise = Math.abs(readAt(elevation, index) - readAt(elevation, next));
      if (rise > readAt(slope, index)) {
        slope[index] = rise;
      }
    }
  }
  for (const index of order) {
    const next = readAt(downstream, index);
    if (next >= 0) {
      catchment[next] = readAt(catchment, next) + readAt(catchment, index);
    }
  }

  let nextBasinId = 0;
  const basinSeen = new Uint8Array(count);
  const basinQueue = new Uint32Array(count);
  // Physical basins use connected positive fill, not graph receiver/outlet identity.
  // Basin IDs follow the first row-major cell in each physical footprint.
  for (let start = 0; start < count; start++) {
    if (readAt(poolDepth, start) <= 0 || readAt(basinSeen, start) === 1) {
      continue;
    }
    const spill = readAt(filled, start);
    let head = 0;
    let tail = 0;
    basinQueue[tail++] = start;
    basinSeen[start] = 1;
    basinId[start] = nextBasinId;
    while (head < tail) {
      const index = readAt(basinQueue, head++);
      for (const next of cardinalNeighbors(index, neighbor)) {
        if (
          basinSeen[next] === 0 &&
          readAt(poolDepth, next) > 0 &&
          readAt(filled, next) === spill
        ) {
          basinSeen[next] = 1;
          basinId[next] = nextBasinId;
          basinQueue[tail++] = next;
        }
      }
    }
    nextBasinId++;
  }

  return {
    downstream,
    order,
    catchment,
    poolDepth,
    basinId,
    slope,
    terminalKind,
  };
}
