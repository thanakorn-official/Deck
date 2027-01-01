import { useRef, type MouseEvent } from "react";

/** A sheet over the board. Tablets too old for it get it all the same, only without the rest being blocked. */
export function useDialog() {
  const box = useRef<HTMLDialogElement>(null);
  const close = () => { if (box.current?.close) box.current.close(); else box.current?.removeAttribute("open"); };
  const open = () => { if (box.current?.showModal) box.current.showModal(); else box.current?.setAttribute("open", ""); };
  /** A tap beside the sheet puts it away. */
  const shut = (event: MouseEvent) => { if (event.target === event.currentTarget) close(); };
  return { box, open, close, shut };
}
