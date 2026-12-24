/** The panel on a phone or tablet: the microphone, the sound, and the buttons chosen on the PC. */
import { Button, IconButton, Logo, Meters } from "@noah/ui";
import { Coffee, Maximize, Mic, MicOff, Minus, Plus, SunMoon, Volume2, VolumeX } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { Picture } from "../icons";
import { failures, isFailure, translator, type Language } from "../words";
import { api, deviceName, Refusal, type Layout, type Plan, type State } from "./api";
import { fullest, limitName, resetText } from "./usage";

const texts = {
  th: {
    live: "ไมค์เปิดอยู่", muted: "ปิดไมค์แล้ว", mic: "ไมค์", none: "คอมไม่มีไมค์", toMute: "แตะเพื่อปิด", toLive: "แตะเพื่อเปิด",
    volume: "เสียง", up: "เพิ่มเสียง", down: "ลดเสียง", silence: "ปิดเสียง", sound: "เปิดเสียง", silent: "ปิดเสียงอยู่",
    usage: "การใช้ AI", close: "ปิด", theme: "สลับธีมสว่างและมืด", awake: "เปิดหน้าจอค้างไว้", full: "เต็มจอ",
    awakeOn: "หน้าจอจะเปิดค้างไว้", awakeOff: "หน้าจอจะดับเองตามปกติ",
    offline: "ต่อกับคอมไม่ได้", offlineHint: "เช็กสาย USB หรือ Wi-Fi และเปิด Deck บนคอม แล้วหน้านี้จะต่อเอง",
    unpaired: "เครื่องนี้ยังไม่ได้จับคู่", unpairedHint: "เปิด Deck บนคอม กด \"เพิ่มเครื่องผ่าน Wi-Fi\" แล้วสแกน QR ที่ขึ้นมา",
    code: "QR นี้ใช้ไม่ได้แล้ว", codeHint: "แต่ละ QR ใช้ได้ครั้งเดียวภายใน 5 นาที สร้างใหม่บนคอมแล้วสแกนอีกครั้ง",
    gone: "ปุ่มนี้ถูกลบไปแล้ว",
  },
  en: {
    live: "Microphone on", muted: "Muted", mic: "Microphone", none: "The PC has no microphone", toMute: "Tap to mute", toLive: "Tap to unmute",
    volume: "Sound", up: "Louder", down: "Quieter", silence: "Mute sound", sound: "Unmute sound", silent: "Muted",
    usage: "AI usage", close: "Close", theme: "Switch between light and dark", awake: "Keep the screen on", full: "Full screen",
    awakeOn: "The screen stays on", awakeOff: "The screen turns off as usual",
    offline: "Cannot reach the PC", offlineHint: "Check the USB cable or Wi-Fi, and open Deck on the PC. This page reconnects by itself.",
    unpaired: "This device is not paired", unpairedHint: "Open Deck on the PC, press \"Add a device over Wi-Fi\" and scan the QR code.",
    code: "This QR code no longer works", codeHint: "Each code works once, within 5 minutes. Make a new one on the PC and scan again.",
    gone: "This button was removed",
  },
};
type T = ReturnType<typeof translator<keyof (typeof texts)["en"]>>;
type Trouble = "offline" | "unpaired" | "code";
const EVERY = 1000;
const STEP = 2;

const kept = {
  get(key: string) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key: string, value: string) { try { localStorage.setItem(key, value); } catch { /* private mode: it is just not remembered */ } },
};
const buzz = (ms: number) => { navigator.vibrate?.(ms); };

function MicKey({ muted, t, press }: { muted: boolean | null; t: T; press: () => void }) {
  const state = muted === null ? "none" : muted ? "off" : "on";
  const text = muted === null ? t("none") : t(muted ? "muted" : "live");
  return (
    <button type="button" className="mic" data-state={state} disabled={muted === null} aria-label={muted === null ? text : `${text} ${t(muted ? "toLive" : "toMute")}`}
      // On touch, not on letting go: a word should not slip out meanwhile.
      onPointerDown={(event) => { if (event.button === 0) { buzz(30); press(); } }}
      onKeyDown={(event) => { if (!event.repeat && (event.key === "Enter" || event.key === " ")) press(); }}>
      {state === "on" ? <Mic strokeWidth={1.6} aria-hidden="true" /> : <MicOff strokeWidth={1.6} aria-hidden="true" />}
      <strong>{text}</strong>
      {muted !== null && <span>{t(muted ? "toLive" : "toMute")}</span>}
    </button>
  );
}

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
      forget.current = window.setTimeout(() => setWish(null), EVERY + 300);
    })();
  }, [fail]);
  return [wish ?? known, set] as const;
}

