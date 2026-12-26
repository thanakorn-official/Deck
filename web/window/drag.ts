/** Carrying a tile with the pointer: from the shelf onto the page, about the page, onto another page, or away. The
    tile itself follows the pointer, in its own size, so what is let go is what was seen. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as Press, type RefObject } from "react";
import type { Box, Spot } from "../tile";
import type { Tile } from "./api";

/** What is carried, and where in it the pointer holds it, in the pixels of the device. A new one is held in the middle. */
export interface Held { tile: Tile; grab: Spot | null }
export type Target = { at: "board"; box: Box } | { at: "page"; id: string } | { at: "bin" };
/** What the page on show answers while something is over it. */
export interface Board {
  land: (x: number, y: number, held: Held) => Box | null;
  /** The pointer is near an end of a page that is longer than its screen. Answers whether it moved. */
  roll: (y: number) => boolean;
}
export interface Drag {
  held: Held | null; target: Target | null;
  /** Let go, and drawn as it was left until the new places have come back. */
  dropped: boolean;
  ghost: RefObject<HTMLDivElement | null>;
  lift: (event: Press, held: Held) => void;
}
/** Less than this is a press. */
const FAR = 5;

export function useDrag(board: RefObject<Board | null>, drop: (held: Held, target: Target) => Promise<unknown>): Drag {
  const [held, setHeld] = useState<Held | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const [dropped, setDropped] = useState(false);
  const ghost = useRef<HTMLDivElement>(null);
  const at = useRef({ x: 0, y: 0 });
  const stop = useRef<(() => void) | null>(null);
  const latest = useRef(drop);
  useLayoutEffect(() => { latest.current = drop; });
  const follow = () => { if (ghost.current) ghost.current.style.transform = `translate(${at.current.x}px, ${at.current.y}px)`; };
  useLayoutEffect(follow, [held]);
  useEffect(() => () => stop.current?.(), []);

  const lift = useCallback((event: Press, cargo: Held) => {
    if (event.button || stop.current) return;
    const { pointerId, clientX, clientY } = event;
    let moving = false;
    let now: Target | null = null;
    let frame = 0;
    const clear = () => { setHeld(null); setTarget(null); setDropped(false); };
    const seek = (): Target | null => {
      const { x, y } = at.current;
      const over = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-drop]");
      if (over?.dataset.drop === "bin") return { at: "bin" };
      if (over?.dataset.drop === "page" && over.dataset.page) return { at: "page", id: over.dataset.page };
      const box = board.current?.land(x, y, cargo);
      return box ? { at: "board", box } : null;
    };
    const look = () => {
      const next = seek();
      if (JSON.stringify(next) !== JSON.stringify(now)) { now = next; setTarget(next); }
    };
    const rolling = () => { if (board.current?.roll(at.current.y)) look(); frame = requestAnimationFrame(rolling); };
    const move = (moved: PointerEvent) => {
      if (moved.pointerId !== pointerId) return;
      at.current = { x: moved.clientX, y: moved.clientY };
      if (!moving) {
        if (Math.hypot(moved.clientX - clientX, moved.clientY - clientY) < FAR) return;
        moving = true;
        setHeld(cargo);
        frame = requestAnimationFrame(rolling);
      }
      follow();
      look();
    };
    const end = () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("keydown", key, true);
      stop.current = null;
    };
    /** The press that ends here is no press on what lies below. */
    const swallow = () => {
      const eat = (click: Event) => { click.stopPropagation(); click.preventDefault(); };
      window.addEventListener("click", eat, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", eat, true), 0);
    };
    const cancel = () => { end(); if (moving) window.addEventListener("pointerup", swallow, { once: true }); clear(); };
    const up = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      end();
      if (!moving) return;
      swallow();
      if (!now) { clear(); return; }
      setDropped(true);
      void latest.current(cargo, now).finally(clear);
    };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape" && moving) { event.preventDefault(); event.stopPropagation(); cancel(); } };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", key, true);
    stop.current = end;
  }, [board]);
  return { held, target, dropped, ghost, lift };
}
