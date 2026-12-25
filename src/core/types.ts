export const mapSizes = [64, 128, 256, 512, 1024, 2048] as const;

export type MapSize = (typeof mapSizes)[number];

export const defaultMapSize: MapSize = 1024;

export const seaLevelMin = 0;
export const seaLevelMax = 100;
export const defaultSeaLevel = 30;

export const dumpRates = [1, 2, 3, 4, 5] as const;

export type DumpRate = (typeof dumpRates)[number];

export const defaultDumpRate: DumpRate = 2;

export const minSeed = 1;
export const maxSeed = 4_294_967_295;
