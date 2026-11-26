import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { convertGsi, facilityKey, parseShelterCollection, type ShelterMeta } from "../src/lib/shelters.ts";

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const emergency = read("./fixtures/gsi/13999_2.geojson");
const evacuation = read("./fixtures/gsi/13999_1.geojson");
const broken = read("./fixtures/gsi/13998_2.geojson");
const meta: ShelterMeta = {
  source: "sample",
  region: "テスト",
  generatedAt: "2026-01-01",
  municipalities: [],
  attribution: "テスト",
};

describe("convertGsi（国土地理院の GeoJSON → 軽い GeoJSON）", () => {
  const { collection, stats } = convertGsi({ emergency: [emergency], evacuation: [evacuation] }, meta);

  it("同じ名称・住所の施設を 1 つにまとめる", () => {
    expect(stats.input).toBe(12 + 5);
    expect(stats.merged).toBe(4);
    expect(stats.output).toBe(13);
    expect(collection.features).toHaveLength(13);
    const school = collection.features.find((f) => f.properties.name === "架空第一小学校");
    expect(school?.properties.kinds).toEqual(["emergency", "evacuation"]);
  });

  it("位置は緊急避難場所のものを使い、小数 6 桁に丸める", () => {
    const school = collection.features.find((f) => f.properties.name === "架空第一小学校");
    const src = emergency.features[0].geometry.coordinates;
    expect(school?.geometry.coordinates).toEqual(src);
  });

  it("対象の災害を短いキーにする（避難所だけの施設は空）", () => {
    const school = collection.features.find((f) => f.properties.name === "架空第一小学校");
    expect(school?.properties.hazards).toEqual(["flood", "earthquake", "fire", "inlandFlood"]);
    const welfare = collection.features.find((f) => f.properties.name === "架空福祉会館");
    expect(welfare?.properties.kinds).toEqual(["evacuation"]);
    expect(welfare?.properties.hazards).toEqual([]);
  });

  it("壊れた行（座標 0・緯度経度の逆・名前なし・位置なし・文字列の座標）を落とす", () => {
    const r = convertGsi({ emergency: [broken] }, meta);
    expect(r.stats.input).toBe(6);
    expect(r.stats.skipped).toBe(5);
    expect(r.collection.features).toHaveLength(1);
    const f = r.collection.features[0];
    expect(f.properties.name).toBe("全角スペースつき施設");
    expect(f.properties.hazards).toEqual(["earthquake"]); // "0" は該当なし
  });

  it("入力が空・おかしくても落ちない", () => {
    expect(convertGsi({}, meta).collection.features).toEqual([]);
    expect(convertGsi({ emergency: [null, 1, { features: "x" }] }, meta).stats.input).toBe(0);
  });

  it("表記ゆれをそろえたキー", () => {
    expect(facilityKey("架空 第一小学校", "東京都架空区１－１")).toBe(facilityKey("架空第一小学校", "東京都架空区1-1"));
  });
});

describe("parseShelterCollection（画面で読み込むときの検査）", () => {
  it("同梱のサンプルと、取り込んだデータの両方が読める", () => {
    for (const file of ["../public/data/shelters-sample.geojson", "../public/data/shelters.geojson"]) {
      const c = parseShelterCollection(read(file));
      expect(c, file).not.toBeNull();
      expect(c?.features.length, file).toBeGreaterThan(0);
      expect(c?.meta.attribution.length, file).toBeGreaterThan(0);
    }
  });
  it("サンプルは sample と名乗る", () => {
    expect(parseShelterCollection(read("../public/data/shelters-sample.geojson"))?.meta.source).toBe("sample");
  });
  it("知らない値は捨てる", () => {
    const c = parseShelterCollection({
      type: "FeatureCollection",
      meta: { source: "evil" },
      features: [
        {
          geometry: { type: "Point", coordinates: [139.7, 35.6] },
          properties: { name: "A", kinds: ["x"], hazards: ["earthquake", "<script>"] },
        },
        { geometry: { type: "Point", coordinates: [0, 0] }, properties: { name: "B" } },
      ],
    });
    expect(c?.meta.source).toBe("sample");
    expect(c?.features).toHaveLength(1);
    expect(c?.features[0].properties.kinds).toEqual(["evacuation"]);
    expect(c?.features[0].properties.hazards).toEqual(["earthquake"]);
    expect(parseShelterCollection({ type: "Feature" })).toBeNull();
    expect(parseShelterCollection("x")).toBeNull();
  });
});
