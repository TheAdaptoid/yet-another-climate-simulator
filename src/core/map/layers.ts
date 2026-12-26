export type LayerId = 'altitude' | 'temperature' | 'rainfall' | 'biomes';

export type LegendEntry = { readonly label: string; readonly color: string };

export type Legend = {
  readonly title: string;
  readonly description: string;
  readonly entries: readonly LegendEntry[];
  readonly ramp?: {
    readonly minLabel: string;
    readonly maxLabel: string;
    readonly stops: readonly string[];
  };
};

export type LayerFields = {
  readonly width: number;
  readonly height: number;
  readonly elevation: Float32Array;
  readonly temperature: Float32Array;
  readonly rainfall: Float32Array;
  readonly biomeIds: Uint8Array;
  readonly waterMask: Uint8Array;
};

export type LayerScale = {
  readonly seaLevel: number;
  readonly rainMaxVisibleLand: number;
  readonly temperatureMin: number;
  readonly temperatureMax: number;
};

type Rgb = readonly [number, number, number];
type TemperatureStop = readonly [number, Rgb];

const waterRgb: Rgb = [0x14, 0x65, 0xc0];
const dryRainRgb: Rgb = [0xbc, 0x90, 0x5d];
const wetRainRgb: Rgb = [0x20, 0x56, 0x4e];
const temperatureStops: readonly [
  TemperatureStop,
  TemperatureStop,
  TemperatureStop,
  TemperatureStop,
  TemperatureStop,
] = [
  [-45, [0x46, 0x5b, 0x72]],
  [-20, [0x88, 0xa9, 0xb5]],
  [0, [0xe8, 0xe1, 0xc8]],
  [20, [0xd9, 0x9a, 0x55]],
  [40, [0xa9, 0x4f, 0x3c]],
];
const temperatureSegments: readonly [
  readonly [TemperatureStop, TemperatureStop],
  readonly [TemperatureStop, TemperatureStop],
  readonly [TemperatureStop, TemperatureStop],
  readonly [TemperatureStop, TemperatureStop],
] = [
  [temperatureStops[0], temperatureStops[1]],
  [temperatureStops[1], temperatureStops[2]],
  [temperatureStops[2], temperatureStops[3]],
  [temperatureStops[3], temperatureStops[4]],
];
export const biomeNames = [
  'Water',
  'Ice',
  'Tundra',
  'Peatland',
  'Marsh',
  'Swamp',
  'Hot desert',
  'Cold desert',
  'Steppe',
  'Temperate grassland',
  'Savanna',
  'Mediterranean scrub',
  'Boreal forest',
  'Temperate woodland',
  'Temperate deciduous forest',
  'Temperate rainforest',
  'Tropical seasonal forest',
  'Tropical rainforest',
] as const;
const biomeColors: readonly string[] = [
  '#677B82',
  '#DCEBF0',
  '#B7C7C5',
  '#826B57',
  '#8BA99A',
  '#536D5B',
  '#D8B46A',
  '#B99B72',
  '#B2A15D',
  '#A5A85C',
  '#C99C4A',
  '#97744D',
  '#426A51',
  '#6A8957',
  '#4D7952',
  '#36705A',
  '#2C8056',
  '#174F38',
];
const biomeRgb: readonly Rgb[] = biomeColors.map(parseHex);
const fallbackBiomeRgb: Rgb = parseHex('#677B82');

