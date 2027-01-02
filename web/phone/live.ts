/** Keeps listening to the PC, which sends what changes and a sign of life in between. */
import { api, listen, read, type State } from "./api";

/** The PC lets itself be heard every two seconds. */
const QUIET = 6000;
/** Asked more and more seldom: through a cable every try keeps the PC's `adb` busy for two seconds while Deck is
    not open there, and then nothing else can use the cable. */
const AGAIN = 1500;
const SELDOM = 15_000;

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
    const { source: mine, from } = listen();
    source = mine;
    const lost = () => { if (source === mine) { close(); void ask(); } };
    mine.onmessage = (event: MessageEvent<string>) => {
      wait(QUIET, lost);
      pause = AGAIN;
      hear(read<Partial<State>>(event.data, from));
    };
    mine.onerror = lost;
    wait(QUIET, lost);
  };
  /** An event source does not say why it ended; an ordinary question does. Only one that is answered is worth a new
      event source, so a PC that is away gets one call at a time. */
  const ask = async () => {
    const answered = await api.layout().then(() => true, (error: unknown) => (over || lose(error) ? false : null));
    if (over || source || document.hidden || answered === null) return;
    if (answered) { wait(AGAIN, open); return; }
    wait(pause, () => void ask());
    pause = Math.min(SELDOM, pause * 2);
  };
  // A phone in a pocket asks nothing of the PC. One that is taken out again asks at once.
  const turn = () => { if (document.hidden) close(); else { pause = AGAIN; open(); } };
  document.addEventListener("visibilitychange", turn);
  open();
  return () => { over = true; close(); document.removeEventListener("visibilitychange", turn); };
}
