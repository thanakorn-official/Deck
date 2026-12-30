/** Everything that can lie on a page, beside it: dragged there, or pressed. */
import { Page, Section } from "@noah/ui";
import { Plus } from "lucide-react";
import type { PointerEvent, ReactNode } from "react";
import { Picture } from "../icons";
import type { Kind } from "../tile";
import type { Tile } from "./api";
import type { Held } from "./drag";
import type { T } from "./i18n";
import { fresh, PICTURE, READY, ready } from "./kinds";

const SHOWS = ["clock", "media", "system", "battery", "usage", "timer"] as const satisfies readonly Kind[];
// The tiles that only choose a speaker or microphone stay where they were put; the volume and the switch do it now.
const DOES = ["mic", "volume", "button"] as const satisfies readonly Kind[];

export function Shelf({ spot, t, lift, take }: {
  /** An empty cell was pressed: what is pressed here goes there. */
  spot: boolean; t: T; lift: (event: PointerEvent, held: Held) => void; take: (tile: Tile) => void;
}) {
  const widget = (key: string, name: string, about: string | undefined, make: () => Tile, picture: ReactNode, kind: string) => (
    <button key={key} type="button" className="widget" title={about} onPointerDown={(event) => lift(event, { tile: make(), grab: null })} onClick={() => take(make())}>
      <span className="chip" data-kind={kind}>{picture}</span><span>{name}</span>
    </button>
  );
  const kind = (one: Kind) => {
    const Icon = PICTURE[one];
    return widget(one, t(one === "button" ? "ownButton" : `kind.${one}`), t(`about.${one}`), () => fresh(one, crypto.randomUUID()), one === "button" ? <Plus size={18} aria-hidden="true" /> : <Icon size={18} aria-hidden="true" />, one);
  };
  return (
    <Page title={t("things")} lead={<span role="status">{t(spot ? "shelfSpot" : "shelfHint")}</span>}>
      <Section title={t("shelfShows")}><div className="widgets">{SHOWS.map(kind)}</div></Section>
      <Section title={t("shelfDoes")}>
        <div className="widgets">
          {DOES.map(kind)}
          {READY.map((one) => widget(one.icon, t(`ready.${one.icon}`), undefined, () => ready(one, t, crypto.randomUUID()), <Picture name={one.icon} size={18} />, "button"))}
        </div>
      </Section>
    </Page>
  );
}
