/** What plays in a window of the PC, as it plays there. A tap makes it as large as the screen. The pictures are asked for
    one by one, so a slow connection shows fewer and never old ones. */
import { Button, IconButton } from "@noah/ui";
import { AppWindow, Check, Monitor, Pause, Play, Scan, SkipBack, SkipForward, Tv, X } from "@noah/ui/signs";
import { memo, useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { Open } from "../choice";
import { api, Refusal, type Media } from "./api";
import { useDialog } from "./dialog";
import { widthOf, type Inside } from "./figures";
import { buzz } from "./kept";
import type { Common } from "./tile";
import type { T } from "./words";

/** `waiting` until the first picture is here; the PC says the rest. */
type Standing = "waiting" | "fine" | "covered" | "still" | "dark" | "none" | "small" | "shut";
/** Whether there is a picture worth a look; else the cover of what plays stands in for it. */
const isSeen = (standing: Standing) => standing === "fine" || standing === "covered" || standing === "still";
interface Wanted { w: number; h: number; window: string | null; whole: boolean }

/** So many are asked for at a time, which leaves room for what else this page asks. On a tablet the way and the unpacking of a picture take longer than it is shown. */
const LANES = 4;

const wait = (ms: number) => new Promise<void>((done) => { setTimeout(done, ms); });

interface Ready { width: number; height: number; put: (canvas: HTMLCanvasElement) => void; away: () => void }
/** Unpacked, to be put into the canvas. Older tablets only know the way by an address. */
async function ready(blob: Blob): Promise<Ready> {
  if ("createImageBitmap" in window && "ImageBitmapRenderingContext" in window) {
    const picture = await createImageBitmap(blob);
    return { width: picture.width, height: picture.height, put: (canvas) => canvas.getContext("bitmaprenderer")?.transferFromImageBitmap(picture), away: () => picture.close() };
  }
  const picture = new Image();
  const address = URL.createObjectURL(blob);
  picture.src = address;
  await picture.decode().catch((error: unknown) => { URL.revokeObjectURL(address); throw error; });
  return { width: picture.naturalWidth, height: picture.naturalHeight, put: (canvas) => canvas.getContext("2d")?.drawImage(picture, 0, 0), away: () => URL.revokeObjectURL(address) };
}

/** Draws into the canvas for as long as it is `on`, and says how it goes. `away` is the window that is minimized. */
function usePictures(canvas: RefObject<HTMLCanvasElement | null>, { w, h, window, whole }: Wanted, on: boolean) {
  const [now, setNow] = useState<{ standing: Standing; away: string | null }>({ standing: "waiting", away: null });
  useEffect(() => {
    if (!on || w < 1 || h < 1) return;
    let over = false;
    /** The newest that has come, and the newest that was drawn. */
    let after = 0;
    let drawn = 0;
    let undrawn = 0;
    let turn: Promise<void> = Promise.resolve();
    const stop = new AbortController();
    const say = (standing: Standing, away: string | null = null) => {
      if (!over) setNow((before) => (before.standing === standing && before.away === away ? before : { standing, away }));
    };
    const draw = async (coming: Promise<Ready>, number: number) => {
      const picture = await coming;
      const to = canvas.current;
      if (to && !over && number > drawn) {
        // Setting it, even to what it is, wipes the canvas.
        if (to.width !== picture.width) to.width = picture.width;
        if (to.height !== picture.height) to.height = picture.height;
        picture.put(to);
        drawn = number;
      }
      picture.away();
    };
    /** Each lane waits for the next picture, for the one after that, and so on. */
    const lanes = Array.from({ length: LANES }, (_, ahead) => ({ ahead }));
    const run = async (mine: { ahead: number }) => {
      while (!over) {
        // One in a pocket asks for nothing.
        if (document.hidden) { await wait(500); continue; }
        try {
          const shot = await api.video({ after, ahead: mine.ahead, w, h, window, whole }, stop.signal);
          if (shot.picture) {
            after = Math.max(after, shot.number);
            for (const other of lanes) if (other.ahead > mine.ahead) other.ahead -= 1;
            mine.ahead = LANES - 1;
            const coming = ready(shot.picture);
            undrawn += 1;
            turn = turn.then(() => draw(coming, shot.number)).catch(() => {}).then(() => { undrawn -= 1; });
            // The next may set out at once, unless this device cannot keep up.
            if (drawn === 0 || undrawn >= LANES) await turn;
          }
          // Until the first is drawn there is nothing to be seen.
          say(drawn === 0 ? "waiting" : shot.standing);
        } catch (error) {
          if (over) return;
          if (error instanceof Refusal && error.reason === "videoNone") say("none");
          else if (error instanceof Refusal && error.reason === "videoSmall") say("small", error.about);
          else if (error instanceof Refusal && error.reason === "pcNotSeen") say("shut");
          // The PC counts anew when Deck was started again.
          after = drawn = 0;
          await wait(1000);
        }
      }
    };
    for (const lane of lanes) void run(lane);
    return () => { over = true; stop.abort(); };
  }, [canvas, w, h, window, whole, on]);
  return now;
}

/** Whether it can be seen: the other pages of the panel lie beside this one. */
function useSeen(box: RefObject<HTMLElement | null>): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const watch = new IntersectionObserver(([entry]) => setSeen(entry?.isIntersecting ?? false));
    watch.observe(element);
    return () => watch.disconnect();
  }, [box]);
  return seen;
}

