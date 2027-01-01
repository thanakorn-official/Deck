/** NOAH's programs as Deck shows them: by the id that NOAH gives each, with its name and its statue. */
import type { Statue } from "@noah/ui/statues/statue";
import { battery } from "@noah/ui/statues/battery";
import { calendar } from "@noah/ui/statues/calendar";
import { cast } from "@noah/ui/statues/cast";
import { chat } from "@noah/ui/statues/chat";
import { deck } from "@noah/ui/statues/deck";
import { keeptang } from "@noah/ui/statues/keeptang";
import { killterminal } from "@noah/ui/statues/killterminal";
import { microphone } from "@noah/ui/statues/microphone";
import { noah } from "@noah/ui/statues/noah";
import { workspace } from "@noah/ui/statues/workspace";

/** `short` is for where a name has little room. */
export const PROGRAMS: Record<string, { name: string; short?: string; statue: Statue }> = {
  noah: { name: "NOAH", statue: noah },
  workspace: { name: "AI Workspace", short: "Workspace", statue: workspace },
  chat: { name: "Chat", statue: chat },
  deck: { name: "Deck", statue: deck },
  keeptang: { name: "KeepTang", statue: keeptang },
  microphone: { name: "Microphone", statue: microphone },
  cast: { name: "Cast", statue: cast },
  killterminal: { name: "KillTerminal", statue: killterminal },
  calendar: { name: "Calendar", statue: calendar },
  battery: { name: "Battery", statue: battery },
};
