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
