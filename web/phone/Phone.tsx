/** The panel on a phone or tablet: the pages made on the PC, one swipe apart. */
import { Button, Choice, IconButton, Moai, Switch } from "@noah/ui";
import { Bell, Maximize, Settings2 } from "@noah/ui/signs";
import { deck } from "@noah/ui/statues/deck";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Notice } from "../choice";
import { arrange, isWide, places, type Room, type Swipe } from "../tile";
import { failures, isFailure } from "../words";
import { api, deviceName, isFar, Refusal, showDeckOf, type Far, type Layout, type Page, type State } from "./api";
import { app, type Theme } from "./app";
import { readyBell } from "./bell";
import { useDialog } from "./dialog";
import { buzz, kept } from "./kept";
import { connect } from "./live";
import { Banner, NoticeList } from "./notices";
import { Computers, keepPc, keptPc, type Other } from "./pcs";
import { Place } from "./Tiles";
import type { Doing } from "./tile";
import { words, type T } from "./words";

/** That this PC cannot be reached, or that it cannot reach the other one. */
type Trouble = "offline" | "unpaired" | "code" | Far;
const UNKNOWN: State = { revision: 0, sound: null, devices: null, pc: null, media: null, usage: null, batteries: null, notices: null, programs: null, brightness: null, windows: null };

