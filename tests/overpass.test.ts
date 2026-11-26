import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  buildQuery,
  cacheKey,
  categorize,
  is24h,
  MAX_RESULTS,
  OPENING_24H_PATTERN,
  type Poi,
  PoiCache,
  parseOverpass,
  revivePoi,
  sortByDistance,
} from "../src/lib/overpass.ts";

const sample = JSON.parse(readFileSync(new URL("../public/data/sample-pois.json", import.meta.url), "utf8"));

describe("buildQuery", () => {
  it("外部に送る座標は小数 4 桁（約 10 m）に丸める", () => {
    expect(buildQuery([139.123456, 35.654321], 600)).toContain("(around:600,35.6543,139.1235)");
  });
  it("中心と半径を入れ、半径は 1 km までに抑える", () => {
    const q = buildQuery([139.7, 35.69], 5000);
    expect(q).toContain("(around:1000,35.6900,139.7000)");
    expect(q).toContain('["amenity"="toilets"]["access"!~"^(private|customers|no)$"]');
    expect(q).toContain(`["opening_hours"~"${OPENING_24H_PATTERN}",i]`);
    expect(q).toMatch(/^\[out:json\]\[timeout:20\];/);
    expect(q).toContain("out center 3000;");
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
  it("問い合わせ文と同じ規則で判定する（取り漏らし・取りすぎがない）", () => {
    const overpassLike = new RegExp(OPENING_24H_PATTERN, "i");
    for (const v of [
      "24/7",
      " 24/7 ",
      "mo-su 00:00-24:00",
      "Mo-Su 00:00 - 24:00",
      "00:00-24:00",
      "Mo-Fr 00:00-24:00",
      "24/7; PH off",
      "06:00-23:00",
    ]) {
      expect(is24h(v), v).toBe(overpassLike.test(v));
    }
    expect(is24h("Mo-Fr 00:00-24:00")).toBe(false);
    expect(is24h("24/7; PH off")).toBe(false);
  });
  it("分類", () => {
    expect(categorize({ amenity: "toilets" })).toBe("toilet");
    expect(categorize({ amenity: "toilets", access: "yes" })).toBe("toilet");
    expect(categorize({ amenity: "toilets", access: "private" })).toBeNull();
    expect(categorize({ amenity: "toilets", access: "customers" })).toBeNull();
    expect(categorize({ amenity: "toilets", access: "no" })).toBeNull();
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
  it("公園には夜に閉まることがある旨を添える", () => {
    const [park] = parseOverpass({
      elements: [{ type: "way", id: 1, center: { lat: 35.69, lon: 139.7 }, tags: { leisure: "park" } }],
    });
    expect(park.detail).toContain("夜は閉まる");
  });
  it("center を渡すと近い順に並べてから件数を絞る（近い場所が落ちない）", () => {
    const far = Array.from({ length: MAX_RESULTS + 50 }, (_, i) => ({
      type: "node",
      id: 1000 + i,
      lat: 35.7,
      lon: 139.7 + 0.001 * (i + 1),
      tags: { amenity: "toilets" },
    }));
    const near = { type: "node", id: 1, lat: 35.7, lon: 139.7, tags: { amenity: "toilets", name: "いちばん近い" } };
    const pois = parseOverpass({ elements: [...far, near] }, { center: [139.7, 35.7] });
    expect(pois).toHaveLength(MAX_RESULTS);
    expect(pois[0].name).toBe("いちばん近い");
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

describe("PoiCache（ページを開き直しても同じ場所を問い合わせない）", () => {
  const memoryKv = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };
  const poi: Poi = {
    id: "node/1",
    category: "toilet",
    name: "トイレ",
    point: [139.7, 35.69],
    detail: "",
    osmUrl: "https://www.openstreetmap.org/node/1",
    sample: false,
  };
  it("保存先が同じなら、別のインスタンス（開き直したページ）でも読める", () => {
    const kv = memoryKv();
    let t = 0;
    new PoiCache(kv, () => t).set("k", [poi]);
    expect(new PoiCache(kv, () => t).get("k")).toEqual([poi]);
    t += 2 * 60 * 60 * 1000;
    expect(new PoiCache(kv, () => t).get("k")).toBeNull();
  });
  it("保存できない環境でも、そのページの中では覚える", () => {
    const c = new PoiCache(null);
    c.set("k", [poi]);
    expect(c.get("k")).toEqual([poi]);
  });
  it("保存された値は読み直すときに検査する", () => {
    expect(revivePoi({ ...poi, osmUrl: "javascript:alert(1)" })?.osmUrl).toBe("");
    expect(revivePoi({ ...poi, category: "evil" })).toBeNull();
    expect(revivePoi({ ...poi, point: [999, 0] })).toBeNull();
    const kv = memoryKv();
    kv.setItem("shuden-walk:poi-cache", "{壊れた");
    expect(new PoiCache(kv).get("k")).toBeNull();
  });
});
