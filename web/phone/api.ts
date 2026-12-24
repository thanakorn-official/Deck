import type { Language } from "../words";

export interface Layout { revision: number; language: Language; buttons: { id: string; label: string; icon: string }[] }
export interface Limit { scope: string | null; minutes: number | null; usedPercent: number; resetsAt: number | null }
export interface Plan { id: string; name: string; limits: Limit[] }
export interface State {
  revision: number;
  sound: { volume: number | null; soundMuted: boolean; micMuted: boolean | null };
  /** From NOAH; null while it is not running. */
  usage: Plan[] | null;
}

/** The server said no; `reason` is its word for why. */
export class Refusal extends Error {
  constructor(readonly status: number, readonly reason: string) { super(reason); }
}

async function ask(path: string, body?: object): Promise<Response> {
  const answer = await fetch(`/api/${path}`, {
    signal: AbortSignal.timeout(6000),
    // The header keeps other web pages from pressing buttons: see server.rs.
    ...(body && { method: "POST", headers: { "Content-Type": "application/json", "X-Deck": "1" }, body: JSON.stringify(body) }),
  });
  if (answer.ok) return answer;
  const said = (await answer.json().catch(() => ({}))) as { error?: string };
  throw new Refusal(answer.status, said.error ?? "refused");
}

export const api = {
  layout: async () => (await (await ask("buttons")).json()) as Layout,
  state: async () => (await (await ask("state")).json()) as State,
  press: (id: string) => ask("press", { id }),
  mic: () => ask("mic", {}),
  speakers: () => ask("speakers", {}),
  volume: (percent: number) => ask("volume", { percent }),
  pair: (code: string, name: string) => ask("pair", { code, name }),
};

/** What this device is called on the PC. Browsers no longer tell the model. */
export function deviceName(agent: string, touchPoints: number): string {
  if (/iPhone/.test(agent)) return "iPhone";
  // An iPad says it is a Mac, but a Mac has no touch screen.
  if (/iPad/.test(agent) || (/Macintosh/.test(agent) && touchPoints > 1)) return "iPad";
  if (/Android/.test(agent)) return /Mobile/.test(agent) ? "Android" : "Android tablet";
  return /Windows/.test(agent) ? "Windows" : /Macintosh/.test(agent) ? "Mac" : "Browser";
}
