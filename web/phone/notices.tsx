/** The notifications of the PC: a list on a page or on a sheet, and a strip for the one that has just come. */
import { clock, day, IconButton } from "@noah/ui";
import { Bell, Check, X } from "@noah/ui/signs";
import { memo } from "react";
import type { Notice } from "../choice";
import type { Language } from "../words";
import { widthOf, type Inside } from "./figures";
import { buzz } from "./kept";
import { nowThere } from "./api";
import type { Common } from "./tile";
import type { T } from "./words";

const Logo = ({ of, size }: { of: Notice; size: number }) => (
  of.logo ? <img className="logo" src={of.logo} width={size} height={size} alt="" draggable={false} /> : <span className="logo" style={{ width: size, height: size }}><Bell size={size * 0.7} aria-hidden="true" /></span>
);

const when = (at: number, language: Language) => (nowThere() - at < 864e5 ? clock(at, language) : day(at, language));

/** One of them: a tap opens it on the PC, and the cross puts it away. */
function Row({ of, t, language, notice }: Pick<Common, "t" | "language" | "notice"> & { of: Notice }) {
  return (
    <li className="notice-row">
      <button type="button" onClick={() => { buzz(15); notice(of.id, "open"); }}>
        <Logo of={of} size={34} />
        <span><strong>{of.title || of.app}</strong>{of.text && <span>{of.text}</span>}<small>{of.title ? `${of.app} ` : ""}{when(of.at, language)}</small></span>
      </button>
      <IconButton name={t("dismiss")} icon={X} onClick={() => { buzz(10); notice(of.id, "dismiss"); }} />
    </li>
  );
}

export function NoticeList({ of, t, language, notice, clear }: Pick<Common, "t" | "language" | "notice" | "clear"> & { of: Notice[] }) {
  if (of.length === 0) return <p className="nothing"><Check size={26} aria-hidden="true" />{t("noticesNone")}</p>;
  return (
    <div className="notices">
      <header><h2>{t("notices")} <b>{of.length}</b></h2><button type="button" className="clear" onClick={() => { buzz(15); clear(); }}>{t("clear")}</button></header>
      <ul>{of.map((one) => <Row key={one.id} of={one} t={t} language={language} notice={notice} />)}</ul>
    </div>
  );
}

/** A tile too small for the list says how many there are, and brings up the sheet with them. */
export const Notices = memo(function Notices({ of, off, all, w, h, ...common }: Common & Inside & { of: Notice[] | null; off: string; all: () => void }) {
  const { t } = common;
  if (w >= 220 && h >= 150) return <section className="tray">{of ? <NoticeList of={of} {...common} /> : <p className="nothing"><Bell size={26} aria-hidden="true" />{off}</p>}</section>;
  const newest = of?.[0];
  // The number with its picture says it too, where there is no room for the word.
  const named = widthOf(t("notices")) * 13 + 56 < w;
  return (
    <button type="button" className="cap count" data-none={newest ? undefined : ""} aria-label={`${t("notices")} ${of?.length ?? ""}`} onClick={all}>
      <span className="named">{newest ? <Logo of={newest} size={named ? 22 : 28} /> : <Bell size={named ? 20 : 26} aria-hidden="true" />}{named && <span>{t("notices")}</span>}</span>
      <strong>{of?.length ?? "–"}</strong>
    </button>
  );
});

/** Over whatever page is there, for a few seconds. */
export function Banner({ of, t, notice, onGone }: { of: Notice; t: T; notice: Common["notice"]; onGone: () => void }) {
  return (
    <div className="banner" role="status">
      <button type="button" onClick={() => { buzz(15); notice(of.id, "open"); onGone(); }}>
        <Logo of={of} size={40} />
        <span><strong>{of.title || of.app}</strong>{of.text && <span>{of.text}</span>}</span>
      </button>
      <IconButton name={t("dismiss")} icon={X} onClick={() => { buzz(10); notice(of.id, "dismiss"); onGone(); }} />
    </div>
  );
}
