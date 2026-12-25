/** What one tile shows, how large it is, and what a button does. Nothing is saved before "Save". */
import { Actions, Button, Choice, Field, Hint, IconButton, Keys, Problem } from "@noah/ui";
import { ArrowLeft, ArrowRight, FolderOpen, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { ICONS, isIcon, Picture } from "../icons";
import { cap, MODIFIERS, parse, pressed, write, type Combination } from "../keys";
import { KINDS, SIZES } from "../tile";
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
      {tried && (tried.ok ? <Hint role="status">{tried.text}</Hint> : <Problem>{tried.text}</Problem>)}
    </>
  );
}

export function Editor({ tile, page, pages, language, t, run, close }: {
  tile: Tile; page: Page; pages: readonly Page[]; language: Language; t: T; run: (work: Promise<unknown>) => Promise<boolean>; close: () => void;
}) {
  const [draft, setDraft] = useState(tile);
  const at = page.tiles.findIndex((one) => one.id === tile.id);
  const isNew = at < 0;
  const move = (to: number) => void run(api.moveTile(tile.id, page.id, to));
  return (
    <>
      <div className="row">
        <h2>{isNew ? t("create") : draft.kind === "button" ? t("edit") : t(`kind.${draft.kind}`)}</h2>
        <span className="row">
          {!isNew && <>
            <IconButton name={t("earlier")} icon={ArrowLeft} disabled={at === 0} onClick={() => move(at - 1)} />
            <IconButton name={t("later")} icon={ArrowRight} disabled={at === page.tiles.length - 1} onClick={() => move(at + 1)} />
          </>}
          <IconButton name={t("close")} icon={X} onClick={close} />
        </span>
      </div>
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
      {draft.kind === "timer" && <Field label={t("minutes")} type="number" min={1} max={600} value={draft.minutes || ""} onChange={(event) => setDraft({ ...draft, minutes: Math.min(600, Math.max(0, Math.round(Number(event.target.value)))) })} />}
      {draft.kind === "button" && <ButtonFields draft={draft} saved={tile} language={language} t={t} change={(part) => setDraft((before) => (before.kind === "button" ? { ...before, ...part } : before))} />}
      <fieldset className="sizes">
        <legend>{t("size")}</legend>
        {SIZES[draft.kind].map(([w, h]) => (
          <button key={`${w}${h}`} type="button" aria-label={t("sizeOf", { w, h })} title={t("sizeOf", { w, h })} aria-pressed={draft.w === w && draft.h === h} onClick={() => setDraft({ ...draft, w, h })}>
            <i style={{ width: w * 13 + (w - 1) * 3, height: h * 13 + (h - 1) * 3 }} />
          </button>
        ))}
      </fieldset>
      <Actions fill><Button kind="primary" onClick={() => void run(api.saveTile(page.id, draft)).then((ok) => { if (ok) close(); })}>{t(isNew ? "add" : "save")}</Button></Actions>
      {!isNew && pages.length > 1 && (
        <Choice label={t("onPage")} value={page.id} options={pages.map((one, index) => [one.id, String(index + 1)] as const)} onPick={(to) => { void run(api.moveTile(tile.id, to, Number.MAX_SAFE_INTEGER)).then((ok) => { if (ok) close(); }); }} />
      )}
      {!isNew && <Button kind="quiet" icon={Trash2} onClick={() => void run(api.removeTile(tile.id)).then((ok) => { if (ok) close(); })}>{t("remove")}</Button>}
    </>
  );
}
