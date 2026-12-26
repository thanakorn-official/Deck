import type { Device, PageOf, Plan, Sounders, TileOf, Way } from "../choice";
import type { Room, Swipe } from "../tile";
import type { Language } from "../words";

export type Tile = TileOf<unknown>;
export type Page = PageOf<unknown>;
export interface Layout { revision: number; language: Language; swipe: Swipe; pages: Page[] }
export interface Sound { volume: number | null; soundMuted: boolean; micMuted: boolean | null }
export interface Pc { cpu: number; memory: number; gpu: number | null; disk: { used: number; free: number } | null; down: number; up: number; battery: { level: number; charging: boolean } | null }
export interface Media { title: string; artist: string; playing: boolean; art: string | null }
/** What the PC tells; a part is null while there is nothing to tell. */
export interface State {
  revision: number;
  sound: Sound | null;
  /** The speakers and microphones that can be used now. */
  devices: Sounders | null;
  pc: Pc | null;
  media: Media | null;
  /** From NOAH; null while it is not running. */
  usage: Plan[] | null;
  /** From the Battery program; null while it is not running. */
  batteries: Device[] | null;
}

/** The server said no; `reason` is its word for why. */
export class Refusal extends Error {
  constructor(readonly status: number, readonly reason: string) { super(reason); }
}

async function ask(path: string, body?: object): Promise<Response> {
  // AbortSignal.timeout is too new for older iPads.
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 6000);
  const answer = await fetch(`/api/${path}`, {
    signal: stop.signal,
    // The header keeps other web pages from pressing buttons: see server.rs.
    ...(body && { method: "POST", headers: { "Content-Type": "application/json", "X-Deck": "1" }, body: JSON.stringify(body) }),
  }).finally(() => clearTimeout(timer));
  if (answer.ok) return answer;
  const said = (await answer.json().catch(() => ({}))) as { error?: string };
  throw new Refusal(answer.status, said.error ?? "refused");
}

export const api = {
  layout: async () => (await (await ask("layout")).json()) as Layout,
  press: (id: string) => ask("press", { id }),
  mic: () => ask("mic", {}),
  speakers: () => ask("speakers", {}),
  volume: (percent: number) => ask("volume", { percent }),
  choose: (way: Way, id: string) => ask("device", { way, id }),
  media: (track: "previous" | "play" | "next") => ask("media", { track }),
  screen: (id: string, room: Room) => ask("screen", { id, name: deviceName(navigator.userAgent, navigator.maxTouchPoints), ...room }),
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
