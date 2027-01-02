/** The window on the PC: the panel as the phones show it, and beside it what can go on it or the widget that was
    chosen. The devices and the settings each take the place of both. */
import { Box as Rows, Button, Choice, Dialog, Frame, IconButton, Note, Problem as Wrong, Section, Select, Settings, Switch, Toasts, useEscape, useMedia, useToasts, type SelfUpdate } from "@noah/ui";
import { RotateCw, Settings2, Smartphone, Trash2 } from "@noah/ui/signs";
import { deck } from "@noah/ui/statues/deck";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { across, gapFor, isWide, joined, landing, ROWS, settle, sizeAt, SIZES, type Box, type Lying, type Spot } from "../tile";
import { api, onSelfUpdate, type Options, type Overview, type Page, type Problem, type Tile } from "./api";
import { DevicesPage } from "./DevicesPage";
import { useDrag, type Board, type Held, type Target } from "./drag";
import { Editor } from "./Editor";
import { example, useKnown } from "./example";
import { problems, words, type T } from "./i18n";
import { differs, fresh, lacking, nameOf } from "./kinds";
import { Pages } from "./Pages";
import { useScreen } from "./screen";
import { pin, Sheet, type Lie } from "./Sheet";
import { Shelf } from "./Shelf";
import licence from "../../LICENSE?raw";

const parts = () => import("../../THIRD_PARTY_NOTICES.txt?raw").then((file) => file.default);

const LOOK_EVERY = 2000;
const SWIPES = ["left", "right", "up", "down"] as const;
/** Goes on with the keyboard at a widget on the page, unless the user is somewhere else already. */
function seek(id: string | undefined) {
  if (id && (document.activeElement ?? document.body) === document.body) document.querySelector<HTMLElement>(`[data-tile="${CSS.escape(id)}"] .tile`)?.focus({ preventScroll: true });
}
/** The devices that show the panel now, or could at once. */
const here = (overview: Overview): number =>
  overview.usb.filter((device) => device.linked && !overview.usbOff.includes(device.serial)).length + overview.paired.filter((device) => device.here).length;

/** Lies over the sheet beside the page while a widget is carried, wherever that is scrolled to. */
function Bin({ over, text }: { over: boolean; text: string }) {
  const [place, setPlace] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const sheet = document.querySelector(".ui-beside")?.getBoundingClientRect();
    if (!sheet) return;
    const top = Math.max(0, sheet.top);
    setPlace({ left: sheet.left, top, width: sheet.width, height: Math.min(sheet.bottom, window.innerHeight) - top });
  }, []);
  if (!place || place.height <= 0) return null;
  return <div className="bin-here" data-drop="bin" data-over={over ? "" : undefined} style={place}><Trash2 size={32} aria-hidden="true" />{text}</div>;
}

/** Whether the notifications of this PC go to the panel, and whether they come up here too. */
function Notices({ overview, t, change }: { overview: Overview; t: T; change: (part: Partial<Options>) => void }) {
  const on = overview.notices === true;
  return (
    <Section title={t("notices")}>
      <Rows plain>
        <Switch label={t("noticesOn")} hint={t("noticesHint")} on={on} onChange={(notices) => change({ notices })} />
        {on && <Switch label={t("quiet")} hint={t("quietHint")} on={overview.quiet} onChange={(quiet) => change({ quiet })} />}
      </Rows>
      {on && !overview.noticeAccess && <Note tone="warn" title={t("noticesDenied")} text={t("noticesDeniedHint")}><Button onClick={() => void api.openNoticeSettings()}>{t("openWindows")}</Button></Note>}
    </Section>
  );
}

