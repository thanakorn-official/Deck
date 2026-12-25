/** What one tile shows and what a button does. */
import { Actions, Button, Choice, Field, Hint, IconButton, Keys, Logo, Problem } from "@noah/ui";
import { FolderOpen, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { EVERY_BATTERY, limitKey, limitName, PARTS, THIS_PC, type Device, type Part, type Plan } from "../choice";
import { ICONS, isIcon, Picture } from "../icons";
import { cap, MODIFIERS, parse, pressed, write, type Combination } from "../keys";
import { KINDS } from "../tile";
import { failures, isFailure, type Language } from "../words";
import { api, type Action, type Page, type Tile } from "./api";
import type { T } from "./i18n";
import { fresh, PICTURE } from "./kinds";

const ACTIONS = ["keys", "launch", "url", "program", "lock"] as const;
/** Keys that many keyboards lack, or that Windows takes before this window sees them. */
const SPECIAL = ["MediaTrackPrevious", "MediaPlayPause", "MediaTrackNext", "PrintScreen"] as const;

function empty(type: Action["type"]): Action {
  switch (type) {
    case "keys": return { type, keys: "" };
    case "launch": return { type, path: "", args: "" };
    case "url": return { type, url: "" };
    case "program": return { type, id: "" };
    case "lock": return { type };
  }
}

function Combo({ keys, t, onChange }: { keys: string; t: T; onChange: (keys: string) => void }) {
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
      <div className="row">
        {recording ? <p className="recording" role="status">{t("record")}</p>
          : now.key ? <Keys keys={[...now.held.map(cap), special ? t(special) : cap(now.key)]} /> : <Hint>{t("noKey")}</Hint>}
        {recording ? <IconButton name={t("cancel")} icon={X} onClick={() => setRecording(false)} /> : <Button onClick={() => setRecording(true)}>{t("recordStart")}</Button>}
      </div>
      <Actions>
        {MODIFIERS.map((name) => {
          const held = now.held.includes(name);
          return <Button key={name} aria-pressed={held} onClick={() => set({ ...now, held: held ? now.held.filter((other) => other !== name) : [...now.held, name] })}>{cap(name)}</Button>;
        })}
      </Actions>
      <Hint>{t("media")}</Hint>
      <Actions>{SPECIAL.map((name) => <Button key={name} aria-pressed={now.key === name} onClick={() => set({ ...now, key: name })}>{t(name)}</Button>)}</Actions>
    </div>
  );
}

function NoahProgram({ id, t, onPick }: { id: string; t: T; onPick: (id: string, name: string) => void }) {
  const [programs, setPrograms] = useState<{ id: string; name: string }[] | null | undefined>(undefined);
  useEffect(() => { void api.noahPrograms().then(setPrograms, () => setPrograms(null)); }, []);
  if (programs === undefined) return null;
  if (!programs?.length) return <Hint>{t(programs ? "noahNone" : "noahAway")}</Hint>;
  return <Choice label={t("whichProgram")} value={id} options={programs.map((program) => [program.id, program.name] as const)} onPick={(picked) => onPick(picked, programs.find((program) => program.id === picked)?.name ?? "")} />;
}

type ButtonTile = Extract<Tile, { kind: "button" }>;

