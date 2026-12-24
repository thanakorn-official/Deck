/** What one button looks like and does. Nothing is saved before "Save". */
import { Actions, Button, Choice, Field, Hint, IconButton, Keys, Problem } from "@noah/ui";
import { ArrowLeft, ArrowRight, FolderOpen, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { ICONS, Picture } from "../icons";
import { cap, MODIFIERS, parse, pressed, write, type Combination } from "../keys";
import { failures, isFailure, type Language } from "../words";
import { api, type Action, type DeckButton } from "./api";
import type { T } from "./i18n";

const KINDS = ["keys", "launch", "url", "program", "lock"] as const;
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
        <Button onClick={() => setRecording(!recording)}>{t(recording ? "cancel" : "recordStart")}</Button>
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

export function Editor({ button, at, last, language, t, run, close }: {
  button: DeckButton; at: number | null; last: number; language: Language; t: T; run: (work: Promise<unknown>) => Promise<boolean>; close: () => void;
}) {
  const [draft, setDraft] = useState(button);
  const [tried, setTried] = useState<{ ok: boolean; text: string } | null>(null);
  const change = (part: Partial<DeckButton>) => { setTried(null); setDraft((before) => ({ ...before, ...part })); };
  const act = (action: Action) => change({ action });
  const { action } = draft;
  const isEmoji = !Object.hasOwn(ICONS, draft.icon);

  const attempt = () => void api.tryButton(draft).then(
    () => setTried({ ok: true, text: t("tried") }),
    (error: unknown) => setTried({ ok: false, text: failures[language][isFailure(error) ? error : "refused"] }),
  );
  return (
    <>
      <div className="row">
        <h2>{t(at === null ? "create" : "edit")}</h2>
        <span className="row">
          {at !== null && <>
            <IconButton name={t("earlier")} icon={ArrowLeft} disabled={at === 0} onClick={() => void run(api.moveButton(button.id, at - 1))} />
            <IconButton name={t("later")} icon={ArrowRight} disabled={at === last} onClick={() => void run(api.moveButton(button.id, at + 1))} />
          </>}
          <IconButton name={t("close")} icon={X} onClick={close} />
        </span>
      </div>
      <Field label={t("label")} value={draft.label} maxLength={40} onChange={(event) => change({ label: event.target.value })} />
      <fieldset className="icons">
        <legend>{t("icon")}</legend>
        {Object.keys(ICONS).map((name) => <button key={name} type="button" aria-label={name} title={name} aria-pressed={draft.icon === name} onClick={() => change({ icon: name })}><Picture name={name} size={20} /></button>)}
      </fieldset>
      <Field label={t("emoji")} value={isEmoji ? draft.icon : ""} maxLength={8} onChange={(event) => change({ icon: event.target.value.trim() || "star" })} />
      <Choice label={t("does")} value={action.type} options={KINDS.map((kind) => [kind, t(kind)] as const)} onPick={(kind) => act(kind === button.action.type ? button.action : empty(kind))} />

      {action.type === "keys" && <Combo key={button.id} keys={action.keys} t={t} onChange={(keys) => act({ type: "keys", keys })} />}
      {action.type === "launch" && <>
        <Field label={t("path")} value={action.path} onChange={(event) => act({ ...action, path: event.target.value })} />
        <Actions><Button icon={FolderOpen} onClick={() => void api.chooseFile().then((path) => { if (path) act({ ...action, path }); })}>{t("choose")}</Button></Actions>
        <Field label={t("args")} value={action.args} onChange={(event) => act({ ...action, args: event.target.value })} />
      </>}
      {action.type === "url" && <Field label={t("address")} hint={t("addressHint")} placeholder="https://" value={action.url} onChange={(event) => act({ type: "url", url: event.target.value })} />}
      {action.type === "program" && <NoahProgram id={action.id} t={t} onPick={(id, name) => change({ action: { type: "program", id }, ...(draft.label ? {} : { label: name }) })} />}
      {action.type === "lock" && <Hint>{t("lockHint")}</Hint>}

      <Actions fill>
        <Button kind="primary" onClick={() => void run(api.saveButton(draft)).then((ok) => { if (ok) close(); })}>{t("save")}</Button>
        <Button onClick={attempt}>{t("try")}</Button>
      </Actions>
      {tried && (tried.ok ? <Hint role="status">{tried.text}</Hint> : <Problem>{tried.text}</Problem>)}
      {at !== null && <Button kind="quiet" icon={Trash2} onClick={() => void run(api.removeButton(button.id)).then((ok) => { if (ok) close(); })}>{t("remove")}</Button>}
    </>
  );
}
