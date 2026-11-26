import { describe, expect, it } from "vitest";
import { emergencyMissing, findGaps, missingAlongRoute, selectCandidates } from "../src/lib/coverage.ts";
import type { ShelterFeature, ShelterMeta, ShelterProps } from "../src/lib/shelters.ts";

const f = (props: Partial<ShelterProps>): ShelterFeature => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: [139.7, 35.69] },
  properties: {
    id: "E1310100001201",
    name: "A",
    address: "",
    kinds: ["emergency"],
    hazards: ["earthquake"],
    remarks: [],
    accept: "",
    ...props,
  },
});

describe("selectCandidates", () => {
  const all = [
    f({ name: "地震" }),
    f({ name: "洪水だけ", hazards: ["flood"] }),
    f({ name: "避難所だけ", kinds: ["evacuation"], hazards: [] }),
    f({ name: "特養", kinds: ["evacuation"], hazards: [], accept: "要介護者" }),
    f({ name: "地震・受入対象者あり", kinds: ["emergency", "evacuation"], accept: "高齢者" }),
    f({ name: "位置ずれ", conflictM: 2400 }),
    f({ name: "備考あり", remarks: ["荒川が氾濫するおそれがある場合は開設しない"] }),
  ];
  it("災害を選ぶと、その災害に対応した指定緊急避難場所だけ。受入対象者・位置ずれは理由つきで外す", () => {
    const r = selectCandidates(all, "earthquake");
    expect(r.usable.map((x) => x.properties.name)).toEqual(["地震", "備考あり"]);
    expect(r.excluded.map((x) => x.feature.properties.name)).toEqual(["地震・受入対象者あり", "位置ずれ"]);
    expect(r.excluded[0].reason).toContain("受入対象者");
    expect(selectCandidates(all, "flood").usable.map((x) => x.properties.name)).toEqual(["洪水だけ"]);
  });
  it("「種類を問わない」は指定避難所も含めるが、受入対象者の指定がある施設は外す", () => {
    const r = selectCandidates(all, "all");
    expect(r.usable.map((x) => x.properties.name)).toEqual(["地震", "洪水だけ", "避難所だけ", "備考あり"]);
    expect(r.excluded.map((x) => x.feature.properties.name)).toContain("特養");
  });
});

describe("データが無い区を知らせる", () => {
  const meta: ShelterMeta = {
    source: "gsi",
    region: "",
    generatedAt: "",
    attribution: "",
    municipalities: [
      { code: "13101", name: "東京都千代田区" },
      { code: "13113", name: "東京都渋谷区", note: "指定避難所データのみ公開" },
      { code: "13122", name: "東京都葛飾区", note: "指定避難所データのみ公開" },
    ],
  };
  it("指定緊急避難場所のデータが無い区", () => {
    expect(emergencyMissing(meta).map((m) => m.code)).toEqual(["13113", "13122"]);
  });
  it("経路の近くの施設がその区のものなら知らせる", () => {
    const shibuya = f({ id: "E1311300001112", kinds: ["evacuation"], hazards: [] });
    expect(missingAlongRoute([f({}), shibuya], meta)).toEqual(["東京都渋谷区"]);
    expect(missingAlongRoute([f({})], meta)).toEqual([]);
    expect(missingAlongRoute([shibuya], undefined)).toEqual([]);
  });
});

describe("findGaps（候補が続けて無い区間）", () => {
  const at = (n: number) => ({ item: null, along: n, offset: 0 });
  it("端も含めて minGap 以上空いた区間を返す", () => {
    expect(findGaps([at(500), at(1500), at(5000)], 6000, 2000)).toEqual([{ from: 1500, to: 5000 }]);
    expect(findGaps([], 3000, 2000)).toEqual([{ from: 0, to: 3000 }]);
    expect(findGaps([at(2500)], 3000, 2000)).toEqual([{ from: 0, to: 2500 }]);
    expect(findGaps([at(1000)], 1500, 2000)).toEqual([]);
  });
});
