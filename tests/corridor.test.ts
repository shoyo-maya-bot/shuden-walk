import { describe, expect, it } from "vitest";
import { alongRoute, nextCheckpoint, pickCheckpoints } from "../src/lib/corridor.ts";
import type { LonLat } from "../src/lib/geo.ts";

const route: LonLat[] = [
  [139.7, 35.68],
  [139.8, 35.68],
];
const pts: { id: string; p: LonLat }[] = [
  { id: "far", p: [139.75, 35.7] }, // 約 2.2 km 離れている
  { id: "c", p: [139.79, 35.6805] },
  { id: "a", p: [139.71, 35.681] },
  { id: "b", p: [139.75, 35.6795] },
  { id: "behind", p: [139.69, 35.68] }, // 始点の手前 約 900 m
];

describe("alongRoute", () => {
  it("N m 以内だけを、経路に沿った順に返す", () => {
    const r = alongRoute(pts, (x) => x.p, route, 300);
    expect(r.map((x) => x.item.id)).toEqual(["a", "b", "c"]);
    expect(r[0].offset).toBeLessThan(120);
    expect(r[1].along).toBeGreaterThan(r[0].along);
  });
  it("範囲を広げると始点の手前の点も入る（along は 0）", () => {
    const r = alongRoute(pts, (x) => x.p, route, 1000);
    expect(r[0].item.id).toBe("behind");
    expect(r[0].along).toBe(0);
    expect(r.some((x) => x.item.id === "far")).toBe(false);
  });
  it("経路が無い・範囲が 0 なら空", () => {
    expect(alongRoute(pts, (x) => x.p, [route[0]], 300)).toEqual([]);
    expect(alongRoute(pts, (x) => x.p, route, 0)).toEqual([]);
  });
});

describe("pickCheckpoints", () => {
  const cands = [
    { item: "a1", along: 100, offset: 200 },
    { item: "a2", along: 300, offset: 50 },
    { item: "b1", along: 1200, offset: 10 },
    { item: "c1", along: 2100, offset: 90 },
    { item: "d1", along: 3500, offset: 90 },
    { item: "e1", along: 4800, offset: 90 },
  ];
  it("区間ごとに経路から一番近いものを 1 つ", () => {
    expect(pickCheckpoints(cands, 1000, 10).map((c) => c.item)).toEqual(["a2", "b1", "c1", "d1", "e1"]);
  });
  it("max 個まで、両端を残して均等に間引く", () => {
    const r = pickCheckpoints(cands, 1000, 3).map((c) => c.item);
    expect(r).toEqual(["a2", "c1", "e1"]);
    expect(pickCheckpoints(cands, 1000, 1)).toHaveLength(1);
    expect(pickCheckpoints([], 1000, 3)).toEqual([]);
  });
  it("次のチェックポイント", () => {
    expect(nextCheckpoint(cands, 0)?.item).toBe("a1");
    expect(nextCheckpoint(cands, 1200)?.item).toBe("c1");
    expect(nextCheckpoint(cands, 9999)).toBeUndefined();
  });
});
