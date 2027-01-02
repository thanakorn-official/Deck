/** What has to do with time: the clock with its calendar, and what counts or rings on this device. */
import { Button, IconButton } from "@noah/ui";
import { AlarmClock, BellSlash, Calendar as CalendarSign, ChevronLeft, ChevronRight, RotateCcw } from "@noah/ui/signs";
import { memo, useEffect, useRef, useState } from "react";
import type { Program } from "../choice";
import { dayNames, firstDay, monthName, weeksOf } from "../month";
import type { Language } from "../words";
import { api } from "./api";
import { app } from "./app";
import { readyBell, ring } from "./bell";
import { useDialog } from "./dialog";
import { Fill, type Inside } from "./figures";
import { buzz, kept } from "./kept";
import type { Doing } from "./tile";
import { clockText, dayKey, isDue, left, recall, recallAlarm, recallWatch, remember, spent, tapped, tappedWatch, type Alarm as Set, type Timer as Count, type Watch } from "./timer";
import type { T } from "./words";

/** Wakes once a minute, on the minute. */
function useMinute(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setTimeout(() => setNow(new Date()), 60_020 - (Date.now() % 60_000));
    const back = () => { if (!document.hidden) setNow(new Date()); };
    document.addEventListener("visibilitychange", back);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", back); };
  }, [now]);
  return now;
}

/** One month, and the way to the others. The name of the month leads back to this one. */
function Days({ now, language, t }: { now: Date; language: Language; t: T }) {
  const [by, setBy] = useState(0);
  const shown = new Date(now.getFullYear(), now.getMonth() + by, 1);
  const [year, month] = [shown.getFullYear(), shown.getMonth()];
  const turn = (to: number) => { buzz(10); setBy(to); };
  return (
    <div className="days">
      <header>
        <IconButton name={t("monthBefore")} icon={ChevronLeft} onClick={() => turn(by - 1)} />
        <button type="button" aria-label={by ? t("monthNow") : undefined} disabled={by === 0} onClick={() => turn(0)}><strong aria-live="polite">{monthName(year, month, language)}</strong></button>
        <IconButton name={t("monthAfter")} icon={ChevronRight} onClick={() => turn(by + 1)} />
      </header>
      <table>
        <thead><tr>{dayNames(language).map(({ short, long }) => <th key={long} scope="col"><abbr title={long}>{short}</abbr></th>)}</tr></thead>
        <tbody>{weeksOf(year, month, firstDay(language)).map((week, index) => (
          <tr key={index}>{week.map((day, at) => <td key={at}>{day && <span aria-current={by === 0 && day === now.getDate() ? "date" : undefined}>{day}</span>}</td>)}</tr>
        ))}</tbody>
      </table>
    </div>
  );
}

export const Month = memo(function Month({ language, t, h }: Inside & { language: Language; t: T }) {
  return <section className="month" data-low={h < 250 ? "" : undefined}><Days now={useMinute()} language={language} t={t} /></section>;
});

