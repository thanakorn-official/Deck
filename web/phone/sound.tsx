/** The sound of the PC: the key of the microphone, the fader, and which speaker or microphone is in use. */
import { Button } from "@noah/ui";
import { Check, ChevronsUpDown, Headphones, Mic, MicOff, Monitor, Speaker, Volume2, VolumeX, type Icon } from "@noah/ui/signs";
import { memo, useCallback, useEffect, useState } from "react";
import { allFit, called, naming, shortly, type Gadget, type Sounder, type Way } from "../choice";
import { api, type Sound as Level } from "./api";
import { useDialog } from "./dialog";
import { Fader, useLevel } from "./fader";
import { widthOf, within, type Inside } from "./figures";
import { buzz } from "./kept";
import type { Common, Doing } from "./tile";
import type { T } from "./words";

const SOUNDER: Record<Sounder["shape"], Icon> = { speaker: Speaker, headphones: Headphones, screen: Monitor, mic: Mic };

/** Choosing among the speakers or microphones of the PC: the one in use, the keys, and the keys on a sheet. */
function useSounders(way: Way, devices: Sounder[] | null, t: T, run: Doing["run"]) {
  const { box, open, close, shut } = useDialog();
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
  const keys = (after?: () => void) => all.map((device) => {
    const Shape = SOUNDER[device.shape];
    const { title, from } = called(device.name);
    const on = device.id === now?.id;
    return (
      <button key={device.id} type="button" className="cap sounder" aria-pressed={on} onClick={() => { choose(device.id); after?.(); }}>
        <Shape size={22} aria-hidden="true" />
        <span><strong>{title}</strong>{from && <small>{from}</small>}</span>
        {on && <Check size={20} aria-hidden="true" />}
      </button>
    );
  });
  const ask = t(way === "input" ? "chooseInput" : "chooseOutput");
  const sheet = (
    <dialog ref={box} aria-label={ask} onClick={shut}>
      <h2>{ask}</h2>
      <div className="sounders">{keys(close)}</div>
      <Button onClick={close}>{t("close")}</Button>
    </dialog>
  );
  return { all, now, keys, sheet, open };
}

/** The one loud thing of the board: a key that stays down while the microphone is cut off. It is named by its microphone:
    the one chosen for it, or the one in use. Until a phone with several pages lifts the finger, it may still be a swipe
    and not a press. */
export const MicKey = memo(function MicKey({ of, sound, devices, t, run, paged, w, h }: Common & Inside & { of: Gadget | undefined; sound: Level | null; devices: Sounder[] | null; paged: boolean }) {
  const muted = (of ? sound?.mics?.[of.id] : sound?.micMuted) ?? null;
  const mic = devices?.find((device) => (of ? device.id === of.id : device.current));
  const name = mic?.name ?? of?.name;
  const state = muted === null ? "none" : muted ? "off" : "on";
  const long = muted === null ? t(of ? "unplugged" : "none") : t(muted ? "muted" : "live");
  const said = muted === null ? long : t(muted ? "off" : "on");
  const press = () => { buzz(30); run(api.mic(of?.id)); };
  const Sign = state === "on" ? Mic : MicOff;
  return (
    <button type="button" className="mic" data-state={state} data-flat={w > h * 2.1 ? "" : undefined} disabled={muted === null}
      aria-label={[name, long, muted !== null && t(muted ? "toLive" : "toMute")].filter(Boolean).join(". ")}
      onPointerDown={(event) => { if (!paged && event.button === 0) press(); }}
      onClick={(event) => { if (paged || event.detail === 0) press(); }}>
      <span className="front">
        <Sign aria-hidden="true" />
        <span><strong>{name ? shortly(name) : long}</strong>{name && h >= 108 && <small>{said}</small>}</span>
      </span>
    </button>
  );
});

/** The whole tile is the fader, and says which speaker it is of: the one chosen for it, or the one in use. Then a tap on
    the name brings up the others. */