function ButtonFields({ draft, saved, language, t, change }: { draft: ButtonTile; saved: Tile; language: Language; t: T; change: (part: Partial<ButtonTile>) => void }) {
  const [tried, setTried] = useState<{ ok: boolean; text: string } | null>(null);
  const { action } = draft;
  const act = (next: Action) => { setTried(null); change({ action: next }); };
  const before = saved.kind === "button" ? saved.action : null;
  const attempt = () => void api.tryAction(action).then(
    () => setTried({ ok: true, text: t("tried") }),
    (error: unknown) => setTried({ ok: false, text: failures[language][isFailure(error) ? error : "refused"] }),
  );
  return (
    <>
      <Field label={t("label")} value={draft.label} maxLength={40} onChange={(event) => change({ label: event.target.value })} />
      <fieldset className="icons">
        <legend>{t("icon")}</legend>
        {Object.keys(ICONS).map((name) => <button key={name} type="button" aria-label={name} title={name} aria-pressed={draft.icon === name} onClick={() => change({ icon: name })}><Picture name={name} size={20} /></button>)}
      </fieldset>
      <Field label={t("emoji")} value={isIcon(draft.icon) ? "" : draft.icon} maxLength={8} onChange={(event) => change({ icon: event.target.value.trim() || "star" })} />
      <Choice label={t("does")} value={action.type} options={ACTIONS.map((kind) => [kind, t(kind)] as const)} onPick={(kind) => act(kind === before?.type ? before : empty(kind))} />

      {action.type === "keys" && <Combo key={saved.id} keys={action.keys} t={t} onChange={(keys) => act({ type: "keys", keys })} />}
      {action.type === "launch" && <>
        <Field label={t("path")} value={action.path} onChange={(event) => act({ ...action, path: event.target.value })} />
        <Actions><Button icon={FolderOpen} onClick={() => void api.chooseFile().then((path) => { if (path) act({ ...action, path }); })}>{t("choose")}</Button></Actions>
        <Field label={t("args")} value={action.args} onChange={(event) => act({ ...action, args: event.target.value })} />
      </>}
      {action.type === "url" && <Field label={t("address")} hint={t("addressHint")} placeholder="https://" value={action.url} onChange={(event) => act({ type: "url", url: event.target.value })} />}
      {action.type === "program" && <NoahProgram id={action.id} t={t} onPick={(id, name) => { act({ type: "program", id }); if (!draft.label) change({ label: name }); }} />}
      {action.type === "lock" && <Hint>{t("lockHint")}</Hint>}
      <Actions><Button onClick={attempt}>{t("try")}</Button></Actions>
      {tried && (tried.ok ? <Hint role="status">{tried.text}</Hint> : <Problem close={{ name: t("close"), run: () => setTried(null) }}>{tried.text}</Problem>)}
    </>
  );
}

type Pick = (part: Partial<Tile>) => void;
const flip = <V,>(all: readonly V[], one: V): V[] => (all.includes(one) ? all.filter((other) => other !== one) : [...all, one]);

/** What there is on this PC to choose from. NOAH takes a while to ask every AI, so it is asked again until it answers. */
function useChoices() {
  const [choices, setChoices] = useState<{ usage: Plan[] | null; batteries: Device[] | null } | null>(null);
  useEffect(() => {
    const ask = () => void api.choices().then(setChoices, () => {});
    ask();
    const timer = setInterval(ask, 3000);
    return () => clearInterval(timer);
  }, []);
  return choices;
}

function PartFields({ parts, t, pick }: { parts: Part[]; t: T; pick: Pick }) {
  return (
    <fieldset className="picks">
      <legend>{t("shows")}</legend>
      {PARTS.map((part) => {
        const on = parts.includes(part);
        // In the order they are listed, whichever was pressed first. One has to stay.
        return <Button key={part} aria-pressed={on} disabled={on && parts.length === 1} onClick={() => { const next = flip(parts, part); pick({ parts: PARTS.filter((one) => next.includes(one)) }); }}>{t(`part.${part}`)}</Button>;
      })}
    </fieldset>
  );
}

function BatteryFields({ of, t, pick }: { of: string[]; t: T; pick: Pick }) {
  const choices = useChoices();
  const devices = (choices?.batteries ?? []).filter((device) => device.kind !== "laptop");
  const every = of.includes(EVERY_BATTERY);
  const known = [{ id: THIS_PC, name: t("thisPc") }, ...devices];
  const chosen = every ? [] : of;
  // Chosen earlier, and not here now.
  const lost = chosen.filter((id) => known.every((device) => device.id !== id));
  const set = (next: string[]) => pick({ of: next.length > 0 ? next : [EVERY_BATTERY] });
  return (
    <>
      <fieldset className="picks">
        <legend>{t("whichBattery")}</legend>
        <Button aria-pressed={every} onClick={() => pick({ of: [EVERY_BATTERY] })}>{t("everyBattery")}</Button>
        {known.map(({ id, name }) => <Button key={id} aria-pressed={chosen.includes(id)} onClick={() => set(flip(chosen, id))}>{name}</Button>)}
        {lost.map((id) => <Button key={id} aria-pressed onClick={() => set(flip(chosen, id))}>{t("lostBattery")}</Button>)}
      </fieldset>
      {choices && !choices.batteries && <Hint>{t("batteryAway")}</Hint>}
    </>
  );
}

