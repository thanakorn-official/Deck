/** What one widget shows and what a button does. What is only picked from a few is on the panel at once; a button is
    kept when "Save" is pressed, because half of one is of no use. */
import { Actions, Button, Choice, Dialog, Field, Form, Hint, IconButton, Keys, Logo, Note, Page, Problem, Switch } from "@noah/ui";
import { AppWindow, FolderOpen, Trash2, X } from "@noah/ui/signs";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { EVERY_BATTERY, limitKey, limitName, PARTS, shortly, THIS_PC, type Device, type Gadget, type Part, type Plan, type Program, type Sounders, type Way } from "../choice";
import { ICON_NAMES, isIcon, OWN, Picture } from "../icons";
import { cap, MODIFIERS, parse, pressed, write, type Combination } from "../keys";
import { PROGRAMS } from "../programs";
import { failures, isFailure, type Language } from "../words";
import { api, type Action, type App, type Page as Sheet, type Tile } from "./api";
import type { T } from "./i18n";
import { finished, lacking, timeOf, type Lack } from "./kinds";
import { useLogo, useOwn } from "./Look";

const ACTIONS = ["keys", "launch", "url", "program", "power", "lock"] as const;
const POWERS = ["screenOff", "sleep", "restart", "shutDown"] as const;
const MOST_LETTERS = 600;
/** Keys that many keyboards lack, or that Windows takes before this window sees them. */
const SPECIAL = ["MediaTrackPrevious", "MediaPlayPause", "MediaTrackNext", "PrintScreen"] as const;
const MINUTES = [5, 10, 25, 45] as const;
const LONGEST = 600;
/** What is chosen with buttons cannot take the keyboard by itself when it is lacking, as a field does. */
const CHOOSERS: Partial<Record<Lack, string>> = { keys: ".keys button", path: ".app-pick :is(input, button)", program: ".programs button" };

function empty(type: Action["type"]): Action {
  switch (type) {
    case "keys": return { type, keys: "" };
    case "launch": return { type, path: "", args: "" };
    case "url": return { type, url: "" };
    case "program": return { type, id: "" };
    case "power": return { type, what: "screenOff" };
    case "lock": return { type };
  }
}

/** Some of a few, or one of them, as buttons side by side. */
function Picks({ label, picture, children }: { label: string; picture?: ReactNode; children: ReactNode }) {
  return <fieldset className="picks"><legend>{picture}{label}</legend>{children}</fieldset>;
}

function Combo({ keys, wrong, t, onChange }: { keys: string; wrong: boolean; t: T; onChange: (keys: string) => void }) {
  // Held keys alone are no combination yet, but must not be forgotten while the key is being chosen.
  const [now, setNow] = useState<Combination>(() => parse(keys));
  const [recording, setRecording] = useState(false);
  const set = (next: Combination) => { setNow(next); onChange(write(next)); };
  useEffect(() => {
    if (!recording) return;
    const down = (event: KeyboardEvent) => {
      event.preventDefault();
      const next = pressed(event);
      if (next) { setNow(next); onChange(write(next)); setRecording(false); }
    };
    const stop = () => setRecording(false);
    window.addEventListener("keydown", down, true);
    window.addEventListener("blur", stop);
    return () => { window.removeEventListener("keydown", down, true); window.removeEventListener("blur", stop); };
  }, [recording, onChange]);
  const special = SPECIAL.find((name) => name === now.key);
  return (
    <div className="combo">
      <div className="keys" data-recording={recording ? "" : undefined} data-wrong={wrong ? "" : undefined}>
        {recording ? <p role="status">{t("record")}</p>
          : now.key ? <Keys keys={[...now.held.map(cap), special ? t(special) : cap(now.key)]} /> : <p>{t("noKey")}</p>}
        {recording ? <IconButton kind="quiet" name={t("cancel")} icon={X} onClick={() => setRecording(false)} /> : <Button small onClick={() => setRecording(true)}>{t("recordStart")}</Button>}
      </div>
      {wrong && !recording && <p className="ui-field-needed" role="alert">{t("lack.keys")}</p>}
      <Picks label={t("heldKeys")}>
        {MODIFIERS.map((name) => {
          const held = now.held.includes(name);
          return <Button small key={name} aria-pressed={held} onClick={() => set({ ...now, held: held ? now.held.filter((other) => other !== name) : [...now.held, name] })}>{cap(name)}</Button>;
        })}
      </Picks>
      <Picks label={t("media")}>{SPECIAL.map((name) => <Button small key={name} aria-pressed={now.key === name} onClick={() => set({ ...now, key: name })}>{t(name)}</Button>)}</Picks>
    </div>
  );
}

