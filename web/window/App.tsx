/** The window on the PC: the panel as the phones show it, and beside it the devices or the chosen tile. */
import { Ask, Button, Choice, Hint, IconButton, Moai, Panel, Problem as Wrong, Switch } from "@noah/ui";
import { ArrowLeft, ArrowRight, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState, type DragEvent } from "react";
import { Picture } from "../icons";
import { api, onSelfUpdate, type Options, type Overview, type Page, type Problem, type SelfUpdate, type Tile } from "./api";
import { Devices } from "./Devices";
import { Editor } from "./Editor";
import { problems, words, type T } from "./i18n";
import { fresh, PICTURE } from "./kinds";

const LOOK_EVERY = 2000;
const SWIPES = ["left", "right", "up", "down"] as const;
type Run = (work: Promise<unknown>) => Promise<boolean>;

function selfText(self: SelfUpdate, t: T): string {
  if (self.step === "failed") return t(`self.${self.reason}`);
  if (self.step === "downloading") return t("self.downloading", { percent: self.percent });
  if (self.step === "available" || self.step === "ready") return "";
  return t(`self.${self.step}`);
}

function Settings({ overview, self, t, run }: { overview: Overview; self: SelfUpdate; t: T; run: Run }) {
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

function Board({ overview, page, chosen, t, run, choose, show }: {
  overview: Overview; page: Page; chosen: string | undefined; t: T; run: Run; choose: (tile: Tile) => void; show: (page: string) => void;
}) {
  const { pages } = overview;
  const at = pages.indexOf(page);
  const [held, setHeld] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  useEffect(() => setSure(false), [page.id]);
  const drop = (to: string, index: number) => {
    if (held) void run(api.moveTile(held, to, index));
    setHeld(null);
    setOver(null);
  };
  const target = (id: string, to: string, index: number) => ({
    onDragOver: (event: DragEvent) => { if (held && held !== id) { event.preventDefault(); setOver(id); } },
    onDragLeave: () => setOver((before) => (before === id ? null : before)),
    onDrop: (event: DragEvent) => { event.preventDefault(); drop(to, index); },
    "data-over": over === id ? "" : undefined,
  });
  const remove = () => {
    if (page.tiles.length > 0 && !sure) { setSure(true); return; }
    void run(api.removePage(page.id));
  };
  return (
    <main>
      <header className="row"><Moai of="deck" size={56} /><div><h1>Deck</h1><Hint>{t("boardHint")}</Hint></div></header>
      <nav className="pages" aria-label={t("pages")}>
        {pages.map((one, index) => (
          <button key={one.id} type="button" aria-current={one === page ? "page" : undefined} onClick={() => show(one.id)} {...target(one.id, one.id, Number.MAX_SAFE_INTEGER)}>{t("page", { number: index + 1 })}</button>
        ))}
        <IconButton name={t("addPage")} icon={Plus} onClick={() => { const id = crypto.randomUUID(); void run(api.addPage(id)).then((ok) => { if (ok) show(id); }); }} />
        <span className="row">
          <IconButton name={t("pageEarlier")} icon={ArrowLeft} disabled={at === 0} onClick={() => void run(api.movePage(page.id, at - 1))} />
          <IconButton name={t("pageLater")} icon={ArrowRight} disabled={at === pages.length - 1} onClick={() => void run(api.movePage(page.id, at + 1))} />
          <IconButton name={t("removePage")} icon={Trash2} disabled={pages.length === 1} onClick={remove} />
        </span>
      </nav>
      {sure && (
        <Ask text={t("removePageSure", { count: page.tiles.length })} danger>
          <Button onClick={() => setSure(false)}>{t("cancel")}</Button>
          <Button kind="danger" onClick={remove}>{t("removePage")}</Button>
        </Ask>
      )}
      <ul className="tiles">
        {page.tiles.map((tile, index) => {
          const Icon = PICTURE[tile.kind];
          return (
            <li key={tile.id} style={{ gridColumn: `span ${tile.w}`, gridRow: `span ${tile.h}` }} data-held={held === tile.id ? "" : undefined} {...target(tile.id, page.id, index)}>
              <button type="button" data-kind={tile.kind} aria-pressed={tile.id === chosen} onClick={() => choose(tile)} draggable
                onDragStart={(event) => { event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", tile.id); setHeld(tile.id); }} onDragEnd={() => { setHeld(null); setOver(null); }}>
                {tile.kind === "button" ? <Picture name={tile.icon} /> : <Icon size={28} strokeWidth={1.7} aria-hidden="true" />}
                <span>{tile.kind === "button" ? tile.label : t(`kind.${tile.kind}`)}</span>
              </button>
            </li>
          );
        })}
        <li><button type="button" className="add" aria-pressed={chosen !== undefined && page.tiles.every((tile) => tile.id !== chosen)} onClick={() => choose(fresh("button", crypto.randomUUID()))}><Plus size={26} aria-hidden="true" /><span>{t("add")}</span></button></li>
      </ul>
    </main>
  );
}

export function App() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [self, setSelf] = useState<SelfUpdate>({ step: "idle" });
  const [problem, setProblem] = useState<Problem | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const [editing, setEditing] = useState<Tile | null>(null);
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

  const page = overview?.pages.find((one) => one.id === shown) ?? overview?.pages[0];
  if (!overview || !page) return null;
  const t = words(overview.language);
  const close = () => { setProblem(null); setEditing(null); };

  return (
    <div className="app">
      <Board overview={overview} page={page} chosen={editing?.id} t={t} run={run} choose={setEditing} show={(id) => { setShown(id); close(); }} />
      <Panel edge="side">
        {problem && <Wrong>{problems[overview.language][problem]}</Wrong>}
        {editing
          ? <Editor key={editing.id} tile={editing} page={page} pages={overview.pages} language={overview.language} t={t} run={run} close={close} />
          : <>
            <Devices overview={overview} t={t} run={run} />
            <section>
              <h2>{t("panel")}</h2>
              <Choice label={t("swipe")} value={overview.swipe} options={SWIPES.map((way) => [way, t(`swipe.${way}`)] as const)} onPick={(way) => void run(api.setSwipe(way))} />
            </section>
            <Settings overview={overview} self={self} t={t} run={run} />
          </>}
      </Panel>
    </div>
  );
}
