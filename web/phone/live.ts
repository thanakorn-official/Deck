/** Keeps listening to the PC, which sends what changes and a sign of life in between. */
import { api, type State } from "./api";

/** The PC lets itself be heard every two seconds. */
const QUIET = 6000;
/** Asked more and more seldom, since every try costs the PC something while nobody listens there. */
const AGAIN = 1500;
const SELDOM = 8000;

/** `lose` answers whether to try again from here; Deck's own app does that by itself. */
export function connect(hear: (part: Partial<State>) => void, lose: (error: unknown) => boolean): () => void {
  let source: EventSource | null = null;
  let timer: number | undefined;
  let over = false;
  let pause = AGAIN;
  const wait = (ms: number, run: () => void) => { clearTimeout(timer); timer = window.setTimeout(run, ms); };
  const close = () => { clearTimeout(timer); source?.close(); source = null; };

  const open = () => {
    if (over || document.hidden) return;
    close();
    const mine = new EventSource("/api/live");
    source = mine;
    const lost = async () => {
      if (source !== mine) return;
      close();
      // An event source does not say why it ended; an ordinary question does.
      const again = await api.layout().then(() => true, (error: unknown) => !over && lose(error));
      if (over || source || !again) return;
      wait(pause, open);
      pause = Math.min(SELDOM, pause * 1.5);
    };
    mine.onmessage = (event: MessageEvent<string>) => {
      wait(QUIET, () => void lost());
      pause = AGAIN;
      hear(JSON.parse(event.data) as Partial<State>);
    };
    mine.onerror = () => void lost();
    wait(QUIET, () => void lost());
  };
  // A phone in a pocket asks nothing of the PC.
  const turn = () => { if (document.hidden) close(); else open(); };
  document.addEventListener("visibilitychange", turn);
  open();
  return () => { over = true; close(); document.removeEventListener("visibilitychange", turn); };
}