export function App() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [self, setSelf] = useState<SelfUpdate>({ step: "idle" });
  const [problem, setProblem] = useState<Problem | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  /** What takes the place of the panel. Before any device has shown it, that is how to get one to. */
  const [open, setOpen] = useState<"devices" | "settings" | null | undefined>(undefined);
  /** The widget beside the page as it is being changed. A new one that has no box yet goes to the first gap. */
  const [editing, setEditing] = useState<{ tile: Tile; box: Box | null } | null>(null);
  /** Where the user was going when something was not kept yet. */
  const [going, setGoing] = useState<(() => void) | null>(null);
  /** The page that is about to go. */
  const [removing, setRemoving] = useState<Page | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  /** The empty cell that was pressed. */
  const [spot, setSpot] = useState<Spot | null>(null);
  /** How the page lies now; the sheet keeps it up to date. */
  const lies = useRef<Lie | null>(null);
  const board = useRef<Board | null>(null);
  const known = useKnown();
  const letGo = useRef<(held: Held, target: Target) => Promise<unknown>>(() => Promise.resolve());
  const drag = useDrag(board, (held, target) => letGo.current(held, target));
  const { toasts, say, drop } = useToasts();
  const small = useMedia("(max-width: 520px)");
  const language = overview?.language ?? "th";
  const t = useMemo(() => words(language), [language]);
  const view = useScreen(overview?.screens ?? [], t);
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
  useEffect(() => { document.documentElement.lang = language; }, [language]);
  const carrying = drag.held !== null;
  useEffect(() => { document.documentElement.toggleAttribute("data-carrying", carrying); }, [carrying]);
  useEffect(() => {
    if (!added) return;
    const timer = setTimeout(() => setAdded(null), 1600);
    return () => clearTimeout(timer);
  }, [added]);
  useEscape(spot && open === null && !editing ? () => setSpot(null) : undefined);
  // What was changed is where the keyboard goes on once that is over.
  const changed = editing?.tile.id;
  useEffect(() => (changed ? () => { setTimeout(() => seek(changed), 0); } : undefined), [changed]);
  useEffect(() => { if (overview) setOpen((now) => (now === undefined ? (overview.screens.length === 0 && here(overview) === 0 ? "devices" : null) : now)); }, [overview]);

  // The first device that shows the panel: what comes next is to arrange it.
  const screens = overview?.screens.length;
  const before = useRef(screens);
  const newest = overview?.screens[0]?.name;
  useEffect(() => {
    if (before.current === 0 && screens && newest) say({ text: t("firstOpen", { name: newest }), action: { name: t("arrange"), run: () => setOpen(null) } });
    before.current = screens;
  }, [screens, newest, say, t]);

  const page = overview?.pages.find((one) => one.id === shown) ?? overview?.pages[0];
  const opened = page?.id;
  // The page on show stays on show when the pages change places.
  useEffect(() => { if (opened) setShown(opened); }, [opened]);
  if (!overview || !page || open === undefined) return null;

  const saved = editing ? page.tiles.find((one) => one.id === editing.tile.id) : undefined;
  const typed = editing !== null && differs(editing.tile, saved ?? fresh(editing.tile.kind, editing.tile.id));
  const shut = () => { setProblem(null); setEditing(null); setSpot(null); };
  /** Goes on to something else, once what was typed is kept or given up. */
  const leave = (then: () => void) => { if (typed) setGoing(() => then); else { shut(); then(); } };
  const show = (id: string) => { shut(); setShown(id); };

  /** Keeps the tiles where they are before one comes or goes, or the others would close the gap. */
  const pinned = async () => { if (lies.current) await pin(page, lies.current, lies.current.at); };
  const placed = (tile: Tile, at: Lying): Tile => ({ ...tile, [lies.current?.wide ? "wide" : "tall"]: at });
  const remove = async (tile: Tile) => {
    const index = page.tiles.findIndex((one) => one.id === tile.id);
    const box = lies.current?.at[index];
    const back = box ? placed(tile, [box.x, box.y, box.w, box.h]) : tile;
    if (editing?.tile.id === tile.id) shut();
    if (!(await run(pinned().then(() => api.removeTile(tile.id))))) return;
    seek((page.tiles[index + 1] ?? page.tiles[index - 1])?.id);
    say({ text: t("removed", { name: nameOf(tile, t) }), action: { name: t("undo"), run: () => void run(api.saveTile(page.id, back)) } });
  };
  const move = async (id: string, to: string) => {
    if (!(await run(pinned().then(() => api.moveTile(id, to))))) return;
    // What is being changed goes along.
    if (editing?.tile.id === id) setShown(to); else show(to);
    setAdded(id);
  };
  /** A new tile: into its box, where the others make room, or else to the first gap. */
  const put = async (tile: Tile, box: Box | null) => {
    const { current: lie } = lies;
    const ok = await run(!box || !lie ? pinned().then(() => api.saveTile(page.id, tile))
      : pin(page, lie, joined(lie.at, box, lie.grid.columns)).then(() => api.saveTile(page.id, placed({ ...tile, w: box.w, h: box.h }, [box.x, box.y, box.w, box.h]))));
    if (ok) setAdded(tile.id);
    return ok;
  };
  const bring = (tile: Tile, box: Box | null): Promise<unknown> => {
    shut();
    if (!lacking(tile)) return put(tile, box);
    setEditing({ tile, box });
    return Promise.resolve();
  };
  /** Pressed on the shelf: into the chosen cell, as large as fits there, or else into the first gap. */
  const take = (tile: Tile) => {
    const { current: lie } = lies;
    if (!lie) return;
    const [w, h] = SIZES[tile.kind][0]!;
    const { grid, at } = lie;
    if (!spot) { const gap = gapFor({ w, h }, at, grid.columns); void bring(tile, gap.y + h <= ROWS.most ? gap : null); return; }
    const size = sizeAt(tile.kind, spot, at, grid.columns);
    void bring(tile, size ? { ...spot, ...size } : landing({ x: spot.x * (grid.w + grid.gap), y: spot.y * (grid.h + grid.gap) }, { w, h }, grid));
  };
  letGo.current = async ({ tile, grab }, target) => {
    if (!grab) {
      if (target.at === "board") return bring(tile, target.box);
      if (target.at !== "page") return;
      if (lacking(tile)) { show(target.id); setEditing({ tile, box: null }); return; }
      if (await run(api.saveTile(target.id, tile))) { show(target.id); setAdded(tile.id); }
      return;
    }
    if (target.at === "bin") return remove(tile);
    if (target.at === "page") return move(tile.id, target.id);
    const { current: lie } = lies;
    const index = page.tiles.findIndex((one) => one.id === tile.id);
    const from = lie?.at[index];
    if (!lie || !from || (from.x === target.box.x && from.y === target.box.y)) return;
    return run(pin(page, lie, settle(lie.at, index, target.box, across(lie.grid, target.box))));
  };
  /** Moved or pulled at the edges while it was being changed. */
  const whole = (tile: Tile): Tile => {
    if (!saved) return tile;
    const { w, h, wide, tall } = saved;
    return { ...tile, w, h, ...(wide && { wide }), ...(tall && { tall }) };
  };
  const keep = async (tile: Tile, then?: () => void) => {
    if (!(await (saved ? run(api.saveTile(page.id, whole(tile))) : put(tile, editing?.box ?? null)))) return;
    setGoing(null);
    shut();
    then?.();
  };
  const removePage = async ({ id }: Page) => { setRemoving(null); if (await run(api.removePage(id)) && id === page.id) shut(); };
  const addPage = () => leave(() => { const id = crypto.randomUUID(); void run(api.addPage(id)).then((ok) => { if (ok) setShown(id); }); });

  const count = here(overview);
  const wrong = problem && <Wrong close={{ name: t("close"), run: () => setProblem(null) }}>{problems[language][problem]}</Wrong>;
  const change = (part: Partial<Options>) => void run(api.saveOptions({ ...overview, ...part }));
  const shelf = example({ id: "", tiles: [] }, known, t);
  const beside = {
    label: editing ? nameOf(editing.tile, t) || t("create") : t("things"),
    about: changed ?? (spot ? "spot" : null),
    content: <>
      {wrong}
      {editing ? (
        <Editor key={editing.tile.id} tile={editing.tile} saved={saved} page={page} pages={overview.pages} language={language} t={t} leaving={going && { stay: () => setGoing(null), go: () => { setGoing(null); shut(); going(); } }}
          onChange={(tile) => setEditing({ ...editing, tile })} onPick={(tile) => { setEditing({ ...editing, tile }); void run(api.saveTile(page.id, whole(tile))); }}
          notices={overview.notices === true} onNotices={() => change({ notices: true })} onSave={(tile, then) => void keep(tile, then)} onRemove={() => void remove(saved ?? editing.tile)} onMove={(to) => void move(editing.tile.id, to)} onClose={() => leave(() => undefined)} />
      ) : <Shelf spot={spot !== null} state={shelf} language={language} notices={overview.notices === null ? { on: () => change({ notices: true }), never: () => change({ notices: false }) } : null} t={t} lift={drag.lift} take={take} />}
    </>,
  };

  return (
    <>
      <Frame of={deck} name="Deck" at={open ?? "panel"} {...(open === null ? { beside } : {})} top={<>
        {(self.step === "available" || self.step === "ready") && <Button kind="primary" onClick={() => void api.installUpdate()}>{t("update", { version: self.version })}</Button>}
        <Button kind={count > 0 || open === "devices" ? "quiet" : "soft"} icon={Smartphone} aria-pressed={open === "devices"} aria-label={small ? t(count > 0 ? "card.some" : "connect", { count }) : undefined} onClick={() => setOpen(open === "devices" ? null : "devices")}>
          {count > 0 ? <span className="here">{small ? count : t("card.some", { count })}</span> : !small && t("connect")}
        </Button>
        <IconButton icon={Settings2} name={t("settings")} aria-pressed={open === "settings"} onClick={() => setOpen(open === "settings" ? null : "settings")} />
      </>}>
        {open === "devices" ? <DevicesPage overview={overview} first={overview.screens.length === 0} wrong={wrong} t={t} run={run} say={say} close={() => setOpen(null)} />
          : open === "settings" ? <>
            {wrong}
            <Settings of={deck} name="Deck" version={overview.version} language={language} onLanguage={(language) => change({ language })}
              start={{ on: overview.startWithWindows, onChange: (on) => void run(api.setStartWithWindows(on)) }}
              work={<Switch label={t("keepRunning")} hint={t("keepHint")} on={overview.keepRunning} onChange={(keepRunning) => change({ keepRunning })} />}
              update={self} auto={overview.autoUpdate} onAuto={(autoUpdate) => change({ autoUpdate })} onCheck={() => void api.checkUpdate()} onInstall={() => void api.installUpdate()}
              licence={licence} parts={parts} onClose={() => setOpen(null)}>
              <Notices overview={overview} t={t} change={change} />
              <Section title={t("panel")}><Rows plain><Choice row label={t("swipe")} value={overview.swipe} options={SWIPES.map((way) => [way, t(`swipe.${way}`)] as const)} onPick={(way) => void run(api.setSwipe(way))} /></Rows></Section>
            </Settings>
          </> : (
            <div className="bench">
              <h1 className="ui-hidden">{t("panel")}</h1>
              <header className="bench-top">
                <Pages pages={overview.pages} page={page} screen={view.screen} drag={drag} t={t} onShow={(id) => leave(() => setShown(id))} onAdd={addPage} onMove={(id, to) => run(api.movePage(id, to))}
                  onRemove={(one) => {
                    const go = () => { if (one.tiles.length > 0) setRemoving(one); else void removePage(one); };
                    if (one === page) leave(go); else go();
                  }} />
                <div className="seen-on">
                  <Select bare label={t("screen")} title={t("screen")} value={view.screen.id} options={view.screens.map(({ id, name }) => [id, name] as const)} onPick={view.pick} />
                  <IconButton name={t(isWide(view.screen) ? "turnTall" : "turnWide")} icon={RotateCw} onClick={view.turn} />
                </div>
              </header>
              <Sheet key={page.id} page={page} screen={view.screen} editing={editing} added={added} state={example(page, known, t)} language={language} t={t} run={run} remove={(tile) => void remove(tile)} lies={lies} drag={drag} board={board}
                note={t(view.example && overview.screens.length === 0 ? "noScreen" : "figures", { way: t(isWide(view.screen) ? "wide" : "tall") })}
                choose={(tile) => { if (editing?.tile.id !== tile.id) leave(() => setEditing({ tile, box: null })); }} spot={spot} aim={(cell) => leave(() => setSpot(spot?.x === cell.x && spot.y === cell.y ? null : cell))} />
            </div>
          )}
      </Frame>
      {drag.held?.grab && !drag.dropped && <Bin over={drag.target?.at === "bin"} text={t("binHere")} />}
      {removing && (
        <Dialog danger title={t("removePageTitle", { number: overview.pages.findIndex((one) => one.id === removing.id) + 1 })} text={t("removePageSure", { count: removing.tiles.length })} close={{ name: t("close"), run: () => setRemoving(null) }}
          actions={<Button kind="danger" icon={Trash2} onClick={() => void removePage(removing)}>{t("removePage")}</Button>} />
      )}
      <Toasts toasts={toasts} closeName={t("close")} onDrop={drop} />
    </>
  );
}
