import { expect, test } from "vitest";
import { move, selectedIndex, stores } from "./stores";

test("URL で指定した店舗を開き、指定がないか不明なら先頭を開く", () => {
  expect(stores.map((s) => s.id)).toEqual([
    "yokado",
    "garden",
    "fuji",
    "yaoko",
    "inageya",
  ]);
  stores.forEach((store, i) => {
    expect(selectedIndex(`#${store.id}`)).toBe(i);
  });
  expect(selectedIndex("")).toBe(0);
  expect(selectedIndex("#missing")).toBe(0);
});

test("左右キーは両端で循環し、Tabはブラウザに任せる", () => {
  const end = stores.length - 1;
  expect(move(0, "ArrowLeft")).toBe(end);
  expect(move(end, "ArrowRight")).toBe(0);
  expect(move(1, "Home")).toBe(0);
  expect(move(1, "End")).toBe(end);
  expect(move(1, "Tab")).toBeUndefined();
});
