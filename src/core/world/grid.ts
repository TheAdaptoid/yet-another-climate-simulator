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

export function periodicCoordinates(
  x: number,
  y: number,
  size: Size,
): readonly [number, number, number] {
  const longitude =
    (2 * Math.PI * (wrapColumn(x, size.width) + 0.5)) / size.width - Math.PI;
  const latitude = Math.PI / 2 - (Math.PI * (y + 0.5)) / size.height;

  return [Math.cos(longitude), Math.sin(longitude), latitude];
}
