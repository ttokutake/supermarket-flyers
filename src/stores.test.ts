import { expect, test } from "vitest";
import { move, selectedIndex, stores } from "./stores";

test("再読込では選択店、不明な指定ではヤオコーを開く", () => {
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
  expect(stores[selectedIndex("")].id).toBe("yaoko");
  expect(stores[selectedIndex("#missing")].id).toBe("yaoko");
});

test("左右キーは両端で循環し、Tabはブラウザに任せる", () => {
  const end = stores.length - 1;
  expect(move(0, "ArrowLeft")).toBe(end);
  expect(move(end, "ArrowRight")).toBe(0);
  expect(move(1, "Home")).toBe(0);
  expect(move(1, "End")).toBe(end);
  expect(move(1, "Tab")).toBeUndefined();
});
