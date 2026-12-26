/** The pages, each as a small map of what lies on it. Drag one to put it elsewhere, or a tile onto one to move it there. */
import { Ask, Button, IconButton } from "@noah/ui";
import { Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { places } from "../tile";
import { api, type Page } from "./api";
import type { Drag } from "./drag";
import type { T } from "./i18n";

const FAR = 5;
const moved = <V,>(all: readonly V[], from: number, to: number): V[] => {
  const next = all.filter((_, index) => index !== from);
  next.splice(to, 0, all[from]!);
  return next;
};

function Map({ page }: { page: Page }) {
  const columns = page.tall ?? 3;
  const { at, rows } = places(page.tiles, columns, "tall");
  return (
    <svg className="map" viewBox={`0 0 ${columns * 10} ${Math.max(5, rows) * 10}`} aria-hidden="true">
      {page.tiles.map(({ id, kind }, index) => {
        const { x, y, w, h } = at[index]!;
        return <rect key={id} data-kind={kind} x={x * 10 + 1} y={y * 10 + 1} width={w * 10 - 2} height={h * 10 - 2} rx={2} />;
      })}
    </svg>
  );
}

export function Pages({ pages, page, drag, t, run, show }: {
  pages: Page[]; page: Page; drag: Drag; t: T; run: (work: Promise<unknown>) => Promise<boolean>; show: (page: string) => void;
}) {
  const [sure, setSure] = useState(false);
  /** The order while a page is dragged. */
  const [order, setOrder] = useState<{ id: string; to: number } | null>(null);
  /** Where the other pages were when one was pressed: they move about, and are not all as wide. */
  const press = useRef<{ x: number; others: DOMRect[] } | null>(null);
  const eat = useRef(false);
  useEffect(() => setSure(false), [page.id]);
  const remove = () => {
    if (page.tiles.length > 0 && !sure) { setSure(true); return; }
    void run(api.removePage(page.id));
  };
  const from = order ? pages.findIndex((one) => one.id === order.id) : -1;
  const shown = order && from >= 0 ? moved(pages, from, order.to) : pages;
  const over = drag.target?.at === "page" ? drag.target.id : null;

  const hold = (id: string) => ({
    onPointerDown: (event: PointerEvent) => {
      if (event.button || pages.length < 2) return;
      const others = [...(event.currentTarget.closest("nav")?.querySelectorAll<HTMLElement>("[data-page]") ?? [])].filter((one) => one.dataset.page !== id).map((one) => one.getBoundingClientRect());
      press.current = { x: event.clientX, others };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: PointerEvent) => {
      const start = press.current;
      if (!start || (!order && Math.abs(event.clientX - start.x) < FAR)) return;
      const { clientX: x, clientY: y } = event;
      const to = start.others.filter((one) => one.bottom < y || (one.top <= y && one.left + one.width / 2 < x)).length;
      if (order?.to !== to) setOrder({ id, to });
    },
    onPointerUp: () => {
      press.current = null;
      if (!order) return;
      eat.current = true;
      setTimeout(() => { eat.current = false; }, 0);
      if (order.to === from) { setOrder(null); return; }
      void run(api.movePage(id, order.to)).then(() => setOrder(null));
    },
    onPointerCancel: () => { press.current = null; setOrder(null); },
    onKeyDown: (event: KeyboardEvent) => {
      const by = event.shiftKey ? ({ ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>)[event.key] : undefined;
      const to = pages.findIndex((one) => one.id === id) + (by ?? 0);
      if (by && to >= 0 && to < pages.length) { event.preventDefault(); void run(api.movePage(id, to)); }
    },
  });

  return (
    <>
      <nav className="pages" aria-label={t("pages")}>
        {shown.map((one) => {
          const number = pages.indexOf(one) + 1;
          const open = one === page;
          return (
            <span key={one.id} className="page-tab" data-open={open ? "" : undefined} data-drop={open ? undefined : "page"} data-page={one.id} data-over={over === one.id ? "" : undefined} data-moving={order?.id === one.id ? "" : undefined}>
              <button type="button" aria-current={open ? "page" : undefined} title={pages.length > 1 ? t("pageKeys") : undefined} onClick={() => { if (!eat.current && !open) show(one.id); }} {...hold(one.id)}><Map page={one} />{t("page", { number })}</button>
              {open && pages.length > 1 && <button type="button" className="away" aria-label={t("removePage")} title={t("removePage")} aria-expanded={sure} onClick={remove}><Trash2 size={15} aria-hidden="true" /></button>}
            </span>
          );
        })}
        <IconButton name={t("addPage")} icon={Plus} onClick={() => { const id = crypto.randomUUID(); void run(api.addPage(id)).then((ok) => { if (ok) show(id); }); }} />
      </nav>
      {sure && (
        <Ask text={t("removePageSure", { count: page.tiles.length })} danger close={{ name: t("close"), run: () => setSure(false) }}>
          <Button kind="danger" icon={Trash2} onClick={remove}>{t("removePage")}</Button>
        </Ask>
      )}
    </>
  );
}