function useAwake() {
  const can = app !== undefined || "wakeLock" in navigator;
  const [on, setOn] = useState(() => kept.get("awake") !== "no");
  useEffect(() => {
    if (app) { app.awake?.(on); return; }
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
  const [theme, setTheme] = useState<Theme>(() => { const was = kept.get("theme"); return was === "light" || was === "dark" ? was : "auto"; });
  useEffect(() => { if (theme === "auto") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = theme; app?.theme?.(theme); }, [theme]);
  return [theme, (next: Theme) => { kept.set("theme", next); setTheme(next); }] as const;
}

/** What belongs to this screen and not to the PC. */
function Here({ t, close }: { t: T; close: () => void }) {
  const [canStayAwake, awake, setAwake] = useAwake();
  const [theme, setTheme] = useTheme();
  return (
    <>
      <h2>{t("here")}</h2>
      {canStayAwake && <Switch label={t("awake")} hint={t("awakeHint")} on={awake} onChange={setAwake} />}
      <Choice label={t("theme")} value={theme} options={[["auto", t("auto")], ["light", t("light")], ["dark", t("dark")]]} onPick={setTheme} />
      <div className="ui-actions">
        <Button onClick={close}>{t("close")}</Button>
        {!app && document.fullscreenEnabled && !matchMedia("(display-mode: fullscreen)").matches && (
          <Button icon={Maximize} onClick={() => { close(); void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()); }}>{t("full")}</Button>
        )}
      </div>
    </>
  );
}

/** By this the PC tells two devices of the same name apart. */
const ME = kept.get("screen") ?? Array.from({ length: 4 }, () => Math.random().toString(36).slice(2, 7).padEnd(5, "0")).join("");
kept.set("screen", ME);
type Shared = Doing & { t: T; language: Layout["language"]; state: State; paged: boolean; room: Room; all: () => void };

const Sheet = memo(function Sheet({ page, number, room, ...rest }: Shared & { page: Page; number: number }) {
  const { grid, at } = useMemo(() => {
    const wide = isWide(room);
    const grid = arrange(page.tiles, room, wide ? { columns: page.wide, rows: page.wideRows } : { columns: page.tall, rows: page.tallRows });
    return { grid, at: places(page.tiles, grid.columns, wide ? "wide" : "tall").at };
  }, [page, room]);
  return (
    <section className="page" aria-label={rest.t("page", { number })}>
      {page.tiles.length === 0 ? <p className="empty">{rest.t("empty")}</p> : (
        <div className="grid" style={{ gridTemplateColumns: `repeat(${grid.columns}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${grid.rows}, ${grid.h}px)`, gridAutoRows: `${grid.h}px`, gap: grid.gap }}>
          {page.tiles.map((tile, index) => <Place key={tile.id} tile={tile} at={at[index]!} grid={grid} {...rest} />)}
        </div>
      )}
    </section>
  );
});

/** The browser itself scrolls from page to page, so a finger is followed without any script. */
function Pager({ pages, swipe, at, onPage, ...rest }: Omit<Shared, "room" | "paged"> & { pages: Page[]; swipe: Swipe; at: number; onPage: (at: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<Room | null>(null);
  const upright = swipe === "up" || swipe === "down";
  const seen = useRef(at);

  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => {
      const width = element.clientWidth;
      const height = element.clientHeight;
      setRoom((before) => (before?.width === width && before.height === height ? before : { width, height }));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    return () => watch.disconnect();
  }, []);

  // The window on the PC shows a page as it is here, so it has to know how much room there is. If that fails, the
  // next turn of the device tells it.
  useEffect(() => {
    if (!room) return;
    const timer = setTimeout(() => { void api.screen(ME, room).catch(() => {}); }, 500);
    return () => clearTimeout(timer);
  }, [room]);

  const go = useCallback((to: number, smooth: boolean) => {
    const element = box.current;
    if (!element) return;
    // Pages that lie to the left or above are reached by negative numbers.
    const along = to * (upright ? element.clientHeight : element.clientWidth) * (swipe === "right" || swipe === "down" ? -1 : 1);
    element.scrollTo({ [upright ? "top" : "left"]: along, behavior: smooth ? "smooth" : "auto" });
  }, [swipe, upright]);
  // Turning the phone, or another direction, must not turn the page.
  useLayoutEffect(() => { if (room) go(seen.current, false); }, [room, go]);
  useEffect(() => { if (at !== seen.current) { seen.current = at; go(at, true); } }, [at, go]);

  return (
    <div ref={box} className="pager" data-swipe={swipe} onScroll={(event) => {
      const element = event.currentTarget;
      const now = Math.round(Math.abs(upright ? element.scrollTop / element.clientHeight : element.scrollLeft / element.clientWidth));
      if (now !== seen.current && now < pages.length) { seen.current = now; onPage(now); }
    }}>
      {room && pages.map((page, index) => <Sheet key={page.id} page={page} number={index + 1} room={room} paged={pages.length > 1} {...rest} />)}
    </div>
  );
}

/** What was just put away here is gone at once, not when the PC has said so. */
function useNotices(known: Notice[] | null, run: Doing["run"]) {
  const [gone, setGone] = useState<readonly number[]>([]);
  // Once the PC does not name them any more, they need not be remembered.
  useEffect(() => { setGone((before) => { const still = before.filter((id) => known?.some((one) => one.id === id)); return still.length === before.length ? before : still; }); }, [known]);
  const notices = useMemo(() => known?.filter((one) => !gone.includes(one.id)) ?? null, [known, gone]);
  const away = useCallback((ids: number[], work: () => Promise<unknown>) => {
    setGone((before) => [...before, ...ids]);
    run(work().catch((error: unknown) => { setGone((before) => before.filter((id) => !ids.includes(id))); throw error; }));
  }, [run]);
  const notice = useCallback((id: number, act: "open" | "dismiss") => away([id], () => api.notice(id, act)), [away]);
  const shown = useRef(notices);
  shown.current = notices;
  const clear = useCallback(() => { const ids = (shown.current ?? []).map((one) => one.id); away(ids, () => api.clear(ids)); }, [away]);

  // Only what comes while this page is there is news. What was there before waits in the list.
  const [news, setNews] = useState<Notice | null>(null);
  const seen = useRef<ReadonlySet<number> | null>(null);
  useEffect(() => {
    if (!known) { seen.current = null; return; }
    const newest = known[0];
    if (seen.current && newest && !seen.current.has(newest.id)) { setNews(newest); buzz([40, 60, 40]); }
    seen.current = new Set(known.map((one) => one.id));
  }, [known]);
  useEffect(() => {
    if (!news) return;
    const timer = setTimeout(() => setNews(null), 7000);
    return () => clearTimeout(timer);
  }, [news]);
  return { notices, notice, clear, news: news && notices?.some((one) => one.id === news.id) ? news : null, over: () => setNews(null) };
}

/** Everything of a PC goes when another one is shown. */
export function Phone() {
  const [pc, setPc] = useState(() => { const pc = keptPc(); showDeckOf(pc?.id ?? null); return pc; });
  const show = useCallback((to: Other | null) => { keepPc(to); showDeckOf(to?.id ?? null); setPc(to); }, []);
  return <Panel key={pc?.id ?? ""} pc={pc} show={show} />;
}

function Panel({ pc, show }: { pc: Other | null; show: (pc: Other | null) => void }) {
  const pageOf = pc ? `page/${pc.id}` : "page";
  const [layout, setLayout] = useState<Layout | null>(null);
  const [state, setState] = useState(UNKNOWN);
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const [notice, setNotice] = useState("");
  const [page, setPage] = useState(() => Number(kept.get(pageOf)) || 0);
  const language = layout?.language ?? (navigator.language.startsWith("th") ? "th" : "en");
  const t = useMemo(() => words(language), [language]);

  const isOther = pc !== null;
  const lose = useCallback((error: unknown) => {
    const unpaired = error instanceof Refusal && error.status === 401;
    if (isOther && error instanceof Refusal && !unpaired) {
      // This PC is there, and says why the other one is not.
      setTrouble(isFar(error.reason) ? error.reason : "pcAway");
      return true;
    }
    // A used code says more than that the device is not paired.
    setTrouble((before) => (unpaired ? (before === "code" ? "code" : "unpaired") : "offline"));
    // The app looks for the PC on every way it knows, and opens this page anew.
    app?.lost?.();
    return app === undefined;
  }, [isOther]);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let over = false;
    let revision = 0;
    let version: string | undefined;
    const hear = (part: Partial<State>) => {
      setTrouble(null);
      if (Object.keys(part).length > 0) setState((before) => ({ ...before, ...part }));
      if (part.revision !== undefined && part.revision !== revision) {
        void api.layout().then((newer) => {
          // Deck was updated on the PC, and this page is still the one of before.
          if (version !== undefined && version !== newer.version) { location.reload(); return; }
          version = newer.version;
          revision = newer.revision;
          if (!over) setLayout(newer);
        }, (error: unknown) => { lose(error); });
      }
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
      if (!over) stop = connect(hear, lose);
    };
    void begin();
    return () => { over = true; stop?.(); };
  }, [lose]);

  const seen = layout !== null || trouble !== null;
  useEffect(() => { if (seen) app?.ready?.(); }, [seen]);
  useEffect(() => { document.documentElement.lang = language; }, [language]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  const fail = useCallback((error: unknown) => {
    if (!(error instanceof Refusal) || error.status === 401 || isFar(error.reason)) lose(error);
    else if (isFailure(error.reason)) setNotice(failures[language][error.reason]);
    else setNotice(words(language)(error.reason === "gone" ? "gone" : "offline"));
  }, [language, lose]);
  const run = useCallback((work: Promise<unknown>) => { void work.catch(fail); }, [fail]);
  const turn = useCallback((to: number) => { kept.set(pageOf, String(to)); setPage(to); }, [pageOf]);
  // An alarm rings by itself, which a browser only allows once this page was tapped.
  const rings = layout?.pages.some(({ tiles }) => tiles.some((tile) => tile.kind === "timer" && tile.at)) ?? false;
  useEffect(() => {
    if (!rings) return;
    document.addEventListener("click", readyBell, { once: true });
    return () => document.removeEventListener("click", readyBell);
  }, [rings]);
  const { notices, notice: about, clear, news, over } = useNotices(state.notices, run);
  const shown = useMemo(() => ({ ...state, notices }), [state, notices]);
  const { box, open: all, close, shut } = useDialog();
  const here = useDialog();

  if (!layout || trouble === "unpaired" || trouble === "code") {
    if (!trouble) return null;
    return (
      <main className="alone">
        <Moai of={deck} size={170} state="ghost" /><h1>{pc && trouble !== "offline" ? pc.name : t(trouble)}</h1>
        <p>{pc && trouble !== "offline" && <strong>{t(trouble)}</strong>}{t(`${trouble}Hint`)}</p>
        {pc && trouble !== "unpaired" && trouble !== "code" && <div className="ui-actions"><Computers pc={pc} show={show} plain t={t} /><Button kind="primary" onClick={() => show(null)}>{t("pcBack")}</Button></div>}
      </main>
    );
  }
  const { pages } = layout;
  const at = Math.min(page, pages.length - 1);
  return (
    <>
      <header>
        <Moai of={deck} size={40} state={trouble ? "ghost" : "whole"} />
        {pages.length > 1 && (
          <nav>{pages.map(({ id }, index) => <button key={id} type="button" aria-label={t("page", { number: index + 1 })} aria-current={index === at ? "page" : undefined} onClick={() => turn(index)} />)}</nav>
        )}
        <span className="tools">
          <Computers pc={pc} show={show} t={t} />
          <button type="button" className="bell" data-some={notices?.length ? "" : undefined} aria-label={`${t("notices")} ${notices?.length ?? ""}`} onClick={all}><Bell size={21} aria-hidden="true" />{notices && notices.length > 0 && <b>{notices.length}</b>}</button>
          <IconButton name={t("here")} icon={Settings2} onClick={here.open} />
        </span>
      </header>
      <main data-offline={trouble ? "" : undefined} inert={trouble !== null}>
        <Pager pages={pages} swipe={layout.swipe} at={at} onPage={turn} t={t} language={language} state={shown} run={run} fail={fail} notice={about} clear={clear} all={all} />
      </main>
      {/* The list on the page shows it already. */}
      {news && !trouble && !pages[at]?.tiles.some(({ kind }) => kind === "notices") && <Banner key={news.id} of={news} t={t} notice={about} onGone={over} />}
      <dialog ref={here.box} aria-label={t("here")} onClick={here.shut}><Here t={t} close={here.close} /></dialog>
      <dialog ref={box} className="all" aria-label={t("notices")} onClick={shut}>
        {notices ? <NoticeList of={notices} t={t} language={language} notice={about} clear={clear} /> : <p className="nothing"><Bell size={26} aria-hidden="true" />{t("noticesOff")}</p>}
        <div className="ui-actions">
          <Button onClick={close}>{t("close")}</Button>
          {!notices && <Button kind="primary" onClick={() => { run(api.open("deck", false)); close(); }}>{t("openDeck")}</Button>}
        </div>
      </dialog>
      <div className="notice" role="status">{trouble ? <><strong>{t(trouble)}</strong> {t(`${trouble}Hint`)}</> : notice}</div>
    </>
  );
}