function UsageFields({ of, language, t, pick }: { of: string[]; language: Language; t: T; pick: Pick }) {
  const choices = useChoices();
  const plans = (choices?.usage ?? []).filter((plan) => plan.limits.length > 0);
  return (
    <>
      <fieldset className="picks">
        <legend>{t("whichPlans")}</legend>
        <Button aria-pressed={of.length === 0} onClick={() => pick({ of: [] })}>{t("everyPlan")}</Button>
      </fieldset>
      {plans.map((plan) => (
        <fieldset key={plan.id} className="picks">
          <legend><Logo of={plan.id} name={plan.name} size={18} /> {plan.name}</legend>
          <Button aria-pressed={of.includes(plan.id)} onClick={() => pick({ of: flip(of, plan.id) })}>{t("fullest")}</Button>
          {plan.limits.map((limit) => {
            const key = limitKey(plan, limit);
            return <Button key={key} aria-pressed={of.includes(key)} onClick={() => pick({ of: flip(of, key) })}>{limitName(limit, language)}</Button>;
          })}
        </fieldset>
      ))}
      {choices && plans.length === 0 && <Hint>{t(choices.usage ? "usageNone" : "usageAway")}</Hint>}
    </>
  );
}

export function Editor({ tile, page, pages, language, t, run, save, remove, move, close }: {
  tile: Tile; page: Page; pages: readonly Page[]; language: Language; t: T; run: (work: Promise<unknown>) => Promise<boolean>;
  /** A new one with its kind as it was chosen here. */
  save: (tile: Tile, isNew: boolean) => Promise<boolean>; remove: () => void; move: (page: string) => void; close: () => void;
}) {
  const [draft, setDraft] = useState(tile);
  const saved = page.tiles.find((one) => one.id === tile.id);
  const isNew = saved === undefined;
  // Moved or pulled at the edges meanwhile.
  const { w, h, wide, tall } = saved ?? draft;
  const whole = (one: Tile): Tile => ({ ...one, w, h, ...(wide && { wide }), ...(tall && { tall }) });
  // What is only picked from a few is seen on the panel at once; what is typed waits for "Save".
  const pick: Pick = (part) => {
    const next = { ...draft, ...part } as Tile;
    setDraft(next);
    if (!isNew) void run(api.saveTile(page.id, whole(next)));
  };
  return (
    <>
      <div className="row">
        <h2>{isNew ? t("create") : draft.kind === "button" ? t("edit") : t(`kind.${draft.kind}`)}</h2>
        <IconButton name={t("close")} icon={X} onClick={close} />
      </div>
      {!isNew && <Actions><Button kind="danger" icon={Trash2} onClick={remove}>{t("remove")}</Button></Actions>}
      {isNew && (
        <fieldset className="kinds">
          <legend>{t("shows")}</legend>
          {KINDS.map((kind) => {
            const Icon = PICTURE[kind];
            return <button key={kind} type="button" aria-pressed={draft.kind === kind} onClick={() => setDraft(fresh(kind, tile.id))}><Icon size={22} strokeWidth={1.7} aria-hidden="true" /><span>{t(`kind.${kind}`)}</span></button>;
          })}
        </fieldset>
      )}
      <Hint>{t(`about.${draft.kind}`)}</Hint>
      {draft.kind === "system" && <PartFields parts={draft.parts} t={t} pick={pick} />}
      {draft.kind === "battery" && <BatteryFields of={draft.of} t={t} pick={pick} />}
      {draft.kind === "usage" && <UsageFields of={draft.of} language={language} t={t} pick={pick} />}
      {draft.kind === "timer" && <Field label={t("minutes")} type="number" min={1} max={600} value={draft.minutes || ""} onChange={(event) => setDraft({ ...draft, minutes: Math.min(600, Math.max(0, Math.round(Number(event.target.value)))) })} />}
      {draft.kind === "button" && <ButtonFields draft={draft} saved={tile} language={language} t={t} change={(part) => setDraft((before) => (before.kind === "button" ? { ...before, ...part } : before))} />}
      {(isNew || draft.kind === "button" || draft.kind === "timer") && <Actions fill><Button kind="primary" onClick={() => void save(isNew ? draft : whole(draft), isNew).then((ok) => { if (ok) close(); })}>{t(isNew ? "add" : "save")}</Button></Actions>}
      {!isNew && pages.length > 1 && <Choice label={t("onPage")} value={page.id} options={pages.map((one, index) => [one.id, String(index + 1)] as const)} onPick={move} />}
      {!isNew && <Hint>{t("sizeHint")}</Hint>}
    </>
  );
}
