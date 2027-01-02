/** What is set by sliding a finger over its tile: the sound of the PC, and how bright its screen is. */
import { Minus, Plus, Sun, type Icon } from "@noah/ui/signs";
import { memo, useCallback, useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { api } from "./api";
import { Fill, meets, widthOf, within, type Hue, type Inside } from "./figures";
import { buzz } from "./kept";
import type { Common } from "./tile";

/** Sends the newest wish only, one at a time, however fast the finger moves. */
export function useLevel(known: number | null, send: (percent: number) => Promise<unknown>, fail: (error: unknown) => void) {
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
          await send(now);
        }
      } catch (error) { next.current = null; fail(error); }
      busy.current = false;
      // By then the PC's own answer has come.
      forget.current = window.setTimeout(() => setWish(null), 700);
    })();
  }, [send, fail]);
  return [wish ?? known, set] as const;
}

const STEP = 2;
/** One end of the fader. Held down it goes on by itself, until the finger starts to drag. */
function Step({ name, sign: Sign, change, dragged }: { name: string; sign: Icon; change: () => void; dragged: () => boolean }) {
  const timer = useRef<number | undefined>(undefined);
  const went = useRef(false);
  const latest = useRef(change);
  latest.current = change;
  const stop = () => clearTimeout(timer.current);
  useEffect(() => stop, []);
  const start = (event: PointerEvent) => {
    went.current = false;
    if (event.button) return;
    const again = () => {
      if (dragged()) return;
      went.current = true;
      latest.current();
      timer.current = window.setTimeout(again, 90);
    };
    timer.current = window.setTimeout(again, 400);
  };
  return (
    <button type="button" className="step" aria-label={name} onPointerDown={start} onPointerUp={stop} onPointerCancel={stop} onPointerLeave={stop}
      onContextMenu={(event) => event.preventDefault()} onClick={() => { if (went.current) return; buzz(12); latest.current(); }}><Sign aria-hidden="true" /></button>
  );
}

/** All of it takes the finger. The level follows it from where it was, so that a touch at the top is never suddenly loud
    or bright. */
export function Fader({ name, less, more, level, set, says, lying, hue, long, across, under = "", children }: {
  name: string; less: string; more: string; level: number | null; set: (percent: number) => void;
  /** What is to be known besides the level. */
  says?: string | undefined;
  lying: boolean; hue: Hue; /** The pixels from empty to full, and across. */ long: number; across: number; /** What is written below the figure. */ under?: string | undefined; children: ReactNode;
}) {
  const drag = useRef<{ x: number; y: number; from: number; on: boolean } | null>(null);
  const dragged = useRef(false);
  // The edge of the level leaves out its own figure, as tiles.css places that.
  const mark = (share: number) => within(20, share, 44);
  const through = lying
    ? meets(((level ?? 0) / 100) * long, [20, Math.max(32 + mark(across * 0.3) + within(24, across * 0.42, 80) * 1.25, under ? 66 + widthOf(under) * within(14, across * 0.13, 20) : 0)])
    : meets((1 - (level ?? 0) / 100) * long, [long * 0.06, long * 0.06 + mark(Math.min(across * 0.24, long * 0.18)) + within(24, Math.min(across * 0.36, long * 0.22), 80) * 1.15 + (under ? 48 : 0)]);
  const by = (step: number) => () => { if (level !== null) set(level + step); };
  return (
    <div className="fader" data-hue={hue} data-lying={lying ? "" : undefined}
      onPointerDown={(event) => { dragged.current = false; if (level !== null && !event.button) drag.current = { x: event.clientX, y: event.clientY, from: level, on: false }; }}
      onPointerMove={(event) => {
        const start = drag.current;
        if (!start) return;
        const far = lying ? event.clientX - start.x : start.y - event.clientY;
        if (start.on) { set(start.from + (far / long) * 100); return; }
        // A finger that goes the other way turns the page, so nothing changes before it is clear where it goes.
        if (Math.abs(far) < 6) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        dragged.current = true;
        drag.current = { x: event.clientX, y: event.clientY, from: start.from, on: true };
      }}
      onPointerUp={() => { drag.current = null; }}
      onPointerCancel={() => { drag.current = null; }}
      onClickCapture={(event) => { if (dragged.current) { event.stopPropagation(); event.preventDefault(); } }}>
      <div className="level" role="slider" tabIndex={0} aria-label={name} aria-orientation={lying ? "horizontal" : "vertical"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={level ?? 0}
        aria-valuetext={says}
        onKeyDown={(event) => {
          const step = { ArrowUp: STEP, ArrowRight: STEP, ArrowDown: -STEP, ArrowLeft: -STEP }[event.key];
          if (step && level !== null) { event.preventDefault(); set(level + step); }
        }}><Fill percent={level ?? 0} up={!lying} plain={through} /></div>
      {children}
      {/* Both at the same end: what lies between them and the figure is free, and the level is mostly there. */}
      <div className="steps">
        <Step name={less} sign={Minus} change={by(-STEP)} dragged={() => dragged.current} />
        <Step name={more} sign={Plus} change={by(STEP)} dragged={() => dragged.current} />
      </div>
    </div>
  );
}

export const Brightness = memo(function Brightness({ percent, lying, t, fail, w, h }: Common & Inside & { percent: number | null; lying: boolean }) {
  const [level, set] = useLevel(percent, api.brightness, fail);
  if (level === null) return <section className="blank"><Sun aria-hidden="true" /><span>{t("brightnessNone")}</span></section>;
  return (
    <section className="sound" aria-label={t("brightness")}>
      <Fader name={t("brightness")} less={t("darker")} more={t("brighter")} level={level} set={set} lying={lying} hue="gold" long={lying ? w : h} across={lying ? h : w}>
        <span className="mute"><Sun aria-hidden="true" /><strong>{level}</strong></span>
      </Fader>
    </section>
  );
});
