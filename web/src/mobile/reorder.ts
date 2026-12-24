// Dragging a row in a list of equal-height rows. Pure, so it can be tested.

/** Where a row dragged `dy` points from `from` would land. */
export const dropIndex = (from: number, dy: number, row: number, count: number): number =>
  Math.max(0, Math.min(count - 1, from + Math.round(dy / row)));

/** How many rows the row at `i` moves out of the way: -1, 0 or 1. */
export const shiftOf = (i: number, from: number, to: number): number =>
  (i > from && i <= to ? -1 : i < from && i >= to ? 1 : 0);