export const Volume = memo(function Volume({ of, sound, devices, lying, t, run, fail, w, h }: Common & Inside & { of: Gadget | undefined; sound: Level | null; devices: Sounder[] | null; lying: boolean }) {
  const id = of?.id;
  const send = useCallback((percent: number) => api.volume(percent, id), [id]);
  const own = id === undefined ? null : sound?.speakers?.[id];
  const [volume, setVolume] = useLevel((id === undefined ? sound?.volume : own?.volume) ?? null, send, fail);
  const { all, now, sheet, open } = useSounders("output", devices, t, run);
  const silent = (id === undefined ? sound?.soundMuted : own?.muted) ?? false;
  const mine = id === undefined ? now : all.find((device) => device.id === id);
  const name = mine?.name ?? of?.name ?? (all.length > 0 ? t("unchosen") : null);
  const how = name ? naming(w, h, lying) : null;
  const Shape = mine ? SOUNDER[mine.shape] : Speaker;
  const Sign = silent ? VolumeX : Volume2;
  const says = of && devices && !mine ? t("unplugged") : silent ? t("silent") : undefined;
  const short = name ? shortly(name) : "";
  const key = how === "key" && !of && all.length > 1;
  // As tiles.css writes it. The name comes before its sign, and may take two lines where the tile is high.
  const room = (lying ? w * 0.7 - 24 : w - 12) - (key ? 30 : 0);
  const wide = widthOf(short) * 1.2 * within(14, lying ? h * 0.13 : w * 0.115, 20);
  const two = how === "key" && !lying && wide > room;
  const label = <>{wide + 24 <= room && <Shape size={18} aria-hidden="true" />}<span>{short}</span></>;
  return (
    <section className="sound" aria-label={[t("volume"), name].filter(Boolean).join(". ")}>
      <Fader name={t("volume")} less={t("down")} more={t("up")} level={volume} set={setVolume} says={says} lying={lying} hue={silent ? "stone" : "blue"}
        long={lying ? w : h} across={lying ? h : w} under={how ? short : undefined}>
        <div className="head">
          <button type="button" className="mute" aria-label={t(silent ? "sound" : "silence")} aria-pressed={silent} disabled={volume === null} onClick={() => { buzz(15); run(api.speakers(id)); }}>
            <Sign aria-hidden="true" />
            <strong>{volume ?? "–"}</strong>
          </button>
          {key
            ? <button type="button" className="whose" data-two={two ? "" : undefined} aria-label={`${t("outputNow")}: ${name}. ${t("change")}`} onClick={open}>{label}<ChevronsUpDown className="others" size={16} aria-hidden="true" /></button>
            : how && <span className="whose" data-two={two ? "" : undefined}>{label}</span>}
        </div>
      </Fader>
      {!of && sheet}
    </section>
  );
});

/** A key that turns the PC to one speaker or microphone, and stays down while that is in use. */
function One({ way, of, devices, t, run, w, h }: Inside & { way: Way; of: Gadget; devices: Sounder[] | null; t: T; run: Doing["run"] }) {
  const here = devices?.find((device) => device.id === of.id);
  const [wished, setWished] = useState(false);
  const on = here?.current ?? false;
  useEffect(() => setWished(false), [on]);
  useEffect(() => {
    if (!wished) return;
    const timer = setTimeout(() => setWished(false), 3000);
    return () => clearTimeout(timer);
  }, [wished]);
  const Shape = here ? SOUNDER[here.shape] : way === "input" ? Mic : Speaker;
  const gone = devices !== null && !here;
  const beside = w >= 180;
  const says = t(gone ? "unplugged" : on || wished ? "inUse" : "useIt");
  return (
    <button type="button" className="cap sounding" data-beside={beside ? "" : undefined} data-two={!beside && h >= 92 ? "" : undefined} disabled={gone} aria-pressed={on || wished} aria-label={`${here?.name ?? of.name}. ${says}`}
      onClick={() => { if (on) return; buzz(20); setWished(true); run(api.choose(way, of.id).catch((error: unknown) => { setWished(false); throw error; })); }}>
      <Shape aria-hidden="true" />
      <span><strong>{shortly(here?.name ?? of.name)}</strong>{(gone || (beside && h >= 84)) && <small>{says}</small>}</span>
    </button>
  );
}

/** The speakers or microphones of the PC, a key for each. A tile too small for all of them names the one in use, and a
    tap brings up the rest. */
export const Sounding = memo(function Sounding({ way, of, devices, t, run, w, h }: Common & Inside & { way: Way; of: Gadget | undefined; devices: Sounder[] | null }) {
  const { all, now, keys, sheet, open } = useSounders(way, devices, t, run);
  const WaySign = way === "input" ? Mic : Speaker;
  if (of) return <One key={of.id} way={way} of={of} devices={devices} t={t} run={run} w={w} h={h} />;
  if (all.length === 0) return <section className="blank"><WaySign aria-hidden="true" /><span>{devices ? t(`${way}None`) : t(way)}</span></section>;
  if (allFit(all.length, w, h)) return <section className="sounders" aria-label={t(way)}>{keys()}</section>;
  const Shape = now ? SOUNDER[now.shape] : WaySign;
  const name = now?.name ?? t("unchosen");
  const beside = w >= 180;
  return (
    <>
      <button type="button" className="cap sounding" data-beside={beside ? "" : undefined} data-two={!beside && h >= 92 ? "" : undefined} aria-label={`${t(`${way}Now`)}: ${name}. ${t("change")}`} onClick={open}>
        <Shape aria-hidden="true" />
        <span><strong>{shortly(name)}</strong></span>
        {beside && <ChevronsUpDown className="others" size={20} aria-hidden="true" />}
      </button>
      {sheet}
    </>
  );
});
