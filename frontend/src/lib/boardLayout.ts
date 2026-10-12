/**
 * Where clips sit on a whiteboard. Clips she has moved keep their saved spot;
 * the rest fill the open slots of a simple grid, in the order they were made,
 * so a new clip never lands on top of one she has arranged.
 */

export interface Spot {
  x: number;
  y: number;
}

/** Every clip card is this wide on the board, in CSS pixels. */
export const CARD_WIDTH = 232;
/** The grid unclaimed clips fill: one card plus the gap around it. */
export const SLOT = { width: CARD_WIDTH + 16, height: 360 };
/** Three columns fit an iPad held upright. */
export const AUTO_COLUMNS = 3;

const overlaps = (a: Spot, b: Spot) =>
  a.x < b.x + SLOT.width &&
  b.x < a.x + SLOT.width &&
  a.y < b.y + SLOT.height &&
  b.y < a.y + SLOT.height;

/** A spot for every clip: saved ones as saved, the others in the first free slots. */
export function layoutBoard(
  clipIds: number[],
  saved: ReadonlyMap<number, Spot>,
): Map<number, Spot> {
  const spots = new Map<number, Spot>();
  const taken: Spot[] = [];
  for (const id of clipIds) {
    const spot = saved.get(id);
    if (spot) {
      spots.set(id, spot);
      taken.push(spot);
    }
  }
  let slot = 0;
  for (const id of clipIds) {
    if (spots.has(id)) continue;
    let spot: Spot;
    do {
      spot = {
        x: (slot % AUTO_COLUMNS) * SLOT.width,
        y: Math.floor(slot / AUTO_COLUMNS) * SLOT.height,
      };
      slot++;
    } while (taken.some((other) => overlaps(spot, other)));
    spots.set(id, spot);
    taken.push(spot);
  }
  return spots;
}

/** How big the board must be to hold every clip, plus room to drag one further out. */
export function boardSize(spots: Iterable<Spot>): { width: number; height: number } {
  let width = AUTO_COLUMNS * SLOT.width;
  let height = SLOT.height;
  for (const { x, y } of spots) {
    width = Math.max(width, x + SLOT.width * 2);
    height = Math.max(height, y + SLOT.height * 2);
  }
  return { width, height };
}
