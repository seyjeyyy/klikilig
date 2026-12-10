/** Pure rules for the shared strip: which photo comes next, retakes, and what happens when the group changes. */

/** `people` = how many people are in the photos. `epoch` goes up each time the strip starts over. */
export type Strip<T> = { shots: (T | null)[]; people: number; epoch: number };
export type Retake = { shot: number | null; rev: number; author: number };

export const NO_RETAKE: Retake = { shot: null, rev: 0, author: 0 };
export const emptyStrip = <T>(epoch = 0): Strip<T> => ({ shots: [], people: 2, epoch });

export function isComplete<T>(s: Strip<T>, target: number) {
  return Array.from({ length: target }, (_, i) => s.shots[i]).every(Boolean);
}

/** Photos of 3 people and photos of 2 have different shapes, so they can't share a strip. */
export function groupChanged<T>(s: Strip<T>, present: number) {
  return s.shots.some(Boolean) && s.people !== present;
}

/**
 * Index of the next photo, or null when the strip is finished.
 * A finished strip stays finished when someone leaves or joins. An unfinished one starts over with the new group,
 * but the old photos are only replaced once a new one is really taken (see commitShot), in case people come back.
 */
export function nextShotIndex<T>(s: Strip<T>, target: number, present: number, retake: number | null): number | null {
  const changed = groupChanged(s, present);
  if (retake !== null && !changed) return retake;
  if (isComplete(s, target)) return null;
  if (changed && present >= 2) return 0;
  return Array.from({ length: target }, (_, i) => i).find((i) => !s.shots[i]) ?? null;
}

export function commitShot<T>(s: Strip<T>, people: number, index: number, shot: T): Strip<T> {
  const restart = groupChanged(s, people);
  const shots = restart ? [] : [...s.shots];
  shots[index] = shot;
  return { shots, people, epoch: restart ? s.epoch + 1 : s.epoch };
}

/** A peer's retake request, or null if it's malformed. */
export function sanitizeRetake(m: Record<string, unknown>, target: number): Retake | null {
  const { shot, rev, author } = m;
  if (!Number.isSafeInteger(rev) || (rev as number) < 1 || !Number.isInteger(author)) return null;
  if (shot !== null && !(Number.isInteger(shot) && (shot as number) >= 0 && (shot as number) < target)) return null;
  return { shot: shot as number | null, rev: rev as number, author: author as number };
}

/** Newest request wins; a tie goes to the lower seat, so every device settles on the same photo. */
export function mergeRetake(cur: Retake, next: Retake): Retake {
  return next.rev > cur.rev || (next.rev === cur.rev && next.author < cur.author) ? next : cur;
}
