/** NOAH's programs on the board: a shelf with the moai of each, and a way to open one that a tile is waiting for. */
import { Moai } from "@noah/ui";
import { memo, useEffect, useState, type CSSProperties } from "react";
import { stands, type Program } from "../choice";
import { PROGRAMS } from "../programs";
import { api } from "./api";
import type { Inside } from "./figures";
import { buzz } from "./kept";
import type { Common, Doing } from "./tile";

/** By then a program is there, or something is wrong with it. */
const LONGEST = 20_000;

/** Opens a program on the PC; `waking` until it is there. */
function useWaking(id: string, open: boolean, hidden: boolean, run: Doing["run"]) {
  const [waking, setWaking] = useState(false);
  useEffect(() => { if (open) setWaking(false); }, [open]);
  useEffect(() => {
    if (!waking) return;
    const timer = setTimeout(() => setWaking(false), LONGEST);
    return () => clearTimeout(timer);
  }, [waking]);
  const wake = () => {
    buzz(20);
    if (!open) setWaking(true);
    run(api.open(id, hidden).catch((error: unknown) => { setWaking(false); throw error; }));
  };
  return [waking, wake] as const;
}

/** In place of what only another program knows, while that is not open. A tap opens it, without its window. */
export const Away = memo(function Away({ program, from, t, run, w, h }: Common & Inside & { program: string; from: string }) {
  const [waking, wake] = useWaking(program, false, true, run);
  const { name, statue } = PROGRAMS[program]!;
  const beside = w > h * 1.5;
  const unit = Math.min((beside ? h - 24 : h * 0.5) / statue.high, (w * (beside ? 0.26 : 0.6)) / statue.wide);
  return (
    <button type="button" className="cap away" data-beside={beside ? "" : undefined} data-waking={waking ? "" : undefined} disabled={waking} onClick={wake}>
      <Moai of={statue} unit={unit} state="ghost" filled={waking ? 92 : 0} />
      <span><strong>{t(waking ? "opening" : "openIt", { name })}</strong>{(beside ? h >= 76 : h >= 170) && <small>{from}</small>}</span>
    </button>
  );
});

function Stand({ id, running, unit, t, run }: Program & { unit: number } & Pick<Common, "t" | "run">) {
  const [waking, wake] = useWaking(id, running, false, run);
  const { name, short = name, statue } = PROGRAMS[id]!;
  return (
    <li>
      <button type="button" className="stand" data-waking={waking ? "" : undefined} aria-label={`${name}: ${t(waking ? "opening" : running ? "isOpen" : "isClosed")}`} disabled={waking} onClick={wake}>
        <Moai of={statue} unit={unit} {...(running ? {} : { state: "ghost" as const, filled: waking ? 92 : 0 })} />
        <span className="ledge">{short}</span>
      </button>
    </li>
  );
}

/** Those that are open stand there whole, the others are ghosts. */
export const Programs = memo(function Programs({ of, programs, t, run, w, h }: Common & Inside & { of: string[]; programs: Program[] | null }) {
  const shown = (programs ?? []).filter(({ id }) => id in PROGRAMS && (of.length === 0 || of.includes(id)));
  if (shown.length === 0) return <section className="blank"><span>{programs ? t("programsNone") : t("programs")}</span></section>;
  const { columns, rows, unit, fits } = stands(shown.length, w, h);
  return (
    <ul className="shelf" aria-label={t("programs")} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` } as CSSProperties}>
      {shown.slice(0, fits).map((program) => <Stand key={program.id} {...program} unit={unit} t={t} run={run} />)}
    </ul>
  );
});
