import type { Language } from "../words";
import type { T } from "./words";

/** What a tile can have done. */
export interface Doing {
  /** Sends a press, and says so if it failed. */
  run: (work: Promise<unknown>) => void;
  fail: (error: unknown) => void;
  /** Opens what a notification is about on the PC, or puts it away. */
  notice: (id: number, act: "open" | "dismiss") => void;
  /** Puts all of them away. */
  clear: () => void;
}
export type Common = Doing & { t: T; language: Language };
