/** A tile drawn by the phone's own hand, in the pixels of the phone, and then made smaller: on the page, under the
    pointer and on the shelf. */
import { useEffect, useMemo, useState } from "react";
import { OWN, type Own } from "../icons";
import type { State } from "../phone/api";
import { Place } from "../phone/Tiles";
import { words } from "../phone/words";
import { span, type Box, type Grid } from "../tile";
import type { Language } from "../words";
import { api, type Tile } from "./api";

const nothing = () => {};
const logos = new Map<string, string | null>();

/** What a program looks like, taken out of its file. A path that is being typed is looked up once it stands still. */
export function useLogo(path: string | null): string | null {
  const [, came] = useState(0);
  useEffect(() => {
    if (!path || logos.has(path)) return;
    const timer = setTimeout(() => void api.logo(path).catch(() => null).then((logo) => { logos.set(path, logo); came((count) => count + 1); }), 120);
    return () => clearTimeout(timer);
  }, [path]);
  return path ? logos.get(path) ?? null : null;
}

/** What a button shows that wears the picture of its own program. */
export function useOwn(tile: Tile): Own | null {
  const action = tile.kind === "button" && tile.icon === OWN ? tile.action : null;
  const logo = useLogo(action?.type === "launch" ? action.path.trim() : null);
  return useMemo(() => (action?.type === "program" ? { program: action.id } : logo ? { logo } : null), [action, logo]);
}

export function Look({ tile, box, grid, scale, state, language }: { tile: Tile; box: Box; grid: Grid; scale: number; state: State; language: Language }) {
  const t = useMemo(() => words(language), [language]);
  const own = useOwn(tile);
  const shown = useMemo(() => (own ? { ...tile, own } : tile), [tile, own]);
  return (
    <div className="look" inert style={{ width: span(box.w, grid.w, grid.gap), height: span(box.h, grid.h, grid.gap), transform: `scale(${scale})` }}>
      <Place asleep tile={shown} state={state} paged={false} at={box} grid={grid} t={t} language={language} run={nothing} fail={nothing} notice={nothing} clear={nothing} all={nothing} />
    </div>
  );
}