function NoahProgram({ id, wrong, t, onPick }: { id: string; wrong: boolean; t: T; onPick: (id: string, name: string) => void }) {
  const choices = useChoices();
  if (!choices) return null;
  const programs = known(choices.programs);
  if (programs.length === 0) return <Hint>{t("noahNone")}</Hint>;
  return (
    <div className="programs">
      <Picks label={t("whichProgram")}>{programs.map((program) => <Button small key={program.id} aria-pressed={program.id === id} onClick={() => onPick(program.id, program.name)}>{program.name}</Button>)}</Picks>
      {wrong && <p className="ui-field-needed" role="alert">{t("lack.program")}</p>}
    </div>
  );
}

/** Its picture is taken out of the program once it is seen: there can be hundreds. */
function AppLogo({ path }: { path: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const watch = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) { setSeen(true); watch.disconnect(); } });
    if (box.current) watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  const logo = useLogo(seen ? path : null);
  return <span ref={box} className="app-logo">{logo ? <img src={logo} alt="" draggable={false} /> : <AppWindow size={22} aria-hidden="true" />}</span>;
}

/** A program out of the Start menu, found by a few letters, or any other file. */
function AppPick({ path, wrong, t, onPick }: { path: string; wrong: boolean; t: T; onPick: (path: string, name: string) => void }) {
  const [apps, setApps] = useState<App[] | null>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(!path);
  useEffect(() => { void api.apps().then(setApps, () => setApps([])); }, []);
  const found = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return (apps ?? []).filter(({ name }) => words.every((word) => name.toLowerCase().includes(word)));
  }, [apps, query]);
  const take = (path: string, name: string) => { onPick(path, name); setOpen(false); setQuery(""); };
  const file = () => void api.chooseFile().then((chosen) => { if (chosen) take(chosen, (/([^\\/]+?)(\.\w+)?$/.exec(chosen) ?? [])[1] ?? ""); });
  if (!open && path) {
    const app = apps?.find((one) => one.path === path);
    return (
      <div className="app-pick">
        <div className="app-chosen"><AppLogo path={path} /><span><strong>{app?.name ?? path.split(/[\\/]/).pop()}</strong>{!app && <small>{path}</small>}</span><Button small onClick={() => setOpen(true)}>{t("changeApp")}</Button></div>
      </div>
    );
  }
  return (
    <div className="app-pick">
      <Field label={t("findApp")} type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
      <div className="apps" role="group" aria-label={t("findApp")}>
        {found.map((app) => <button key={app.path} type="button" aria-pressed={app.path === path} onClick={() => take(app.path, app.name)}><AppLogo path={app.path} /><span>{app.name}</span></button>)}
        {apps && found.length === 0 && <Hint>{t("noApp")}</Hint>}
      </div>
      {wrong && <p className="ui-field-needed" role="alert">{t("lack.path")}</p>}
      <Actions><Button small icon={FolderOpen} onClick={file}>{t("otherFile")}</Button></Actions>
    </div>
  );
}

type ButtonTile = Extract<Tile, { kind: "button" }>;

