/** One component for each kind of tile. Each gets only its own part of what the PC tells, so a song that changes
    does not draw the volume again. */
import { Button, Logo, Meters } from "@noah/ui";
import {
  ArrowDown, ArrowUp, BatteryCharging, BatteryMedium, Check, ChevronsUpDown, Gamepad2, Headphones, Keyboard, Laptop, Mic, MicOff, Minus, Monitor, Mouse, Music, Pause, Play, Plug, Plus, RotateCcw,
  SkipBack, SkipForward, Smartphone, Speaker, Volume2, VolumeX, type LucideIcon,
} from "lucide-react";
import { memo, useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { allFit, batteries, called, chooser, limitName, list, THIS_PC, used, type Device, type Part, type Plan, type Sounder, type Way } from "../choice";
import { Picture } from "../icons";
import { span, type Box, type Grid } from "../tile";
import type { Language } from "../words";
import { api, type Media as Playing, type Pc, type Sound as Level, type State, type Tile } from "./api";
import { buzz, kept } from "./kept";
import { clockText, left, recall, remember, tapped, type Timer as Count } from "./timer";
import { resetText } from "./usage";
import type { T } from "./words";

export interface Doing {
  /** Sends a press, and says so if it failed. */
  run: (work: Promise<unknown>) => void;
  fail: (error: unknown) => void;
}
type Common = Doing & { t: T; language: Language };
const STEP = 2;
/** Shorter than this, a slider is only its knob, and + and - do better. */
const SHORTEST = 40;

const SOUNDER: Record<Sounder["shape"], LucideIcon> = { speaker: Speaker, headphones: Headphones, screen: Monitor, mic: Mic };

function useDialog() {
  const box = useRef<HTMLDialogElement>(null);
  const close = () => { if (box.current?.close) box.current.close(); else box.current?.removeAttribute("open"); };
  const open = () => { if (box.current?.showModal) box.current.showModal(); else box.current?.setAttribute("open", ""); };
  return { box, open, close };
}

/** Choosing among the speakers or microphones of the PC: the one in use, the rows, and the rows on a sheet. */
function useSounders(way: Way, devices: Sounder[] | null, t: T, run: Doing["run"]) {
  const { box, open, close } = useDialog();
  const [wish, setWish] = useState<string | null>(null);
  const known = devices?.find((device) => device.current)?.id;
  useEffect(() => setWish(null), [known]);
  // If the PC does not follow, what it says counts again.
  useEffect(() => {
    if (wish === null) return;
    const timer = setTimeout(() => setWish(null), 3000);
    return () => clearTimeout(timer);
  }, [wish]);
  const all = devices ?? [];
  const now = all.find((device) => device.id === (wish ?? known));
  const choose = (id: string) => {
    if (id === now?.id) return;
    buzz(20);
    setWish(id);
    run(api.choose(way, id).catch((error: unknown) => { setWish(null); throw error; }));
  };
  const rows = (after?: () => void) => (
    <div className="sounders">
      {all.map((device) => {
        const Icon = SOUNDER[device.shape];
        const { title, from } = called(device.name);
        return (
          <button key={device.id} type="button" aria-pressed={device.id === now?.id} onClick={() => { choose(device.id); after?.(); }}>
            <Icon size={22} strokeWidth={1.8} aria-hidden="true" />
            <span><strong>{title}</strong>{from && <small>{from}</small>}</span>
            {device.id === now?.id && <Check size={20} strokeWidth={2.6} aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
  const ask = t(way === "input" ? "chooseInput" : "chooseOutput");
  const sheet = (
    <dialog ref={box} aria-label={ask} onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
      <h2>{ask}</h2>
      {rows(close)}
      <Button onClick={close}>{t("close")}</Button>
    </dialog>
  );
  return { all, now, rows, sheet, open };
}

/** In a tile that does something else: names the one in use, and a tap brings up the rest. */
function Chooser({ way, devices, named, t, run }: { way: Way; devices: Sounder[] | null; named: boolean; t: T; run: Doing["run"] }) {
  const { all, now, sheet, open } = useSounders(way, devices, t, run);
  if (all.length === 0) return null;
  const Icon = now ? SOUNDER[now.shape] : way === "input" ? Mic : Speaker;
  const name = now?.name ?? t("unchosen");
  return (
    <>
      <button type="button" className="key chooser" aria-label={`${t(`${way}Now`)}: ${name}. ${t("change")}`} onClick={open}>
        <Icon size={19} strokeWidth={1.8} aria-hidden="true" />
        {named && <strong>{called(name).title}</strong>}
        <ChevronsUpDown className="more" size={16} aria-hidden="true" />
      </button>
      {sheet}
    </>
  );
}

/** Until a phone with several pages lifts the finger, it may still be a swipe and not a press. */
const MicKey = memo(function MicKey({ muted, devices, t, run, paged, w, h }: Common & Inside & { muted: boolean | null; devices: Sounder[] | null; paged: boolean }) {
  const state = muted === null ? "none" : muted ? "off" : "on";
  const text = muted === null ? t("none") : t(muted ? "muted" : "live");
  const press = () => { buzz(30); run(api.mic()); };
  const choose = devices?.length ? chooser("mic", w, h, false) : null;
  const key = (
    <button type="button" className="mic" data-state={state} disabled={muted === null} aria-label={muted === null ? text : `${text} ${t(muted ? "toLive" : "toMute")}`}
      onPointerDown={(event) => { if (!paged && event.button === 0) press(); }}
      onClick={(event) => { if (paged || event.detail === 0) press(); }}>
      {state === "on" ? <Mic strokeWidth={1.6} aria-hidden="true" /> : <MicOff strokeWidth={1.6} aria-hidden="true" />}
      <strong>{text}</strong>
      {muted !== null && <span>{t(muted ? "toLive" : "toMute")}</span>}
    </button>
  );
  return choose ? <div className="mic-place">{key}<Chooser way="input" devices={devices} named t={t} run={run} /></div> : key;
});

/** Sends the newest wish only, one at a time, however fast the finger moves. */
function useVolume(known: number | null, fail: (error: unknown) => void) {
  const [wish, setWish] = useState<number | null>(null);
  const next = useRef<number | null>(null);
  const busy = useRef(false);
  const forget = useRef<number | undefined>(undefined);
  const set = useCallback((percent: number) => {
    const wanted = Math.min(100, Math.max(0, Math.round(percent)));
    setWish(wanted);
    next.current = wanted;
    clearTimeout(forget.current);
    if (busy.current) return;
    busy.current = true;
    void (async () => {
      try {
        while (next.current !== null) {
          const now = next.current;
          next.current = null;
          await api.volume(now);
        }
      } catch (error) { next.current = null; fail(error); }
      busy.current = false;
      // By then the PC's own answer has come.
      forget.current = window.setTimeout(() => setWish(null), 700);
    })();
  }, [fail]);
  return [wish ?? known, set] as const;
}

function Step({ name, icon: Icon, change }: { name: string; icon: typeof Plus; change: () => void }) {
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef(change);
  latest.current = change;
  const stop = () => clearTimeout(timer.current);
  useEffect(() => stop, []);
  const start = (event: PointerEvent) => {
    if (event.button) return;
    const again = () => { latest.current(); timer.current = window.setTimeout(again, 90); };
    timer.current = window.setTimeout(again, 400);
  };
  return (
    <button type="button" className="key step" aria-label={name} onPointerDown={start} onPointerUp={stop} onPointerCancel={stop} onPointerLeave={stop}
      onContextMenu={(event) => event.preventDefault()} onClick={() => { buzz(12); latest.current(); }}><Icon aria-hidden="true" /></button>
  );
}

const Volume = memo(function Volume({ sound, devices, lying, t, run, fail, w, h }: Common & Inside & { sound: Level | null; devices: Sounder[] | null; lying: boolean }) {
  const [volume, setVolume] = useVolume(sound?.volume ?? null, fail);
  const track = useRef<HTMLDivElement>(null);
  const from = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const silent = sound?.soundMuted ?? false;
  const place = devices?.length ? chooser("volume", w, h, lying) : null;
  // What the keys, the figure and the ends leave of the tile: see `.level` and `.slider` in tiles.css.
  const travel = (lying ? w + SIDES - 52 : h + ENDS - 40) - (lying ? w + SIDES : h + ENDS) * 0.36 - 56;
  const choose = place && <Chooser way="output" devices={devices} named={place === "row"} t={t} run={run} />;
  const less = <Step name={t("down")} icon={Minus} change={() => { if (volume !== null) setVolume(volume - STEP); }} />;
  const at = (event: PointerEvent) => {
    const bar = track.current?.getBoundingClientRect();
    if (bar) setVolume((lying ? (event.clientX - bar.left) / bar.width : (bar.bottom - event.clientY) / bar.height) * 100);
  };
  return (
    <section className="sound" data-lying={lying ? "" : undefined} data-choose={place ?? undefined} aria-label={t("volume")}>
      <Step name={t("up")} icon={Plus} change={() => { if (volume !== null) setVolume(volume + STEP); }} />
      <div className="level">
        <button type="button" aria-label={t(silent ? "sound" : "silence")} disabled={volume === null} onClick={() => { buzz(15); run(api.speakers()); }}>
          {silent ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
          <strong>{volume ?? "–"}</strong>
        </button>
        {/* A finger that goes the other way turns the page, so nothing changes before it is clear where it goes. */}
        {travel >= SHORTEST && <div className="slider" role="slider" tabIndex={0} aria-label={t("volume")} aria-orientation={lying ? "horizontal" : "vertical"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={volume ?? 0}
          aria-valuetext={silent ? t("silent") : undefined}
          onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); from.current = { x: event.clientX, y: event.clientY, moved: false }; }}
          onPointerMove={(event) => {
            const start = from.current;
            if (!start) return;
            start.moved ||= Math.abs(lying ? event.clientX - start.x : event.clientY - start.y) > 5;
            if (start.moved) at(event);
          }}
          onPointerUp={(event) => { if (from.current) at(event); from.current = null; }}
          onPointerCancel={() => { from.current = null; }}
          onKeyDown={(event) => {
            const by = { ArrowUp: STEP, ArrowRight: STEP, ArrowDown: -STEP, ArrowLeft: -STEP }[event.key];
            if (by && volume !== null) { event.preventDefault(); setVolume(volume + by); }
          }}>
          <div ref={track} data-silent={silent ? "" : undefined}><span style={lying ? { width: `${volume ?? 0}%` } : { height: `${volume ?? 0}%` }} /></div>
        </div>}
      </div>
      {place === "corner" && !lying ? <div className="pair">{less}{choose}</div> : less}
      {(place === "row" || lying) && choose}
    </section>
  );
});

/** The speakers or microphones of the PC, with the one in use marked. A tile too small for all of them names the one
    in use, and a tap brings up the rest. */
const Sounding = memo(function Sounding({ way, devices, t, run, w, h }: Common & Inside & { way: Way; devices: Sounder[] | null }) {
  const { all, now, rows, sheet, open } = useSounders(way, devices, t, run);
  const WayIcon = way === "input" ? Mic : Speaker;
  if (all.length === 0) return <section className="face sounding" data-none=""><WayIcon strokeWidth={1.6} aria-hidden="true" /><span>{devices ? t(`${way}None`) : t(way)}</span></section>;
  if (allFit(all.length, w, h)) return <section className="face sounding" data-list="" aria-label={t(way)}><h2>{t(way)}</h2>{rows()}</section>;

  const Icon = now ? SOUNDER[now.shape] : WayIcon;
  const { title, from } = called(now?.name ?? t("unchosen"));
  return (
    <>
      <button type="button" className="face sounding" data-row={w >= 150 ? "" : undefined} aria-label={`${t(`${way}Now`)}: ${now?.name ?? title}. ${t("change")}`} onClick={open}>
        <Icon strokeWidth={1.6} aria-hidden="true" />
        <span>{h >= 72 && <small>{t(`${way}Now`)}</small>}<strong>{title}</strong>{from && <small>{from}</small>}</span>
        {w >= 150 && <ChevronsUpDown className="more" size={20} aria-hidden="true" />}
      </button>
      {sheet}
    </>
  );
});

const Clock = memo(function Clock({ language }: { language: Language }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    // Wakes once a minute, on the minute.
    const timer = setTimeout(() => setNow(new Date()), 60_020 - (Date.now() % 60_000));
    const back = () => { if (!document.hidden) setNow(new Date()); };
    document.addEventListener("visibilitychange", back);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", back); };
  }, [now]);
  return (
    <section className="face clock">
      <strong>{now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</strong>
      <span>{now.toLocaleDateString(language === "th" ? "th-TH" : "en-GB", { weekday: "long", day: "numeric", month: "long" })}</span>
    </section>
  );
});

const Media = memo(function Media({ media, tall, t, run }: Common & { media: Playing | null; tall: boolean }) {
  const press = (track: "previous" | "play" | "next") => { buzz(15); run(api.media(track)); };
  return (
    <section className="face media" data-tall={tall ? "" : undefined}>
      {media?.art ? <img key={media.art} src={`/api/art/${media.art}`} alt="" draggable={false} /> : <span className="cover"><Music aria-hidden="true" /></span>}
      <div className="song"><strong>{media?.title || t("nothing")}</strong>{media?.artist && <span>{media.artist}</span>}</div>
      <div className="controls">
        <button type="button" aria-label={t("previous")} disabled={!media} onClick={() => press("previous")}><SkipBack aria-hidden="true" /></button>
        <button type="button" aria-label={t(media?.playing ? "pause" : "play")} onClick={() => press("play")}>{media?.playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}</button>
        <button type="button" aria-label={t("next")} disabled={!media} onClick={() => press("next")}><SkipForward aria-hidden="true" /></button>
      </div>
    </section>
  );
});

const speed = (kilobytes: number) => (kilobytes < 1000 ? `${kilobytes} KB/s` : `${(kilobytes / 1024).toFixed(kilobytes < 10_240 ? 1 : 0)} MB/s`);

/** The room inside a tile, in pixels. */
type Inside = { w: number; h: number };
const SIDES = 30;
const ENDS = 18;
/** `bar` names the colour of the bar: that of a figure, or how it stands. */
interface Figure { key: string; name: string; bar: string; sign?: ReactNode; percent: number | null; full: boolean; note?: string }

/** Figures with a name, as large as they can be: one fills the tile, many share it. */
function Figures({ rows, w, h }: Inside & { rows: Figure[] }) {
  const one = rows.length === 1 ? rows[0] : undefined;
  if (one && (h >= 56 || w < 150)) {
    return (
      <span className="figure" data-bar={one.bar} data-full={one.full ? "" : undefined}>
        <span className="named" data-stacked={w < 96 && h >= 64 ? "" : undefined}>{one.sign}<span>{one.name}</span></span>
        <strong>{one.percent ?? "–"}%</strong>
        {h >= 84 && <span className="ui-track"><span style={{ width: `${one.percent ?? 0}%` }} /></span>}
        {one.note && h >= 108 && <small>{one.note}</small>}
      </span>
    );
  }
  const { columns, tracks, fits } = list(rows.length, w, h);
  return (
    <span className="figures" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {rows.slice(0, fits).map((row) => (
        <span key={row.key} className="part" data-bar={row.bar} data-full={row.full ? "" : undefined}>
          <span className="named">{row.sign}<span>{row.name}</span></span><b>{row.percent ?? "–"}%</b>
          {tracks && <span className="ui-track"><span style={{ width: `${row.percent ?? 0}%` }} /></span>}
        </span>
      ))}
    </span>
  );
}

const System = memo(function System({ parts, pc, t, w, h }: Inside & { parts: Part[]; pc: Pc | null; t: T }) {
  const figures = (["cpu", "gpu", "memory", "disk"] as const).filter((part) => parts.includes(part));
  const net = parts.includes("net");
  const rows = figures.map((part) => {
    const percent = (part === "disk" ? pc?.disk?.used : pc?.[part]) ?? null;
    const note = part === "disk" && pc?.disk ? t("free", { gigabytes: pc.disk.free }) : undefined;
    return { key: part, bar: part, name: t(part), percent, full: (percent ?? 0) >= 90, ...(note && { note }) };
  });
  return (
    <section className="face system" data-alone={rows.length === 0 ? "" : undefined}>
      {rows.length > 0 && <Figures rows={rows} w={w} h={h - (net ? 26 : 0)} />}
      {net && (
        <p>
          <span aria-label={t("receive")}><ArrowDown size={15} aria-hidden="true" />{speed(pc?.down ?? 0)}</span>
          <span aria-label={t("send")}><ArrowUp size={15} aria-hidden="true" />{speed(pc?.up ?? 0)}</span>
        </p>
      )}
    </section>
  );
});

const DEVICE: Record<Device["kind"], LucideIcon> = { laptop: Laptop, phone: Smartphone, mouse: Mouse, keyboard: Keyboard, headset: Headphones, gamepad: Gamepad2, other: BatteryMedium };
const isLow = ({ level, charging, away }: Device) => level <= 20 && !charging && !away;

const Battery = memo(function Battery({ of, own, devices, t, w, h }: Inside & { of: string[]; own: Pc["battery"]; devices: Device[] | null; t: T }) {
  const shown = batteries(own, devices ?? [], of, t("thisPc"));
  const [one] = shown;
  if (!one) {
    const pcOnly = of.every((id) => id === THIS_PC);
    return <section className="face battery"><Plug strokeWidth={1.6} aria-hidden="true" /><span>{t(pcOnly ? "plugged" : devices ? "batteryNone" : "batteryAway")}</span></section>;
  }
  if (shown.length === 1) {
    const Icon = one.charging ? BatteryCharging : DEVICE[one.kind];
    return (
      <section className="face battery" data-low={isLow(one) ? "" : undefined} data-away={one.away ? "" : undefined}>
        <Icon strokeWidth={1.6} aria-hidden="true" />
        <strong>{one.level}%</strong>
        <span>{one.away ? t("notHere") : one.charging ? t("charging") : one.name}</span>
      </section>
    );
  }
  const rows = shown.map((device) => {
    const Icon = device.charging ? BatteryCharging : DEVICE[device.kind];
    return { key: device.id, bar: device.level <= 40 && !device.charging ? "mind" : "fine", name: device.name, sign: <Icon size={16} strokeWidth={1.8} aria-hidden="true" />, percent: device.level, full: isLow(device) };
  });
  // Where not all of them fit, the one to charge first must not be among those left out.
  const most = rows.length > list(rows.length, w, h).fits ? [...rows].sort((a, b) => a.percent - b.percent) : rows;
  return <section className="face"><Figures rows={most} w={w} h={h} /></section>;
});

const metersOf = (plan: Plan, language: Language) =>
  plan.limits.map((limit) => ({ name: limitName(limit, language), percent: limit.usedPercent, note: resetText(limit.resetsAt, Date.now(), language) }));

const Usage = memo(function Usage({ of, plans, t, language, w, h }: Inside & { of: string[]; plans: Plan[] | null; t: T; language: Language }) {
  const { box, open, close } = useDialog();
  const rows = used(plans ?? [], of, language).map(({ key, plan, name, percent }) => (
    { key, name, percent, bar: percent >= 70 ? "mind" : "fine", full: percent >= 90, sign: <Logo of={plan.id} name={plan.name} size={16} /> }
  ));
  if (rows.length === 0) return <section className="face usage"><span>{t(plans?.length ? "usageGone" : "usageNone")}</span></section>;
  return (
    <>
      <button type="button" className="face usage" aria-label={`${t("usage")} ${t("more")}`} onClick={open}><Figures rows={rows} w={w} h={h} /></button>
      <dialog ref={box} aria-label={t("usage")} onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
        {(plans ?? []).filter((plan) => plan.limits.length > 0).map((plan) => (
          <section key={plan.id}>
            <h2><Logo of={plan.id} name={plan.name} size={22} />{plan.name}</h2>
            <Meters items={metersOf(plan, language)} />
          </section>
        ))}
        <Button onClick={close}>{t("close")}</Button>
      </dialog>
    </>
  );
});

/** Only a tap may start sound in a browser, so it is made ready when the timer starts. */
let audio: AudioContext | undefined;
function ring() {
  buzz([300, 150, 300, 150, 300]);
  if (!audio) return;
  for (const at of [0, 0.45, 0.9]) {
    const tone = audio.createOscillator();
    const gain = audio.createGain();
    tone.frequency.value = 880;
    gain.gain.setValueAtTime(0.25, audio.currentTime + at);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + at + 0.35);
    tone.connect(gain).connect(audio.destination);
    tone.start(audio.currentTime + at);
    tone.stop(audio.currentTime + at + 0.36);
  }
}

const Timer = memo(function Timer({ id, minutes, h, t }: { id: string; minutes: number; h: number; t: T }) {
  const full = minutes * 60_000;
  const key = `timer-${id}`;
  const [timer, setTimer] = useState<Count>(() => recall(kept.get(key), full, Date.now()));
  const [now, setNow] = useState(() => Date.now());
  const set = (next: Count) => { setNow(Date.now()); setTimer(next); kept.set(key, remember(next, full)); };
  const running = timer.step === "running" ? timer.end : null;
  useEffect(() => {
    if (running === null) return;
    const tick = () => {
      setNow(Date.now());
      if (Date.now() >= running) { setTimer({ step: "over" }); ring(); }
    };
    const every = setInterval(tick, 250);
    return () => clearInterval(every);
  }, [running]);
  const ms = left(timer, now);
  const begun = timer.step === "still" && timer.left < full;
  return (
    <section className="face timer" data-step={timer.step}>
      <button type="button" onClick={() => {
        buzz(15);
        try { audio ??= new AudioContext(); void audio.resume(); } catch { /* it still shakes and shows */ }
        set(tapped(timer, full, Date.now()));
      }}>
        <strong>{clockText(ms)}</strong>
        {h >= 64 && <span className="ui-track"><span style={{ width: `${(ms / full) * 100}%` }} /></span>}
        <span>{t(timer.step === "over" ? "over" : timer.step === "running" ? "stop" : begun ? "goOn" : "start")}</span>
      </button>
      {begun && <button type="button" className="reset" aria-label={t("reset")} onClick={() => set({ step: "still", left: full })}><RotateCcw size={18} aria-hidden="true" /></button>}
    </section>
  );
});

const Key = memo(function Key({ id, label, icon, run }: Doing & { id: string; label: string; icon: string }) {
  return <button type="button" className="key" onClick={() => { buzz(15); run(api.press(id)); }}><Picture name={icon} /><span>{label}</span></button>;
});

function Content({ tile, state, paged, lying, tall, w, h, ...common }: Common & Inside & { tile: Tile; state: State; paged: boolean; lying: boolean; tall: boolean }) {
  switch (tile.kind) {
    case "button": return <Key id={tile.id} label={tile.label} icon={tile.icon} run={common.run} fail={common.fail} />;
    case "mic": return <MicKey muted={state.sound?.micMuted ?? null} devices={state.devices?.input ?? null} w={w} h={h} paged={paged} {...common} />;
    case "volume": return <Volume sound={state.sound} devices={state.devices?.output ?? null} w={w} h={h} lying={lying} {...common} />;
    case "output":
    case "input": return <Sounding way={tile.kind} devices={state.devices?.[tile.kind] ?? null} w={w} h={h} {...common} />;
    case "clock": return <Clock language={common.language} />;
    case "media": return <Media media={state.media} tall={tall} {...common} />;
    case "system": return <System parts={tile.parts} pc={state.pc} t={common.t} w={w} h={h} />;
    case "battery": return <Battery of={tile.of} own={state.pc?.battery ?? null} devices={state.batteries} t={common.t} w={w} h={h} />;
    case "usage": return <Usage of={tile.of} plans={state.usage} t={common.t} language={common.language} w={w} h={h} />;
    case "timer": return <Timer key={tile.minutes} id={tile.id} minutes={tile.minutes} h={h} t={common.t} />;
  }
}

/** A tile at its place. Its size in pixels lets what is in it grow along, on browsers without container units too. */
export function Place({ tile, at, grid, ...rest }: Common & { tile: Tile; state: State; paged: boolean; at: Box; grid: Grid }) {
  const w = Math.floor(span(at.w, grid.w, grid.gap));
  const h = Math.floor(span(at.h, grid.h, grid.gap));
  const style = { gridColumn: `${at.x + 1} / span ${at.w}`, gridRow: `${at.y + 1} / span ${at.h}`, "--w": `${w}px`, "--h": `${h}px` } as CSSProperties;
  // The same cells are low on one device and high on another, so the pixels say how a tile is laid out.
  return (
    <div className="place" style={style} data-flat={h < 120 && w > h * 2 ? "" : undefined} data-narrow={w < 300 ? "" : undefined}>
      <Content tile={tile} w={w - SIDES} h={h - ENDS} lying={at.w > at.h || w > h * 1.3} tall={at.h > 1 && h >= 180} {...rest} />
    </div>
  );
}
