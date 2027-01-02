import type { Device, Notice, Open, PageOf, Plan, Program, Sounders, TileOf, Way } from "../choice";
import type { Own } from "../icons";
import type { Room, Swipe } from "../tile";
import type { Language } from "../words";

/** `own` is what the program of a button looks like, where the button shows that. `sure`: it would end the work on the
    PC, so it is asked about first. */
export interface Pressed { own?: Own | null | undefined; sure?: "sleep" | "restart" | "shutDown" }
export type Tile = TileOf<Pressed>;
export type Page = PageOf<Pressed>;
/** `version` is that of Deck on the PC, which this page came from, and `now` the time there. */
export interface Layout { revision: number; version: string; now: number; language: Language; swipe: Swipe; pages: Page[] }
export interface Sound { volume: number | null; soundMuted: boolean; micMuted: boolean | null; /** Of those that have a key of their own, by their ids, while they can be used. */ mics?: Record<string, boolean>; /** The same of speakers. */ speakers?: Record<string, { volume: number; muted: boolean }> }
export interface Pc { cpu: number; memory: number; gpu: number | null; disk: { used: number; free: number } | null; down: number; up: number; battery: { level: number; charging: boolean } | null }
/** `art` is the address of the cover. The song was at `position` of its `length` at the time `since`, all in milliseconds. */
export interface Media { title: string; artist: string; playing: boolean; art: string | null; length: number | null; position: number | null; since: number | null }
/** What the PC tells; a part is null while there is nothing to tell. */
export interface State {
  revision: number;
  sound: Sound | null;
  /** The speakers and microphones that can be used now. */
  devices: Sounders | null;
  pc: Pc | null;
  media: Media | null;
  /** From NOAH; null while it is not running. The first time it takes a while to find out. */
  usage: Plan[] | "reading" | null;
  /** From the Battery program; null while it is not running. */
  batteries: Device[] | null;
  /** The newest first; null unless they were allowed on the PC. */
  notices: Notice[] | null;
  /** Those of NOAH's programs that are installed on the PC. */
  programs: Program[] | null;
  /** Percent; null where the screen cannot be told. */
  brightness: number | null;
  /** The front one first. */
  windows: Open[] | null;
}

/** What a panel can choose from: this PC and those that Cast has connected. `closed` and `off` are about Cast. */
export interface Pcs { cast: "missing" | "closed" | "off" | "on"; here: string; /** `open`: it lets this PC use its Deck. */ pcs: { id: string; name: string; open: boolean }[] }

/** Why the Deck of another PC does not answer: see pcs.rs. */
const FAR = ["castClosed", "castOff", "pcAway", "pcNotAllowed", "pcNoDeck"] as const;
export type Far = (typeof FAR)[number];
export const isFar = (reason: string): reason is Far => (FAR as readonly string[]).includes(reason);

/** Where the Deck that is shown answers. That of another PC does so through this one. */
let base = "";
export const showDeckOf = (pc: string | null) => { base = pc ? `/pc/${pc}` : ""; };
/** What came from there, with its pictures at the address where they are from here. */
export const read = <Said,>(text: string, from = base): Said => JSON.parse(from ? text.replace(/"\/api\/(logo|art)\//g, `"${from}/api/$1/`) : text) as Said;
export const listen = () => { const from = base; return { source: new EventSource(`${from}/api/live`), from }; };

/** The server said no; `reason` is its word for why. */
export class Refusal extends Error {
  constructor(readonly status: number, readonly reason: string, /** The window it is about. */ readonly about: string | null = null) { super(reason); }
}

const refusal = async (answer: Response) => {
  const said = (await answer.json().catch(() => ({}))) as { error?: string; window?: string };
  return new Refusal(answer.status, said.error ?? "refused", said.window ?? null);
};

async function ask(path: string, body?: object, from = base): Promise<Response> {
  // AbortSignal.timeout is too new for older iPads.
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 6000);
  const answer = await fetch(`${from}/api/${path}`, {
    signal: stop.signal,
    // The header keeps other web pages from pressing buttons: see server.rs.
    ...(body && { method: "POST", headers: { "Content-Type": "application/json", "X-Deck": "1" }, body: JSON.stringify(body) }),
  }).finally(() => clearTimeout(timer));
  if (answer.ok) return answer;
  throw await refusal(answer);
}

/** A picture of the video, unless there was no new one. */
export interface Shot { picture: Blob | null; number: number; standing: "fine" | "covered" | "still" | "dark" }
/** The next after the one with that number, or one so many `ahead` of it, no larger than this screen needs it. */
async function video({ after, ahead, w, h, window, whole }: { after: number; ahead: number; w: number; h: number; window: string | null; whole: boolean }, signal: AbortSignal): Promise<Shot> {
  const answer = await fetch(`${base}/api/video?after=${after}&ahead=${ahead}&w=${w}&h=${h}&whole=${whole}${window ? `&window=${window}` : ""}`, { signal });
  if (!answer.ok) throw await refusal(answer);
  const standing = (answer.headers.get("X-Standing") ?? "fine") as Shot["standing"];
  return { picture: answer.status === 204 ? null : await answer.blob(), number: Number(answer.headers.get("X-Number")), standing };
}

/** By how much the clock of the PC is ahead of the one here. */
let ahead = 0;
/** What time it is on the PC: whatever it tells is by its own clock. */
export const nowThere = () => Date.now() + ahead;

export const api = {
  layout: async () => {
    const from = base;
    const layout = read<Layout>(await (await ask("layout")).text(), from);
    if (from === base) ahead = layout.now - Date.now();
    return layout;
  },
  press: (id: string) => ask("press", { id }),
  /** The one in use, or a certain one. */
  mic: (of?: string) => ask("mic", { of }),
  speakers: (of?: string) => ask("speakers", { of }),
  volume: (percent: number, of?: string) => ask("volume", { percent, of }),
  brightness: (percent: number) => ask("brightness", { percent }),
  video,
  turnTo: (id: string) => ask("window", { id }),
  choose: (way: Way, id: string) => ask("device", { way, id }),
  media: (track: "previous" | "play" | "next") => ask("media", { track }),
  /** Without its window if only what it knows is wanted. */
  open: (program: string, hidden: boolean) => ask("open", { program, hidden }),
  notice: (id: number, act: "open" | "dismiss") => ask("notice", { id, act }),
  clear: (ids: number[]) => ask("clear", { ids }),
  screen: (id: string, room: Room) => ask("screen", { id, name: deviceName(navigator.userAgent, navigator.maxTouchPoints), ...room }),
  // These are of the PC that this page came from, whichever it shows.
  pair: (code: string, name: string) => ask("pair", { code, name }, ""),
  pcs: async () => (await (await ask("pcs", undefined, "")).json()) as Pcs,
  openCast: () => ask("open", { program: "cast", hidden: true }, ""),
};

/** What this device is called on the PC. Browsers no longer tell the model. */
export function deviceName(agent: string, touchPoints: number): string {
  if (/iPhone/.test(agent)) return "iPhone";
  // An iPad says it is a Mac, but a Mac has no touch screen.
  if (/iPad/.test(agent) || (/Macintosh/.test(agent) && touchPoints > 1)) return "iPad";
  if (/Android/.test(agent)) return /Mobile/.test(agent) ? "Android" : "Android tablet";
  return /Windows/.test(agent) ? "Windows" : /Macintosh/.test(agent) ? "Mac" : "Browser";
}
