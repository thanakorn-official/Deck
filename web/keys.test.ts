import { expect, test } from "vitest";
import { cap, parse, pressed, write } from "./keys";

test("a combination is written in one order and read back", () => {
  expect(write({ held: ["Super", "Ctrl"], key: "KeyD" })).toBe("Ctrl+Super+KeyD");
  expect(parse("Ctrl+Super+KeyD")).toEqual({ held: ["Ctrl", "Super"], key: "KeyD" });
  expect(write({ held: ["Alt"], key: "" })).toBe("");
  expect(parse("")).toEqual({ held: [], key: "" });
});

test("a press counts once a real key is down", () => {
  const none = { ctrlKey: false, altKey: false, shiftKey: false, metaKey: false };
  expect(pressed({ ...none, code: "ControlLeft", ctrlKey: true })).toBeNull();
  expect(pressed({ ...none, code: "KeyV", altKey: true, shiftKey: true })).toEqual({ held: ["Alt", "Shift"], key: "KeyV" });
  expect(pressed({ ...none, code: "F5" })).toEqual({ held: [], key: "F5" });
});

test("caps read like the keyboard", () => {
  expect(["Super", "KeyV", "Digit1", "NumpadAdd", "ArrowUp", "F5"].map(cap)).toEqual(["Win", "V", "1", "Num Add", "↑", "F5"]);
});
