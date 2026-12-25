/** The window on the PC: the panel as the phones show it, and beside it the devices or the chosen tile. */
import { Ask, Button, Choice, Credit, Hint, IconButton, Moai, Panel, Problem as Wrong, Switch } from "@noah/ui";
import { ArrowLeft, ArrowRight, LayoutGrid, Plus, Trash2, Undo2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { sizeAt, type Lying, type Spot } from "../tile";
import { api, onSelfUpdate, type Options, type Overview, type Page, type Problem, type SelfUpdate, type Tile } from "./api";
import { Devices } from "./Devices";
import { Editor } from "./Editor";
import { problems, words, type T } from "./i18n";
import { fresh, nameOf } from "./kinds";
import { pin, Sheet, type Held, type Lie } from "./Sheet";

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
      <Credit />
    </section>
  );
}

/** The pages, and what can be done with the one that is open, beside its name. */
function Pages({ pages, page, held, adding, t, run, show, move, add }: {
  pages: Page[]; page: Page; held: Held | null; adding: boolean; t: T; run: Run; show: (page: string) => void; move: (page: string) => void; add: () => void;
}) {
  const at = pages.indexOf(page);
  const [over, setOver] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  useEffect(() => setSure(false), [page.id]);
  const remove = () => {
    if (page.tiles.length > 0 && !sure) { setSure(true); return; }
    void run(api.removePage(page.id));
  };
  const target = (id: string) => ({
    onDragOver: (event: DragEvent) => { if (held && id !== page.id) { event.preventDefault(); setOver(id); } },
    onDragLeave: () => setOver(null),
    onDrop: (event: DragEvent) => { event.preventDefault(); setOver(null); move(id); },
    "data-over": over === id ? "" : undefined,
  });
  return (
    <>
      <nav className="pages" aria-label={t("pages")}>
        {pages.map((one, index) => one === page ? (
          <span key={one.id} className="open" role="group" aria-label={t("page", { number: index + 1 })}>
            {pages.length > 1 && <button type="button" aria-label={t("pageEarlier")} title={t("pageEarlier")} disabled={at === 0} onClick={() => void run(api.movePage(page.id, at - 1))}><ArrowLeft size={17} aria-hidden="true" /></button>}
            <b aria-current="page">{t("page", { number: index + 1 })}</b>
            {pages.length > 1 && <>
              <button type="button" aria-label={t("pageLater")} title={t("pageLater")} disabled={at === pages.length - 1} onClick={() => void run(api.movePage(page.id, at + 1))}><ArrowRight size={17} aria-hidden="true" /></button>
              <button type="button" aria-label={t("removePage")} title={t("removePage")} aria-expanded={sure} onClick={remove}><Trash2 size={16} aria-hidden="true" /></button>
            </>}
          </span>
        ) : <button key={one.id} type="button" onClick={() => show(one.id)} {...target(one.id)}>{t("page", { number: index + 1 })}</button>)}
        <IconButton name={t("addPage")} icon={Plus} onClick={() => { const id = crypto.randomUUID(); void run(api.addPage(id)).then((ok) => { if (ok) show(id); }); }} />
        <Button icon={LayoutGrid} aria-pressed={adding} onClick={add}>{t("add")}</Button>
      </nav>
      {sure && (
        <Ask text={t("removePageSure", { count: page.tiles.length })} danger close={{ name: t("close"), run: () => setSure(false) }}>
          <Button kind="danger" icon={Trash2} onClick={remove}>{t("removePage")}</Button>
        </Ask>
      )}
    </>
  );
}

export function App() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [self, setSelf] = useState<SelfUpdate>({ step: "idle" });
  const [problem, setProblem] = useState<Problem | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  /** The tile in the side panel. A new one may have been asked for in a cell. */
  const [editing, setEditing] = useState<{ tile: Tile; spot?: Spot | null } | null>(null);
  /** How the page lies now; the sheet keeps it up to date. */
  const lies = useRef<Lie | null>(null);
  const [held, setHeld] = useState<Held | null>(null);
  const [gone, setGone] = useState<{ tile: Tile; page: string } | null>(null);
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
  useEffect(() => {
    if (!gone) return;
    const timer = setTimeout(() => setGone(null), 12_000);
    return () => clearTimeout(timer);
  }, [gone]);
  const language = overview?.language;
  useEffect(() => { if (language) document.documentElement.lang = language; }, [language]);

  const page = overview?.pages.find((one) => one.id === shown) ?? overview?.pages[0];
  if (!overview || !page) return null;
  const t = words(overview.language);
  const close = () => { setProblem(null); setEditing(null); };
  const show = (id: string) => { setShown(id); close(); };
  /** Keeps the tiles where they are before one comes or goes, or the others would close the gap. */
  const pinned = async () => { if (lies.current) await pin(page, lies.current, lies.current.at); };
  const placed = (tile: Tile, at: Lying): Tile => ({ ...tile, [lies.current?.wide ? "wide" : "tall"]: at });
  const remove = (tile: Tile) => {
    const box = lies.current?.at[page.tiles.findIndex((one) => one.id === tile.id)];
    const back = box ? placed(tile, [box.x, box.y, box.w, box.h]) : tile;
    if (editing?.tile.id === tile.id) close();
    void run(pinned().then(() => api.removeTile(tile.id))).then((ok) => { if (ok) setGone({ page: page.id, tile: back }); });
  };
  const move = (id: string, to: string) => {
    setHeld(null);
    close();
    void run(pinned().then(() => api.moveTile(id, to)));
  };
  const save = (tile: Tile, isNew: boolean) => {
    const { current: lie } = lies;
    const spot = isNew ? editing?.spot : null;
    const size = spot && lie && sizeAt(tile.kind, spot, lie.at, lie.grid.columns);
    if (!spot || !size) return run(api.saveTile(page.id, tile));
    return run(pinned().then(() => api.saveTile(page.id, placed({ ...tile, ...size }, [spot.x, spot.y, size.w, size.h]))));
  };

  return (
    <div className="app">
      <main>
        <header className="row"><Moai of="deck" size={56} /><div><h1>Deck</h1><Hint>{t("boardHint")}</Hint></div></header>
        <Pages pages={overview.pages} page={page} held={held} t={t} run={run} show={show} move={(to) => { if (held) move(held.id, to); }}
          adding={editing !== null && page.tiles.every((tile) => tile.id !== editing.tile.id)} add={() => setEditing({ tile: fresh("button", crypto.randomUUID()) })} />
        <Sheet key={page.id} overview={overview} page={page} chosen={editing?.tile.id} t={t} run={run} held={held} setHeld={setHeld} remove={remove} lies={lies}
          choose={(tile) => setEditing({ tile })} add={(tile, spot) => setEditing({ tile, spot })} />
        {gone && (
          <div className="gone" role="status">
            <span>{t("removed", { name: nameOf(gone.tile, t) })}</span>
            <Button icon={Undo2} onClick={() => { const { tile, page: from } = gone; setGone(null); void run(api.saveTile(from, tile)); }}>{t("undo")}</Button>
            <IconButton name={t("close")} icon={X} onClick={() => setGone(null)} />
          </div>
        )}
      </main>
      <Panel edge="side">
        {problem && <Wrong close={{ name: t("close"), run: () => setProblem(null) }}>{problems[overview.language][problem]}</Wrong>}
        {editing
          ? <Editor key={editing.tile.id} tile={editing.tile} page={page} pages={overview.pages} language={overview.language} t={t} run={run} close={close} save={save}
            remove={() => remove(page.tiles.find((one) => one.id === editing.tile.id) ?? editing.tile)} move={(to) => move(editing.tile.id, to)} />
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
