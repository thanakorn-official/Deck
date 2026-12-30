/** The screen a page is drawn on: one that has shown the panel, or an example. It can be held the other way too,
    because the places on a screen that lies down and on one that stands up are kept apart. */
import { useState } from "react";
import { isWide } from "../tile";
import type { Screen } from "./api";
import type { T } from "./i18n";

const SAVED = "screen";

export interface Shown { screen: Screen; screens: readonly Screen[]; example: boolean; pick: (id: string) => void; turn: () => void }

export function useScreen(known: readonly Screen[], t: T): Shown {
  const screens: Screen[] = [...known, { id: "phone", name: t("phone"), width: 372, height: 740 }, { id: "tablet", name: t("tablet"), width: 1156, height: 700 }];
  const [wanted, setWanted] = useState(() => localStorage.getItem(SAVED));
  /** As the device itself is held, until it is turned here. */
  const [wide, setWide] = useState<boolean | null>(null);
  // Without a choice, the device that opened the panel or was turned last.
  const found = screens.find((one) => one.id === wanted) ?? screens[0]!;
  const turned = wide !== null && wide !== isWide(found);
  const screen = turned ? { ...found, width: found.height, height: found.width } : found;
  return {
    screen, screens, example: known.every((one) => one.id !== found.id),
    pick: (id) => { localStorage.setItem(SAVED, id); setWanted(id); setWide(null); },
    turn: () => setWide(!isWide(screen)),
  };
}
