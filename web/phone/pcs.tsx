/** Which PC the panel shows: this one, or one that Cast has connected to it and that has a Deck of its own. */
import { Button } from "@noah/ui";
import { Check, Monitor } from "@noah/ui/signs";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { api, type Pcs } from "./api";
import { useDialog } from "./dialog";
import { buzz, kept } from "./kept";
import type { T } from "./words";

/** Another PC than the one this page came from. */
export interface Other { id: string; name: string }

export const keptPc = (): Other | null => {
  try {
    const { id, name } = JSON.parse(kept.get("pc") ?? "null") as Other;
    return /^[0-9a-f]{32}$/.test(id) ? { id, name: String(name) } : null;
  } catch { return null; }
};
export const keepPc = (pc: Other | null) => kept.set("pc", JSON.stringify(pc));

/** More often while somebody waits for it. */
const OPEN = 2000;
const IDLE = 15_000;

function usePcs(box: RefObject<HTMLDialogElement | null>) {
  const [view, setView] = useState<Pcs | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const look = useCallback(async () => {
    clearTimeout(timer.current);
    if (!document.hidden) {
      const now = await api.pcs().catch(() => null);
      if (now) setView((before) => (JSON.stringify(before) === JSON.stringify(now) ? before : now));
    }
    clearTimeout(timer.current);
    if (timer.current !== -1) timer.current = window.setTimeout(() => void look(), box.current?.open ? OPEN : IDLE);
  }, [box]);
  useEffect(() => {
    timer.current = undefined;
    void look();
    return () => { clearTimeout(timer.current); timer.current = -1; };
  }, [look]);
  return [view, look] as const;
}

function Row({ name, says, on, off = false, pick }: { name: string; says: string; on: boolean; off?: boolean; pick: () => void }) {
  return (
    <li><button type="button" aria-pressed={on} disabled={off} onClick={() => { buzz(15); pick(); }}>
      <Monitor size={26} aria-hidden="true" />
      <span><strong>{name}</strong><small>{says}</small></span>
      {on && <Check size={20} aria-hidden="true" />}
    </button></li>
  );
}

/** The key for it, and the sheet with the PCs. `plain` is a key with words, where there is nothing else. */
export function Computers({ pc, show, plain = false, t }: { pc: Other | null; show: (pc: Other | null) => void; plain?: boolean; t: T }) {
  const { box, open, close, shut } = useDialog();
  const [view, look] = usePcs(box);
  const [opening, setOpening] = useState(false);
  const cast = view?.cast;
  useEffect(() => { if (cast !== "closed") setOpening(false); }, [cast]);
  // Cast is what connects PCs; who does not have it has nothing to choose from.
  if (!pc && (!view || view.cast === "missing")) return null;
  const others = view?.pcs ?? [];
  const pick = (to: Other | null) => { close(); show(to); };
  const away = pc && !others.some(({ id }) => id === pc.id) ? pc : null;
  const start = () => {
    setOpening(true);
    void api.openCast().then(look, () => setOpening(false));
  };
  const bring = () => { void look(); open(); };
  return (
    <>
      {plain ? <Button icon={Monitor} onClick={bring}>{t("pcs")}</Button> : (
        <button type="button" className="which" data-far={pc ? "" : undefined} aria-label={pc ? `${t("pcs")}: ${pc.name}` : t("pcs")} onClick={bring}><Monitor size={21} aria-hidden="true" />{pc && <b>{pc.name}</b>}</button>
      )}
      <dialog ref={box} aria-label={t("pcs")} onClick={shut}>
        <h2>{t("pcs")}</h2>
        <ul className="pcs">
          <Row name={view?.here || t("pcHere")} says={t(pc ? "pcHereHint" : "inUse")} on={!pc} pick={() => pick(null)} />
          {others.map((one) => <Row key={one.id} name={one.name} says={t(!one.open ? "pcShut" : pc?.id === one.id ? "inUse" : "pcOpen")} on={pc?.id === one.id} off={!one.open} pick={() => pick({ id: one.id, name: one.name })} />)}
          {away && <Row name={away.name} says={t("pcAway")} on pick={close} />}
        </ul>
        {view?.cast === "on" && others.some((one) => !one.open) && <p className="aside-note">{t("pcNotAllowedHint")}</p>}
        {view?.cast === "on" && others.length === 0 && <p className="aside-note">{t("pcsNone")}</p>}
        {view?.cast === "off" && <p className="aside-note">{t("castOffHint")}</p>}
        {view?.cast === "closed" && <p className="aside-note">{t("castClosedHint")}</p>}
        <div className="ui-actions">
          <Button onClick={close}>{t("close")}</Button>
          {view?.cast === "closed" && <Button kind="primary" disabled={opening} onClick={start}>{t(opening ? "opening" : "castOpen")}</Button>}
        </div>
      </dialog>
    </>
  );
}