const sharp = (length: number) => Math.round(length * Math.min(devicePixelRatio || 1, 3));

/** How long the controls stay after the last touch. */
const STAY = 4000;

function Theatre({ media, windows, window, whole, t, run, onWindow, onWhole, onClose }: Pick<Common, "run" | "t"> & {
  media: Media | null; windows: Open[]; window: string | null; whole: boolean;
  onWindow: (id: string | null) => void; onWhole: (whole: boolean) => void; onClose: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [room, setRoom] = useState({ w: sharp(innerWidth), h: sharp(innerHeight) });
  useEffect(() => {
    const measure = () => setRoom({ w: sharp(innerWidth), h: sharp(innerHeight) });
    addEventListener("resize", measure);
    return () => removeEventListener("resize", measure);
  }, []);
  const { standing, away } = usePictures(canvas, { ...room, window, whole }, true);
  const [touched, setTouched] = useState(() => Date.now());
  const [bare, setBare] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const plays = media?.playing ?? false;
  const fine = standing === "fine";
  const seen = isSeen(standing);
  useEffect(() => {
    setBare(false);
    // There is something to do while it does not play.
    if (!fine || choosing || (!plays && !window)) return;
    const timer = setTimeout(() => setBare(true), STAY);
    return () => clearTimeout(timer);
  }, [touched, fine, choosing, plays, window]);
  const touch = () => setTouched(Date.now());
  const press = (track: "previous" | "play" | "next") => { buzz(15); touch(); run(api.media(track)); };
  const pick = (id: string | null) => { buzz(15); onWindow(id); setChoosing(false); };
  const title = window ? windows.find((one) => one.id === window)?.title : media?.title;
  return (
    <div className="film" data-bare={bare ? "" : undefined}>
      <button type="button" className="screen" aria-label={t(bare ? "videoControls" : "videoHide")} onClick={() => { if (choosing) setChoosing(false); else if (bare) touch(); else if (fine) setBare(true); }}>
        {!seen && !window && media?.art && <img className="cover" src={media.art} alt="" />}
        <canvas ref={canvas} hidden={!seen} />
      </button>
      <header><strong>{title || t("video")}</strong><IconButton name={t("close")} icon={X} onClick={onClose} /></header>
      {!fine && <Trouble standing={standing} away={away} t={t} run={run} full />}
      <footer>
        {!window && <span className="controls">
          <button type="button" aria-label={t("previous")} disabled={!media} onClick={() => press("previous")}><SkipBack aria-hidden="true" /></button>
          <button type="button" className="play" aria-label={t(plays ? "pause" : "play")} onClick={() => press("play")}>{plays ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}</button>
          <button type="button" aria-label={t("next")} disabled={!media} onClick={() => press("next")}><SkipForward aria-hidden="true" /></button>
        </span>}
        <span className="looks">
          <button type="button" aria-pressed={whole} onClick={() => { buzz(15); touch(); onWhole(!whole); }}><Scan size={20} aria-hidden="true" />{t("videoWhole")}</button>
          <button type="button" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}><AppWindow size={20} aria-hidden="true" />{t("videoWindow")}</button>
        </span>
      </footer>
      {choosing && (
        <ul className="choose">
          <li><button type="button" aria-pressed={!window} onClick={() => pick(null)}><Monitor size={22} aria-hidden="true" /><span>{t("videoAuto")}</span>{!window && <Check size={18} aria-hidden="true" />}</button></li>
          {windows.map((one) => (
            <li key={one.id}><button type="button" aria-pressed={one.id === window} onClick={() => pick(one.id)}>
              {one.logo ? <img src={one.logo} width={22} height={22} alt="" /> : <AppWindow size={22} aria-hidden="true" />}<span>{one.title}</span>{one.id === window && <Check size={18} aria-hidden="true" />}
            </button></li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Why there is no picture, or an old one, and what can be done. */
function Trouble({ standing, away, t, run, full = false }: { standing: Exclude<Standing, "fine">; away: string | null; t: T; run: Common["run"]; full?: boolean }) {
  if (standing === "covered" || standing === "still") return <p className="aside"><strong>{t(`video.${standing}`)}</strong>{full && <span>{t(`videoHint.${standing}`)}</span>}</p>;
  return (
    <div className="off" aria-busy={standing === "waiting"}>
      <Tv aria-hidden="true" />
      <span>{t(`video.${standing}`)}</span>
      {full && (standing === "none" || standing === "shut" || standing === "dark") && <small>{t(`videoHint.${standing}`)}</small>}
      {full && standing === "small" && away && <Button onClick={() => { buzz(15); run(api.turnTo(away)); }}>{t("videoUp")}</Button>}
    </div>
  );
}

export const Video = memo(function Video({ media, windows, asleep, t, run, w, h }: Common & Inside & { media: Media | null; windows: Open[] | null; /** Only a picture of the board. */ asleep: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const seen = useSeen(box);
  const { box: dialog, open, close } = useDialog();
  const [large, setLarge] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const [whole, setWhole] = useState(false);
  const all = windows ?? [];
  // One that was closed is forgotten.
  const window = chosen && all.some((one) => one.id === chosen) ? chosen : null;
  const { standing, away } = usePictures(canvas, { w: sharp(w), h: sharp(h), window, whole }, seen && !large && !asleep);
  const shut = useCallback(() => setLarge(false), []);
  const name = window ? all.find((one) => one.id === window)?.title : media?.title;
  const shows = isSeen(standing);
  const cover = !asleep && !shows && !window ? media?.art : undefined;
  const paused = shows && !window && media !== null && !media.playing;
  return (
    <div ref={box} className="video" data-shows={shows || asleep || cover ? "" : undefined}>
      <button type="button" aria-label={`${t("video")} ${name ?? ""} ${t("videoLarge")}`} onClick={() => { buzz(15); setLarge(true); open(); }}>
        {cover && <img className="cover" src={cover} alt="" />}
        {asleep ? media?.art && <img src={media.art} alt="" /> : <canvas ref={canvas} hidden={!shows} />}
        {asleep ? <Play className="sign" aria-hidden="true" /> : standing !== "fine" && (!shows || w >= widthOf(t(`video.${standing}`)) * 15 + 40) && <Trouble standing={standing} away={away} t={t} run={run} />}
        {paused && <Play className="sign" aria-hidden="true" />}
      </button>
      <dialog ref={dialog} className="theatre" aria-label={t("video")} onClose={shut}>
        {large && <Theatre media={media} windows={all} window={window} whole={whole} t={t} run={run} onWindow={setChosen} onWhole={setWhole} onClose={() => { close(); shut(); }} />}
      </dialog>
    </div>
  );
});
