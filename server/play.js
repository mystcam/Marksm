// Finds where the play is on a sports pitch: the reel-wide window holding the most players.
// The ball is almost always among the players, so a shot at goal pulls the window toward that goal.

const isGrass = (r, g, b) => g > 55 && g > r + 12 && g > b + 8;
// The 9:16 window's share of a 16:9 frame's width.
export const WINDOW_SHARE = (9 / 16) / (16 / 9);

// `frame` is RGB bytes, `width` x `height`. Returns null when the frame is not a wide shot of a pitch.
export function findPlay(frame, width, height, windowShare = WINDOW_SHARE) {
  const grassRows = new Uint8Array(height);
  let grass = 0;
  for (let y = 0; y < height; y += 1) {
    let row = 0;
    for (let x = 0; x < width; x += 1) {
      const p = (y * width + x) * 3;
      if (isGrass(frame[p], frame[p + 1], frame[p + 2])) row += 1;
    }
    grass += row;
    // Rows that are mostly grass belong to the pitch; score bars and crowds above it are left out.
    grassRows[y] = row > width * 0.45 ? 1 : 0;
  }
  if (grass < width * height * 0.35) return null;

  // Players are the patches of non-grass inside the pitch rows.
  const columns = new Float64Array(width);
  let players = 0;
  for (let y = 1; y < height - 1; y += 1) {
    if (!grassRows[y]) continue;
    for (let x = 0; x < width; x += 1) {
      const p = (y * width + x) * 3;
      if (isGrass(frame[p], frame[p + 1], frame[p + 2])) continue;
      // Thin white pitch lines are not players.
      const bright = frame[p] > 190 && frame[p + 1] > 190 && frame[p + 2] > 190;
      const above = (p - width * 3);
      const below = (p + width * 3);
      const line = bright && isGrass(frame[above], frame[above + 1], frame[above + 2]) && isGrass(frame[below], frame[below + 1], frame[below + 2]);
      if (line) continue;
      columns[x] += 1;
      players += 1;
    }
  }
  if (players < width * height * 0.002) return null;

  const span = Math.max(1, Math.round(width * windowShare));
  let sum = 0;
  for (let x = 0; x < span; x += 1) sum += columns[x];
  let best = sum;
  let bestStart = 0;
  for (let x = span; x < width; x += 1) {
    sum += columns[x] - columns[x - span];
    // Ties go to the window nearer the middle, so the camera does not drift for no reason.
    const start = x - span + 1;
    const nearer = Math.abs(start + span / 2 - width / 2) < Math.abs(bestStart + span / 2 - width / 2);
    if (sum > best * 1.02 || (sum >= best && nearer)) {
      best = sum;
      bestStart = start;
    }
  }
  return { x: (bestStart + span / 2) / width };
}
