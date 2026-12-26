/** The window on the PC: the panel as the phones show it, and beside it what can go on it, the devices and the settings. */
import { About, Button, Choice, IconButton, Mark, Panel, Problem as Wrong, Switch } from "@noah/ui";
import { Blocks, Settings2, Smartphone, Trash2, Undo2, X, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { joined, landing, settle, sizeAt, SIZES, type Box, type Lying, type Spot } from "../tile";
import { api, onSelfUpdate, type Options, type Overview, type Problem, type SelfUpdate, type Tile } from "./api";
import { Devices } from "./Devices";
import { useDrag, type Board, type Held, type Target } from "./drag";
import { Editor } from "./Editor";
import { example, useKnown } from "./example";
import { problems, words, type T } from "./i18n";
import { isWhole, nameOf } from "./kinds";
import { Pages } from "./Pages";
import { pin, Sheet, type Draft, type Lie } from "./Sheet";
import { Shelf } from "./Shelf";
import licence from "../../LICENSE?raw";

const parts = () => import("../../THIRD_PARTY_NOTICES.txt?raw").then((file) => file.default);

const LOOK_EVERY = 2000;
const SWIPES = ["left", "right", "up", "down"] as const;
type Run = (work: Promise<unknown>) => Promise<boolean>;
type Side = "things" | "devices" | "settings";
const SIDES: readonly (readonly [Side, LucideIcon])[] = [["things", Blocks], ["devices", Smartphone], ["settings", Settings2]];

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
      <Choice label={t("swipe")} value={overview.swipe} options={SWIPES.map((way) => [way, t(`swipe.${way}`)] as const)} onPick={(way) => void run(api.setSwipe(way))} />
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
      <About of="deck" name="NOAH Deck" version={overview.version} language={language} licence={licence} parts={parts} />
    </section>
  );
}

