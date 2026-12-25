export const MAP_SIZES = [64, 128, 256, 512, 1024, 2048] as const;

export type MapSize = (typeof MAP_SIZES)[number];

export const DEFAULT_MAP_SIZE: MapSize = 1024;

export const SEA_LEVEL_MIN = 0;
export const SEA_LEVEL_MAX = 100;
export const DEFAULT_SEA_LEVEL = 30;

export const DUMP_RATES = [1, 2, 3, 4, 5] as const;

export type DumpRate = (typeof DUMP_RATES)[number];

export const DEFAULT_DUMP_RATE: DumpRate = 2;

export const MIN_SEED = 1;
export const MAX_SEED = 4_294_967_295;