function ButtonFields({ draft, before, tried, language, t, change }: {
  draft: ButtonTile; before: Action | null; tried: boolean; language: Language; t: T; change: (part: Partial<ButtonTile>) => void;
}) {
  const [came, setCame] = useState<{ ok: boolean; text: string } | null>(null);
  const { action } = draft;
  const lack = tried ? lacking(draft) : null;
  const act = (next: Action) => {
    setCame(null);
    // A program is known by its own picture, unless another one was chosen for it.
    const wears = next.type === "launch" || next.type === "program";
    const icon = wears ? (draft.icon === "star" && next.type !== action.type ? OWN : draft.icon) : draft.icon === OWN ? "star" : draft.icon;
    change({ action: next, icon });
  };
  /** The name it got from a program goes again when another one is chosen. */
  const given = useRef("");
  const named = (name: string): Partial<ButtonTile> => {
    if (draft.label && draft.label !== given.current) return {};
    given.current = name.slice(0, 40);
    return { label: given.current };
  };
  const own = useOwn(useMemo(() => ({ ...draft, icon: OWN }), [draft]));
  const wears = action.type === "launch" || action.type === "program";
  const attempt = () => void api.tryAction((finished(draft) as ButtonTile).action).then(
    () => setCame({ ok: true, text: t("tried") }),
    (error: unknown) => setCame({ ok: false, text: failures[language][isFailure(error) ? error : "refused"] }),
  );
  // Nobody wants to try out how the PC is shut down.
  const toTry = lacking({ ...draft, label: "-" }) === null && (action.type !== "power" || action.what === "screenOff");
  return (
    <>
      <Choice label={t("does")} value={action.type} options={ACTIONS.map((kind) => [kind, t(kind)] as const)} onPick={(kind) => act(kind === before?.type ? before : empty(kind))} />
      {action.type === "keys" && <Combo keys={action.keys} wrong={lack === "keys"} t={t} onChange={(keys) => act({ type: "keys", keys })} />}
      {action.type === "launch" && <>
        <AppPick path={action.path} wrong={lack === "path"} t={t} onPick={(path, name) => { setCame(null); change({ action: { type: "launch", path, args: "" }, ...named(name) }); }} />
        {/* What comes from the Start menu is opened by Windows, which hands nothing on. */}
        {!action.path.startsWith("shell:") && <Field label={t("args")} value={action.args} onChange={(event) => act({ ...action, args: event.target.value })} />}
      </>}
      {action.type === "url" && <Field label={t("address")} needed={t("lack.url")} inputMode="url" placeholder="youtube.com" value={action.url} onChange={(event) => act({ type: "url", url: event.target.value })} />}
      {action.type === "program" && <NoahProgram id={action.id} wrong={lack === "program"} t={t} onPick={(id, name) => { setCame(null); change({ action: { type: "program", id }, ...named(name) }); }} />}
      {action.type === "power" && <Choice label={t("powerWhat")} value={action.what} options={POWERS.map((what) => [what, t(`ready.${what}`)] as const)} onPick={(what) => act({ type: "power", what })} />}
      {action.type === "power" && action.what !== "screenOff" && <Hint>{t("powerHint")}</Hint>}
      {action.type === "lock" && <Hint>{t("lockHint")}</Hint>}
      {toTry && <Actions><Button small onClick={attempt}>{t("try")}</Button>{came?.ok && <Hint role="status">{came.text}</Hint>}</Actions>}
      {came && !came.ok && <Problem close={{ name: t("close"), run: () => setCame(null) }}>{came.text}</Problem>}
      <Field label={t("label")} needed={t("lack.label")} value={draft.label} maxLength={40} onChange={(event) => change({ label: event.target.value })} />
      <fieldset className="icons">
        <legend>{t("icon")}</legend>
        {wears && <button type="button" aria-label={t("icon.own")} title={t("icon.own")} aria-pressed={draft.icon === OWN} onClick={() => change({ icon: OWN })}><Picture name={OWN} own={own} size={26} /></button>}
        {ICON_NAMES.map((name) => <button key={name} type="button" aria-label={t(`icon.${name}`)} title={t(`icon.${name}`)} aria-pressed={draft.icon === name} onClick={() => change({ icon: name })}><Picture name={name} size={20} /></button>)}
      </fieldset>
      <Field label={t("emoji")} value={isIcon(draft.icon) || draft.icon === OWN ? "" : draft.icon} maxLength={8} onChange={(event) => change({ icon: event.target.value.trim() || "star" })} />
    </>
  );
}

type Pick = (part: Partial<Tile>) => void;
const flip = <V,>(all: readonly V[], one: V): V[] => (all.includes(one) ? all.filter((other) => other !== one) : [...all, one]);

/** What there is on this PC to choose from. NOAH takes a while to ask every AI, so it is asked again until it answers. */
function useChoices() {
  const [choices, setChoices] = useState<{ usage: Plan[] | null; batteries: Device[] | null; devices: Sounders; programs: Program[] } | null>(null);
  useEffect(() => {
    const ask = () => void api.choices().then(setChoices, () => {});
    ask();
    const timer = setInterval(ask, 3000);
    return () => clearInterval(timer);
  }, []);
  return choices;
}

/** Those of NOAH's programs that are on this PC, by their names. */
const known = (programs: readonly Program[]) => programs.flatMap(({ id }) => { const program = PROGRAMS[id]; return program ? [{ id, name: program.name }] : []; });