export function paintLayer(
  layer: LayerId,
  fields: LayerFields,
  scale: LayerScale,
): Uint8ClampedArray<ArrayBuffer> {
  const pixels = new Uint8ClampedArray(fields.width * fields.height * 4);
  const [temperatureMin, temperatureMax] = temperatureBounds(scale);
  for (let i = 0; i < fields.width * fields.height; i++) {
    const offset = i * 4;
    const mask = readValue(fields.waterMask, i, 0);
    if (mask !== 0) {
      setPixel(pixels, offset, waterRgb);
      continue;
    }
    let rgb: Rgb;
    switch (layer) {
      case 'altitude':
        rgb = altitudeColor(fields, i, scale.seaLevel);
        break;
      case 'temperature':
        rgb = temperatureColor(
          readValue(fields.temperature, i, scale.temperatureMin),
          temperatureMin,
          temperatureMax,
        );
        break;
      case 'rainfall':
        rgb = rainColor(
          readValue(fields.rainfall, i, 0),
          scale.rainMaxVisibleLand,
        );
        break;
      case 'biomes':
        rgb = biomeRgb[readValue(fields.biomeIds, i, 0)] ?? fallbackBiomeRgb;
        break;
    }
    setPixel(pixels, offset, rgb);
  }
  return pixels;
}

export function buildLegend(
  layer: LayerId,
  fields: LayerFields,
  scale: LayerScale,
): Legend {
  switch (layer) {
    case 'altitude':
      return buildAltitudeLegend(fields, scale);
    case 'temperature':
      return buildTemperatureLegend(fields, scale);
    case 'rainfall':
      return buildRainfallLegend(fields, scale);
    case 'biomes':
      return buildBiomeLegend(fields);
  }
}

function buildAltitudeLegend(fields: LayerFields, scale: LayerScale): Legend {
  const landCount = countLand(fields);
  if (landCount === 0 || scale.seaLevel >= 100) {
    return {
      title: 'Altitude',
      description:
        'No visible land; elevation ranges from sea level to 100 normalized world units.',
      entries: [],
    };
  }
  return {
    title: 'Altitude',
    description:
      'Land elevation in normalized world units, from sea level to 100; shaded relief is subtle.',
    entries: [],
    ramp: {
      minLabel: `${formatNumber(scale.seaLevel)} (sea level)`,
      maxLabel: '100',
      stops: ['#000000', '#808080', '#FFFFFF'],
    },
  };
}

function buildTemperatureLegend(
  fields: LayerFields,
  scale: LayerScale,
): Legend {
  if (countLand(fields) === 0) {
    return {
      title: 'Temperature',
      description: 'No visible land; temperatures are measured in °C.',
      entries: [],
    };
  }
  const [min, max] = temperatureBounds(scale);
  const clipped = fields.temperature.some((value, index) => {
    return fields.waterMask[index] === 0 && (value < min || value > max);
  });
  const suffix = clipped ? ' (clipped)' : '';
  return {
    title: 'Temperature',
    description: `Temperature in °C; values outside ${formatNumber(min)} to ${formatNumber(max)} are clipped.`,
    entries: [],
    ramp: {
      minLabel: `${formatNumber(min)} °C${suffix}`,
      maxLabel: `${formatNumber(max)} °C${suffix}`,
      stops: temperatureStops.map(([, color]) => rgbToHex(color)),
    },
  };
}

function buildRainfallLegend(fields: LayerFields, scale: LayerScale): Legend {
  const landCount = countLand(fields);
  const positiveRain = fields.rainfall.some((rain, index) => {
    return fields.waterMask[index] === 0 && rain > 0;
  });
  if (landCount === 0) {
    return {
      title: 'Rainfall',
      description: 'No visible land; rainfall is reported in model units.',
      entries: [],
    };
  }
  if (!positiveRain || scale.rainMaxVisibleLand <= 0) {
    return {
      title: 'Rainfall',
      description:
        'Zero rainfall on visible land (model units); all land is shown at the dry end.',
      entries: [{ label: 'Dry (0 model units)', color: rgbToHex(dryRainRgb) }],
    };
  }
  return {
    title: 'Rainfall',
    description:
      'Total delivered rainfall for this run, in model units; color scale is fixed during playback.',
    entries: [],
    ramp: {
      minLabel: '0 model units',
      maxLabel: `${formatNumber(scale.rainMaxVisibleLand)} model units`,
      stops: [rgbToHex(dryRainRgb), rgbToHex(wetRainRgb)],
    },
  };
}

