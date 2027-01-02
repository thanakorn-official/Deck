/** Everything that can lie on a page, beside it, as it will look there: dragged there, or pressed. */
import { Note, Page, Section, Button } from "@noah/ui";
import { useState, type PointerEvent, type ReactNode } from "react";
import { Picture } from "../icons";
import type { State } from "../phone/api";
import { span, type Grid, type Kind } from "../tile";
import type { Language } from "../words";
import type { Tile } from "./api";
import type { Held } from "./drag";
import type { T } from "./i18n";
import { alarm, fresh, GROUPS, READY, ready, type Group } from "./kinds";
import { Look, useOwn } from "./Look";

const SHOWS = ["clock", "month", "notices", "media", "video", "system", "usage", "battery", "timer", "stopwatch", "note"] as const satisfies readonly Kind[];
const DOES = ["mic", "volume", "input", "output", "brightness", "windows", "programs", "button"] as const satisfies readonly Kind[];

/** A cell of a phone held upright, and the room there is for a picture of a tile. */
const GRID: Grid = { columns: 3, rows: 2, w: 115, h: 104, gap: 10 };
const WIDE = 136;
const HIGH = 86;

function Mini({ tile, state, language }: { tile: Tile; state: State; language: Language }) {
  const w = span(tile.w, GRID.w, GRID.gap);
  const h = span(tile.h, GRID.h, GRID.gap);
  const scale = Math.min(WIDE / w, HIGH / h, 0.72);
  return <span className="mini" style={{ width: w * scale, height: h * scale }}><Look tile={tile} box={{ x: 0, y: 0, w: tile.w, h: tile.h }} grid={GRID} scale={scale} state={state} language={language} /></span>;
}

/** With the picture of its program, where it opens one. */
function ReadyKey({ tile }: { tile: Tile }) {
  const own = useOwn(tile);
  return <span className="cap key"><Picture name={tile.kind === "button" ? tile.icon : ""} own={own} size={24} /></span>;
}

export function Shelf({ spot, state, language, notices, t, lift, take }: {
  /** An empty cell was pressed: what is pressed here goes there. */
  spot: boolean; state: State; language: Language;
  /** Turns on the notifications, while nobody has decided about them. */
  notices: { on: () => void; never: () => void } | null;
  t: T; lift: (event: PointerEvent, held: Held) => void; take: (tile: Tile) => void;
}) {
  const [group, setGroup] = useState<Group>("windows");
  const widget = (key: string, name: string, about: string | undefined, make: () => Tile, picture: ReactNode) => (
    <div key={key} className="widget">
      <span className="mini-place">{picture}</span>
      <span aria-hidden="true">{name}</span>
      <button type="button" aria-label={name} title={about} onPointerDown={(event) => lift(event, { tile: make(), grab: null })} onClick={() => take(make())} />
    </div>
  );
  // Without the choice of a device, which would only make the rest smaller.
  const seen: State = { ...state, devices: null };
  const kind = (one: Kind) => {
    const tile = fresh(one, one);
    const name = t(one === "button" ? "ownButton" : `kind.${one}`);
    return widget(one, name, t(`about.${one}`), () => fresh(one, crypto.randomUUID()), <Mini tile={tile.kind === "button" ? { ...tile, label: t("kind.button") } : tile} state={one === "input" || one === "output" ? state : seen} language={language} />);
  };
  return (
    <Page title={t("things")} lead={<span role="status">{t(spot ? "shelfSpot" : "shelfHint")}</span>}>
      {notices && <Note title={t("noticesOffer")} text={t("noticesOfferText")} close={{ name: t("close"), run: notices.never }}><Button kind="primary" onClick={notices.on}>{t("turnOn")}</Button></Note>}
      <Section title={t("shelfDoes")}>
        <div className="widgets">{DOES.map(kind)}</div>
      </Section>
      <Section title={t("shelfShows")}>
        <div className="widgets">
          {SHOWS.flatMap((one) => (one === "timer" ? [kind(one), widget("alarm", t("alarm"), t("aboutAlarm"), () => alarm(crypto.randomUUID()), <Mini tile={alarm("alarm")} state={seen} language={language} />)] : kind(one)))}
        </div>
      </Section>
      <Section title={t("shelfReady")}>
        <div className="picks" role="group" aria-label={t("shelfReady")}>{GROUPS.map((one) => <Button small key={one} aria-pressed={one === group} onClick={() => setGroup(one)}>{t(`group.${one}`)}</Button>)}</div>
        <div className="widgets" data-small="">{READY[group].map((one) => widget(one.id, t(`ready.${one.id}`), undefined, () => ready(one, t, crypto.randomUUID()), <ReadyKey tile={ready(one, t, one.id)} />))}</div>
      </Section>
    </Page>
  );
}
