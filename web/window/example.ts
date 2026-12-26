/** Figures to fill the page in the window with, so that it looks as it will on a phone. The AI plans, the batteries
    and the speakers are the real ones where they are known. */
import { useEffect, useState } from "react";
import { EVERY_BATTERY, THIS_PC, type Device, type Plan, type Sounder, type Sounders } from "../choice";
import type { State } from "../phone/api";
import { api, type Page } from "./api";
import type { T } from "./i18n";

type Known = { usage: Plan[] | null; batteries: Device[] | null; devices: Sounders | null };

/** Asked when the window is opened or comes back to the front: the figures are only there to be looked at. */
export function useKnown(): Known {
  const [known, setKnown] = useState<Known>({ usage: null, batteries: null, devices: null });
  useEffect(() => {
    const ask = () => void api.choices().then(setKnown, () => {});
    ask();
    window.addEventListener("focus", ask);
    return () => window.removeEventListener("focus", ask);
  }, []);
  return known;
}

/** A plan as a tile names it, `plan/scope:minutes`, for one that is not known now. */
function planOf(keys: string[]): Plan {
  const id = keys[0]?.split("/")[0] ?? "";
  const limits = keys.filter((key) => key.includes("/")).map((key, index) => {
    const [scope = "", minutes = ""] = key.slice(id.length + 1).split(/:(?=\d*$)/);
    return { scope: scope || null, minutes: minutes ? Number(minutes) : null, usedPercent: [34, 61, 78][index % 3]!, resetsAt: null };
  });
  return { id, name: id.charAt(0).toUpperCase() + id.slice(1), limits: limits.length > 0 ? limits : [{ scope: null, minutes: null, usedPercent: 61, resetsAt: null }] };
}

export function example(page: Page, known: Known, t: T): State {
  const plans = (known.usage ?? []).filter((plan) => plan.limits.length > 0);
  const batteries = [...(known.batteries ?? [])];
  const wanted = new Set<string>();
  for (const tile of page.tiles) {
    if (tile.kind === "usage") for (const key of tile.of) if (!plans.some((plan) => key.split("/")[0] === plan.id)) wanted.add(key);
    if (tile.kind === "battery") {
      for (const id of tile.of) {
        if (id !== THIS_PC && id !== EVERY_BATTERY && batteries.every((device) => device.id !== id)) batteries.push({ id, name: t("lostBattery"), kind: "other", level: 64, charging: false, away: false });
      }
    }
  }
  if (batteries.length === 0) {
    batteries.push({ id: "mouse", name: t("someMouse"), kind: "mouse", level: 82, charging: false, away: false }, { id: "headset", name: t("someHeadset"), kind: "headset", level: 36, charging: false, away: false });
  }
  const ids = [...new Set([...wanted].map((key) => key.split("/")[0]!))];
  plans.push(...ids.map((id) => planOf([...wanted].filter((key) => key.split("/")[0] === id))));
  if (plans.length === 0) plans.push(planOf(["claude/:300", "claude/:10080"]), { ...planOf(["codex/:300"]), limits: [{ scope: null, minutes: 300, usedPercent: 78, resetsAt: null }] });
  const some = (id: string, name: string, shape: Sounder["shape"], current: boolean): Sounder => ({ id, name, shape, current });
  const devices = {
    output: known.devices?.output.length ? known.devices.output : [some("1", t("someSpeaker"), "speaker", true), some("2", t("someHeadset"), "headphones", false)],
    input: known.devices?.input.length ? known.devices.input : [some("3", t("someMic"), "mic", true)],
  };
  return {
    revision: 0, sound: { volume: 42, soundMuted: false, micMuted: false }, devices,
    pc: { cpu: 23, gpu: 71, memory: 58, disk: { used: 64, free: 182 }, down: 2355, up: 120, battery: { level: 76, charging: true } },
    media: { title: t("someSong"), artist: "", playing: true, art: null }, usage: plans, batteries,
  };
}
