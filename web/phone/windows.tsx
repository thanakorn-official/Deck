/** The windows that are open on the PC: a tap brings one up there, or puts the one in front away. */
import { Button } from "@noah/ui";
import { AppWindow, Check } from "@noah/ui/signs";
import { memo } from "react";
import type { Open } from "../choice";
import { api } from "./api";
import { useDialog } from "./dialog";
import { widthOf, type Inside } from "./figures";
import { buzz } from "./kept";
import type { Common, Doing } from "./tile";
import type { T } from "./words";

const Logo = ({ of, size }: { of: Open | undefined; size: number }) => (
  of?.logo ? <img className="logo" src={of.logo} width={size} height={size} alt="" draggable={false} /> : <span className="logo" style={{ width: size, height: size }}><AppWindow size={size * 0.8} aria-hidden="true" /></span>
);

function List({ of, t, run }: { of: Open[]; t: T; run: Doing["run"] }) {
  if (of.length === 0) return <p className="nothing"><Check size={26} aria-hidden="true" />{t("windowsNone")}</p>;
  return (
    <div className="notices">
      <header><h2>{t("windows")} <b>{of.length}</b></h2></header>
      <ul>{of.map((one) => (
        <li key={one.id} className="notice-row window-row" data-front={one.front ? "" : undefined} data-small={one.small ? "" : undefined}>
          <button type="button" onClick={() => { buzz(15); run(api.turnTo(one.id)); }}>
            <Logo of={one} size={28} />
            <span><strong>{one.title}</strong>{(one.front || one.small) && <small>{t(one.front ? "windowFront" : "windowSmall")}</small>}</span>
          </button>
        </li>
      ))}</ul>
    </div>
  );
}

/** A tile too small for the list says how many there are, and brings up the sheet with them. */
export const Windows = memo(function Windows({ of, t, run, w, h }: Common & Inside & { of: Open[] | null }) {
  const { box, open, close, shut } = useDialog();
  if (w >= 220 && h >= 150) return <section className="tray">{of && <List of={of} t={t} run={run} />}</section>;
  const named = widthOf(t("windows")) * 13 + 56 < w;
  return (
    <>
      <button type="button" className="cap count" aria-label={`${t("windows")} ${of?.length ?? ""}`} onClick={open}>
        <span className="named"><Logo of={of?.[0]} size={named ? 22 : 28} />{named && <span>{t("windows")}</span>}</span>
        <strong>{of?.length ?? "–"}</strong>
      </button>
      <dialog ref={box} className="all" aria-label={t("windows")} onClick={shut}>
        <List of={of ?? []} t={t} run={run} />
        <div className="ui-actions"><Button onClick={close}>{t("close")}</Button></div>
      </dialog>
    </>
  );
});
