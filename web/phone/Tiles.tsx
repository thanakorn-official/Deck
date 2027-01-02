/** One component for each kind of tile. Each gets only its own part of what the PC tells, so a song that changes
    does not draw the volume again. What can be pressed stands up from the board; what only shows something is flat,
    and fills up with what it shows. */
import { Button, Logo, Meters } from "@noah/ui";
import {
  ArrowDown, ArrowUp, BatteryCharging, BatteryMedium, Gamepad2, Headphones, Hourglass, Keyboard, Laptop, Mouse, Music, Pause, Play, Plug, SkipBack, SkipForward, Smartphone, type Icon,
} from "@noah/ui/signs";
import { memo, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { batteries, limitName, THIS_PC, used, type Device, type Part, type Plan } from "../choice";
import { Picture } from "../icons";
import { span, type Box, type Grid } from "../tile";
import type { Language } from "../words";
import { api, nowThere, type Media as Playing, type Pc, type Pressed, type State, type Tile } from "./api";
import { useDialog } from "./dialog";
import { Brightness } from "./fader";
import { Bands, Tank, type Figure, type Hue, type Inside } from "./figures";
import { buzz } from "./kept";
import { Notices } from "./notices";
import { Away, Programs } from "./programs";
import { MicKey, Sounding, Volume } from "./sound";
import type { Common } from "./tile";
import { Alarm, Clock, Month, Stopwatch, Timer } from "./time";
import { resetText } from "./usage";
import { Video } from "./video";
import { Windows } from "./windows";
import type { T } from "./words";

const Key = memo(function Key({ id, label, icon, own, sure, t, run, w, h }: Pick<Common, "run" | "t"> & Inside & Pressed & { id: string; label: string; icon: string }) {
  const { box, open, close, shut } = useDialog();
  const beside = w > h * 2;
  const size = Math.round(beside ? Math.min(h * 0.46, 60) : Math.min(w * 0.42, h * 0.42, 92));
  const press = () => run(api.press(id));
  return (
    <>
      <button type="button" className="cap key" data-beside={beside ? "" : undefined} onClick={() => { buzz(15); if (sure) open(); else press(); }}><Picture name={icon} own={own} size={size} /><span>{label}</span></button>
      {sure && (
        <dialog ref={box} aria-label={t(`sure.${sure}`)} onClick={shut}>
          <h2>{t(`sure.${sure}`)}</h2>
          {sure !== "sleep" && <p>{t("sureHint")}</p>}
          <div className="ui-actions"><Button onClick={close}>{t("cancel")}</Button><Button kind={sure === "sleep" ? "primary" : "danger"} onClick={() => { close(); press(); }}>{t(`do.${sure}`)}</Button></div>
        </dialog>
      )}
    </>
  );
});

const LARGEST = 44;
const SMALLEST = 15;
/** As large as it fits without a word being broken; what is too long even in the smallest size can be scrolled. */
const Note = memo(function Note({ text, t, w, h }: Inside & { text: string; t: T }) {
  const box = useRef<HTMLElement>(null);
  const shown = text.trim() || t("noteNone");
  useLayoutEffect(() => {
    const element = box.current;
    const words = element?.firstElementChild;
    if (!element || !words) return;
    const fit = () => {
      element.style.overflowWrap = "normal";
      let size = LARGEST;
      do element.style.fontSize = `${size}px`; while ((element.scrollHeight > element.clientHeight || words.scrollWidth > words.clientWidth) && --size >= SMALLEST);
      element.style.overflowWrap = "";
    };
    fit();
    // Once the typeface is there, the words are as wide as they stay.
    void document.fonts?.ready.then(fit);
  }, [shown, w, h]);
  return <section ref={box} className="note-tile" data-empty={text.trim() ? undefined : ""}><p>{shown}</p></section>;
});

/** How far a song is, as the PC last said it, and from there on by the clock. */
function useSong(media: Playing | null): number | null {
  const [, again] = useState(0);
  const { playing = false, length = null, position = null, since = null } = media ?? {};
  const known = length !== null && position !== null && since !== null && length > 0;
  useEffect(() => {
    if (!playing || !known) return;
    const every = setInterval(() => again((count) => count + 1), 1000);
    return () => clearInterval(every);
  }, [playing, known]);
  return known ? Math.min(100, Math.max(0, ((position + (playing ? nowThere() - since : 0)) / length) * 100)) : null;
}

const Media = memo(function Media({ media, t, run, w, h }: Common & Inside & { media: Playing | null }) {
  const far = useSong(media);
  const press = (track: "previous" | "play" | "next") => { buzz(15); run(api.media(track)); };
  const art = media?.art ?? null;
  // High enough, the cover is the tile. Else it lies at the left end of it, if there is room for what belongs beside it.
  const shape = h >= 180 ? "tall" : h >= 96 ? "beside" : "low";
  return (
    <section className="media" data-shape={shape} data-bare={art ? undefined : ""} style={{ "--cover": `${Math.min(h, Math.round(w * 0.34))}px` } as CSSProperties}>
      {art && shape !== "tall" && <img key={`${art} far`} className="far" src={art} alt="" draggable={false} />}
      {art && shape !== "low" && <img key={art} className="cover" src={art} alt="" draggable={false} />}
      {!art && shape !== "low" && <span className="cover"><Music aria-hidden="true" /></span>}
      <div className="song"><strong>{media?.title || t("nothing")}</strong>{media?.artist && <span>{media.artist}</span>}</div>
      <div className="controls">
        <button type="button" aria-label={t("previous")} disabled={!media} onClick={() => press("previous")}><SkipBack aria-hidden="true" /></button>
        <button type="button" className="play" aria-label={t(media?.playing ? "pause" : "play")} onClick={() => press("play")}>{media?.playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}</button>
        <button type="button" aria-label={t("next")} disabled={!media} onClick={() => press("next")}><SkipForward aria-hidden="true" /></button>
      </div>
      {far !== null && <i className="far-along" style={{ transform: `scaleX(${far / 100})` }} />}
    </section>
  );
});

const speed = (kilobytes: number) => (kilobytes < 1000 ? `${kilobytes} KB/s` : `${(kilobytes / 1024).toFixed(kilobytes < 10_240 ? 1 : 0)} MB/s`);
const FULL = 90;

const System = memo(function System({ parts, pc, t, w, h }: Inside & { parts: Part[]; pc: Pc | null; t: T }) {
  const rows: Figure[] = (["cpu", "gpu", "memory", "disk"] as const).filter((part) => parts.includes(part)).map((part) => {
    const percent = (part === "disk" ? pc?.disk?.used : pc?.[part]) ?? null;
    return { key: part, hue: (percent ?? 0) >= FULL ? "red" : "blue", name: t(part), percent, note: part === "disk" && pc?.disk ? t("free", { gigabytes: pc.disk.free }) : undefined };
  });
  const net = parts.includes("net") && (
    <span className="net">
      <span aria-label={t("receive")}><ArrowDown size={16} aria-hidden="true" />{speed(pc?.down ?? 0)}</span>
      <span aria-label={t("send")}><ArrowUp size={16} aria-hidden="true" />{speed(pc?.up ?? 0)}</span>
    </span>
  );
  const [one] = rows;
  if (one && rows.length === 1 && !net) return <Tank {...one} w={w} h={h} />;
  return <Bands rows={rows} last={net || undefined} w={w} h={h} />;
});

const DEVICE: Record<Device["kind"], Icon> = { laptop: Laptop, phone: Smartphone, mouse: Mouse, keyboard: Keyboard, headset: Headphones, gamepad: Gamepad2, other: BatteryMedium };
const hueOf = ({ level, charging, away }: Device): Hue => (away ? "stone" : charging || level > 40 ? "green" : level > 20 ? "gold" : "red");

const Battery = memo(function Battery({ of, own, devices, w, h, ...common }: Common & Inside & { of: string[]; own: Pc["battery"]; devices: Device[] | null }) {
  const { t } = common;
  const shown = batteries(own, devices ?? [], of, t("thisPc"));
  const rows = shown.map((device): Figure => {
    const Sign = device.charging ? BatteryCharging : DEVICE[device.kind];
    return { key: device.id, hue: hueOf(device), name: device.name, sign: <Sign size={18} aria-hidden="true" />, percent: device.level, note: t(device.away ? "notHere" : device.charging ? "charging" : "onBattery") };
  });
  const [one] = rows;
  if (!one) {
    if (of.every((id) => id === THIS_PC) || devices) return <section className="blank"><Plug aria-hidden="true" /><span>{t(devices ? "batteryNone" : "plugged")}</span></section>;
    return <Away program="battery" from={t("batteryFrom")} w={w} h={h} {...common} />;
  }
  if (rows.length === 1) return <div className="cell"><Tank {...one} low w={w} h={h} /></div>;
  // Where not all of them fit, the one to charge first must not be among those left out.
  return <Bands rows={rows.length * 24 > h ? [...rows].sort((a, b) => (a.percent ?? 0) - (b.percent ?? 0)) : rows} w={w} h={h} />;
});

const metersOf = (plan: Plan, language: Language) =>
  plan.limits.map((limit) => ({ name: limitName(limit, language), percent: limit.usedPercent, note: resetText(limit.resetsAt, Date.now(), language) }));

const Usage = memo(function Usage({ of, plans, w, h, ...common }: Common & Inside & { of: string[]; plans: State["usage"] }) {
  const { t, language } = common;
  const { box, open, close, shut } = useDialog();
  if (!plans) return <Away program="noah" from={t("usageFrom")} w={w} h={h} {...common} />;
  if (plans === "reading") return <section className="blank" aria-busy="true"><Hourglass aria-hidden="true" /><span>{t("usageReading")}</span></section>;
  const rows = used(plans, of, language).map(({ key, plan, name, percent }): Figure => (
    { key, name, percent, hue: percent >= FULL ? "red" : percent >= 70 ? "gold" : "stone", sign: <Logo of={plan.id} name={plan.name} size={18} /> }
  ));
  const [one] = rows;
  if (!one) return <section className="blank"><span>{t(plans.length ? "usageGone" : "usageNone")}</span></section>;
  return (
    <>
      <button type="button" className="cap full" aria-label={`${t("usage")} ${t("more")}`} onClick={open}>{rows.length === 1 ? <Tank {...one} low w={w} h={h} /> : <Bands rows={rows} w={w} h={h} />}</button>
      <dialog ref={box} aria-label={t("usage")} onClick={shut}>
        {plans.filter((plan) => plan.limits.length > 0).map((plan) => (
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

interface Around { state: State; paged: boolean; /** Brings up the sheet with all notifications. */ all: () => void; /** Only a picture of the board, where nothing rings. */ asleep?: boolean }

function Content({ tile, state, paged, all, asleep = false, w, h, ...common }: Common & Inside & Around & { tile: Tile }) {
  const size = { w, h };
  switch (tile.kind) {
    case "button": return <Key id={tile.id} label={tile.label} icon={tile.icon} own={tile.own} {...(tile.sure && { sure: tile.sure })} t={common.t} run={common.run} {...size} />;
    case "mic": return <MicKey of={tile.of} sound={state.sound} devices={state.devices?.input ?? null} paged={paged} {...size} {...common} />;
    case "volume": return <Volume of={tile.of} sound={state.sound} devices={state.devices?.output ?? null} lying={w > h * 1.5} {...size} {...common} />;
    case "output":
    case "input": return <Sounding way={tile.kind} of={tile.of} devices={state.devices?.[tile.kind] ?? null} {...size} {...common} />;
    case "brightness": return <Brightness percent={state.brightness} lying={w > h * 1.5} {...size} {...common} />;
    case "clock": return <Clock language={common.language} programs={state.programs} t={common.t} run={common.run} {...size} />;
    case "month": return <Month language={common.language} t={common.t} {...size} />;
    case "media": return <Media media={state.media} {...size} {...common} />;
    case "video": return <Video media={state.media} windows={state.windows} asleep={asleep} {...size} {...common} />;
    case "system": return <System parts={tile.parts} pc={state.pc} t={common.t} {...size} />;
    case "battery": return <Battery of={tile.of} own={state.pc?.battery ?? null} devices={state.batteries} {...size} {...common} />;
    case "usage": return <Usage of={tile.of} plans={state.usage} {...size} {...common} />;
    case "timer": return tile.at ? <Alarm key={tile.at} id={tile.id} at={tile.at} h={h} t={common.t} asleep={asleep} /> : <Timer key={tile.minutes} id={tile.id} minutes={tile.minutes} h={h} t={common.t} />;
    case "stopwatch": return <Stopwatch id={tile.id} h={h} t={common.t} />;
    case "note": return <Note text={tile.text} t={common.t} {...size} />;
    case "windows": return <Windows of={state.windows} {...size} {...common} />;
    case "notices": return <Notices of={state.notices} off={common.t("noticesOff")} all={all} {...size} {...common} />;
    case "programs": return <Programs of={tile.of} programs={state.programs} {...size} {...common} />;
  }
}

/** A tile at its place. Its size in pixels lets what is in it grow along, on browsers without container units too, and
    says how it is laid out: the same cells are low on one device and high on another. */
export function Place({ tile, at, grid, ...rest }: Common & Around & { tile: Tile; at: Box; grid: Grid }) {
  const w = Math.floor(span(at.w, grid.w, grid.gap));
  const h = Math.floor(span(at.h, grid.h, grid.gap));
  const style = { gridColumn: `${at.x + 1} / span ${at.w}`, gridRow: `${at.y + 1} / span ${at.h}`, "--w": `${w}px`, "--h": `${h}px` } as CSSProperties;
  return <div className="place" style={style}><Content tile={tile} w={w} h={h} {...rest} /></div>;
}
