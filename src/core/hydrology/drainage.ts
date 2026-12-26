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

export type ErosionDrainage = Pick<
  Drainage,
  'downstream' | 'order' | 'catchment' | 'terminalKind'
>;

export type BasinDrainage = Pick<
  Drainage,
  'downstream' | 'order' | 'slope' | 'poolDepth' | 'basinId'
>;

type FloodResult = {
  readonly downstream: Int32Array;
  readonly order: Uint32Array;
  readonly filled: Float64Array;
  readonly discovered: Uint8Array;
  readonly traversal: Uint32Array;
  readonly terminalKind: Uint8Array;
};

type IndexHeap = { readonly indices: Uint32Array; size: number };

function readAt<T>(array: ArrayLike<T>, index: number): T {
  const value = array[index];
  if (value === undefined) {
    throw new RangeError('Drainage index is outside the allocated grid');
  }
  return value;
}

function precedes(
  first: number,
  second: number,
  filled: Float64Array,
): boolean {
  const firstSpill = readAt(filled, first);
  const secondSpill = readAt(filled, second);
  return (
    firstSpill < secondSpill || (firstSpill === secondSpill && first < second)
  );
}

function pushHeap(heap: IndexHeap, index: number, filled: Float64Array): void {
  let child = heap.size;
  heap.size++;
  while (child > 0) {
    const parent = Math.floor((child - 1) / 2);
    const parentIndex = readAt(heap.indices, parent);
    if (precedes(parentIndex, index, filled)) {
      break;
    }
    heap.indices[child] = parentIndex;
    child = parent;
  }
  heap.indices[child] = index;
}

function popHeap(heap: IndexHeap, filled: Float64Array): number {
  const first = readAt(heap.indices, 0);
  const last = readAt(heap.indices, heap.size - 1);
  heap.size--;
  if (heap.size === 0) {
    return first;
  }
  let parent = 0;
  while (parent * 2 + 1 < heap.size) {
    const left = parent * 2 + 1;
    const right = left + 1;
    let child = left;
    const leftIndex = readAt(heap.indices, left);
    const rightIndex = heap.indices[right];
    if (rightIndex !== undefined && precedes(rightIndex, leftIndex, filled)) {
      child = right;
    }
    const childIndex = readAt(heap.indices, child);
    if (precedes(last, childIndex, filled)) {
      break;
    }
    heap.indices[parent] = childIndex;
    parent = child;
  }
  heap.indices[parent] = last;
  return first;
}

function cardinalNeighborsInto(
  index: number,
  neighbor: DrainageInput['neighbor'],
  result: Int32Array,
): number {
  let count = 0;
  const north = neighbor(index, 0, -1);
  if (north >= 0) {
    result[count++] = north;
  }
  const west = neighbor(index, -1, 0);
  if (west >= 0) {
    result[count++] = west;
  }
  const east = neighbor(index, 1, 0);
  if (east >= 0) {
    result[count++] = east;
  }
  const south = neighbor(index, 0, 1);
  if (south >= 0) {
    result[count++] = south;
  }
  return count;
}

function findTerminals(
  input: DrainageInput,
  terminalOrder: Uint32Array,
  queue: Uint32Array,
): { readonly terminalCount: number; readonly terminalKind: Uint8Array } {
  const { elevation, seaLevel } = input;
  const count = elevation.length;
  const terminalKind = new Uint8Array(count);
  let terminalCount = 0;
  const neighbors = new Int32Array(4);

  for (let start = 0; start < count; start++) {
    if (terminalKind[start] !== 0) {
      continue;
    }
    let head = 0;
    let tail = 0;
    let lowest = start;
    let hasWater = false;
    queue[tail++] = start;
    terminalKind[start] = 3;
    while (head < tail) {
      const index = readAt(queue, head++);
      const height = readAt(elevation, index);
      if (height <= seaLevel) {
        hasWater = true;
        terminalKind[index] = 1;
        terminalOrder[terminalCount++] = index;
      }
      if (
        height < readAt(elevation, lowest) ||
        (elevation[index] === elevation[lowest] && index < lowest)
      ) {
        lowest = index;
      }
      const neighborCount = cardinalNeighborsInto(
        index,
        input.neighbor,
        neighbors,
      );
      for (let position = 0; position < neighborCount; position++) {
        const next = readAt(neighbors, position);
        if (terminalKind[next] === 0) {
          terminalKind[next] = 3;
          queue[tail++] = next;
        }
      }
    }
    if (!hasWater) {
      terminalKind[lowest] = 2;
      terminalOrder[terminalCount++] = lowest;
    }
  }
  for (let index = 0; index < count; index++) {
    if (terminalKind[index] === 3) {
      terminalKind[index] = 0;
    }
  }
  return { terminalCount, terminalKind };
}

function discoverFrom(
  index: number,
  spill: number,
  neighbor: DrainageInput['neighbor'],
  neighbors: Int32Array,
  discovered: Uint8Array,
  downstream: Int32Array,
  filled: Float64Array,
  order: Uint32Array,
  heap: IndexHeap,
  elevation: Float32Array,
  discoveredCount: number,
): number {
  const neighborCount = cardinalNeighborsInto(index, neighbor, neighbors);
  for (let position = 0; position < neighborCount; position++) {
    const next = readAt(neighbors, position);
    if (discovered[next] === 1) {
      continue;
    }
    discovered[next] = 1;
    downstream[next] = index;
    filled[next] = Math.max(readAt(elevation, next), spill);
    order[discoveredCount++] = next;
    pushHeap(heap, next, filled);
  }
  return discoveredCount;
}