function ProgramFields({ of, t, pick }: { of: string[]; t: T; pick: Pick }) {
  const choices = useChoices();
  if (!choices) return null;
  const all = known(choices.programs);
  if (all.length === 0) return <Hint>{t("noahNone")}</Hint>;
  return (
    <Picks label={t("whichPrograms")}>
      <Button small aria-pressed={of.length === 0} onClick={() => pick({ of: [] })}>{t("everyProgram")}</Button>
      {all.map(({ id, name }) => <Button small key={id} aria-pressed={of.includes(id)} onClick={() => pick({ of: flip(of, id) })}>{name}</Button>)}
    </Picks>
  );
}

function PartFields({ parts, t, pick }: { parts: Part[]; t: T; pick: Pick }) {
  return (
    <Picks label={t("shows")}>
      {PARTS.map((part) => {
        const on = parts.includes(part);
        // In the order they are listed, whichever was pressed first. One has to stay.
        return <Button small key={part} aria-pressed={on} disabled={on && parts.length === 1} onClick={() => { const next = flip(parts, part); pick({ parts: PARTS.filter((one) => next.includes(one)) }); }}>{t(`part.${part}`)}</Button>;
      })}
    </Picks>
  );
}

function BatteryFields({ of, t, pick }: { of: string[]; t: T; pick: Pick }) {
  const choices = useChoices();
  const devices = (choices?.batteries ?? []).filter((device) => device.kind !== "laptop");
  const every = of.includes(EVERY_BATTERY);
  const here = [{ id: THIS_PC, name: t("thisPc") }, ...devices];
  const chosen = every ? [] : of;
  // Chosen earlier, and not here now.
  const lost = chosen.filter((id) => here.every((device) => device.id !== id));
  const set = (next: string[]) => pick({ of: next.length > 0 ? next : [EVERY_BATTERY] });
  return (
    <>
      <Picks label={t("whichBattery")}>
        <Button small aria-pressed={every} onClick={() => pick({ of: [EVERY_BATTERY] })}>{t("everyBattery")}</Button>
        {here.map(({ id, name }) => <Button small key={id} aria-pressed={chosen.includes(id)} onClick={() => set(flip(chosen, id))}>{name}</Button>)}
        {lost.map((id) => <Button small key={id} aria-pressed onClick={() => set(flip(chosen, id))}>{t("lostBattery")}</Button>)}
      </Picks>
      {choices && !choices.batteries && <Hint>{t("batteryAway")}</Hint>}
    </>
  );
}

function UsageFields({ of, language, t, pick }: { of: string[]; language: Language; t: T; pick: Pick }) {
  const choices = useChoices();
  const plans = (choices?.usage ?? []).filter((plan) => plan.limits.length > 0);
  return (
    <>
      <Picks label={t("whichPlans")}><Button small aria-pressed={of.length === 0} onClick={() => pick({ of: [] })}>{t("everyPlan")}</Button></Picks>
      {plans.map((plan) => (
        <Picks key={plan.id} label={plan.name} picture={<Logo of={plan.id} name={plan.name} size={18} />}>
          <Button small aria-pressed={of.includes(plan.id)} onClick={() => pick({ of: flip(of, plan.id) })}>{t("fullest")}</Button>
          {plan.limits.map((limit) => {
            const key = limitKey(plan, limit);
            return <Button small key={key} aria-pressed={of.includes(key)} onClick={() => pick({ of: flip(of, key) })}>{limitName(limit, language)}</Button>;
          })}
        </Picks>
      ))}
      {choices && plans.length === 0 && <Hint>{t(choices.usage ? "usageNone" : "usageAway")}</Hint>}
    </>
  );
}

/** Which speaker or microphone a tile belongs to. The name is kept too, for while it is unplugged. */
function GadgetFields({ of, way, kind, t, pick }: { of: Gadget | undefined; way: Way; kind: "mic" | "volume" | Way; t: T; pick: Pick }) {
  const choices = useChoices();
  if (!choices) return null;
  const here: Gadget[] = choices.devices[way].map(({ id, name }) => ({ id, name }));
  const all = of && here.every(({ id }) => id !== of.id) ? [...here, of] : here;
  /** It is for the one in use, whichever that is, until it is given one of its own. */
  const follows = kind === "mic" || kind === "volume";
  const same = (name: string) => all.filter((one) => shortly(one.name) === shortly(name)).length > 1;
  return (
    <>
      <Picks label={t(way === "input" ? "whichMic" : "whichSpeaker")}>
        <Button small aria-pressed={!of} onClick={() => pick({ of: undefined })}>{t(follows ? "theOneInUse" : "chooseThere")}</Button>
        {all.map(({ id, name }) => <Button small key={id} aria-pressed={of?.id === id} title={name} onClick={() => pick({ of: { id, name } })}>{same(name) ? name : shortly(name)}</Button>)}
      </Picks>
      <Hint>{t(follows ? `${kind}${of ? "Own" : "Any"}` : of ? "gadgetOwn" : "gadgetAny")}</Hint>
    </>
  );
}

