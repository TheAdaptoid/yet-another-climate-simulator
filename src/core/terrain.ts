import seedrandom from 'seedrandom';
import { createNoise2D } from 'simplex-noise';

type OctaveSetting = {
  spacing: number;
  amplitude: number;
  phaseX: number;
  phaseY: number;
};

type OctaveRange = {
  readonly spacing: readonly [number, number];
  readonly amplitude: readonly [number, number];
};

const octaveRanges: readonly OctaveRange[] = [
  { spacing: [96, 160], amplitude: [1.0, 1.2] },
  { spacing: [40, 64], amplitude: [0.46, 0.6] },
  { spacing: [17, 27], amplitude: [0.22, 0.3] },
  { spacing: [7, 11], amplitude: [0.1, 0.16] },
];

export function generateHeights(seed: number, width: number): Uint8Array {
  // One seeded stream drives the noise field AND every hidden setting, so a
  // typed seed always reproduces the exact same world.
  const rng = seedrandom(String(seed));
  const noise2D = createNoise2D(rng);

  // Draw order per octave is fixed: spacing, amplitude, phaseX, phaseY.
  const settings: OctaveSetting[] = octaveRanges.map(
    ({ spacing, amplitude }) => ({
      spacing: Math.floor(rng() * (spacing[1] - spacing[0])) + spacing[0],
      amplitude: rng() * (amplitude[1] - amplitude[0]) + amplitude[0],
      phaseX: rng(),
      phaseY: rng(),
    }),
  );

  const heights = new Uint8Array(width * width);
  for (let y = 0; y < width; y++) {
    for (let x = 0; x < width; x++) {
      // Rotate the lattice so features do not align to screen axes.
      const u = 0.8 * x - 0.6 * y;
      const v = 0.6 * x + 0.8 * y;

      let weighted = 0;
      let totalAmplitude = 0;
      for (const s of settings) {
        const n = noise2D(u / s.spacing + s.phaseX, v / s.spacing + s.phaseY);
        weighted += s.amplitude * ((n + 1) / 2);
        totalAmplitude += s.amplitude;
      }
      const shaped = (weighted / totalAmplitude) ** 2;
      heights[y * width + x] = Math.round(shaped * 100);
    }
  }
  return heights;
}
