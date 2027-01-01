/** A countdown that runs on the phone, and goes on when the page was closed meanwhile. */
export type Timer = { step: "still"; left: number } | { step: "running"; end: number } | { step: "over" };

export const left = (timer: Timer, now: number) => (timer.step === "still" ? timer.left : timer.step === "running" ? Math.max(0, timer.end - now) : 0);

/** A tap starts, stops, goes on, and after the end sets it back. */
export function tapped(timer: Timer, full: number, now: number): Timer {
  switch (timer.step) {
    case "still": return { step: "running", end: now + timer.left };
    case "running": return { step: "still", left: left(timer, now) };
    case "over": return { step: "still", left: full };
  }
}

/** What was kept, unless it is not one of ours or ended long ago. */
export function recall(text: string | null, full: number, now: number): Timer {
  const fresh: Timer = { step: "still", left: full };
  try {
    const kept = JSON.parse(text ?? "null") as { full?: number; end?: number; left?: number } | null;
    // The length was changed on the PC.
    if (kept?.full !== full) return fresh;
    if (typeof kept.end === "number") return kept.end > now ? { step: "running", end: kept.end } : fresh;
    return typeof kept.left === "number" ? { step: "still", left: kept.left } : fresh;
  } catch { return fresh; }
}
export const remember = (timer: Timer, full: number) => JSON.stringify({ full, ...(timer.step === "running" ? { end: timer.end } : timer.step === "still" ? { left: timer.left } : {}) });

export function clockText(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  const two = (value: number) => String(value).padStart(2, "0");
  const hours = Math.floor(seconds / 3600);
  const rest = `${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
  return hours ? `${hours}:${rest}` : rest;
}

/** An alarm that rings every day. `rung` is the last day it did. */
export interface Alarm { on: boolean; rung: string | null }
export function recallAlarm(text: string | null): Alarm {
  try {
    const kept = JSON.parse(text ?? "null") as Partial<Alarm> | null;
    return { on: kept?.on !== false, rung: typeof kept?.rung === "string" ? kept.rung : null };
  } catch { return { on: true, rung: null }; }
}
export const dayKey = (now: Date) => `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
/** In its minute, once a day. A device that was asleep then does not ring hours later. */
export function isDue(at: string, now: Date, rung: string | null): boolean {
  const [hours, minutes] = at.split(":").map(Number);
  return now.getHours() === hours && now.getMinutes() === minutes && rung !== dayKey(now);
}

/** Runs since a time, or stands. `spent` is what was counted before. */
export interface Watch { since: number | null; spent: number }
export const spent = (watch: Watch, now: number) => watch.spent + (watch.since === null ? 0 : Math.max(0, now - watch.since));
export const tappedWatch = (watch: Watch, now: number): Watch => (watch.since === null ? { ...watch, since: now } : { since: null, spent: spent(watch, now) });
export function recallWatch(text: string | null): Watch {
  try {
    const kept = JSON.parse(text ?? "null") as Partial<Watch> | null;
    return { since: typeof kept?.since === "number" ? kept.since : null, spent: typeof kept?.spent === "number" ? kept.spent : 0 };
  } catch { return { since: null, spent: 0 }; }
}
