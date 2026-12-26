import seedrandom from 'seedrandom';

export type Size = { readonly width: number; readonly height: number };

export type SubductionSite = {
  readonly x: number;
  readonly y: number;
  readonly oceanwardDx: number;
  readonly oceanwardDy: number;
};

export type VolcanismInput = {
  readonly size: Size;
  readonly seed: number;
  readonly elevation: Float32Array;
  readonly subductionSites: readonly SubductionSite[];
  readonly wrappedDelta: (fromX: number, toX: number) => number;
  readonly hotspotsEnabled?: boolean;
};

type Vent = {
  readonly x: number;
  readonly y: number;
  readonly amplitude: number;
  readonly radius: number;
};

const hotspotTrackCount = 3;
const hotspotVentCount = 9;
const hotspotAgeScale = 2.5;

export function applyVolcanism(input: VolcanismInput): Float32Array {
  const { size, elevation, subductionSites, wrappedDelta } = input;
  const uplift = new Map<number, number>();
  const radius = Math.max(1, size.width * 0.02);
  const arcOffset = Math.max(1, size.width * 0.05);
  const arcSpacing = Math.max(2, size.width * 0.025);
  const arcSites = selectArcSites(subductionSites, wrappedDelta, arcSpacing);

  for (const site of arcSites) {
    depositVent(
      uplift,
      size,
      {
        x: wrapX(site.x - arcOffset * site.oceanwardDx, size.width),
        y: site.y - arcOffset * site.oceanwardDy,
        amplitude: 12,
        radius,
      },
      wrappedDelta,
    );
  }

  if (input.hotspotsEnabled !== false) {
    const tracks = makeHotspotTracks(input.seed, size);
    for (const track of tracks) {
      for (const [index, vent] of track.entries()) {
        const age = track.length - index - 1;
        depositVent(
          uplift,
          size,
          { ...vent, amplitude: 16 * Math.exp(-age / hotspotAgeScale) },
          wrappedDelta,
        );
      }
    }
  }

  return transformElevation(elevation, uplift);
}

function selectArcSites(
  sites: readonly SubductionSite[],
  wrappedDelta: (fromX: number, toX: number) => number,
  spacing: number,
): SubductionSite[] {
  const ordered = [...sites].sort((left, right) => {
    if (left.y !== right.y) {
      return left.y - right.y;
    }
    return left.x - right.x;
  });
  const selected: SubductionSite[] = [];

  for (const site of ordered) {
    const tooClose = selected.some((other) => {
      const dx = wrappedDelta(other.x, site.x);
      const dy = site.y - other.y;
      const alignment =
        other.oceanwardDx * site.oceanwardDx +
        other.oceanwardDy * site.oceanwardDy;
      return Math.hypot(dx, dy) < spacing && alignment > 0.5;
    });
    if (!tooClose) {
      selected.push(site);
    }
  }

  return selected;
}

function makeHotspotTracks(seed: number, size: Size): Vent[][] {
  const random = seedrandom(`volcanism-hotspots:${String(seed)}`);
  const tracks: Vent[][] = [];

  for (let trackIndex = 0; trackIndex < hotspotTrackCount; trackIndex += 1) {
    const track: Vent[] = [];
    const startX = trackIndex === 0 ? size.width - 2 : random() * size.width;
    const startY =
      trackIndex === 0
        ? Math.max(1, Math.floor(size.height * 0.4))
        : Math.max(1, random() * (size.height - 2));
    const direction = trackIndex === 1 ? -1 : 1;

    for (let ventIndex = 0; ventIndex < hotspotVentCount; ventIndex += 1) {
      const x =
        trackIndex === 0
          ? startX + ventIndex * 1.5
          : startX + direction * ventIndex * (size.width * 0.09);
      const y =
        trackIndex === 0
          ? startY
          : startY + (random() - 0.5) * Math.min(2, size.height * 0.08);
      track.push({
        x: wrapX(x, size.width),
        y: Math.max(0, Math.min(size.height - 1, y)),
        amplitude: 0,
        radius: Math.max(1, size.width * 0.02),
      });
    }
    tracks.push(track);
  }

  return tracks;
}

function depositVent(
  uplift: Map<number, number>,
  size: Size,
  vent: Vent,
  wrappedDelta: (fromX: number, toX: number) => number,
): void {
  const firstX = Math.floor(vent.x - vent.radius);
  const lastX = Math.ceil(vent.x + vent.radius);
  const firstY = Math.max(0, Math.floor(vent.y - vent.radius));
  const lastY = Math.min(size.height - 1, Math.ceil(vent.y + vent.radius));
  const visited = new Set<number>();

  for (let y = firstY; y <= lastY; y += 1) {
    for (let unwrappedX = firstX; unwrappedX <= lastX; unwrappedX += 1) {
      const x = wrapX(unwrappedX, size.width);
      const index = y * size.width + x;
      if (visited.has(index)) {
        continue;
      }
      visited.add(index);
      const dx = wrappedDelta(vent.x, x);
      const dy = y - vent.y;
      const distance = Math.hypot(dx, dy);
      const q = distance / vent.radius;
      if (q < 1) {
        uplift.set(
          index,
          (uplift.get(index) ?? 0) + vent.amplitude * (1 - q) ** 2,
        );
      }
    }
  }
}

function transformElevation(
  elevation: Float32Array,
  uplift: ReadonlyMap<number, number>,
): Float32Array {
  const result = new Float32Array(elevation.length);
  for (const [index, base] of elevation.entries()) {
    const addition = uplift.get(index) ?? 0;
    result[index] = Math.max(0, Math.min(100, base + addition));
  }
  return result;
}

function wrapX(x: number, width: number): number {
  return ((x % width) + width) % width;
}