/** Typed and not picked: the browser's own field for a time follows the country of Windows, and not every one has 24 hours. */
function AlarmFields({ at, t, pick }: { at: string; t: T; pick: Pick }) {
  const [text, setText] = useState(at);
  const [wrong, setWrong] = useState(false);
  useEffect(() => { setText(at); setWrong(false); }, [at]);
  const settle = () => {
    const next = timeOf(text);
    setWrong(!next);
    if (!next) return;
    setText(next);
    if (next !== at) pick({ at: next });
  };
  return (
    <>
      <div className="minutes"><Field label={t("alarmAt")} inputMode="numeric" value={text} maxLength={8} aria-invalid={wrong || undefined} onChange={(event) => setText(event.target.value)} onBlur={settle} onKeyDown={(event) => { if (event.key === "Enter") settle(); }} /></div>
      {wrong && <p className="ui-field-needed" role="alert">{t("lack.time")}</p>}
      <Hint>{t("alarmHint")}</Hint>
    </>
  );
}

function VideoFields({ t }: { t: T }) {
  const [on, setOn] = useState<boolean | null>(null);
  const [asking, setAsking] = useState(false);
  useEffect(() => { void api.browsersGoOn().then(setOn, () => {}); }, []);
  const turn = (to: boolean) => { setAsking(true); void api.letBrowsersGoOn(to).then(setOn, () => {}).finally(() => setAsking(false)); };
  return (
    <>
      {/* Needed no more: only who turned it on once sees it, to turn it off. */}
      {on && <><Switch label={t("goOnBehind")} hint={t("goOnBehindHint")} on={on} disabled={asking} onChange={turn} /><Hint>{t("goOnAdmin")}</Hint></>}
      <Hint>{t("videoMinimized")}</Hint>
    </>
  );
}

function NoteFields({ text, t, pick }: { text: string; t: T; pick: Pick }) {
  const [now, setNow] = useState(text);
  const last = useRef({ now, text, pick });
  last.current = { now, text, pick };
  // Kept a moment after the last letter, and when the panel is closed before.
  useEffect(() => {
    if (now === last.current.text) return;
    const timer = setTimeout(() => last.current.pick({ text: now }), 600);
    return () => clearTimeout(timer);
  }, [now]);
  return <label className="note-field"><span>{t("noteText")}</span><textarea rows={5} maxLength={MOST_LETTERS} value={now} onChange={(event) => setNow(event.target.value)} onBlur={() => { if (now !== text) pick({ text: now }); }} /></label>;
}

/** The usual lengths, and any other. What is typed counts once the field is left. */
function TimerFields({ minutes, t, pick }: { minutes: number; t: T; pick: Pick }) {
  const [text, setText] = useState(String(minutes));
  const [wrong, setWrong] = useState(false);
  useEffect(() => { setText(String(minutes)); setWrong(false); }, [minutes]);
  const settle = () => {
    const next = Math.round(Number(text));
    const fine = next >= 1 && next <= LONGEST;
    setWrong(!fine);
    if (fine && next !== minutes) pick({ minutes: next });
  };
  return (
    <>
      <Picks label={t("length")}>{MINUTES.map((one) => <Button small key={one} aria-pressed={one === minutes} onClick={() => pick({ minutes: one })}>{t("minutes", { count: one })}</Button>)}</Picks>
      <div className="minutes">
        <Field label={t("otherLength")} type="number" min={1} max={LONGEST} value={text} aria-invalid={wrong || undefined} onChange={(event) => setText(event.target.value)} onBlur={settle} onKeyDown={(event) => { if (event.key === "Enter") settle(); }} />
      </div>
      {wrong && <p className="ui-field-needed" role="alert">{t("lack.minutes")}</p>}
    </>
  );
}

