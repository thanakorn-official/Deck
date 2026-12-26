/** The panel on a phone or tablet: the pages made on the PC, one swipe apart. */
import { IconButton, Mark, Moai } from "@noah/ui";
import { Coffee, Maximize, SunMoon } from "lucide-react";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { arrange, isWide, places, type Room, type Swipe } from "../tile";
import { failures, isFailure } from "../words";
import { api, deviceName, Refusal, type Layout, type Page, type State } from "./api";
import { kept } from "./kept";
import { connect } from "./live";
import { Place, type Doing } from "./Tiles";
import { words, type T } from "./words";

type Trouble = "offline" | "unpaired" | "code";
/** What Deck's own app for Android offers: android/java/app/noah/deck/Main.java. */
interface App { awake?(on: boolean): void; lost?(): void; ready?(): void }
const app = (window as unknown as { DeckApp?: App }).DeckApp;
const UNKNOWN: State = { revision: 0, sound: null, devices: null, pc: null, media: null, usage: null, batteries: null };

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
  const [theme, setTheme] = useState(() => kept.get("theme"));
  useEffect(() => { if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme; }, [theme]);
  return () => {
    const dark = theme ? theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    const next = dark ? "light" : "dark";
    kept.set("theme", next);
    setTheme(next);
  };
}

/** By this the PC tells two devices of the same name apart. */
const ME = kept.get("screen") ?? Array.from({ length: 4 }, () => Math.random().toString(36).slice(2, 7).padEnd(5, "0")).join("");
kept.set("screen", ME);
type Shared = Doing & { t: T; language: Layout["language"]; state: State; paged: boolean; room: Room };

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

export function Phone() {
  const [layout, setLayout] = useState<Layout | null>(null);
  const [state, setState] = useState(UNKNOWN);
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const [notice, setNotice] = useState("");
  const [page, setPage] = useState(() => Number(kept.get("page")) || 0);
  const [canStayAwake, awake, setAwake] = useAwake();
  const switchTheme = useTheme();
  const language = layout?.language ?? (navigator.language.startsWith("th") ? "th" : "en");
  const t = useMemo(() => words(language), [language]);

  const lose = useCallback((error: unknown) => {
    const unpaired = error instanceof Refusal && error.status === 401;
    // A used code says more than that the device is not paired.
    setTrouble((before) => (unpaired ? (before === "code" ? "code" : "unpaired") : "offline"));
    // The app looks for the PC on every way it knows, and opens this page anew.
    app?.lost?.();
    return app === undefined;
  }, []);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let over = false;
    let revision = 0;
    const hear = (part: Partial<State>) => {
      setTrouble(null);
      if (Object.keys(part).length > 0) setState((before) => ({ ...before, ...part }));
      if (part.revision !== undefined && part.revision !== revision) {
        void api.layout().then((newer) => { revision = newer.revision; if (!over) setLayout(newer); }, (error: unknown) => { lose(error); });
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
    if (!(error instanceof Refusal) || error.status === 401) lose(error);
    else if (isFailure(error.reason)) setNotice(failures[language][error.reason]);
    else setNotice(words(language)(error.reason === "gone" ? "gone" : "offline"));
  }, [language, lose]);
  const run = useCallback((work: Promise<unknown>) => { void work.catch(fail); }, [fail]);
  const turn = useCallback((to: number) => { kept.set("page", String(to)); setPage(to); }, []);

  if (!layout || trouble === "unpaired" || trouble === "code") {
    if (!trouble) return null;
    return <main className="alone"><Moai of="deck" size={150} state="ghost" /><h1>{t(trouble)}</h1><p>{t(`${trouble}Hint`)}</p></main>;
  }
  const { pages } = layout;
  const at = Math.min(page, pages.length - 1);
  return (
    <>
      <header>
        <Mark of="deck" size={30} />
        {pages.length > 1 && (
          <nav>{pages.map(({ id }, index) => <button key={id} type="button" aria-label={t("page", { number: index + 1 })} aria-current={index === at ? "page" : undefined} onClick={() => turn(index)} />)}</nav>
        )}
        <span className="tools">
          {!app && document.fullscreenEnabled && !matchMedia("(display-mode: fullscreen)").matches && (
            <IconButton name={t("full")} icon={Maximize} onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())} />
          )}
          <IconButton name={t("theme")} icon={SunMoon} onClick={switchTheme} />
          {canStayAwake && <IconButton name={t("awake")} icon={Coffee} aria-pressed={awake} onClick={() => { setAwake(!awake); setNotice(t(awake ? "awakeOff" : "awakeOn")); }} />}
        </span>
      </header>
      <main data-offline={trouble ? "" : undefined} inert={trouble !== null}>
        <Pager pages={pages} swipe={layout.swipe} at={at} onPage={turn} t={t} language={language} state={state} run={run} fail={fail} />
      </main>
      <div className="notice" role="status">{trouble ? <><strong>{t(trouble)}</strong> {t(`${trouble}Hint`)}</> : notice}</div>
    </>
  );
}
