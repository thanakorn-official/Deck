/** Keys by their place on the keyboard, so a combination works the same on a Thai and an English layout. */
export const MODIFIERS = ["Ctrl", "Alt", "Shift", "Super"] as const;
export type Modifier = (typeof MODIFIERS)[number];
export interface Combination { held: readonly Modifier[]; key: string }

const HELD = /^(Control|Alt|Shift|Meta|OS)(Left|Right)$/;
const NAMES: Record<string, string> = {
  Super: "Win", Backquote: "`", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Backslash: "\\",
  Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/", ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→",
};

export function parse(keys: string): Combination {
  const parts = keys.split("+").filter(Boolean);
  const isModifier = (part: string): part is Modifier => (MODIFIERS as readonly string[]).includes(part);
  return { held: parts.filter(isModifier), key: parts.find((part) => !isModifier(part)) ?? "" };
}

/** In a fixed order. Without a key there is nothing to press yet. */
export function write({ held, key }: Combination): string {
  return key ? [...MODIFIERS.filter((modifier) => held.includes(modifier)), key].join("+") : "";
}

/** What was pressed, or null while only Ctrl and the like are down. */
export function pressed(event: Pick<KeyboardEvent, "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">): Combination | null {
  if (!event.code || HELD.test(event.code)) return null;
  const held = ([["Ctrl", event.ctrlKey], ["Alt", event.altKey], ["Shift", event.shiftKey], ["Super", event.metaKey]] as const)
    .filter(([, down]) => down).map(([name]) => name);
  return { held, key: event.code };
}

/** A key as its cap reads: KeyV is V. */
export const cap = (key: string) => NAMES[key] ?? key.replace(/^(Key|Digit)(?=.$)/, "").replace(/^Numpad/, "Num ");