export function Editor({ tile, saved, page, pages, language, t, leaving, notices, onNotices, onChange, onPick, onSave, onRemove, onMove, onClose }: {
  /** As it is being changed, and as it is kept; a new one is not kept yet. */
  tile: Tile; saved: Tile | undefined; page: Sheet; pages: readonly Sheet[]; language: Language; t: T;
  /** The user is on the way to something else, and this is not kept yet. */
  leaving: { stay: () => void; go: () => void } | null;
  /** Whether the notifications go to the panel at all. */
  notices: boolean; onNotices: () => void;
  onChange: (tile: Tile) => void; onPick: (tile: Tile) => void; onSave: (tile: Tile, then?: () => void) => void; onRemove: () => void; onMove: (page: string) => void; onClose: () => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [tried, setTried] = useState(false);
  // The shelf it was pressed on is gone.
  const isNew = !saved;
  useEffect(() => { if (isNew) form.current?.querySelector("input")?.focus({ preventScroll: true }); }, [isNew]);
  const pick: Pick = (part) => onPick({ ...tile, ...part } as Tile);
  const send = (then?: () => void) => {
    setTried(true);
    // Every field says itself what it lacks.
    form.current?.reportValidity();
    const lack = lacking(tile);
    if (!lack) { onSave(finished(tile), then); return; }
    form.current?.querySelector<HTMLElement>(CHOOSERS[lack] ?? "none")?.focus();
  };
  const more = saved && (
    <div className="more">
      {pages.length > 1 && <Choice label={t("onPage")} value={page.id} options={pages.map((one, index) => [one.id, String(index + 1)] as const)} onPick={onMove} />}
      <Hint>{t("sizeHint")}</Hint>
    </div>
  );
  return (
    <Page title={saved ? t(tile.kind === "timer" && tile.at ? "alarm" : `kind.${tile.kind}`) : t("create")} lead={t(tile.kind === "timer" && tile.at ? "aboutAlarm" : `about.${tile.kind}`)} close={{ name: t("close"), run: onClose }}>
      {tile.kind === "button" ? (
        <Form ref={form} noValidate onSend={() => send()}>
          <ButtonFields draft={tile} before={saved?.kind === "button" ? saved.action : null} tried={tried} language={language} t={t} change={(part) => onChange({ ...tile, ...part })} />
          {more}
          <div className="foot">
            <Button type="submit" kind="primary">{t(saved ? "save" : "add")}</Button>
            {saved && <Button kind="quiet" tone="danger" icon={Trash2} onClick={onRemove}>{t("remove")}</Button>}
          </div>
        </Form>
      ) : <>
        {tile.kind === "system" && <PartFields parts={tile.parts} t={t} pick={pick} />}
        {tile.kind === "battery" && <BatteryFields of={tile.of} t={t} pick={pick} />}
        {tile.kind === "usage" && <UsageFields of={tile.of} language={language} t={t} pick={pick} />}
        {tile.kind === "programs" && <ProgramFields of={tile.of} t={t} pick={pick} />}
        {tile.kind === "notices" && !notices && <Note title={t("noticesOff")}><Button kind="primary" onClick={onNotices}>{t("turnOn")}</Button></Note>}
        {tile.kind === "timer" && <>
          <Choice label={t("timerWhat")} value={tile.at ? "at" : "down"} options={[["down", t("timerDown")], ["at", t("timerAt")]] as const} onPick={(what) => pick({ at: what === "at" ? tile.at ?? "07:00" : undefined })} />
          {tile.at ? <AlarmFields at={tile.at} t={t} pick={pick} /> : <TimerFields minutes={tile.minutes} t={t} pick={pick} />}
        </>}
        {tile.kind === "mic" && <GadgetFields kind="mic" way="input" of={tile.of} t={t} pick={pick} />}
        {tile.kind === "volume" && <GadgetFields kind="volume" way="output" of={tile.of} t={t} pick={pick} />}
        {(tile.kind === "input" || tile.kind === "output") && <GadgetFields kind={tile.kind} way={tile.kind} of={tile.of} t={t} pick={pick} />}
        {tile.kind === "video" && <VideoFields t={t} />}
        {tile.kind === "note" && <NoteFields text={tile.text} t={t} pick={pick} />}
        {more}
        <Actions><Button icon={Trash2} onClick={onRemove}>{t("remove")}</Button></Actions>
      </>}
      {leaving && (
        <Dialog title={t(saved ? "leaveTitle" : "leaveNew")} text={t(saved ? "leaveText" : "leaveNewText")} close={{ name: t("goOn"), run: leaving.stay }} actions={<>
          <Button onClick={leaving.go}>{t(saved ? "leaveGo" : "leaveNewGo")}</Button>
          <Button kind="primary" onClick={() => { leaving.stay(); send(leaving.go); }}>{t(saved ? "save" : "add")}</Button>
        </>} />
      )}
    </Page>
  );
}
