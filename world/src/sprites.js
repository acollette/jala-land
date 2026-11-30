// How claude-ville's sheets are laid out, read from its code (map/claudeville/src/presentation/character-mode/
// SpriteSheet.js and HarborHulls.js) and its sprite manifest, not guessed.
//
// A character sheet is a grid of 92 px cells: 8 columns, one per direction (S, SE, E, NE, N, NW, W, SW); rows 0 to 5
// are the six frames of the walk, rows 6 to 9 the four frames of the breathing idle.
//
// A ship strip is 10 frames in one row: frames 0 to 4 are the view with the bow to the south-west, frames 5 to 9 the
// view with the bow to the north-west; in each view the five frames are the roll (-3, -1.5, 0, +1.5, +3 degrees), the
// middle one upright. The two eastward views are the mirrors of the westward ones.

export const CELL = 92;
export const DIRECTIONS = ['s', 'se', 'e', 'ne', 'n', 'nw', 'w', 'sw'];
export const WALK_FRAMES = 6, IDLE_FRAMES = 4;

/** Screen velocity (y down) to a direction index into DIRECTIONS, or null when still. */
export function dirFromVelocity(vx, vy) {
  if (!vx && !vy) return null;
  const stepped = Math.round(2 - Math.atan2(vy, vx) / (Math.PI / 4));
  return ((stepped % 8) + 8) % 8;
}

/** The cell of a character sheet for an animation ('walk' or 'idle'), a direction index and a frame number. */
export function charCell(anim, dir, frame) {
  const idle = anim === 'idle', count = idle ? IDLE_FRAMES : WALK_FRAMES;
  const row = (idle ? WALK_FRAMES : 0) + (((Math.trunc(frame) % count) + count) % count);
  return { sx: (((dir % 8) + 8) % 8) * CELL, sy: row * CELL, sw: CELL, sh: CELL };
}

export const SHIP_FRAMES = 10, ROLL_FRAMES = 5, ROLL_CENTRE = 2;
export const SHIP_VIEWS = ['sw', 'se', 'nw', 'ne'];
// Screen angle (y down) of travel along each tile diagonal.
const VIEW_ANGLES = { se: Math.atan2(16, 32), sw: Math.atan2(16, -32), nw: Math.atan2(-16, -32), ne: Math.atan2(-16, 32) };
const HYSTERESIS = (20 * Math.PI) / 180;
const between = (a, b) => { const d = Math.abs(a - b) % (Math.PI * 2); return d > Math.PI ? Math.PI * 2 - d : d; };

/** Screen travel to the ship view nearest it. The current view holds until another is clearly nearer. */
export function shipView(vx, vy, current = null) {
  if (!vx && !vy) return current ?? 'sw';
  const angle = Math.atan2(vy, vx);
  let best = 'sw', bestD = Infinity;
  for (const v of SHIP_VIEWS) { const d = between(angle, VIEW_ANGLES[v]); if (d < bestD) { best = v; bestD = d; } }
  if (current && current !== best && VIEW_ANGLES[current] !== undefined && between(angle, VIEW_ANGLES[current]) - bestD < HYSTERESIS) return current;
  return best;
}

/** The frame of a ship strip for a view and a roll step (-2 to 2), and whether it is drawn mirrored. */
export function shipFrame(view, roll = 0) {
  const step = Math.max(-2, Math.min(2, Math.round(roll))) + ROLL_CENTRE;
  const north = view === 'nw' || view === 'ne', mirror = view === 'se' || view === 'ne';
  return { frame: (north ? ROLL_FRAMES : 0) + step, mirror };
}

/** The direction index a passenger faces on a ship with this view. */
export const facingForView = (view) => DIRECTIONS.indexOf(view);