export const Clock = memo(function Clock({ language, programs, t, run, w, h }: Inside & { language: Language; programs: Program[] | null; t: T; run: Doing["run"] }) {
  const now = useMinute();
  const { box, open, close, shut } = useDialog();
  const [seen, setSeen] = useState(false);
  const place = language === "th" ? "th-TH" : "en-GB";
  const day = now.toLocaleDateString(place, { weekday: "long" });
  const date = now.toLocaleDateString(place, { day: "numeric", month: "long" });
  return (
    <section className="clock" data-beside={w > h * 2.4 ? "" : undefined}>
      <strong>{now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</strong>
      <button type="button" className="cap date" aria-label={`${day} ${date}. ${t("openMonth")}`} onClick={() => { buzz(12); setSeen(true); open(); }}><b>{day}</b> <span>{date}</span></button>
      <dialog ref={box} className="month-sheet" aria-label={t("calendar")} onClick={shut} onClose={() => setSeen(false)}>
        {/* Made anew each time, so that it begins with this month. */}
        {seen && <Days now={now} language={language} t={t} />}
        <div className="ui-actions">
          <Button onClick={close}>{t("close")}</Button>
          {programs?.some(({ id }) => id === "calendar") && <Button kind="primary" icon={CalendarSign} onClick={() => { run(api.open("calendar", false)); close(); }}>{t("openCalendar")}</Button>}
        </div>
      </dialog>
    </section>
  );
});

/** Every digit as wide as the others, which the typeface does not have: else the time would shake as it runs. */
const Digits = ({ of }: { of: string }) => <strong className="digits" aria-label={of}>{[...of].map((sign, index) => <i key={index} data-digit={sign === ":" ? undefined : ""} aria-hidden="true">{sign}</i>)}</strong>;

export const Timer = memo(function Timer({ id, minutes, h, t }: { id: string; minutes: number; h: number; t: T }) {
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
  const fresh = timer.step === "still" && !begun;
  return (
    <section className="timer" data-step={timer.step}>
      <button type="button" className="cap" data-hue={begun ? "stone" : "gold"} data-long={ms >= 36e5 ? "" : undefined} onClick={() => { buzz(15); readyBell(); set(tapped(timer, full, Date.now())); }}>
        {/* It is wound up when it starts, and runs empty. */}
        <Fill percent={fresh ? 0 : timer.step === "over" ? 100 : (ms / full) * 100} up />
        <Digits of={clockText(ms)} />
        {h >= 72 && <span>{t(timer.step === "over" ? "over" : timer.step === "running" ? "stop" : begun ? "goOn" : "start")}</span>}
      </button>
      {begun && <button type="button" className="reset" aria-label={t("reset")} onClick={() => set({ step: "still", left: full })}><RotateCcw size={18} aria-hidden="true" /></button>}
    </section>
  );
});

/** How long it rings when nobody comes. */
const RINGS = 60_000;

/** Rings every day at its time, on each device that has the board open. `asleep` is a picture of it. */
export const Alarm = memo(function Alarm({ id, at, h, t, asleep }: { id: string; at: string; h: number; t: T; asleep: boolean }) {
  const key = `alarm-${id}`;
  const [alarm, setAlarm] = useState<Set>(() => recallAlarm(asleep ? null : kept.get(key)));
  const [since, setSince] = useState<number | null>(null);
  const latest = useRef(alarm);
  latest.current = alarm;
  const set = (next: Set) => { setAlarm(next); kept.set(key, JSON.stringify(next)); };
  const keep = useRef(set);
  keep.current = set;
  useEffect(() => {
    if (asleep || !alarm.on) return;
    const look = () => {
      const now = new Date();
      if (!isDue(at, now, latest.current.rung)) return;
      keep.current({ on: true, rung: dayKey(now) });
      setSince(Date.now());
    };
    look();
    const every = setInterval(look, 1000);
    return () => clearInterval(every);
  }, [asleep, alarm.on, at]);
  useEffect(() => {
    if (since === null) return;
    ring();
    const every = setInterval(() => { if (Date.now() - since < RINGS) ring(); else setSince(null); }, 2000);
    return () => clearInterval(every);
  }, [since]);
  // Better known now than in the morning.
  const [silent, setSilent] = useState(false);
  useEffect(() => {
    if (asleep || !alarm.on || !app?.silent) return;
    const ask = () => setSilent(app?.silent?.() ?? false);
    ask();
    const every = setInterval(ask, 5000);
    return () => { clearInterval(every); setSilent(false); };
  }, [asleep, alarm.on]);
  const rings = since !== null;
  const Sign = alarm.on && !silent ? AlarmClock : BellSlash;
  const says = t(rings ? "alarmStop" : !alarm.on ? "alarmOff" : silent ? "alarmSilent" : "alarmOn");
  return (
    <section className="timer" data-step={rings ? "over" : "still"}>
      <button type="button" className="cap" data-hue="gold" data-off={alarm.on ? undefined : ""} aria-label={`${t("alarm")} ${at}. ${says}`} onClick={() => {
        buzz(15);
        readyBell();
        if (rings) setSince(null); else set({ ...alarm, on: !alarm.on });
      }}>
        <Fill percent={rings ? 100 : 0} up />
        <Digits of={at} />
        {h >= 72 && <span><Sign size={18} aria-hidden="true" /> {says}</span>}
      </button>
    </section>
  );
});

export const Stopwatch = memo(function Stopwatch({ id, h, t }: { id: string; h: number; t: T }) {
  const key = `watch-${id}`;
  const [watch, setWatch] = useState<Watch>(() => recallWatch(kept.get(key)));
  const [now, setNow] = useState(() => Date.now());
  const set = (next: Watch) => { setNow(Date.now()); setWatch(next); kept.set(key, JSON.stringify(next)); };
  const runs = watch.since !== null;
  useEffect(() => {
    if (!runs) return;
    const every = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(every);
  }, [runs]);
  const ms = spent(watch, now);
  const begun = !runs && ms > 0;
  return (
    <section className="timer">
      <button type="button" className="cap" data-hue="stone" data-long={ms >= 36e5 ? "" : undefined} data-runs={runs ? "" : undefined} onClick={() => { buzz(15); set(tappedWatch(watch, Date.now())); }}>
        <Digits of={clockText(Math.floor(ms / 1000) * 1000)} />
        {h >= 72 && <span>{t(runs ? "stop" : begun ? "goOn" : "start")}</span>}
      </button>
      {begun && <button type="button" className="reset" aria-label={t("reset")} onClick={() => set({ since: null, spent: 0 })}><RotateCcw size={18} aria-hidden="true" /></button>}
    </section>
  );
});
