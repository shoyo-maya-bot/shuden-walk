import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildQuery, cacheKey, categorize, is24h, parseOverpass, sortByDistance } from "../src/lib/overpass.ts";

const sample = JSON.parse(readFileSync(new URL("../public/data/sample-pois.json", import.meta.url), "utf8"));

describe("buildQuery", () => {
  it("中心と半径を入れ、半径は 1 km までに抑える", () => {
    const q = buildQuery([139.7, 35.69], 5000);
    expect(q).toContain("(around:1000,35.690000,139.700000)");
    expect(q).toContain('["amenity"="toilets"]');
    expect(q).toContain('["opening_hours"="24/7"]');
    expect(q).toMatch(/^\[out:json\]\[timeout:20\];/);
    expect(q).toContain("out center 300;");
    expect(buildQuery([139.7, 35.69], 1)).toContain("(around:50,");
  });
});

describe("is24h / categorize", () => {
  it("24 時間の書き方のゆれ", () => {
    expect(is24h("24/7")).toBe(true);
    expect(is24h("Mo-Su 00:00-24:00")).toBe(true);
    expect(is24h("06:00-23:00")).toBe(false);
    expect(is24h(undefined)).toBe(false);
  });
  it("分類", () => {
    expect(categorize({ amenity: "toilets" })).toBe("toilet");
    expect(categorize({ shop: "convenience", opening_hours: "24/7" })).toBe("store24");
    expect(categorize({ shop: "convenience", opening_hours: "07:00-23:00" })).toBeNull();
    expect(categorize({ leisure: "park" })).toBe("rest");
    expect(categorize({ amenity: "bench" })).toBeNull();
  });
});

describe("parseOverpass", () => {
  it("同梱のサンプル（架空）を読む。24 時間でない店は落とす", () => {
    const pois = parseOverpass(sample, { sample: true });
    expect(sample.elements).toHaveLength(39);
    expect(pois).toHaveLength(36);
    expect(pois.filter((p) => p.category === "toilet")).toHaveLength(9);
    expect(pois.filter((p) => p.category === "store24")).toHaveLength(15);
    expect(pois.filter((p) => p.category === "rest")).toHaveLength(12);
    expect(pois.every((p) => p.sample && p.osmUrl === "")).toBe(true);
    expect(pois.every((p) => p.name.startsWith("（サンプル）"))).toBe(true);
  });
  it("way は center の位置を使い、OSM の URL を作る", () => {
    const pois = parseOverpass({
      elements: [{ type: "way", id: 42, center: { lat: 35.69, lon: 139.7 }, tags: { leisure: "park", name: "公園" } }],
    });
    expect(pois[0].point).toEqual([139.7, 35.69]);
    expect(pois[0].osmUrl).toBe("https://www.openstreetmap.org/way/42");
  });
  it("名前がなければ分類名、制御文字は消す、重複は 1 つ", () => {
    const el = { type: "node", id: 1, lat: 35.69, lon: 139.7, tags: { amenity: "toilets" } };
    const pois = parseOverpass({
      elements: [
        el,
        el,
        { type: "node", id: 2, lat: 35.69, lon: 139.7, tags: { amenity: "toilets", name: "a\u0007b" } },
      ],
    });
    expect(pois).toHaveLength(2);
    expect(pois[0].name).toBe("トイレ");
    expect(pois[1].name).toBe("ab");
  });
  it("おかしな応答は空", () => {
    expect(parseOverpass(null)).toEqual([]);
    expect(parseOverpass({ elements: "x" })).toEqual([]);
    expect(
      parseOverpass({ elements: [{ type: "node", id: 1, lat: "35", lon: 139, tags: { amenity: "toilets" } }] }),
    ).toEqual([]);
  });
});

describe("sortByDistance / cacheKey", () => {
  it("近い順", () => {
    const pois = parseOverpass(sample, { sample: true });
    const sorted = sortByDistance(pois, pois[5].point);
    expect(sorted[0].distance).toBe(0);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i].distance).toBeGreaterThanOrEqual(sorted[i - 1].distance);
  });
  it("約 100 m 単位で同じキー", () => {
    expect(cacheKey([139.70001, 35.69001], 600)).toBe(cacheKey([139.70004, 35.69003], 600));
    expect(cacheKey([139.70001, 35.69001], 600)).not.toBe(cacheKey([139.70001, 35.69001], 300));
  });
});