function buildBiomeLegend(fields: LayerFields): Legend {
  const present = new Set<number>();
  for (let i = 0; i < fields.width * fields.height; i++) {
    if (fields.waterMask[i] === 0) {
      present.add(readValue(fields.biomeIds, i, 0));
    }
  }
  const entries: LegendEntry[] = [];
  for (const id of [...present].sort((a, b) => a - b)) {
    const name = biomeNames[id];
    const color = biomeColors[id];
    if (name !== undefined && color !== undefined && id !== 0) {
      entries.push({ label: name, color });
    }
  }
  return {
    title: 'Biomes',
    description: 'Categorical climate-driven land biomes present in this map.',
    entries,
  };
}

function altitudeColor(
  fields: LayerFields,
  index: number,
  seaLevel: number,
): Rgb {
  if (seaLevel >= 100) {
    return [0, 0, 0];
  }
  const elevation = readValue(fields.elevation, index, seaLevel);
  const t = clamp((elevation - seaLevel) / (100 - seaLevel), 0, 1);
  const x = index % fields.width;
  const y = Math.floor(index / fields.width);
  const west = readValue(
    fields.elevation,
    y * fields.width + ((x - 1 + fields.width) % fields.width),
    elevation,
  );
  const east = readValue(
    fields.elevation,
    y * fields.width + ((x + 1) % fields.width),
    elevation,
  );
  const north = readValue(
    fields.elevation,
    Math.max(0, y - 1) * fields.width + x,
    elevation,
  );
  const south = readValue(
    fields.elevation,
    Math.min(fields.height - 1, y + 1) * fields.width + x,
    elevation,
  );
  const relief = clamp((west - east + north - south) * 0.3, -12, 12);
  const gray = Math.round(clamp(t * 255 + relief, 0, 255));
  return [gray, gray, gray];
}

function temperatureColor(value: number, min: number, max: number): Rgb {
  const bounded = clamp(value, min, max);
  for (const [left, right] of temperatureSegments) {
    if (bounded <= right[0]) {
      return interpolate(
        left[1],
        right[1],
        (bounded - left[0]) / (right[0] - left[0]),
      );
    }
  }
  return temperatureStops[4][1];
}

function rainColor(value: number, max: number): Rgb {
  const t = max > 0 ? clamp(value / max, 0, 1) : 0;
  return interpolate(dryRainRgb, wetRainRgb, t);
}

function interpolate(from: Rgb, to: Rgb, t: number): Rgb {
  const bounded = clamp(t, 0, 1);
  return [
    Math.round(from[0] + (to[0] - from[0]) * bounded),
    Math.round(from[1] + (to[1] - from[1]) * bounded),
    Math.round(from[2] + (to[2] - from[2]) * bounded),
  ];
}

function setPixel(
  pixels: Uint8ClampedArray<ArrayBuffer>,
  offset: number,
  color: Rgb,
): void {
  pixels[offset] = color[0];
  pixels[offset + 1] = color[1];
  pixels[offset + 2] = color[2];
  pixels[offset + 3] = 255;
}

function parseHex(hex: string): Rgb {
  return [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
  ];
}

function rgbToHex(rgb: Rgb): string {
  return `#${rgb
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`;
}

function temperatureBounds(scale: LayerScale): [number, number] {
  return [
    Math.min(scale.temperatureMin, scale.temperatureMax),
    Math.max(scale.temperatureMin, scale.temperatureMax),
  ];
}

function countLand(fields: LayerFields): number {
  let count = 0;
  for (let i = 0; i < fields.width * fields.height; i++) {
    if (readValue(fields.waterMask, i, 0) === 0) {
      count++;
    }
  }
  return count;
}

function readValue<T>(values: ArrayLike<T>, index: number, fallback: T): T {
  return values[index] ?? fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}
