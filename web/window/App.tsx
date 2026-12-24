/** The window on the PC: the panel as the phones show it, and beside it the devices or the chosen button. */
import { Button, Hint, Panel, Problem as Wrong, Switch } from "@noah/ui";
import { Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Picture } from "../icons";
import { api, onSelfUpdate, type DeckButton, type Options, type Overview, type Problem, type SelfUpdate } from "./api";
import { Devices } from "./Devices";
import { Editor } from "./Editor";
import { problems, words, type T } from "./i18n";

const LOOK_EVERY = 2000;

function selfText(self: SelfUpdate, t: T): string {
  if (self.step === "failed") return t(`self.${self.reason}`);
  if (self.step === "downloading") return t("self.downloading", { percent: self.percent });
  if (self.step === "available" || self.step === "ready") return "";
  return t(`self.${self.step}`);
}

function Settings({ overview, self, t, run }: { overview: Overview; self: SelfUpdate; t: T; run: (work: Promise<unknown>) => Promise<boolean> }) {
  const change = (part: Partial<Options>) => void run(api.saveOptions({ ...overview, ...part }));
  const { language } = overview;
  return (
    <section>
      <h2>{t("settings")}</h2>
      <Switch label={t("keepRunning")} on={overview.keepRunning} onChange={(keepRunning) => change({ keepRunning })} />
      <Switch label={t("startWithWindows")} on={overview.startWithWindows} onChange={(on) => void run(api.setStartWithWindows(on))} />
      <Switch label={t("autoUpdate")} on={overview.autoUpdate} onChange={(autoUpdate) => change({ autoUpdate })} />
      <footer className="row">
        <span className="version" role="status">{t("version", { version: overview.version })} {selfText(self, t)}</span>
        {self.step === "available" || self.step === "ready"
          ? <Button kind="primary" onClick={() => void api.installUpdate()}>{t("update", { version: self.version })}</Button>
          : <Button disabled={self.step === "checking" || self.step === "downloading"} onClick={() => void api.checkUpdate()}>{t("check")}</Button>}
        <Button aria-label={t("language")} onClick={() => change({ language: language === "th" ? "en" : "th" })}>{language === "th" ? "EN" : "ไทย"}</Button>
      </footer>
    </section>
  );
}

export function App() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [self, setSelf] = useState<SelfUpdate>({ step: "idle" });
  const [problem, setProblem] = useState<Problem | null>(null);
  const [editing, setEditing] = useState<DeckButton | null>(null);
  const load = useCallback(() => api.overview().then(setOverview), []);
  const run = useCallback((work: Promise<unknown>) => work.then(
    () => { setProblem(null); return true; },
    (error: Problem) => { setProblem(error); return false; },
  ).finally(load), [load]);

  useEffect(() => {
    void load();
    void api.selfUpdate().then(setSelf);
    // Phones come and go by themselves.
    const timer = setInterval(() => { if (!document.hidden) void load(); }, LOOK_EVERY);
    const stop = onSelfUpdate(setSelf);
    return () => { clearInterval(timer); void stop.then((off) => off()); };
  }, [load]);
  const language = overview?.language;
  useEffect(() => { if (language) document.documentElement.lang = language; }, [language]);

  if (!overview) return null;
  const t = words(overview.language);
  const { buttons } = overview;
  const at = buttons.findIndex((button) => button.id === editing?.id);
  const create = () => setEditing({ id: crypto.randomUUID(), label: "", icon: "star", action: { type: "keys", keys: "" } });

  return (
    <div className="app">
      <main>
        <h1>{t("buttons")}</h1>
        <Hint>{t("buttonsHint")}</Hint>
        <ul className="buttons">
          {buttons.map((button) => (
            <li key={button.id}>
              <button type="button" aria-pressed={button.id === editing?.id} onClick={() => setEditing(button)}><Picture name={button.icon} /><span>{button.label}</span></button>
            </li>
          ))}
          <li><button type="button" className="add" aria-pressed={editing !== null && at < 0} onClick={create}><Plus size={26} aria-hidden="true" /><span>{t("add")}</span></button></li>
        </ul>
      </main>
      <Panel edge="side">
        {problem && <Wrong>{problems[overview.language][problem]}</Wrong>}
        {editing
          ? <Editor key={editing.id} button={editing} at={at < 0 ? null : at} last={buttons.length - 1} language={overview.language} t={t} run={run} close={() => { setProblem(null); setEditing(null); }} />
          : <><Devices overview={overview} t={t} run={run} /><Settings overview={overview} self={self} t={t} run={run} /></>}
      </Panel>
    </div>
  );
}