function Step({ name, icon, change }: { name: string; icon: typeof Plus; change: () => void }) {
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef(change);
  latest.current = change;
  const stop = () => clearTimeout(timer.current);
  useEffect(() => stop, []);
  const start = (event: PointerEvent) => {
    if (event.button) return;
    buzz(12);
    latest.current();
    const again = () => { latest.current(); timer.current = window.setTimeout(again, 90); };
    timer.current = window.setTimeout(again, 400);
  };
  const Icon = icon;
  return (
    <button type="button" className="tile step" aria-label={name} onPointerDown={start} onPointerUp={stop} onPointerCancel={stop} onPointerLeave={stop}
      onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") latest.current(); }}><Icon aria-hidden="true" /></button>
  );
}

function Sound({ sound, t, run, fail }: { sound: State["sound"] | undefined; t: T; run: (work: Promise<unknown>) => void; fail: (error: unknown) => void }) {
  const [volume, setVolume] = useVolume(sound?.volume ?? null, fail);
  const track = useRef<HTMLDivElement>(null);
  const silent = sound?.soundMuted ?? false;
  const drag = (event: PointerEvent) => {
    const bar = track.current?.getBoundingClientRect();
    if (bar && event.currentTarget.hasPointerCapture(event.pointerId)) setVolume(((bar.bottom - event.clientY) / bar.height) * 100);
  };
  return (
    <section className="sound" aria-label={t("volume")}>
      <Step name={t("up")} icon={Plus} change={() => volume !== null && setVolume(volume + STEP)} />
      <div className="level">
        <button type="button" aria-label={t(silent ? "sound" : "silence")} disabled={volume === null} onClick={() => { buzz(15); run(api.speakers()); }}>
          {silent ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
          <strong>{volume ?? "–"}</strong>
          {silent && <small>{t("silent")}</small>}
        </button>
        <div className="slider" role="slider" tabIndex={0} aria-label={t("volume")} aria-orientation="vertical" aria-valuemin={0} aria-valuemax={100} aria-valuenow={volume ?? 0}
          onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); drag(event); }} onPointerMove={drag}
          onKeyDown={(event) => {
            const by = { ArrowUp: STEP, ArrowRight: STEP, ArrowDown: -STEP, ArrowLeft: -STEP }[event.key];
            if (by && volume !== null) { event.preventDefault(); setVolume(volume + by); }
          }}>
          <div ref={track} data-silent={silent ? "" : undefined}><span style={{ height: `${volume ?? 0}%` }} /></div>
        </div>
      </div>
      <Step name={t("down")} icon={Minus} change={() => volume !== null && setVolume(volume - STEP)} />
    </section>
  );
}

function Limits({ dialog, plans, language, t }: { dialog: RefObject<HTMLDialogElement | null>; plans: readonly Plan[]; language: Language; t: T }) {
  const close = () => dialog.current?.close();
  return (
    <dialog ref={dialog} aria-label={t("usage")} onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
      {plans.filter((plan) => plan.limits.length > 0).map((plan) => (
        <section key={plan.id}>
          <h2><Logo of={plan.id} name={plan.name} size={22} />{plan.name}</h2>
          <Meters items={plan.limits.map((limit) => ({ name: limitName(limit, language), percent: limit.usedPercent, note: resetText(limit.resetsAt, Date.now(), language) }))} />
        </section>
      ))}
      <Button onClick={close}>{t("close")}</Button>
    </dialog>
  );
}

function useAwake() {
  const can = "wakeLock" in navigator;
  const [on, setOn] = useState(() => kept.get("awake") !== "no");
  useEffect(() => {
    if (!can || !on) return;
    let lock: WakeLockSentinel | null = null;
    let over = false;
    const take = () => {
      if (document.hidden) return;
      // Refused while the battery is low.
      navigator.wakeLock.request("screen").then((got) => { if (over) void got.release(); else lock = got; }, () => {});
    };
    take();
    document.addEventListener("visibilitychange", take);
    return () => { over = true; document.removeEventListener("visibilitychange", take); void lock?.release(); };
  }, [can, on]);
  return [can, on, (value: boolean) => { kept.set("awake", value ? "yes" : "no"); setOn(value); }] as const;
}

function useTheme() {
  const [theme, setTheme] = useState(() => kept.get("theme"));
  useEffect(() => { if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme; }, [theme]);
  return () => {
    const dark = theme ? theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    const next = dark ? "light" : "dark";
    kept.set("theme", next);
    setTheme(next);
  };
}

