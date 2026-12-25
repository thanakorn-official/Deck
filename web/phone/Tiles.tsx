/** One component for each kind of tile. Each gets only its own part of what the PC tells, so a song that changes
    does not draw the volume again. */
import { Button, Logo, Meters } from "@noah/ui";
import { ArrowDown, ArrowUp, BatteryCharging, BatteryMedium, Mic, MicOff, Minus, Music, Pause, Play, Plug, Plus, RotateCcw, SkipBack, SkipForward, Volume2, VolumeX } from "lucide-react";
import { memo, useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { Picture } from "../icons";
import { span, type Grid, type Size } from "../tile";
import type { Language } from "../words";
import { api, type Media as Playing, type Pc, type Plan, type Sound as Level, type State, type Tile } from "./api";
import { buzz, kept } from "./kept";
import { clockText, left, recall, remember, tapped, type Timer as Count } from "./timer";
import { limitName, resetText } from "./usage";
import type { T } from "./words";

export interface Doing {
  /** Sends a press, and says so if it failed. */
  run: (work: Promise<unknown>) => void;
  fail: (error: unknown) => void;
}
type Common = Doing & { t: T; language: Language };
const STEP = 2;

/** Until a phone with several pages lifts the finger, it may still be a swipe and not a press. */
const MicKey = memo(function MicKey({ muted, t, run, paged }: Common & { muted: boolean | null; paged: boolean }) {
  const state = muted === null ? "none" : muted ? "off" : "on";
  const text = muted === null ? t("none") : t(muted ? "muted" : "live");
  const press = () => { buzz(30); run(api.mic()); };
  return (
    <button type="button" className="mic" data-state={state} disabled={muted === null} aria-label={muted === null ? text : `${text} ${t(muted ? "toLive" : "toMute")}`}
      onPointerDown={(event) => { if (!paged && event.button === 0) press(); }}
      onClick={(event) => { if (paged || event.detail === 0) press(); }}>
      {state === "on" ? <Mic strokeWidth={1.6} aria-hidden="true" /> : <MicOff strokeWidth={1.6} aria-hidden="true" />}
      <strong>{text}</strong>
      {muted !== null && <span>{t(muted ? "toLive" : "toMute")}</span>}
    </button>
  );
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

const Volume = memo(function Volume({ sound, lying, t, run, fail }: Common & { sound: Level | null; lying: boolean }) {
  const [volume, setVolume] = useVolume(sound?.volume ?? null, fail);
  const track = useRef<HTMLDivElement>(null);
  const from = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const silent = sound?.soundMuted ?? false;
  const at = (event: PointerEvent) => {
    const bar = track.current?.getBoundingClientRect();
    if (bar) setVolume((lying ? (event.clientX - bar.left) / bar.width : (bar.bottom - event.clientY) / bar.height) * 100);
  };
  return (
    <section className="sound" data-lying={lying ? "" : undefined} aria-label={t("volume")}>
      <Step name={t("up")} icon={Plus} change={() => { if (volume !== null) setVolume(volume + STEP); }} />
      <div className="level">
        <button type="button" aria-label={t(silent ? "sound" : "silence")} disabled={volume === null} onClick={() => { buzz(15); run(api.speakers()); }}>
          {silent ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
          <strong>{volume ?? "–"}</strong>
        </button>
        {/* A finger that goes the other way turns the page, so nothing changes before it is clear where it goes. */}
        <div className="slider" role="slider" tabIndex={0} aria-label={t("volume")} aria-orientation={lying ? "horizontal" : "vertical"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={volume ?? 0}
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
        </div>
      </div>
      <Step name={t("down")} icon={Minus} change={() => { if (volume !== null) setVolume(volume - STEP); }} />
    </section>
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

const System = memo(function System({ pc, t }: { pc: Pc | null; t: T }) {
  return (
    <section className="face system">
      {([["cpu", pc?.cpu], ["memory", pc?.memory]] as const).map(([name, percent]) => (
        <div key={name} className="part" data-full={(percent ?? 0) >= 90 ? "" : undefined}>
          <span>{t(name)}</span><b>{percent ?? "–"}%</b>
          <span className="ui-track"><span style={{ width: `${percent ?? 0}%` }} /></span>
        </div>
      ))}
      <p>
        <span aria-label={t("receive")}><ArrowDown size={15} aria-hidden="true" />{speed(pc?.down ?? 0)}</span>
        <span aria-label={t("send")}><ArrowUp size={15} aria-hidden="true" />{speed(pc?.up ?? 0)}</span>
      </p>
    </section>
  );
});

const Battery = memo(function Battery({ level, charging, t }: { level: number | null; charging: boolean; t: T }) {
  const Icon = level === null ? Plug : charging ? BatteryCharging : BatteryMedium;
  return (
    <section className="face battery" data-low={level !== null && level <= 20 && !charging ? "" : undefined}>
      <Icon strokeWidth={1.6} aria-hidden="true" />
      {level !== null && <strong>{level}%</strong>}
      <span>{t(level === null ? "plugged" : charging ? "charging" : "battery")}</span>
    </section>
  );
});

const metersOf = (plan: Plan, language: Language) =>
  plan.limits.map((limit) => ({ name: limitName(limit, language), percent: limit.usedPercent, note: resetText(limit.resetsAt, Date.now(), language) }));

const Usage = memo(function Usage({ plans, t, language }: { plans: Plan[] | null; t: T; language: Language }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const shown = (plans ?? []).filter((plan) => plan.limits.length > 0);
  if (shown.length === 0) return <section className="face usage"><span>{t("usageNone")}</span></section>;
  const close = () => { const box = dialog.current; if (box?.close) box.close(); else box?.removeAttribute("open"); };
  const open = () => { const box = dialog.current; if (box?.showModal) box.showModal(); else box?.setAttribute("open", ""); };
  return (
    <>
      <button type="button" className="face usage" aria-label={`${t("usage")} ${t("more")}`} onClick={open}>
        {shown.map((plan) => {
          // The fullest limit stops work first.
          const percent = Math.max(...plan.limits.map((limit) => limit.usedPercent));
          return (
            <span key={plan.id} className="part" data-full={percent >= 90 ? "" : undefined}>
              <span><Logo of={plan.id} name={plan.name} size={16} />{plan.name.split(" ")[0]}</span><b>{percent}%</b>
              <span className="ui-track"><span style={{ width: `${percent}%` }} /></span>
            </span>
          );
        })}
      </button>
      <dialog ref={dialog} aria-label={t("usage")} onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
        {shown.map((plan) => (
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

const Timer = memo(function Timer({ id, minutes, t }: { id: string; minutes: number; t: T }) {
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
        <span className="ui-track"><span style={{ width: `${(ms / full) * 100}%` }} /></span>
        <span>{t(timer.step === "over" ? "over" : timer.step === "running" ? "stop" : begun ? "goOn" : "start")}</span>
      </button>
      {begun && <button type="button" className="reset" aria-label={t("reset")} onClick={() => set({ step: "still", left: full })}><RotateCcw size={18} aria-hidden="true" /></button>}
    </section>
  );
});

const Key = memo(function Key({ id, label, icon, run }: Doing & { id: string; label: string; icon: string }) {
  return <button type="button" className="key" onClick={() => { buzz(15); run(api.press(id)); }}><Picture name={icon} /><span>{label}</span></button>;
});

function Content({ tile, state, paged, lying, tall, ...common }: Common & { tile: Tile; state: State; paged: boolean; lying: boolean; tall: boolean }) {
  switch (tile.kind) {
    case "button": return <Key id={tile.id} label={tile.label} icon={tile.icon} run={common.run} fail={common.fail} />;
    case "mic": return <MicKey muted={state.sound?.micMuted ?? null} paged={paged} {...common} />;
    case "volume": return <Volume sound={state.sound} lying={lying} {...common} />;
    case "clock": return <Clock language={common.language} />;
    case "media": return <Media media={state.media} tall={tall} {...common} />;
    case "system": return <System pc={state.pc} t={common.t} />;
    case "battery": return <Battery level={state.pc?.battery?.level ?? null} charging={state.pc?.battery?.charging ?? false} t={common.t} />;
    case "usage": return <Usage plans={state.usage} t={common.t} language={common.language} />;
    case "timer": return <Timer key={tile.minutes} id={tile.id} minutes={tile.minutes} t={common.t} />;
  }
}

/** A tile at its place. Its size in pixels lets what is in it grow along, on browsers without container units too. */
export function Place({ tile, at, grid, ...rest }: Common & { tile: Tile; state: State; paged: boolean; at: Size & { x: number; y: number }; grid: Grid }) {
  const w = Math.floor(span(at.w, grid.w, grid.gap));
  const h = Math.floor(span(at.h, grid.h, grid.gap));
  const style = { gridColumn: `${at.x + 1} / span ${at.w}`, gridRow: `${at.y + 1} / span ${at.h}`, "--w": `${w}px`, "--h": `${h}px` } as CSSProperties;
  // The same cells are low on one device and high on another, so the pixels say how a tile is laid out.
  return (
    <div className="place" style={style} data-flat={h < 120 && w > h * 2 ? "" : undefined} data-narrow={w < 300 ? "" : undefined}>
      <Content tile={tile} lying={at.w > at.h || w > h * 1.3} tall={at.h > 1 && h >= 180} {...rest} />
    </div>
  );
}
