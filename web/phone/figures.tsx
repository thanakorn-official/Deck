/** Figures that fill what they stand in: the coloured part is the figure, and its edge is where to read it. */
import type { CSSProperties, ReactNode } from "react";
import { bands } from "../choice";

/** Blue is how busy the PC is, green what is well, gold what runs out, red what has. Stone says nothing. */
export type Hue = "blue" | "green" | "gold" | "red" | "stone";
export interface Figure { key: string; name: string; hue: Hue; sign?: ReactNode; percent: number | null; note?: string | undefined }
/** The room of a tile, in pixels. */
export type Inside = { w: number; h: number };

/** `plain` leaves out the line at its edge. */
export function Fill({ percent, up = false, plain = false }: { percent: number; up?: boolean; plain?: boolean }) {
  const empty = 100 - Math.min(100, Math.max(0, percent));
  return <i className="fill" data-up={up ? "" : undefined} data-plain={plain ? "" : undefined} style={{ transform: up ? `translateY(${empty}%)` : `translateX(-${empty}%)` }} />;
}

const Percent = ({ of }: { of: number | null }) => <>{of ?? "–"}<small>%</small></>;

export const within = (least: number, size: number, most: number) => Math.min(most, Math.max(least, size));
/** How wide words are, near enough, in the size they are written in. What is over or under a Thai letter takes no room. */
export const widthOf = (words: string) => words.replace(/\p{M}/gu, "").length * 0.56;
/** The same for a number of two digits with its percent sign. */
const NUMBER = 2;
/** Whether the line at the edge would run through any of these words, each from here to there. */
export const meets = (edge: number, ...words: Array<readonly [from: number, to: number]>) => words.some(([from, to]) => edge > from - 3 && edge < to + 4);

/** One figure alone fills the whole tile, from below or, where the tile lies, from the left. `low` is for one that is
    mostly high: then it is written at the foot of the tile, clear of the edge. */
export function Tank({ name, hue, sign, percent, note, low, w, h }: Figure & Inside & { low?: boolean }) {
  const up = w < h * 1.7;
  const noted = note !== undefined && (up ? h >= 150 : w >= 220);
  // As tiles.css writes them.
  const size = within(13, Math.min(h * 0.135, w * 0.13), 21);
  const full = (percent ?? 0) / 100;
  const through = () => {
    if (!up) {
      const side = within(11, w * 0.1, 24);
      return meets(w * full, [side, side + size * (widthOf(name) + (sign ? 1.7 : 0))], [w - side - within(24, h * 0.42, 72) * NUMBER, w - side]);
    }
    const side = within(8, h * 0.1, 20);
    const words = size * 1.4 + within(26, Math.min(w * 0.33, h * 0.42), 104) * 1.12 + (noted ? within(13, h * 0.07, 18) * 1.55 : 0);
    return meets(h * (1 - full), low ? [h - side - words, h - side] : [side, side + words]);
  };
  return (
    <div className="tank" data-hue={hue} data-up={up ? "" : undefined} data-low={low ? "" : undefined}>
      <Fill percent={percent ?? 0} up={up} plain={through()} />
      <span className="named">{sign}<span>{name}</span></span>
      <strong><Percent of={percent} /></strong>
      {noted && <small className="note">{note}</small>}
    </div>
  );
}

/** Several figures share a tile in bands. `last` is one more band that has nothing to fill. */
export function Bands({ rows, last, w, h }: Inside & { rows: Figure[]; last?: ReactNode }) {
  const count = rows.length + (last ? 1 : 0);
  const { columns, fits } = bands(count, w, h);
  const shown = rows.slice(0, last && fits < count ? fits - 1 : fits);
  const all = shown.length + (last ? 1 : 0);
  // The last one takes what is left of its row, so that no corner of the tile stays empty.
  const rest = columns - ((all - 1) % columns);
  const wide = (index: number): CSSProperties | undefined => (index === all - 1 && rest > 1 ? { gridColumn: `span ${rest}` } : undefined);
  const size = within(13, Math.min((h / Math.ceil(all / columns)) * 0.37, (w / columns) * 0.085), 25);
  const side = within(13, (w / columns) * 0.045, 22);
  const through = ({ percent, name, sign }: Figure, index: number) => {
    const across = (w / columns) * (index === all - 1 ? rest : 1);
    return meets((across * (percent ?? 0)) / 100, [side, side + size * (widthOf(name) + (sign ? 1.7 : 0))], [across - side - size * 1.16 * NUMBER, across - side]);
  };
  const style = { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, "--size": `${size}px`, "--side": `${side}px` } as CSSProperties;
  return (
    <div className="bands" style={style}>
      {shown.map((row, index) => (
        <div key={row.key} className="band" data-hue={row.hue} style={wide(index)}>
          <Fill percent={row.percent ?? 0} plain={through(row, index)} />
          <span className="named">{row.sign}<span>{row.name}</span></span>
          <b><Percent of={row.percent} /></b>
        </div>
      ))}
      {last && <div className="band" style={wide(all - 1)}>{last}</div>}
    </div>
  );
}
