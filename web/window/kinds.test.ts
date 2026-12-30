import { expect, test } from "vitest";
import type { Action, Tile } from "./api";
import { differs, finished, fresh, lacking } from "./kinds";

const button = (action: Action, label = "One"): Tile => ({ ...fresh("button", "1"), label, action } as Tile);

test("a button says what it still has to be told, in the order in which it is asked", () => {
  expect(lacking(fresh("button", "1"))).toBe("keys");
  expect(lacking(button({ type: "launch", path: "  ", args: "" }))).toBe("path");
  expect(lacking(button({ type: "url", url: "" }, ""))).toBe("url");
  expect(lacking(button({ type: "program", id: "" }))).toBe("program");
  expect(lacking(button({ type: "lock" }, " "))).toBe("label");
  expect(lacking(button({ type: "lock" }))).toBeNull();
  expect(lacking(fresh("clock", "1"))).toBeNull();
});

test("an address gets the part that nobody types", () => {
  const kept = (url: string) => (finished(button({ type: "url", url })) as { action: { url: string } }).action.url;
  expect(kept(" youtube.com ")).toBe("https://youtube.com");
  expect(kept("http://192.168.1.2:8000/a")).toBe("http://192.168.1.2:8000/a");
  expect(kept("steam://run/10")).toBe("steam://run/10");
  expect(kept("localhost:3000")).toBe("http://localhost:3000");
  expect(kept("192.168.1.1/admin")).toBe("http://192.168.1.1/admin");
  expect(kept("1.1.1.1.example.com")).toBe("https://1.1.1.1.example.com");
});

test("only what was typed counts as a change, not where the button lies", () => {
  const one = button({ type: "lock" });
  expect(differs(one, { ...one, w: 2, wide: [1, 1, 2, 1] } as Tile)).toBe(false);
  expect(differs(one, { ...one, label: "Two" } as Tile)).toBe(true);
  expect(differs(one, fresh("clock", "1"))).toBe(false);
});