export function Phone() {
  const [layout, setLayout] = useState<Layout | null>(null);
  const [state, setState] = useState<State | null>(null);
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const [notice, setNotice] = useState("");
  const [canStayAwake, awake, setAwake] = useAwake();
  const switchTheme = useTheme();
  const limits = useRef<HTMLDialogElement>(null);
  const revision = useRef(0);
  const language = layout?.language ?? (navigator.language.startsWith("th") ? "th" : "en");
  const t = translator(texts, language);

  const look = useCallback(async () => {
    try {
      const now = await api.state();
      if (now.revision !== revision.current) {
        const newer = await api.layout();
        revision.current = newer.revision;
        setLayout(newer);
      }
      setState(now);
      setTrouble(null);
    } catch (error) {
      const unpaired = error instanceof Refusal && error.status === 401;
      // A used code says more than that the device is not paired.
      setTrouble((before) => (unpaired ? (before === "code" ? "code" : "unpaired") : "offline"));
    }
  }, []);

  useEffect(() => {
    let timer: number | undefined;
    let over = false;
    const loop = async () => {
      if (!document.hidden) await look();
      if (!over) timer = window.setTimeout(loop, EVERY);
    };
    const begin = async () => {
      const code = location.hash.slice(1);
      if (code) {
        // Out of the address before anything else, so it does not stay in the history.
        history.replaceState(null, "", "/");
        await api.pair(code, deviceName(navigator.userAgent, navigator.maxTouchPoints)).catch((error: unknown) => {
          if (error instanceof Refusal) setTrouble("code");
        });
      }
      void loop();
    };
    void begin();
    const back = () => { if (!document.hidden) void look(); };
    document.addEventListener("visibilitychange", back);
    return () => { over = true; clearTimeout(timer); document.removeEventListener("visibilitychange", back); };
  }, [look]);

  useEffect(() => { document.documentElement.lang = language; }, [language]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  const fail = useCallback((error: unknown) => {
    if (!(error instanceof Refusal)) setTrouble("offline");
    else if (error.status === 401) setTrouble("unpaired");
    else if (isFailure(error.reason)) setNotice(failures[language][error.reason]);
    else setNotice(translator(texts, language)(error.reason === "gone" ? "gone" : "offline"));
  }, [language]);
  const run = useCallback((work: Promise<unknown>) => { void work.then(look, fail); }, [look, fail]);

  if (!layout || trouble === "unpaired" || trouble === "code") {
    if (!trouble) return null;
    return <main className="alone"><h1>{t(trouble)}</h1><p>{t(`${trouble}Hint`)}</p></main>;
  }

  const plans = fullest(state?.usage ?? null);
  return (
    <>
      <header>
        <h1>Deck</h1>
        {plans.length > 0 && (
          <button type="button" className="usage" aria-label={`${t("usage")} ${plans.map((plan) => `${plan.name} ${plan.percent}%`).join(" ")}`} onClick={() => limits.current?.showModal()}>
            {plans.map((plan) => (
              <span key={plan.id} data-full={plan.percent >= 90 ? "" : undefined}>
                <span><Logo of={plan.id} name={plan.name} size={14} />{plan.name}</span><b>{plan.percent}%</b><span className="ui-track"><span style={{ width: `${plan.percent}%` }} /></span>
              </span>
            ))}
          </button>
        )}
        <span className="tools">
          {document.fullscreenEnabled && !matchMedia("(display-mode: fullscreen)").matches && (
            <IconButton name={t("full")} icon={Maximize} onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())} />
          )}
          <IconButton name={t("theme")} icon={SunMoon} onClick={switchTheme} />
          {canStayAwake && <IconButton name={t("awake")} icon={Coffee} aria-pressed={awake} onClick={() => { setAwake(!awake); setNotice(t(awake ? "awakeOff" : "awakeOn")); }} />}
        </span>
      </header>
      <main data-offline={trouble ? "" : undefined} inert={trouble !== null}>
        <MicKey muted={state?.sound.micMuted ?? null} t={t} press={() => run(api.mic())} />
        <Sound sound={state?.sound} t={t} run={run} fail={fail} />
        <section className="buttons">
          {layout.buttons.map((button) => (
            <button key={button.id} type="button" className="tile" onClick={() => { buzz(15); run(api.press(button.id)); }}>
              <Picture name={button.icon} /><span>{button.label}</span>
            </button>
          ))}
        </section>
      </main>
      <Limits dialog={limits} plans={state?.usage ?? []} language={language} t={t} />
      <div className="notice" role="status">{trouble ? <><strong>{t(trouble)}</strong> {t(`${trouble}Hint`)}</> : notice}</div>
    </>
  );
}