export function App() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [self, setSelf] = useState<SelfUpdate>({ step: "idle" });
  const [problem, setProblem] = useState<Problem | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const [side, setSide] = useState<Side | null>(null);
  /** The tile in the side panel. A new one that has no box yet goes to the first gap. */
  const [editing, setEditing] = useState<{ tile: Tile; box?: Box | null } | null>(null);
  /** The empty cell that was pressed. */
  const [spot, setSpot] = useState<Spot | null>(null);
  /** How the page lies now; the sheet keeps it up to date. */
  const lies = useRef<Lie | null>(null);
  const board = useRef<Board | null>(null);
  const known = useKnown();
  const letGo = useRef<(held: Held, target: Target) => Promise<unknown>>(() => Promise.resolve());
  const drag = useDrag(board, (held, target) => letGo.current(held, target));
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
  const opened = page?.id;
  // The page on show stays on show when the pages change places.
  useEffect(() => { if (opened) setShown(opened); }, [opened]);
  if (!overview || !page) return null;
  const t = words(overview.language);
  const close = () => { setProblem(null); setEditing(null); setSpot(null); };
  const show = (id: string) => { setShown(id); close(); };
  /** Keeps the tiles where they are before one comes or goes, or the others would close the gap. */
  const pinned = async () => { if (lies.current) await pin(page, lies.current, lies.current.at); };
  const placed = (tile: Tile, at: Lying): Tile => ({ ...tile, [lies.current?.wide ? "wide" : "tall"]: at });
  const remove = (tile: Tile) => {
    const box = lies.current?.at[page.tiles.findIndex((one) => one.id === tile.id)];
    const back = box ? placed(tile, [box.x, box.y, box.w, box.h]) : tile;
    if (editing?.tile.id === tile.id) close();
    return run(pinned().then(() => api.removeTile(tile.id))).then((ok) => { if (ok) setGone({ page: page.id, tile: back }); });
  };
  const move = (id: string, to: string) => run(pinned().then(() => api.moveTile(id, to))).then((ok) => { if (ok) show(to); });
  /** A new tile: into its box, where the others make room, or else to the first gap. */
  const put = (tile: Tile, box: Box | null | undefined) => {
    const { current: lie } = lies;
    if (!box || !lie) return run(pinned().then(() => api.saveTile(page.id, tile)));
    const { x, y, w, h } = box;
    return run(pin(page, lie, joined(lie.at, box, lie.grid.columns)).then(() => api.saveTile(page.id, placed({ ...tile, w, h }, [x, y, w, h]))));
  };
  const bring = (tile: Tile, box: Box | null): Promise<unknown> => {
    setSpot(null);
    if (isWhole(tile)) return put(tile, box);
    setEditing({ tile, box });
    return Promise.resolve();
  };
  /** Pressed on the shelf: into the chosen cell, as large as fits there. */
  const take = (tile: Tile) => {
    const { current: lie } = lies;
    const [w, h] = SIZES[tile.kind][0]!;
    const size = spot && lie && sizeAt(tile.kind, spot, lie.at, lie.grid.columns);
    void bring(tile, spot && lie ? (size ? { ...spot, ...size } : landing({ x: spot.x * (lie.grid.w + lie.grid.gap), y: spot.y * (lie.grid.h + lie.grid.gap) }, { w, h }, lie.grid)) : null);
  };
  letGo.current = async ({ tile, grab }, target) => {
    if (!grab) {
      if (target.at === "board") return bring(tile, target.box);
      if (target.at === "page" && isWhole(tile)) return run(api.saveTile(target.id, tile)).then((ok) => { if (ok) show(target.id); });
      return;
    }
    if (target.at === "bin") return remove(tile);
    if (target.at === "page") return move(tile.id, target.id);
    const { current: lie } = lies;
    const index = page.tiles.findIndex((one) => one.id === tile.id);
    const from = lie?.at[index];
    if (!lie || !from || (from.x === target.box.x && from.y === target.box.y)) return;
    return run(pin(page, lie, settle(lie.at, index, target.box, lie.grid.columns)));
  };
  const isNew = editing !== null && page.tiles.every((tile) => tile.id !== editing.tile.id);
  const draft: Draft | null = editing?.box && isNew ? { tile: editing.tile, box: editing.box } : null;
  const connected = overview.usb.some((device) => device.linked && !overview.usbOff.includes(device.serial)) || overview.paired.some((device) => device.here);
  // Before any device has shown the panel, that is what comes first.
  const open = side ?? (overview.screens.length === 0 && !connected ? "devices" : "things");
  const canRemove = drag.held?.grab && !drag.dropped;

  return (
    <div className="app" data-carrying={drag.held ? "" : undefined}>
      <main>
        <header className="top"><Mark of="deck" size={44} /><h1>Deck</h1><Pages pages={overview.pages} page={page} drag={drag} t={t} run={run} show={show} /></header>
        <Sheet key={page.id} overview={overview} page={page} chosen={editing?.tile.id} state={example(page, known, t)} t={t} run={run} remove={(tile) => void remove(tile)} lies={lies} drag={drag} board={board} draft={draft}
          choose={(tile) => { setSpot(null); setEditing({ tile }); }} spot={spot} aim={(cell) => { setEditing(null); setSide("things"); setSpot(spot?.x === cell.x && spot.y === cell.y ? null : cell); }} />
        {gone && (
          <div className="gone" role="status">
            <span>{t("removed", { name: nameOf(gone.tile, t) })}</span>
            <Button icon={Undo2} onClick={() => { const { tile, page: from } = gone; setGone(null); void run(api.saveTile(from, tile)); }}>{t("undo")}</Button>
            <IconButton name={t("close")} icon={X} onClick={() => setGone(null)} />
          </div>
        )}
      </main>
      <div className="side">
        <Panel edge="side">
          {!editing && (
            <div className="sides" role="tablist">
              {SIDES.map(([name, Icon]) => (
                <button key={name} type="button" role="tab" aria-selected={open === name} onClick={() => setSide(name)}><Icon size={18} aria-hidden="true" />{t(name)}{name === "devices" && connected && <i title={t("linked")} />}</button>
              ))}
            </div>
          )}
          {problem && <Wrong close={{ name: t("close"), run: () => setProblem(null) }}>{problems[overview.language][problem]}</Wrong>}
          {editing
            ? <Editor key={editing.tile.id} tile={editing.tile} page={page} pages={overview.pages} language={overview.language} t={t} run={run} close={close}
              save={(tile, fresh) => (fresh ? put(tile, editing.box) : run(api.saveTile(page.id, tile)))}
              remove={() => void remove(page.tiles.find((one) => one.id === editing.tile.id) ?? editing.tile)} move={(to) => void move(editing.tile.id, to)} />
            : open === "things" ? <Shelf spot={spot !== null} t={t} lift={drag.lift} take={take} />
            : open === "devices" ? <Devices overview={overview} t={t} run={run} />
            : <Settings overview={overview} self={self} t={t} run={run} />}
        </Panel>
        {canRemove && <div className="bin-here" data-drop="bin" data-over={drag.target?.at === "bin" ? "" : undefined}><Trash2 size={30} strokeWidth={1.7} aria-hidden="true" />{t("binHere")}</div>}
      </div>
    </div>
  );
}