function floodDrainage(input: DrainageInput): FloodResult {
  const { elevation, neighbor } = input;
  const count = elevation.length;
  const downstream = new Int32Array(count);
  downstream.fill(-1);
  const filled = new Float64Array(count);
  const discovered = new Uint8Array(count);
  const order = new Uint32Array(count);
  const neighbors = new Int32Array(4);
  const traversal = new Uint32Array(count);
  const { terminalCount, terminalKind } = findTerminals(
    input,
    order,
    traversal,
  );
  const heap: IndexHeap = { indices: traversal, size: 0 };
  let discoveredCount = terminalCount;

  for (let position = 0; position < terminalCount; position++) {
    const terminal = readAt(order, position);
    discovered[terminal] = 1;
    filled[terminal] =
      terminalKind[terminal] === 1
        ? input.seaLevel
        : readAt(elevation, terminal);
  }

  // All water roots have spill seaLevel, below every land cell, so the old
  // heap popped them in ascending index order before any land entry.
  for (let index = 0; index < count; index++) {
    if (terminalKind[index] === 1) {
      discoveredCount = discoverFrom(
        index,
        input.seaLevel,
        neighbor,
        neighbors,
        discovered,
        downstream,
        filled,
        order,
        heap,
        elevation,
        discoveredCount,
      );
    }
  }
  for (let position = 0; position < terminalCount; position++) {
    const terminal = readAt(order, position);
    if (terminalKind[terminal] === 2) {
      pushHeap(heap, terminal, filled);
    }
  }

  while (heap.size > 0) {
    const index = popHeap(heap, filled);
    discoveredCount = discoverFrom(
      index,
      readAt(filled, index),
      neighbor,
      neighbors,
      discovered,
      downstream,
      filled,
      order,
      heap,
      elevation,
      discoveredCount,
    );
  }

  // Each receiver was discovered before its children; reversing discovery
  // therefore puts every child before its receiver, regardless of heap order.
  order.reverse();
  return { downstream, order, filled, discovered, traversal, terminalKind };
}

function computeCatchment(
  input: DrainageInput,
  downstream: Int32Array,
  order: Uint32Array,
): Uint32Array {
  const catchment = new Uint32Array(input.elevation.length);
  const count = input.elevation.length;
  for (let index = 0; index < count; index++) {
    if (readAt(input.elevation, index) > input.seaLevel) {
      catchment[index] = 1;
    }
  }
  for (const index of order) {
    const next = readAt(downstream, index);
    if (next >= 0) {
      catchment[next] = readAt(catchment, next) + readAt(catchment, index);
    }
  }
  return catchment;
}

function computeBasinFields(
  input: DrainageInput,
  flood: FloodResult,
): Pick<Drainage, 'slope' | 'poolDepth' | 'basinId'> {
  const { elevation, neighbor } = input;
  const count = elevation.length;
  const { filled, discovered, traversal } = flood;
  const poolDepth = new Float32Array(count);
  const basinId = new Int32Array(count);
  basinId.fill(-1);
  const slope = new Float32Array(count);
  const neighbors = new Int32Array(4);

  for (let index = 0; index < count; index++) {
    if (readAt(elevation, index) > input.seaLevel) {
      const depth = readAt(filled, index) - readAt(elevation, index);
      poolDepth[index] = depth > 0 ? depth : 0;
    }
    const neighborCount = cardinalNeighborsInto(index, neighbor, neighbors);
    for (let position = 0; position < neighborCount; position++) {
      const next = readAt(neighbors, position);
      const rise = Math.abs(readAt(elevation, index) - readAt(elevation, next));
      if (rise > readAt(slope, index)) {
        slope[index] = rise;
      }
    }
  }

  let nextBasinId = 0;
  discovered.fill(0);
  const basinQueue = traversal;
  // Physical basins use connected positive fill, not graph receiver/outlet identity.
  // Basin IDs follow the first row-major cell in each physical footprint.
  for (let start = 0; start < count; start++) {
    if (readAt(poolDepth, start) <= 0 || readAt(discovered, start) === 1) {
      continue;
    }
    const spill = readAt(filled, start);
    let head = 0;
    let tail = 0;
    basinQueue[tail++] = start;
    discovered[start] = 1;
    basinId[start] = nextBasinId;
    while (head < tail) {
      const index = readAt(basinQueue, head++);
      const neighborCount = cardinalNeighborsInto(index, neighbor, neighbors);
      for (let position = 0; position < neighborCount; position++) {
        const next = readAt(neighbors, position);
        if (
          discovered[next] === 0 &&
          readAt(poolDepth, next) > 0 &&
          readAt(filled, next) === spill
        ) {
          discovered[next] = 1;
          basinId[next] = nextBasinId;
          basinQueue[tail++] = next;
        }
      }
    }
    nextBasinId++;
  }

  return { poolDepth, basinId, slope };
}

export function analyzeErosionDrainage(input: DrainageInput): ErosionDrainage {
  const flood = floodDrainage(input);
  return {
    downstream: flood.downstream,
    order: flood.order,
    catchment: computeCatchment(input, flood.downstream, flood.order),
    terminalKind: flood.terminalKind,
  };
}

export function analyzeBasinDrainage(input: DrainageInput): BasinDrainage {
  const flood = floodDrainage(input);
  return {
    downstream: flood.downstream,
    order: flood.order,
    ...computeBasinFields(input, flood),
  };
}

export function analyzeDrainage(input: DrainageInput): Drainage {
  const flood = floodDrainage(input);
  return {
    downstream: flood.downstream,
    order: flood.order,
    catchment: computeCatchment(input, flood.downstream, flood.order),
    ...computeBasinFields(input, flood),
    terminalKind: flood.terminalKind,
  };
}
