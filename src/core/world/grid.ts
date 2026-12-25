export type Size = { readonly width: number; readonly height: number };

export function latitudeAtRow(row: number, height: number): number {
  return 90 - (180 * (row + 0.5)) / height;
}

export function wrapColumn(x: number, width: number): number {
  return ((x % width) + width) % width;
}

export function neighborIndex(
  size: Size,
  index: number,
  dx: number,
  dy: number,
): number {
  const row = Math.floor(index / size.width) + dy;
  if (row < 0 || row >= size.height) {
    return -1;
  }

  const column = wrapColumn((index % size.width) + dx, size.width);
  return row * size.width + column;
}

export function wrappedDeltaX(
  fromX: number,
  toX: number,
  width: number,
): number {
  return wrapColumn(toX - fromX + width / 2, width) - width / 2;
}

export function longitudeRadians(x: number, width: number): number {
  return (2 * Math.PI * (wrapColumn(x, width) + 0.5)) / width - Math.PI;
}
